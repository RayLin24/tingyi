(function () {
  function playerEl() {
    return document.querySelector("#movie_player, #shorts-player");
  }

  function videoEl() {
    return document.querySelector("#movie_player video.html5-main-video, #shorts-player video.html5-main-video, video.html5-main-video");
  }

  function currentVideoId() {
    const url = new URL(location.href);
    if (url.pathname.startsWith("/shorts/")) return url.pathname.split("/").filter(Boolean)[1] || "";
    return url.searchParams.get("v") || "";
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
    });
    const html = await response.text();
    const player = TingyiCaptions.extractAssigned(html, "ytInitialPlayerResponse");
    return TingyiCaptions.tracksFromPlayer(player);
  }

  async function cuesFromVideo(video, settings) {
    if (!video) return null;
    const list = [...(video.textTracks || [])];
    list.forEach((track) => {
      if (track.mode === "disabled") track.mode = "hidden";
    });
    if (list.length) await new Promise((resolve) => setTimeout(resolve, 1500));
    const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
    if (found?.cues?.length) return found;
    const elements = [...video.querySelectorAll("track")];
    for (const element of elements) {
      if (!element.src) continue;
      try {
        const response = await fetch(element.src);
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
    controls() {
      return document.querySelector("#movie_player .ytp-right-controls, #shorts-player .ytp-right-controls, .player-controls-bottom .ytp-right-controls");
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
    mount() {
      return playerEl() || document.body;
    },
    isAd(video) {
      return Boolean(video?.closest(".ad-showing") || document.querySelector("#movie_player.ad-showing"));
    },
    async loadCues(video, settings) {
      const videoId = currentVideoId();
      if (videoId) {
        try {
          const tracks = await loadTracks(videoId);
          const track = TingyiCaptions.chooseTrack(tracks, settings.targetLang, settings.sourceLang);
          if (track) {
            const response = await fetch(TingyiCaptions.timedTextUrl(track.baseUrl), { credentials: "include" });
            if (!response.ok) throw new Error("字幕下载失败");
            let raw = await response.text();
            if (raw.startsWith(")]}'")) raw = raw.slice(raw.indexOf("\n") + 1);
            const payload = JSON.parse(raw);
            const cues = TingyiCaptions.parseJson3(payload);
            if (cues?.length) {
              let note = "";
              if (settings.sourceLang !== "auto"
                && !TingyiLang.sameLanguage(track.languageCode, settings.sourceLang)
                && !track.skipTranslation) {
                note = `没有 ${TingyiLang.labelOf(settings.sourceLang)} 字幕，改用 ${track.languageCode}`;
              }
              return {
                cues,
                sourceLang: track.languageCode,
                skipTranslation: track.skipTranslation,
                note,
              };
            }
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
