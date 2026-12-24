(function () {
  let latest = null;
  let captionRetryAt = 0;

  function isShort() {
    return String(location.pathname || "").startsWith("/shorts/");
  }

  function isEmbed() {
    return Boolean(globalThis.TingyiYoutubeUrl?.isEmbedPage(location.href, window !== window.top));
  }

  function playerEl() {
    // The hidden watch player can precede the playing Short in DOM order.
    // Query the current surface first, even before it has loaded metadata.
    if (isShort()) return document.querySelector("ytd-reel-video-renderer[is-active] #shorts-player")
      || document.querySelector("#shorts-player");
    return document.querySelector("#movie_player")
      || document.querySelector(".html5-video-player");
  }

  function videoEl() {
    return playerEl()?.querySelector("video.html5-main-video")
      || (!isShort() && document.querySelector("video.html5-main-video")) || null;
  }

  function currentVideoId() {
    const fromUrl = globalThis.TingyiYoutubeUrl?.videoIdFromHref(location.href) || "";
    if (fromUrl) return fromUrl;
    const marked = document.querySelector("#movie_player, #shorts-player, .html5-video-player")
      ?.getAttribute?.("data-video-id")
      || document.documentElement?.dataset?.tingyiVideoId
      || "";
    return /^[\w-]{4,}$/.test(marked) ? marked : "";
  }

  function injectHook() {
    if (document.documentElement.dataset.tingyiHook) return;
    document.documentElement.dataset.tingyiHook = "1";
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page/hook.js");
    script.onload = () => script.remove();
    (document.head || document.documentElement).append(script);
  }

  function requestTracks() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener("message", onMessage);
        resolve(null);
      }, 1200);
      function onMessage(event) {
        if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "tracks") return;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(event.data);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ source: "tingyi-cs", type: "ping" }, "*");
    });
  }

  async function loadTracks(videoId) {
    try {
      const response = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(4500),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: {
            client: {
              clientName: "ANDROID",
              clientVersion: "20.10.38",
              androidSdkVersion: 30,
              hl: "en",
            },
          },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      if (response.ok) {
        const player = await response.json();
        if (player.videoDetails?.videoId && player.videoDetails.videoId !== videoId) return [];
        const tracks = TingyiCaptions.tracksFromPlayer(player);
        if (tracks.length) return tracks;
      }
    } catch {
      /* The web player URL is often empty. Fall through to the page. */
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const message = await requestTracks();
      if (message?.videoId === videoId && message.tracks?.length) return message.tracks;
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&bpctr=9999999999&has_verified=1`, {
      credentials: "include",
      signal: AbortSignal.timeout(5000),
    });
    const html = await response.text();
    const player = TingyiCaptions.extractAssigned(html, "ytInitialPlayerResponse");
    return TingyiCaptions.tracksFromPlayer(player);
  }

  async function readTrack(track) {
    if (!track?.baseUrl || Date.now() < captionRetryAt) return null;
    try {
      const url = new URL(TingyiCaptions.timedTextUrl(track.baseUrl));
      if (url.protocol !== "https:" || !/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname)
        || !/^\/(?:api\/)?timedtext\/?$/.test(url.pathname)) return null;
      const response = await fetch(url, { credentials: "include", signal: AbortSignal.timeout(5000) });
      if (response.status === 429) captionRetryAt = Date.now() + Math.max(60, Number(response.headers.get("Retry-After")) || 0) * 1000;
      if (!response.ok) return null;
      const raw = (await response.text()).replace(/^\)\]\}'[^\n]*\n/, "").trim();
      if (!raw) return null;
      const cues = TingyiCaptions.parseJson3(JSON.parse(raw));
      return cues.length ? cues : null;
    } catch {
      return null;
    }
  }

  async function loadCaptionPair(tracks, settings, fetchTrack) {
    const { targetLang, sourceLang } = settings;
    const ranked = TingyiCaptions.rankTracks(tracks, targetLang, sourceLang);
    const chosen = ranked[0];
    if (!chosen) return null;
    const spoken = TingyiCaptions.spokenLanguage(ranked, targetLang, sourceLang);
    const originalTrack = chosen.skipTranslation && !TingyiLang.sameLanguage(spoken, targetLang)
      ? ranked.find((track) => !track.skipTranslation && (!spoken || TingyiLang.sameLanguage(spoken, track.languageCode)))
      : null;
    const originalTask = originalTrack ? fetchTrack(originalTrack) : null;
    const primary = await fetchTrack(chosen);
    if (primary) {
      return {
        cues: primary, sourceLang: chosen.languageCode, skipTranslation: chosen.skipTranslation,
        originalTask, originalLang: originalTrack?.languageCode,
        note: chosen.skipTranslation ? "视频自带字幕" : "",
      };
    }
    // Empty HTTP 200 responses are common. Try another useful track before
    // falling back to speech recognition, without requesting every language.
    // Another audio language's ASR is a transcript of its dub. It must
    // not silently replace missing original captions.
    const alternatives = ranked.slice(1).filter((track) => track.skipTranslation
      || track === originalTrack || TingyiLang.sameLanguage(track.languageCode, spoken)
      || TingyiLang.sameLanguage(track.languageCode, chosen.languageCode));
    for (const track of alternatives.slice(0, 3)) {
      const cues = await fetchTrack(track);
      if (cues) return {
        cues, sourceLang: track.languageCode, skipTranslation: track.skipTranslation,
        originalTask: track.skipTranslation ? originalTask : null, originalLang: originalTrack?.languageCode,
      };
    }
    return null;
  }

  async function cuesFromVideo(video, settings) {
    if (!video) return null;
    const disabled = [...(video.textTracks || [])].filter((track) =>
      track.mode === "disabled" && ["captions", "subtitles"].includes(track.kind));
    try {
      disabled.forEach((track) => { track.mode = "hidden"; });
      if (disabled.length) await new Promise((resolve) => setTimeout(resolve, 1200));
      const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
      if (found?.cues?.length) return found;
    } finally {
      disabled.forEach((track) => { if (track.mode === "hidden") track.mode = "disabled"; });
    }
    const elements = [...video.querySelectorAll("track")];
    for (const element of elements) {
      if (!element.src) continue;
      try {
        const response = await fetch(element.src, { signal: AbortSignal.timeout(4500) });
        if (!response.ok) continue;
        const cues = TingyiSubs.parseCaptionFile(await response.text());
        if (!cues.length) continue;
        const languageCode = element.srclang || "";
        return {
          cues,
          sourceLang: languageCode,
          skipTranslation: TingyiLang.sameLanguage(languageCode, settings.targetLang),
          note: "",
        };
      } catch {
        /* A blocked track file is skipped. The player cues above still count. */
      }
    }
    return null;
  }

  TingyiEngine.maybeStart({
    id: "youtube",
    video: videoEl,
    videoKey: currentVideoId,
    looping: isShort,
    title: () => (document.title || "").replace(/\s*[-–—]\s*YouTube\s*$/i, "").trim().slice(0, 180),
    controls() {
      if (isShort() || isEmbed()) return null;
      return document.querySelector("#movie_player .ytp-right-controls, .player-controls-bottom .ytp-right-controls");
    },
    missingKeyMessage() {
      if (videoEl() || globalThis.TingyiYoutubeUrl?.looksLikeVideoPage(location.href)) {
        return globalThis.TingyiYoutubeUrl?.missingVideoMessage(location.href)
          || "无法识别这个页面的 YouTube 视频，请打开完整观看页后重试";
      }
      return "";
    },
    floatPosition(video, videoBox, rootBox) {
      if (!isEmbed() || !videoBox) return null;
      const player = playerEl() || document;
      const nodes = [...player.querySelectorAll([
        ".ytp-watermark",
        ".ytp-youtube-button",
        ".ytp-chrome-bottom",
        ".ytp-chrome-controls",
        "a.ytp-title-link",
        "[aria-label*='Watch on YouTube']",
        "[title*='Watch on YouTube']",
        "[aria-label*='在 YouTube 上观看']",
        ".ytp-watch-on-youtube-button",
        "[data-tingyi-watch-on-youtube]",
      ].join(","))];
      const obstacles = nodes.map((node) => node.getBoundingClientRect()).filter((box) => box.width > 2 && box.height > 2);
      const placed = globalThis.TingyiYoutubeUrl.embedFloatPosition(videoBox, { obstacles });
      return {
        x: placed.left - rootBox.left,
        y: placed.top - rootBox.top,
        toolsX: placed.toolsLeft - rootBox.left,
      };
    },
    reelInsets(video, box) {
      if (!isShort()) return null;
      const reel = video.closest("ytd-reel-video-renderer");
      const meta = reel?.querySelector("yt-reel-metapanel-view-model, #metapanel")?.getBoundingClientRect();
      const footer = meta?.height && meta.top > box.top ? box.bottom - meta.top + 12 : 132;
      // Leave room for the site's play, mute, menu, creator and title.
      return { top: box.width < 430 ? 72 : 22, right: box.width < 430 ? 12 : Math.round((box.width - 78) / 2),
        bottom: Math.min(Math.max(footer, 80), box.height * 0.36) };
    },
    placeButton(host, button) {
      const gear = host.querySelector(".ytp-settings-button");
      const parent = gear?.parentElement;
      if (gear && parent) {
        if (button.nextElementSibling !== gear) parent.insertBefore(button, gear);
        return;
      }
      if (!host.contains(button)) host.append(button);
    },
    mount(video) {
      if (isShort()) return video?.closest("ytd-reel-video-renderer") || playerEl() || document.body;
      return playerEl() || document.body;
    },
    isAd(video) {
      return Boolean(video?.closest(".ad-showing") || playerEl()?.classList.contains("ad-showing"));
    },
    async loadCues(video, settings) {
      const videoId = currentVideoId();
      if (videoId && Date.now() >= captionRetryAt) {
        try {
          const key = [videoId, settings.sourceLang, settings.targetLang].join("|");
          if (latest?.key === key && latest.until > Date.now()) return latest.value;
          const pending = new Map();
          const fetchTrack = (track) => {
            if (!pending.has(track.baseUrl)) pending.set(track.baseUrl, readTrack(track));
            return pending.get(track.baseUrl);
          };
          const tracks = await loadTracks(videoId);
          let loaded = await loadCaptionPair(tracks, settings, fetchTrack);
          // The page can expose a different valid URL after a navigation or
          // pre-roll. Do not retry the identical empty URL or a rate limit.
          if (!loaded && tracks.length && currentVideoId() === videoId && Date.now() >= captionRetryAt) {
            const message = await requestTracks();
            if (message?.videoId === videoId && message.tracks?.length) {
              loaded = await loadCaptionPair(message.tracks, settings, fetchTrack);
            }
          }
          if (loaded) {
            if (currentVideoId() === videoId) latest = { key, value: loaded, until: Date.now() + 120000 };
            return loaded;
          }
        } catch {
          /* The caption API can be blocked. A track on the player is the fallback. */
        }
      }
      return cuesFromVideo(video, settings);
    },
    injectHooks: injectHook,
  });
})();
