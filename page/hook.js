(function () {
  if (window.__tingyiHook) return;
  window.__tingyiHook = true;
  try {
    if (document?.documentElement?.dataset) document.documentElement.dataset.tingyiHook = "1";
  } catch { /* ignore */ }

  const AUTH_PARAMS = [
    "pot", "potc", "c", "cver", "cbr", "cbrver", "cbrand", "cmodel",
    "cos", "cosver", "cplatform", "xorb", "xobt", "xovt",
  ];
  const capturedByVideo = new Map();
  const waiters = new Map();
  let triggerInFlight = null;

  function safeCall(fn) {
    try { return fn(); }
    catch { return undefined; }
  }

  function postOrigin() {
    return location.origin && location.origin !== "null" ? location.origin : "*";
  }

  const RESERVED_IDS = new Set(["videoseries", "streams", "live_stream", "feed", "channel", "results", "watch", "shorts", "embed", "live"]);

  function validId(value) {
    const id = String(value || "").trim();
    if (!/^[\w-]{4,}$/.test(id) || RESERVED_IDS.has(id.toLowerCase())) return "";
    return id;
  }

  function isShort() {
    return /^\/shorts(?:\/|$)/i.test(String(location.pathname || ""));
  }

  function visibleHtml5Player() {
    const nodes = safeCall(() => [...(document.querySelectorAll?.(".html5-video-player") || [])]) || [];
    for (const node of nodes) {
      const box = safeCall(() => node.getBoundingClientRect?.());
      if (box && box.width > 0 && box.height > 0) return node;
    }
    return document.querySelector?.(".html5-video-player") || null;
  }

  function playerEl() {
    if (isShort()) {
      return document.querySelector?.("ytd-reel-video-renderer[is-active] #shorts-player")
        || document.querySelector?.("#shorts-player")
        || visibleHtml5Player();
    }
    return document.querySelector?.("#movie_player") || document.querySelector?.(".html5-video-player") || null;
  }

  function videoId() {
    try {
      const url = new URL(location.href);
      const host = url.hostname.replace(/^www\./, "").toLowerCase();
      const parts = url.pathname.split("/").filter(Boolean);
      if (host === "youtu.be") return validId(parts[0]);
      const queryId = validId(url.searchParams.get("v"));
      if (queryId) return queryId;
      if (parts.length >= 2 && /^(?:embed|shorts|live|v|e)$/i.test(parts[0])) return validId(parts[1]);
    } catch { /* ignore invalid location */ }
    const player = playerEl();
    const box = safeCall(() => player?.getBoundingClientRect?.());
    if (!player || (box && (box.width <= 0 || box.height <= 0))) return "";
    return validId(player?.getAttribute?.("data-video-id"))
      || validId(safeCall(() => player?.getVideoData?.()?.video_id))
      || validId(safeCall(() => player?.getPlayerResponse?.()?.videoDetails?.videoId))
      || "";
  }

  function normalizeLang(code) {
    return String(code || "").toLowerCase().replaceAll("_", "-");
  }

  function parseTimedTextUrl(rawUrl) {
    if (!rawUrl) return null;
    let url;
    try {
      url = new URL(String(rawUrl), location.href);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || !/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname)
      || !/^\/(?:api\/)?timedtext\/?$/.test(url.pathname)) {
      return null;
    }
    const authParams = {};
    for (const key of AUTH_PARAMS) {
      const value = url.searchParams.get(key);
      if (value) authParams[key] = value;
    }
    const id = validId(url.searchParams.get("v")) || videoId();
    if (!id) return null;
    return {
      url: url.toString(),
      videoId: id,
      explicitVideoId: validId(url.searchParams.get("v")),
      lang: url.searchParams.get("lang") || "",
      kind: url.searchParams.get("kind") || "",
      tlang: url.searchParams.get("tlang") || "",
      fmt: url.searchParams.get("fmt") || "",
      pot: authParams.pot || "",
      authParams: Object.keys(authParams).length ? authParams : null,
    };
  }

  function bucketFor(id) {
    let bucket = capturedByVideo.get(id);
    if (!bucket) {
      bucket = { entries: new Map(), authParams: null };
      capturedByVideo.set(id, bucket);
      if (capturedByVideo.size > 8) {
        const oldest = capturedByVideo.keys().next().value;
        if (oldest && oldest !== id) capturedByVideo.delete(oldest);
      }
    }
    return bucket;
  }

  function notifyWaiters(id, hasBody, isOriginal, hasPot, completed = false) {
    const list = waiters.get(id);
    if (!list?.size) return;
    for (const waiter of [...list]) waiter({ hasBody, isOriginal, hasPot, completed });
  }

  function recordTimedText(rawUrl, body = "", completed = true) {
    const meta = parseTimedTextUrl(rawUrl);
    if (!meta) return;
    const bucket = bucketFor(meta.videoId);
    if (meta.authParams?.pot) bucket.authParams = meta.authParams;
    const text = typeof body === "string" && body.length <= 2500000 ? body : "";
    const trimmed = text.trim();
    if (trimmed) {
      const key = `${normalizeLang(meta.lang)}|${meta.kind || ""}|${normalizeLang(meta.tlang)}`;
      bucket.entries.set(key, {
        url: meta.url,
        videoId: meta.videoId,
        lang: meta.lang,
        kind: meta.kind,
        tlang: meta.tlang,
        fmt: meta.fmt,
        authParams: meta.authParams,
        body: text,
      });
      if (bucket.entries.size > 12) {
        const oldest = bucket.entries.keys().next().value;
        if (oldest && oldest !== key) bucket.entries.delete(oldest);
      }
    }
    if (trimmed || meta.authParams?.pot) {
      safeCall(() => window.postMessage({
        source: "tingyi",
        type: "caption-data",
        videoId: meta.videoId,
        url: meta.url,
        lang: meta.lang,
        kind: meta.kind,
        tlang: meta.tlang,
        fmt: meta.fmt,
        authParams: meta.authParams,
        body: trimmed ? text : "",
      }, postOrigin()));
      notifyWaiters(meta.videoId, Boolean(trimmed), !meta.tlang, Boolean(meta.authParams?.pot), Boolean(completed));
    }
  }

  function readXhrBody(xhr) {
    try {
      const type = xhr.responseType;
      if (!type || type === "text") return typeof xhr.responseText === "string" ? xhr.responseText : "";
      if (type === "json" && xhr.response && typeof xhr.response === "object") return JSON.stringify(xhr.response);
      if (type === "arraybuffer" && xhr.response instanceof ArrayBuffer) return new TextDecoder().decode(xhr.response);
    } catch { /* ignore unreadable response types */ }
    return "";
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function (...args) {
      const input = args[0];
      const href = typeof input === "string" ? input : (input?.url || (input instanceof URL ? input.href : ""));
      const meta = href ? parseTimedTextUrl(href) : null;
      if (meta?.authParams?.pot) recordTimedText(href, "", false);
      const pending = originalFetch.apply(this, args);
      if (meta && pending && typeof pending.then === "function") {
        pending.then((response) => {
          if (!response?.ok) return;
          response.clone().text().then((text) => recordTimedText(response.url || href, text, true)).catch(() => {});
        }).catch(() => {});
      }
      return pending;
    };
  }

  if (typeof XMLHttpRequest === "function" && XMLHttpRequest.prototype) {
    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__tingyiUrl = typeof url === "string" ? url : (url instanceof URL ? url.href : String(url || ""));
      return xhrOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const href = this.__tingyiUrl || "";
      const meta = href ? parseTimedTextUrl(href) : null;
      if (meta) {
        if (meta.authParams?.pot) recordTimedText(href, "", false);
        this.addEventListener("load", () => {
          if (this.status >= 200 && this.status < 300) {
            recordTimedText(this.responseURL || href, readXhrBody(this), true);
          }
        }, { once: true });
      }
      return xhrSend.apply(this, args);
    };
  }

  function scanPerformance(id) {
    const urls = [];
    const seen = new Set();
    const entries = safeCall(() => performance.getEntriesByType?.("resource")) || [];
    for (let index = entries.length - 1; index >= 0 && urls.length < 8; index -= 1) {
      const name = entries[index]?.name;
      if (!name || !name.includes("timedtext")) continue;
      const meta = parseTimedTextUrl(name);
      if (!meta || !meta.explicitVideoId || meta.explicitVideoId !== id) continue;
      if (meta.authParams?.pot) {
        const bucket = bucketFor(id);
        if (!bucket.authParams?.pot) bucket.authParams = meta.authParams;
      }
      if (!seen.has(meta.url)) {
        seen.add(meta.url);
        urls.push(meta.url);
      }
    }
    return urls;
  }

  function tracksFrom(response, id) {
    if (!response || (response.videoDetails?.videoId && response.videoDetails.videoId !== id)) return [];
    const renderer = response?.captions?.playerCaptionsTracklistRenderer;
    const tracks = renderer?.captionTracks || [];
    const audio = renderer?.audioTracks || [];
    const defaultIndex = (audio[renderer?.defaultAudioTrackIndex] || audio[0])?.defaultCaptionTrackIndex;
    return tracks.map((track, index) => ({
      baseUrl: track.baseUrl,
      languageCode: track.languageCode,
      isDefault: index === defaultIndex,
      isAutoTranslated: Boolean(track.isAutoTranslated),
      kind: track.kind || "",
      vssId: track.vssId || "",
      name: track.name?.simpleText
        || track.name?.runs?.map((run) => run.text).join("")
        || track.languageCode,
    }));
  }

  function snapshotFor(id) {
    const player = playerEl();
    const playerResponse = safeCall(() => player?.getPlayerResponse?.());
    const tracks = tracksFrom(playerResponse, id);
    const resolvedTracks = tracks.length ? tracks : tracksFrom(window.ytInitialPlayerResponse, id);
    const resourceUrls = scanPerformance(id);
    const bucket = capturedByVideo.get(id);
    const canTrigger = Boolean(player && !player.classList?.contains("ad-showing")
      && (typeof player.setOption === "function" || typeof player.loadModule === "function"
        || player.querySelector?.(".ytp-subtitles-button")));
    return {
      videoId: id,
      tracks: resolvedTracks,
      captured: bucket ? [...bucket.entries.values()] : [],
      authParams: bucket?.authParams || null,
      resourceUrls,
      canTrigger,
    };
  }

  function clearVideoDataset() {
    try {
      if (document?.documentElement?.dataset) delete document.documentElement.dataset.tingyiVideoId;
    } catch { /* ignore */ }
  }

  function publish() {
    const id = videoId();
    if (!id) {
      clearVideoDataset();
      return;
    }
    try {
      if (document?.documentElement?.dataset) document.documentElement.dataset.tingyiVideoId = id;
    } catch { /* ignore */ }
    window.postMessage({
      source: "tingyi",
      type: "tracks",
      ...snapshotFor(id),
    }, postOrigin());
  }

  function waitForCapture(id, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      let potTimer = 0;
      let sawPot = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(potTimer);
        const set = waiters.get(id);
        set?.delete(onEvent);
        if (set && !set.size) waiters.delete(id);
        resolve(value);
      };
      const onEvent = ({ hasBody, isOriginal, hasPot, completed }) => {
        if (hasBody && isOriginal) return done(true);
        if (hasPot) sawPot = true;
        if ((hasBody || (hasPot && completed)) && !potTimer) {
          potTimer = setTimeout(() => done(true), 250);
        }
      };
      if (!waiters.has(id)) waiters.set(id, new Set());
      waiters.get(id).add(onEvent);
      const timer = setTimeout(() => done(sawPot), timeoutMs);
    });
  }

  function matchTrackObject(tracklist, preferred) {
    if (!Array.isArray(tracklist) || !tracklist.length) {
      if (!preferred?.languageCode) return null;
      const fallback = { languageCode: preferred.languageCode };
      if (preferred.kind) fallback.kind = preferred.kind;
      if (preferred.vssId) fallback.vss_id = preferred.vssId;
      return fallback;
    }
    if (preferred?.vssId) {
      const byVss = tracklist.find((item) => item?.vss_id === preferred.vssId || item?.vssId === preferred.vssId);
      if (byVss) return byVss;
    }
    if (preferred?.languageCode) {
      const wantLang = normalizeLang(preferred.languageCode);
      const wantKind = preferred.kind || "";
      const exact = tracklist.find((item) => normalizeLang(item?.languageCode) === wantLang && (item?.kind || "") === wantKind);
      if (exact) return exact;
      const byLang = tracklist.find((item) => normalizeLang(item?.languageCode) === wantLang);
      if (byLang) return byLang;
    }
    return tracklist[0];
  }

  function sameTrackObject(a, b) {
    if (!a || !b) return false;
    if ((a.vss_id || a.vssId) && (b.vss_id || b.vssId)) {
      return (a.vss_id || a.vssId) === (b.vss_id || b.vssId);
    }
    return normalizeLang(a.languageCode) === normalizeLang(b.languageCode)
      && (a.kind || "") === (b.kind || "");
  }

  async function triggerCaptions(id, preferred) {
    if (!id || id !== videoId()) {
      window.postMessage({ source: "tingyi", type: "trigger-result", videoId: id || "", ok: false }, postOrigin());
      return;
    }
    if (triggerInFlight) {
      if (triggerInFlight.id === id) {
        const ok = await triggerInFlight.promise.catch(() => false);
        window.postMessage({ source: "tingyi", type: "trigger-result", ok: Boolean(ok), ...snapshotFor(id) }, postOrigin());
        return;
      }
      await triggerInFlight.promise.catch(() => false);
      if (id !== videoId()) {
        window.postMessage({ source: "tingyi", type: "trigger-result", videoId: id, ok: false }, postOrigin());
        return;
      }
    }
    const run = (async () => {
      const player = playerEl();
      if (!player || player.classList?.contains("ad-showing")) return false;
      const canSet = typeof player.setOption === "function";
      const ccBtn = player.querySelector?.(".ytp-subtitles-button");
      if (!canSet && typeof player.loadModule !== "function" && !ccBtn) return false;

      const prevTrack = safeCall(() => player.getOption?.("captions", "track"));
      const hadActive = Boolean(prevTrack && (prevTrack.languageCode || prevTrack.vss_id || prevTrack.vssId));
      const ccWasPressed = ccBtn?.getAttribute?.("aria-pressed") === "true";
      let clickedCc = false;
      let changedTrack = false;
      let got = false;
      try {
        safeCall(() => player.loadModule?.("captions"));
        let tracklist = safeCall(() => player.getOption?.("captions", "tracklist")) || [];
        for (let step = 0; !tracklist.length && step < 7; step += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          if (videoId() !== id) return false;
          tracklist = safeCall(() => player.getOption?.("captions", "tracklist")) || [];
        }
        const target = matchTrackObject(tracklist, preferred);
        if (canSet && target) {
          const waiting = waitForCapture(id, 1400);
          if (hadActive && sameTrackObject(prevTrack, target)) {
            safeCall(() => player.setOption("captions", "track", {}));
            await new Promise((resolve) => setTimeout(resolve, 60));
            if (videoId() !== id) return false;
          }
          changedTrack = true;
          safeCall(() => player.setOption("captions", "track", target));
          got = await waiting;
        }
        if (!got && !ccWasPressed && ccBtn && ccBtn.getAttribute?.("aria-pressed") !== "true" && videoId() === id) {
          const waiting = waitForCapture(id, 1200);
          clickedCc = true;
          safeCall(() => ccBtn.click());
          got = await waiting;
        }
        return got;
      } finally {
        if (videoId() === id) {
          if (clickedCc && ccBtn?.getAttribute?.("aria-pressed") === "true") {
            safeCall(() => ccBtn.click());
          }
          if (changedTrack) {
            if (!hadActive && !ccWasPressed) {
              safeCall(() => player.setOption?.("captions", "track", {}));
            } else if (hadActive) {
              safeCall(() => player.setOption?.("captions", "track", prevTrack));
            }
          }
        }
      }
    })();
    const inflight = { id, promise: run };
    triggerInFlight = inflight;
    let ok = false;
    try {
      ok = await run;
    } finally {
      if (triggerInFlight === inflight) triggerInFlight = null;
    }
    window.postMessage({
      source: "tingyi",
      type: "trigger-result",
      ok,
      ...snapshotFor(id),
    }, postOrigin());
  }

  window.addEventListener?.("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi-cs") return;
    if (event.data.type === "ping") publish();
    if (event.data.type === "trigger-captions") triggerCaptions(event.data.videoId, event.data.track);
  });
  document.addEventListener?.("yt-navigate-start", clearVideoDataset);
  document.addEventListener?.("yt-navigate-finish", () => setTimeout(publish, 300));
  setTimeout(publish, 600);
})();
