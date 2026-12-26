(function () {
  if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname) || location.hostname === "youtu.be") return;
  if (globalThis.__tingyiMultiLoaded) return;
  globalThis.__tingyiMultiLoaded = true;

  function hostname() {
    return location.hostname.replace(/^www\./, "").toLowerCase();
  }

  function hostIs(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
  }

  function timedSignal(ms, externalSignal) {
    const timeout = AbortSignal.timeout(ms);
    if (!externalSignal) return timeout;
    if (typeof AbortSignal.any === "function") return AbortSignal.any([timeout, externalSignal]);
    return externalSignal.aborted ? externalSignal : timeout;
  }

  function biliBvid() {
    const fromPath = location.pathname.match(/BV[0-9A-Za-z]+/)?.[0];
    if (fromPath) return fromPath;
    try {
      const fromQuery = new URL(location.href).searchParams.get("bvid") || "";
      if (/^BV[0-9A-Za-z]+$/.test(fromQuery)) return fromQuery;
    } catch { /* ignore invalid location */ }
    return "";
  }

  function profile() {
    const host = hostname();
    if (hostIs(host, "udemy.com")) {
      return {
        id: "udemy",
        controls: ["[data-purpose='video-controls'] .control-bar-right", ".vjs-control-bar", "[class*='control-bar']"],
        next: ["[data-purpose='go-to-next-button']", "[data-purpose='go-to-next']", "button[data-purpose*='next-button']"],
        key() {
          return location.pathname.match(/lecture\/(\d+)/)?.[1] || location.pathname;
        },
      };
    }
    if (hostIs(host, "coursera.org")) {
      return {
        id: "coursera",
        controls: [".rc-VideoControlsContainer .vjs-control-bar", ".vjs-control-bar", "[data-testid='video-controls']"],
        next: ["button[data-testid='next-item']", "button[aria-label='Go to next item']", "button[aria-label*='Next item']", ".rc-NextItem button"],
        key() { return location.pathname + location.search; },
      };
    }
    if (hostIs(host, "bilibili.com")) {
      return {
        id: "bilibili",
        controls: [".bpx-player-control-bottom-right", ".bilibili-player-video-control-bottom-right"],
        next: [],
        key() {
          const bvid = biliBvid();
          let page = "1";
          try { page = new URL(location.href).searchParams.get("p") || "1"; } catch { /* default 1 */ }
          if (bvid) return `${bvid}:${page}`;
          return mainVideo() ? `${location.pathname}${location.search}` : "";
        },
      };
    }
    if (host === "x.com" || host === "twitter.com") {
      return {
        id: "x",
        controls: [],
        next: [],
        key() {
          const video = mainVideo();
          return video?.currentSrc || video?.src || location.pathname;
        },
      };
    }
    if (hostIs(host, "gumroad.com")) {
      return {
        id: "gumroad",
        controls: [".vjs-control-bar", "[class*='controls']"],
        next: [],
        key() {
          const video = mainVideo();
          return video?.currentSrc || video?.src || location.pathname;
        },
      };
    }
    return {
      id: "generic",
      controls: [".vjs-control-bar", "[class*='control-bar']", "[class*='controls-right']"],
      next: [],
      key() {
        const video = mainVideo();
        return `${location.href}::${video?.currentSrc || video?.src || ""}`;
      },
    };
  }

  const site = profile();
  const captured = [];
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "caption-file") return;
    const url = String(event.data.url || "");
    const text = String(event.data.text || "");
    const pageKey = site.key();
    const href = String(event.data.href || location.href);
    const existing = captured.findIndex((item) => item.url === url && item.href === href);
    if (existing !== -1) captured.splice(existing, 1);
    captured.push({ url, text, pageKey, href });
    if (captured.length > 10) captured.shift();
  });

  function pingHook() {
    try {
      window.postMessage({ source: "tingyi-cs", type: "caption-ping" }, "*");
    } catch { /* ignore */ }
  }

  function injectHook() {
    if (!document.documentElement.dataset.tingyiCaptionHook) {
      document.documentElement.dataset.tingyiCaptionHook = "1";
      const script = document.createElement("script");
      script.src = chrome.runtime.getURL("page/caption-hook.js");
      script.onload = () => {
        script.remove();
        pingHook();
      };
      script.onerror = () => {
        delete document.documentElement.dataset.tingyiCaptionHook;
        script.remove();
      };
      (document.head || document.documentElement).append(script);
    }
    pingHook();
  }

  function mainVideo() {
    const viewW = globalThis.innerWidth || 1280;
    const viewH = globalThis.innerHeight || 720;
    const nodes = [...document.querySelectorAll("video")].map((node) => {
      const box = node.getBoundingClientRect();
      if (box.width < 200 || box.height < 120) return null;
      const inView = box.bottom > 0 && box.top < viewH && box.right > 0 && box.left < viewW;
      const playing = !node.paused && !node.ended && node.readyState >= 2;
      const area = box.width * box.height;
      return { node, inView, playing, area };
    }).filter(Boolean);
    nodes.sort((a, b) => (Number(b.inView && b.playing) - Number(a.inView && a.playing))
      || (Number(b.inView) - Number(a.inView))
      || (Number(b.playing) - Number(a.playing))
      || (b.area - a.area));
    return nodes[0]?.node || null;
  }

  function validControlBar(node) {
    if (!node) return false;
    const box = node.getBoundingClientRect();
    return box.height >= 16 && box.height <= 96 && box.width >= 80;
  }

  function controlHost(selectors) {
    if (!Array.isArray(selectors) || !selectors.length) return null;
    const scopes = [];
    let parent = mainVideo()?.parentElement || null;
    for (let depth = 0; depth < 6 && parent && parent !== document.body && parent !== document.documentElement; depth += 1) {
      scopes.push(parent);
      parent = parent.parentElement;
    }
    scopes.push(document);
    for (const scope of scopes) {
      for (const selector of selectors) {
        const node = scope.querySelector(selector);
        if (validControlBar(node)) return node;
      }
    }
    return null;
  }

  async function tracksFromVideo(video, settings, signal = null) {
    if (!video || signal?.aborted) return null;
    const list = [...(video.textTracks || [])].filter((track) =>
      !track.kind || ["captions", "subtitles"].includes(String(track.kind).toLowerCase()));
    const disabled = list.filter((track) => track.mode === "disabled");
    try {
      disabled.forEach((track) => { track.mode = "hidden"; });
      const fromFile = await cuesFromTrackElements(video, settings, signal);
      if (signal?.aborted) return null;
      if (fromFile?.cues?.length) return fromFile;
      const cuesReady = list.some((track) => track.cues?.length);
      if (!cuesReady && list.length) {
        await new Promise((resolve) => {
          const cleanups = [];
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            clearInterval(poller);
            signal?.removeEventListener?.("abort", done);
            cleanups.forEach((fn) => fn());
            resolve();
          };
          const timer = setTimeout(done, 2500);
          const poller = setInterval(() => {
            if (list.some((track) => track.cues?.length)) done();
          }, 100);
          signal?.addEventListener?.("abort", done, { once: true });
          list.forEach((track) => {
            if (!track.addEventListener) return;
            const onCue = () => {
              if (track.cues?.length) done();
            };
            track.addEventListener("cuechange", onCue);
            cleanups.push(() => track.removeEventListener?.("cuechange", onCue));
          });
          [...video.querySelectorAll("track")].forEach((el) => {
            const onLoad = () => {
              if (list.some((track) => track.cues?.length)) done();
            };
            el.addEventListener("load", onLoad);
            cleanups.push(() => el.removeEventListener("load", onLoad));
          });
        });
      } else if (list.length) {
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            signal?.removeEventListener?.("abort", onAbort);
            resolve();
          }, 400);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          signal?.addEventListener?.("abort", onAbort, { once: true });
        });
      }
      if (signal?.aborted) return null;
      const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
      if (found?.cues?.length) return found;
      return null;
    } finally {
      disabled.forEach((track) => { if (track.mode === "hidden") track.mode = "disabled"; });
    }
  }

  async function cuesFromTrackElements(video, settings, signal = null) {
    if (!video || signal?.aborted) return null;
    const seen = new Set();
    const elements = [];
    for (const element of [...video.querySelectorAll("track"), ...(video.parentElement ? [...video.parentElement.querySelectorAll("track")] : [])]) {
      if (!element?.src || seen.has(element.src)) continue;
      if (element.kind && !["captions", "subtitles"].includes(String(element.kind).toLowerCase())) continue;
      seen.add(element.src);
      elements.push(element);
    }
    elements.sort((a, b) => {
      const rank = (el) => (TingyiLang.sameLanguage(el.srclang || "", settings.targetLang) ? 2 : 0)
        + (settings.sourceLang !== "auto" && TingyiLang.sameLanguage(el.srclang || "", settings.sourceLang) ? 1 : 0);
      return rank(b) - rank(a);
    });
    for (const element of elements) {
      if (signal?.aborted) return null;
      try {
        const response = await fetch(element.src, { signal: timedSignal(4500, signal) });
        if (!response.ok) continue;
        const cues = TingyiSubs.parseCaptionFile(await response.text());
        if (!cues.length) continue;
        const languageCode = element.srclang || "";
        const skip = TingyiLang.sameLanguage(languageCode, settings.targetLang);
        return { cues, sourceLang: languageCode, skipTranslation: skip, label: element.label || languageCode };
      } catch {
        /* Cross-origin track files are handled by the page hook when it can see them. */
      }
    }
    return null;
  }

  function inferCaptionLang(url, text) {
    const normalizeCandidate = (raw) => {
      const code = String(raw || "").trim().replaceAll("_", "-");
      if (!code || code.length > 16 || !/^[a-z]{2,3}(?:-[a-z0-9]{2,4})*$/i.test(code)) return "";
      if (typeof TingyiLang?.isAuto === "function" && TingyiLang.isAuto(code)) return "";
      const matched = TingyiLang?.byCode?.(code);
      if (matched) return matched.code;
      const base = code.toLowerCase().split("-")[0];
      const baseMatch = TingyiLang?.byCode?.(base);
      return baseMatch ? code : "";
    };
    const header = String(text || "").slice(0, 320).match(/(?:^|\n)Language\s*:\s*([A-Za-z0-9_-]{2,16})/i);
    if (header) {
      const fromHeader = normalizeCandidate(header[1]);
      if (fromHeader) return fromHeader;
    }
    try {
      const parsed = new URL(String(url || ""), location.href);
      for (const param of ["tlang", "lang", "srclang", "language", "locale", "hl"]) {
        const value = normalizeCandidate(parsed.searchParams.get(param));
        if (value) return value;
      }
      const segments = parsed.pathname.split("/").filter(Boolean);
      const last = segments.at(-1) || "";
      const stem = last.replace(/\.(?:vtt|srt|ass|ssa|json|xml)$/i, "");
      for (const token of stem.split(/[._]/).reverse()) {
        const value = normalizeCandidate(token);
        if (value) return value;
      }
      const parent = segments.length >= 2 ? normalizeCandidate(segments.at(-2)) : "";
      if (parent) return parent;
    } catch { /* ignore unparseable url */ }
    return "";
  }

  function fromCaptured(settings) {
    const currentKey = site.key();
    const currentHref = location.href;
    const candidates = [];
    for (let index = 0; index < captured.length; index += 1) {
      const item = captured[index];
      const earlyKeyMatch = item.href === currentHref
        && (item.pageKey === `${currentHref}::` || item.pageKey === "" || item.pageKey === location.pathname);
      if (!item.pageKey && item.href && item.href !== currentHref) continue;
      if (currentKey && item.pageKey && item.pageKey !== currentKey && !earlyKeyMatch) continue;
      if (!currentKey && item.href && item.href !== currentHref) continue;
      const cues = TingyiSubs.parseCaptionFile(item.text);
      if (!cues.length) continue;
      const sourceLang = inferCaptionLang(item.url, item.text);
      const targetMatch = Boolean(sourceLang && settings?.targetLang && TingyiLang.sameLanguage(sourceLang, settings.targetLang));
      const sourceMatch = Boolean(sourceLang && settings?.sourceLang && settings.sourceLang !== "auto"
        && TingyiLang.sameLanguage(sourceLang, settings.sourceLang));
      const score = (targetMatch ? 4 : 0) + (sourceMatch ? 2 : 0) + (sourceLang ? 1 : 0);
      candidates.push({ cues, sourceLang, skipTranslation: targetMatch, score, index });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => (b.score - a.score) || (b.index - a.index));
    const best = candidates[0];
    return {
      cues: best.cues,
      sourceLang: best.sourceLang,
      skipTranslation: best.skipTranslation,
      note: best.skipTranslation ? "视频自带字幕" : "",
    };
  }

  async function fetchBiliSubtitle(item, signal = null) {
    if (signal?.aborted) return null;
    const raw = String(item?.subtitle_url || "").trim();
    if (!raw) return null;
    let parsed;
    try {
      const candidate = raw.startsWith("//")
        ? `https:${raw}`
        : (/^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`);
      parsed = new URL(candidate);
    } catch {
      return null;
    }
    if (!/(^|\.)(hdslb\.com|bilibili\.com|bilivideo\.com)$/i.test(parsed.hostname)) return null;
    parsed.protocol = "https:";
    try {
      const response = await fetch(parsed.toString(), { credentials: "omit", signal: timedSignal(4500, signal) });
      if (!response.ok) return null;
      const body = await response.json();
      const cues = TingyiSubs.parseCueJson(body);
      return cues?.length ? cues : null;
    } catch {
      return null;
    }
  }

  async function loadBilibili(settings, signal = null) {
    if (signal?.aborted) return null;
    const bvid = biliBvid();
    if (!bvid) return null;
    const viewResponse = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
      credentials: "include",
      signal: timedSignal(4000, signal),
    });
    if (!viewResponse.ok) return null;
    let view;
    try { view = await viewResponse.json(); } catch { return null; }
    if (view?.code === -101) {
      throw new Error("B 站需要登录才能读这个视频");
    }
    const cid = view?.data?.cid;
    const aid = view?.data?.aid;
    let page = 1;
    try { page = Number(new URL(location.href).searchParams.get("p") || 1); } catch { /* default 1 */ }
    const part = view?.data?.pages?.find((item) => item.page === page);
    const useCid = part?.cid || cid;
    if (!useCid || signal?.aborted) return null;
    const playerResponse = await fetch(`https://api.bilibili.com/x/player/v2?cid=${encodeURIComponent(useCid)}&bvid=${encodeURIComponent(bvid)}&aid=${encodeURIComponent(aid || "")}`, {
      credentials: "include",
      signal: timedSignal(4000, signal),
    });
    if (!playerResponse.ok) return null;
    let player;
    try { player = await playerResponse.json(); } catch { return null; }
    const subs = player?.data?.subtitle?.subtitles || [];
    if (player?.code === -101 || (player?.data?.need_login_subtitle && !subs.length)) {
      throw new Error("B 站需要登录才能读这个视频的字幕");
    }
    if (!subs.length) return null;
    const ranked = [...subs].sort((a, b) => {
      const score = (item) => (TingyiLang.sameLanguage(biliLang(item.lan), settings.targetLang) ? 2 : 0)
        + (settings.sourceLang !== "auto" && TingyiLang.sameLanguage(biliLang(item.lan), settings.sourceLang) ? 1 : 0);
      return score(b) - score(a);
    });
    let chosen = null;
    let cues = null;
    for (const candidate of ranked) {
      if (signal?.aborted) return null;
      const loaded = await fetchBiliSubtitle(candidate, signal);
      if (loaded?.length) {
        chosen = candidate;
        cues = loaded;
        break;
      }
    }
    if (!chosen || !cues?.length) return null;
    const sourceLang = biliLang(chosen.lan);
    const skip = TingyiLang.sameLanguage(sourceLang, settings.targetLang);
    const originalSub = skip
      ? ranked.find((item) => item !== chosen && !TingyiLang.sameLanguage(biliLang(item.lan), settings.targetLang))
      : null;
    return {
      cues,
      sourceLang,
      skipTranslation: skip,
      originalTask: originalSub ? fetchBiliSubtitle(originalSub, signal).catch(() => null) : null,
      originalLang: originalSub ? biliLang(originalSub.lan) : "",
      note: skip ? "视频自带字幕" : "",
    };
  }

  function biliLang(code) {
    const lan = String(code || "");
    if (lan === "ai-zh" || lan === "zh-Hans") return "zh-CN";
    if (lan.startsWith("ai-")) return lan.slice(3);
    return lan;
  }

  function clickNext(selectors) {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (!node || node.disabled || node.getAttribute("aria-disabled") === "true") continue;
      node.dataset.tingyiAdvance = "ended";
      node.click();
      return;
    }
  }

  TingyiEngine.maybeStart({
    id: site.id,
    video: mainVideo,
    title: () => (document.title || "").replace(/(?:_哔哩哔哩_bilibili|\s*[-–—|]\s*(?:Udemy|Coursera|Gumroad|X))\s*$/i, "").trim().slice(0, 180),
    videoKey() {
      if (!mainVideo() && site.id !== "bilibili" && site.id !== "udemy" && site.id !== "coursera") return "";
      return site.key();
    },
    controls() {
      return controlHost(site.controls);
    },
    mount(video) {
      return video?.parentElement || document.body;
    },
    isAd() { return false; },
    async loadCues(video, settings, signal) {
      if (signal?.aborted) return null;
      if (site.id === "bilibili") {
        try {
          const bili = await loadBilibili(settings, signal);
          if (bili?.cues?.length) return bili;
        } catch (error) {
          if (signal?.aborted) return null;
          if (video) {
            const tracks = await tracksFromVideo(video, settings, signal);
            if (tracks?.cues?.length) return tracks;
          }
          throw error;
        }
      }
      if (!video || signal?.aborted) return null;
      const tracks = await tracksFromVideo(video, settings, signal);
      if (tracks?.cues?.length) return tracks;
      if (!captured.length) {
        pingHook();
        await new Promise((resolve) => setTimeout(resolve, 40));
        if (signal?.aborted) return null;
      }
      const hooked = fromCaptured(settings);
      if (hooked?.cues?.length) return hooked;
      return null;
    },
    onEnded() {
      if (site.next?.length) clickNext(site.next);
    },
    injectHooks: injectHook,
  });
})();
