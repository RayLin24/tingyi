(function () {
  let latest = null;
  let captionRetryAt = 0;
  const capturedByVideo = new Map();
  const AUTH_KEYS = [
    "pot", "potc", "c", "cver", "cbr", "cbrver", "cbrand", "cmodel",
    "cos", "cosver", "cplatform", "xorb", "xobt", "xovt",
  ];

  function normalizeLang(code) {
    return String(code || "").toLowerCase().replaceAll("_", "-");
  }

  function bucketFor(videoId) {
    let bucket = capturedByVideo.get(videoId);
    if (!bucket) {
      bucket = { entries: new Map(), authParams: null, resourceUrls: [] };
      capturedByVideo.set(videoId, bucket);
      if (capturedByVideo.size > 8) {
        const oldest = capturedByVideo.keys().next().value;
        if (oldest && oldest !== videoId) capturedByVideo.delete(oldest);
      }
    }
    return bucket;
  }

  function sanitizeAuthParams(raw) {
    if (!raw || typeof raw !== "object" || !raw.pot) return null;
    const clean = {};
    for (const key of AUTH_KEYS) {
      const value = raw[key];
      if (typeof value === "string" && value) clean[key] = value;
    }
    return clean.pot ? clean : null;
  }

  function ingestCapture(item) {
    if (!item || typeof item !== "object") return;
    const meta = TingyiCaptions.extractTimedTextMeta(item.url);
    if (!meta) return;
    const videoId = /^[\w-]{4,}$/.test(meta.videoId) ? meta.videoId
      : (/^[\w-]{4,}$/.test(item.videoId || "") ? item.videoId : "");
    if (!videoId) return;
    const bucket = bucketFor(videoId);
    const auth = meta.authParams || sanitizeAuthParams(item.authParams);
    if (auth?.pot) bucket.authParams = auth;
    if (meta.pot && !bucket.resourceUrls.includes(meta.url)) {
      bucket.resourceUrls.unshift(meta.url);
      if (bucket.resourceUrls.length > 8) bucket.resourceUrls.length = 8;
    }
    if (!meta.tlang && typeof item.body === "string" && item.body.trim()) {
      const lang = meta.lang || item.lang || "";
      const kind = meta.kind || item.kind || "";
      const key = `${normalizeLang(lang)}|${kind}`;
      bucket.entries.set(key, { url: meta.url, lang, kind, body: item.body });
      if (bucket.entries.size > 12) {
        const oldest = bucket.entries.keys().next().value;
        if (oldest && oldest !== key) bucket.entries.delete(oldest);
      }
    }
  }

  function ingestPageSnapshot(message) {
    const videoId = /^[\w-]{4,}$/.test(message?.videoId || "") ? message.videoId : "";
    if (!videoId) return;
    if (Array.isArray(message.captured)) {
      for (const entry of message.captured) {
        ingestCapture({ ...entry, videoId: entry?.videoId || videoId });
      }
    }
    const bucket = bucketFor(videoId);
    if (Array.isArray(message.resourceUrls)) {
      for (const rawUrl of message.resourceUrls) {
        const meta = TingyiCaptions.extractTimedTextMeta(rawUrl);
        if (!meta || (meta.videoId && meta.videoId !== videoId)) continue;
        if (meta.authParams?.pot && !bucket.authParams?.pot) bucket.authParams = meta.authParams;
        if (!bucket.resourceUrls.includes(meta.url)) {
          bucket.resourceUrls.push(meta.url);
          if (bucket.resourceUrls.length > 8) bucket.resourceUrls.length = 8;
        }
      }
    }
    const auth = sanitizeAuthParams(message.authParams);
    if (auth?.pot && !bucket.authParams?.pot) bucket.authParams = auth;
  }

  window.addEventListener?.("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi") return;
    if (event.data.type === "caption-data") ingestCapture(event.data);
    else if (event.data.type === "tracks" || event.data.type === "trigger-result") ingestPageSnapshot(event.data);
  });

  function isShort() {
    return /^\/shorts(?:\/|$)/i.test(String(location.pathname || ""));
  }

  function isEmbed() {
    return Boolean(globalThis.TingyiYoutubeUrl?.isEmbedPage(location.href, window !== window.top));
  }

  function visibleHtml5Player() {
    const nodes = [...(document.querySelectorAll?.(".html5-video-player") || [])];
    for (const node of nodes) {
      const box = node.getBoundingClientRect?.();
      if (box && box.width > 0 && box.height > 0) return node;
    }
    return document.querySelector(".html5-video-player");
  }

  function playerEl() {
    // The hidden watch player can precede the playing Short in DOM order.
    // Query the current surface first, even before it has loaded metadata.
    if (isShort()) return document.querySelector("ytd-reel-video-renderer[is-active] #shorts-player")
      || document.querySelector("#shorts-player")
      || visibleHtml5Player();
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
    const player = playerEl();
    const box = player?.getBoundingClientRect?.();
    const visible = Boolean(player && (!box || (box.width > 0 && box.height > 0)));
    const looksLikeVideo = Boolean(globalThis.TingyiYoutubeUrl?.looksLikeVideoPage?.(location.href));
    const marked = (visible ? player?.getAttribute?.("data-video-id") : "")
      || ((looksLikeVideo || visible) ? (document.documentElement?.dataset?.tingyiVideoId || "") : "")
      || "";
    return /^[\w-]{4,}$/.test(marked) ? marked : "";
  }

  function injectHook() {
    if (!document.documentElement.dataset.tingyiHook) {
      document.documentElement.dataset.tingyiHook = "1";
      const script = document.createElement("script");
      script.src = chrome.runtime.getURL("page/hook.js");
      script.onload = () => script.remove();
      script.onerror = () => {
        delete document.documentElement.dataset.tingyiHook;
        script.remove();
      };
      (document.head || document.documentElement).append(script);
    }
    try {
      window.postMessage({ source: "tingyi-cs", type: "ping" }, "*");
    } catch { /* ignore */ }
  }

  function requestTracks(expectedVideoId = "", signal = null) {
    if (signal?.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        signal?.removeEventListener?.("abort", onAbort);
        resolve(value);
      };
      const onAbort = () => done(null);
      const timer = setTimeout(() => done(null), 1200);
      function onMessage(event) {
        if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "tracks") return;
        if (expectedVideoId && event.data.videoId && event.data.videoId !== expectedVideoId) return;
        ingestPageSnapshot(event.data);
        done(event.data);
      }
      window.addEventListener("message", onMessage);
      signal?.addEventListener?.("abort", onAbort, { once: true });
      window.postMessage({ source: "tingyi-cs", type: "ping" }, "*");
    });
  }

  function triggerPlayerCaptions(videoId, track, signal = null) {
    if (signal?.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        signal?.removeEventListener?.("abort", onAbort);
        resolve(value);
      };
      const onAbort = () => done(null);
      const timer = setTimeout(() => done(null), 3600);
      function onMessage(event) {
        if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "trigger-result") return;
        if (event.data.videoId && event.data.videoId !== videoId) return;
        ingestPageSnapshot(event.data);
        done(event.data);
      }
      window.addEventListener("message", onMessage);
      signal?.addEventListener?.("abort", onAbort, { once: true });
      window.postMessage({
        source: "tingyi-cs",
        type: "trigger-captions",
        videoId,
        track: track ? {
          languageCode: track.languageCode || "",
          kind: track.kind || "",
          vssId: track.vssId || "",
        } : null,
      }, "*");
    });
  }

  function trackSignature(track) {
    const meta = TingyiCaptions.extractTimedTextMeta(track?.baseUrl);
    return {
      lang: normalizeLang(meta?.lang || track?.languageCode || ""),
      kind: meta?.kind || track?.kind || "",
    };
  }

  function sameTrackLang(a, b) {
    const left = normalizeLang(a);
    const right = normalizeLang(b);
    if (!left || !right) return false;
    if (left === right) return true;
    const leftBare = !left.includes("-");
    const rightBare = !right.includes("-");
    return (leftBare || rightBare) && TingyiLang.sameLanguage(left, right);
  }

  function findCapturedCues(videoId, track) {
    const bucket = capturedByVideo.get(videoId);
    if (!bucket?.entries.size) return null;
    const sig = trackSignature(track);
    const exact = bucket.entries.get(`${sig.lang}|${sig.kind}`);
    if (exact) {
      const cues = TingyiCaptions.parseTimedText(exact.body);
      if (cues.length) return cues;
    }
    for (const entry of bucket.entries.values()) {
      if ((entry.kind || "") !== sig.kind || !sameTrackLang(entry.lang, sig.lang)) continue;
      const cues = TingyiCaptions.parseTimedText(entry.body);
      if (cues.length) return cues;
    }
    return null;
  }

  function findSignedResourceUrl(videoId, track) {
    const bucket = capturedByVideo.get(videoId);
    if (!bucket?.resourceUrls.length) return "";
    const sig = trackSignature(track);
    for (const rawUrl of bucket.resourceUrls) {
      const meta = TingyiCaptions.extractTimedTextMeta(rawUrl);
      if (!meta || meta.tlang || !meta.pot) continue;
      if ((meta.kind || "") !== sig.kind) continue;
      if (normalizeLang(meta.lang) === sig.lang || sameTrackLang(meta.lang, sig.lang)) {
        return TingyiCaptions.timedTextUrl(meta.url);
      }
    }
    return "";
  }

  function tracksFromCaptured(videoId) {
    const bucket = capturedByVideo.get(videoId);
    if (!bucket) return [];
    const seen = new Set();
    const list = [];
    for (const entry of bucket.entries.values()) {
      const key = `${normalizeLang(entry.lang)}|${entry.kind || ""}`;
      if (!entry.lang || seen.has(key)) continue;
      seen.add(key);
      list.push({
        baseUrl: entry.url,
        languageCode: entry.lang,
        kind: entry.kind || "",
        isDefault: list.length === 0,
        isAutoTranslated: false,
        name: entry.lang,
      });
    }
    for (const rawUrl of bucket.resourceUrls) {
      const meta = TingyiCaptions.extractTimedTextMeta(rawUrl);
      if (!meta || meta.tlang || !meta.lang) continue;
      const key = `${normalizeLang(meta.lang)}|${meta.kind || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        baseUrl: meta.url,
        languageCode: meta.lang,
        kind: meta.kind || "",
        isDefault: list.length === 0,
        isAutoTranslated: false,
        name: meta.lang,
      });
    }
    return list;
  }

  function ytOrigin() {
    try {
      const url = new URL(location.href);
      if (url.protocol === "https:" && /(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname)) {
        return url.origin;
      }
    } catch { /* fall back to www.youtube.com */ }
    return "https://www.youtube.com";
  }

  function timedSignal(ms, externalSignal) {
    const timeout = AbortSignal.timeout(ms);
    if (!externalSignal) return timeout;
    if (typeof AbortSignal.any === "function") return AbortSignal.any([timeout, externalSignal]);
    return externalSignal.aborted ? externalSignal : timeout;
  }

  function isAborted(videoId, signal) {
    return Boolean(signal?.aborted || (videoId && currentVideoId() !== videoId));
  }

  function parseRetryAfterSeconds(headerValue, minSec = 60, maxSec = 600) {
    if (headerValue == null) return minSec;
    const raw = String(headerValue).trim();
    if (!raw) return minSec;
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) return Math.min(maxSec, Math.max(minSec, Math.ceil(numeric)));
    const timestamp = Date.parse(raw);
    if (Number.isFinite(timestamp)) {
      const delta = Math.ceil((timestamp - Date.now()) / 1000);
      return Math.min(maxSec, Math.max(minSec, delta));
    }
    return minSec;
  }

  function noteCaptionRateLimit(response) {
    const seconds = parseRetryAfterSeconds(response?.headers?.get?.("Retry-After"), 60, 600);
    captionRetryAt = Math.max(captionRetryAt, Date.now() + seconds * 1000);
  }

  async function loadTracks(videoId, signal) {
    const origin = ytOrigin();
    if (isAborted(videoId, signal)) return { tracks: [], pageMessage: null };
    try {
      const response = await fetch(`${origin}/youtubei/v1/player?prettyPrint=false`, {
        method: "POST",
        credentials: "include",
        signal: timedSignal(4500, signal),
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
        if (player.videoDetails?.videoId && player.videoDetails.videoId !== videoId) return { tracks: [], pageMessage: null };
        const tracks = TingyiCaptions.tracksFromPlayer(player);
        if (tracks.length) return { tracks, pageMessage: null };
      }
    } catch {
      /* The web player URL is often empty. Fall through to the page. */
    }
    if (isAborted(videoId, signal)) return { tracks: [], pageMessage: null };
    let lastMessage = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (isAborted(videoId, signal)) return { tracks: [], pageMessage: lastMessage };
      const message = await requestTracks(videoId, signal);
      if (message?.videoId === videoId) {
        lastMessage = message;
        if (message.tracks?.length) return { tracks: message.tracks, pageMessage: message };
        const captured = tracksFromCaptured(videoId);
        if (captured.length) return { tracks: captured, pageMessage: message };
      }
      if (isAborted(videoId, signal)) return { tracks: [], pageMessage: lastMessage };
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    if (isAborted(videoId, signal)) return { tracks: [], pageMessage: lastMessage };
    if (/youtube-nocookie\.com$/i.test(new URL(origin).hostname)) {
      return { tracks: tracksFromCaptured(videoId), pageMessage: lastMessage };
    }
    try {
      const response = await fetch(`${origin}/watch?v=${encodeURIComponent(videoId)}&bpctr=9999999999&has_verified=1`, {
        credentials: "include",
        signal: timedSignal(5000, signal),
      });
      if (response.status === 429) {
        noteCaptionRateLimit(response);
        return { tracks: tracksFromCaptured(videoId), pageMessage: lastMessage };
      }
      if (!response.ok) {
        return { tracks: tracksFromCaptured(videoId), pageMessage: lastMessage };
      }
      const html = await response.text();
      const player = TingyiCaptions.extractAssigned(html, "ytInitialPlayerResponse");
      if (player?.videoDetails?.videoId && player.videoDetails.videoId !== videoId) {
        return { tracks: tracksFromCaptured(videoId), pageMessage: lastMessage };
      }
      return { tracks: TingyiCaptions.tracksFromPlayer(player), pageMessage: lastMessage };
    } catch {
      return { tracks: tracksFromCaptured(videoId), pageMessage: lastMessage };
    }
  }

  function resolveTrackUrl(track, videoId) {
    const origin = ytOrigin();
    const meta = TingyiCaptions.extractTimedTextMeta(track?.baseUrl, origin);
    if (!meta) return "";
    if (!meta.pot) {
      const signed = findSignedResourceUrl(videoId, track);
      if (signed) return signed;
    }
    const authParams = capturedByVideo.get(videoId)?.authParams;
    return TingyiCaptions.applyAuthParams(track.baseUrl, authParams, origin);
  }

  async function fetchTimedText(fetchUrl, signal) {
    try {
      if (signal?.aborted) return null;
      const origin = ytOrigin();
      const url = new URL(fetchUrl, origin);
      if (url.protocol !== "https:" || !/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname)
        || !/^\/(?:api\/)?timedtext\/?$/.test(url.pathname)) return null;
      const sameOrigin = new URL(origin);
      if (url.hostname !== sameOrigin.hostname) url.hostname = sameOrigin.hostname;
      const response = await fetch(url, { credentials: "include", signal: timedSignal(5000, signal) });
      if (response.status === 429) noteCaptionRateLimit(response);
      if (!response.ok) return null;
      const raw = await response.text();
      const cues = TingyiCaptions.parseTimedText(raw);
      return cues.length ? cues : null;
    } catch {
      return null;
    }
  }

  async function readTrack(track, videoId, pending, signal) {
    if (isAborted(videoId, signal)) return null;
    const meta = TingyiCaptions.extractTimedTextMeta(track?.baseUrl, ytOrigin());
    if (!meta) return null;
    const captured = findCapturedCues(videoId, track);
    if (captured?.length) return captured;
    if (Date.now() < captionRetryAt) return null;
    const fetchUrl = resolveTrackUrl(track, videoId);
    if (!fetchUrl) return null;
    if (pending) {
      if (!pending.has(fetchUrl)) pending.set(fetchUrl, fetchTimedText(fetchUrl, signal));
      return pending.get(fetchUrl);
    }
    return fetchTimedText(fetchUrl, signal);
  }

  async function clearEmptyPending(pending) {
    for (const [url, promise] of [...pending.entries()]) {
      const value = await promise.catch(() => null);
      if (!value) pending.delete(url);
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
        originalTask: track.skipTranslation ? originalTask : null,
        originalLang: track.skipTranslation ? (originalTrack?.languageCode || "") : "",
      };
    }
    return null;
  }

  async function cuesFromVideo(video, settings, signal) {
    if (!video || signal?.aborted) return null;
    const disabled = [...(video.textTracks || [])].filter((track) =>
      track.mode === "disabled" && ["captions", "subtitles"].includes(track.kind));
    try {
      disabled.forEach((track) => { track.mode = "hidden"; });
      if (disabled.length) await new Promise((resolve) => setTimeout(resolve, 1200));
      if (signal?.aborted) return null;
      const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
      if (found?.cues?.length) return found;
    } finally {
      disabled.forEach((track) => { if (track.mode === "hidden") track.mode = "disabled"; });
    }
    const elements = [...video.querySelectorAll("track")];
    for (const element of elements) {
      if (signal?.aborted) return null;
      if (!element.src) continue;
      if (element.kind && !["captions", "subtitles"].includes(String(element.kind).toLowerCase())) continue;
      try {
        const response = await fetch(element.src, { signal: timedSignal(4500, signal) });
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
    async loadCues(video, settings, signal) {
      const videoId = currentVideoId();
      if (isAborted(videoId, signal)) return null;
      if (videoId) {
        const key = [videoId, settings.sourceLang, settings.targetLang].join("|");
        if (latest?.key === key && latest.until > Date.now()) return latest.value;
        try {
          const pending = new Map();
          const fetchTrack = (track) => readTrack(track, videoId, pending, signal);
          if (Date.now() < captionRetryAt) {
            const capturedTracks = tracksFromCaptured(videoId);
            if (capturedTracks.length) {
              const cachedLoaded = await loadCaptionPair(capturedTracks, settings, fetchTrack);
              if (cachedLoaded) {
                if (!isAborted(videoId, signal)) latest = { key, value: cachedLoaded, until: Date.now() + 120000 };
                return cachedLoaded;
              }
            }
          } else {
            const initial = await loadTracks(videoId, signal);
            if (isAborted(videoId, signal)) return null;
            let tracks = initial.tracks || [];
            let pageMessage = initial.pageMessage || null;
            if (!tracks.length) tracks = tracksFromCaptured(videoId);
            let loaded = await loadCaptionPair(tracks, settings, fetchTrack);
            // The page can expose a different valid URL, intercepted timedtext
            // body, or PO token after a navigation or pre-roll. Do not retry
            // the identical empty URL or a rate limit.
            if (!loaded && !isAborted(videoId, signal) && Date.now() >= captionRetryAt) {
              if (!pageMessage) {
                const message = await requestTracks(videoId, signal);
                if (message?.videoId === videoId) pageMessage = message;
              }
              if (isAborted(videoId, signal)) return null;
              const nextTracks = pageMessage?.tracks?.length
                ? pageMessage.tracks
                : (tracks.length ? tracks : tracksFromCaptured(videoId));
              if (nextTracks.length) {
                tracks = nextTracks;
                loaded = await loadCaptionPair(tracks, settings, fetchTrack);
              }
            }
            // When direct timedtext requests return empty 200 without a PO token
            // and CC was off, ask YouTube's own player to load the track briefly,
            // capture its authenticated response/token, and restore CC state.
            if (!loaded && pageMessage?.canTrigger && !isAborted(videoId, signal) && Date.now() >= captionRetryAt) {
              const preferred = TingyiCaptions.rankTracks(tracks, settings.targetLang, settings.sourceLang)[0] || null;
              const triggered = await triggerPlayerCaptions(videoId, preferred, signal);
              if (!isAborted(videoId, signal) && triggered?.videoId === videoId) {
                if (triggered.ok) await clearEmptyPending(pending);
                const nextTracks = triggered.tracks?.length
                  ? triggered.tracks
                  : (tracks.length ? tracks : tracksFromCaptured(videoId));
                if (nextTracks.length) {
                  loaded = await loadCaptionPair(nextTracks, settings, fetchTrack);
                }
              }
            }
            if (loaded) {
              if (!isAborted(videoId, signal)) latest = { key, value: loaded, until: Date.now() + 120000 };
              return loaded;
            }
          }
        } catch {
          /* The caption API can be blocked. A track on the player is the fallback. */
        }
      }
      if (isAborted(videoId, signal)) return null;
      const fallback = await cuesFromVideo(video, settings, signal);
      if (fallback) return fallback;
      if (videoId && Date.now() < captionRetryAt) {
        throw new Error("YouTube 字幕接口限流，已保留原声");
      }
      return null;
    },
    injectHooks: injectHook,
  });
})();
