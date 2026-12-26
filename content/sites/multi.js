(function () {
  if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname) || location.hostname === "youtu.be") return;

  const captured = [];
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "caption-file") return;
    captured.push({
      url: String(event.data.url || ""),
      text: String(event.data.text || ""),
      pageKey: site.key(),
      href: location.href,
    });
    if (captured.length > 10) captured.shift();
  });

  function injectHook() {
    if (document.documentElement.dataset.tingyiCaptionHook) return;
    document.documentElement.dataset.tingyiCaptionHook = "1";
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page/caption-hook.js");
    script.onload = () => script.remove();
    (document.head || document.documentElement).append(script);
  }

  function hostname() {
    return location.hostname.replace(/^www\./, "").toLowerCase();
  }

  function hostIs(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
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
          const bvid = location.pathname.match(/BV[0-9A-Za-z]+/)?.[0] || "";
          const page = new URL(location.href).searchParams.get("p") || "1";
          if (bvid) return `${bvid}:${page}`;
          return mainVideo() ? `${location.pathname}${location.search}` : "";
        },
      };
    }
    if (host === "x.com" || host === "twitter.com") {
      return {
        id: "x",
        controls: ["[data-testid='videoComponent'] [data-testid='videoPlayer']", "[data-testid='videoPlayer']"],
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

  function controlHost(selectors) {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (!node) continue;
      const box = node.getBoundingClientRect();
      if (box.height >= 16 && box.height <= 96 && box.width >= 80) return node;
    }
    return null;
  }

  async function tracksFromVideo(video, settings) {
    const list = [...(video.textTracks || [])];
    const disabled = list.filter((track) => track.mode === "disabled" && (!track.kind || ["captions", "subtitles"].includes(track.kind)));
    try {
      disabled.forEach((track) => { track.mode = "hidden"; });
      const fromFile = await cuesFromTrackElements(video, settings);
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
            cleanups.forEach((fn) => fn());
            resolve();
          };
          const timer = setTimeout(done, 2500);
          list.forEach((track) => {
            if (!track.addEventListener) return;
            const onCue = () => {
              if (track.cues?.length) done();
            };
            track.addEventListener("cuechange", onCue);
            cleanups.push(() => track.removeEventListener?.("cuechange", onCue));
          });
        });
      } else {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
      if (found?.cues?.length) return found;
      return null;
    } finally {
      disabled.forEach((track) => { if (track.mode === "hidden") track.mode = "disabled"; });
    }
  }

  async function cuesFromTrackElements(video, settings) {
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
      try {
        const response = await fetch(element.src, { signal: AbortSignal.timeout(4500) });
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

  function fromCaptured(settings) {
    const currentKey = site.key();
    const currentHref = location.href;
    for (let index = captured.length - 1; index >= 0; index -= 1) {
      const item = captured[index];
      const earlyKeyMatch = item.href === currentHref && item.pageKey === `${currentHref}::`;
      if (currentKey && item.pageKey && item.pageKey !== currentKey && !earlyKeyMatch) continue;
      if (!currentKey && item.href && item.href !== currentHref) continue;
      const cues = TingyiSubs.parseCaptionFile(item.text);
      if (cues.length) {
        return { cues, sourceLang: "", skipTranslation: false, note: "" };
      }
    }
    return null;
  }

  async function fetchBiliSubtitle(item) {
    const url = String(item?.subtitle_url || "");
    if (!url) return null;
    const full = url.startsWith("http") ? url : `https:${url}`;
    const response = await fetch(full, { credentials: "include", signal: AbortSignal.timeout(4500) });
    if (!response.ok) return null;
    const body = await response.json();
    const cues = TingyiSubs.parseCueJson(body);
    return cues?.length ? cues : null;
  }

  async function loadBilibili(settings) {
    const bvid = location.pathname.match(/BV[0-9A-Za-z]+/)?.[0];
    if (!bvid) return null;
    const viewResponse = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
      credentials: "include",
      signal: AbortSignal.timeout(4000),
    });
    if (!viewResponse.ok) return null;
    const view = await viewResponse.json();
    if (view?.code === -101 || view?.code === -404) {
      throw new Error("B 站需要登录才能读这个视频");
    }
    const cid = view?.data?.cid;
    const aid = view?.data?.aid;
    const page = Number(new URL(location.href).searchParams.get("p") || 1);
    const part = view?.data?.pages?.find((item) => item.page === page);
    const useCid = part?.cid || cid;
    if (!useCid) return null;
    const playerResponse = await fetch(`https://api.bilibili.com/x/player/v2?cid=${useCid}&bvid=${bvid}&aid=${aid}`, {
      credentials: "include",
      signal: AbortSignal.timeout(4000),
    });
    if (!playerResponse.ok) return null;
    const player = await playerResponse.json();
    const subs = player?.data?.subtitle?.subtitles || [];
    if (!subs.length) return null;
    const ranked = [...subs].sort((a, b) => {
      const score = (item) => (TingyiLang.sameLanguage(biliLang(item.lan), settings.targetLang) ? 2 : 0)
        + (settings.sourceLang !== "auto" && TingyiLang.sameLanguage(biliLang(item.lan), settings.sourceLang) ? 1 : 0);
      return score(b) - score(a);
    });
    const chosen = ranked[0];
    const cues = await fetchBiliSubtitle(chosen);
    if (!cues?.length) return null;
    const sourceLang = biliLang(chosen.lan);
    const skip = TingyiLang.sameLanguage(sourceLang, settings.targetLang);
    const originalSub = skip
      ? ranked.find((item) => item !== chosen && !TingyiLang.sameLanguage(biliLang(item.lan), settings.targetLang))
      : null;
    return {
      cues,
      sourceLang,
      skipTranslation: skip,
      originalTask: originalSub ? fetchBiliSubtitle(originalSub).catch(() => null) : null,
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

  const site = profile();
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
    async loadCues(video, settings) {
      if (site.id === "bilibili") {
        try {
          const bili = await loadBilibili(settings);
          if (bili?.cues?.length) return bili;
        } catch (error) {
          if (video) {
            const tracks = await tracksFromVideo(video, settings);
            if (tracks?.cues?.length) return tracks;
          }
          throw error;
        }
      }
      if (!video) return null;
      const tracks = await tracksFromVideo(video, settings);
      if (tracks?.cues?.length) return tracks;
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
