(function () {
  if (/(^|\.)youtube\.com$/.test(location.hostname) || location.hostname === "m.youtube.com") return;

  const captured = [];
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "caption-file") return;
    captured.push({ url: event.data.url, text: event.data.text });
    if (captured.length > 8) captured.shift();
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
    return location.hostname.replace(/^www\./, "");
  }

  function profile() {
    const host = hostname();
    if (host.endsWith("udemy.com")) {
      return {
        id: "udemy",
        controls: ["[data-purpose='video-controls'] .control-bar-right", ".vjs-control-bar", "[class*='control-bar']"],
        next: ["[data-purpose='go-to-next-button']", "[data-purpose='go-to-next']", "button[data-purpose*='next-button']"],
        key() {
          return location.pathname.match(/lecture\/(\d+)/)?.[1] || location.pathname;
        },
      };
    }
    if (host.endsWith("coursera.org")) {
      return {
        id: "coursera",
        controls: [".rc-VideoControlsContainer .vjs-control-bar", ".vjs-control-bar", "[data-testid='video-controls']"],
        next: ["button[data-testid='next-item']", "button[aria-label='Go to next item']", "button[aria-label*='Next item']", ".rc-NextItem button"],
        key() { return location.pathname + location.search; },
      };
    }
    if (host.endsWith("bilibili.com")) {
      return {
        id: "bilibili",
        controls: [".bpx-player-control-bottom-right", ".bilibili-player-video-control-bottom-right"],
        next: [],
        key() {
          const bvid = location.pathname.match(/BV[0-9A-Za-z]+/)?.[0] || "";
          const page = new URL(location.href).searchParams.get("p") || "1";
          return bvid ? `${bvid}:${page}` : "";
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
    if (host.endsWith("gumroad.com")) {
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
    const nodes = [...document.querySelectorAll("video")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width >= 200 && box.height >= 120 && node.readyState >= 0;
    });
    nodes.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight));
    return nodes[0] || null;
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
    list.forEach((track) => {
      if (track.mode === "disabled") track.mode = "hidden";
    });
    const fromFile = await cuesFromTrackElements(video, settings);
    if (fromFile?.cues?.length) return fromFile;
    const cuesReady = list.some((track) => track.cues?.length);
    if (!cuesReady && list.length) {
      await new Promise((resolve) => {
        const done = () => resolve();
        const timer = setTimeout(done, 2500);
        list.forEach((track) => {
          track.addEventListener?.("cuechange", () => {
            if (track.cues?.length) {
              clearTimeout(timer);
              done();
            }
          });
        });
      });
    } else {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    const found = TingyiSubs.cuesFromTrackList(video.textTracks, settings.targetLang, settings.sourceLang);
    if (found?.cues?.length) return found;
    return null;
  }

  async function cuesFromTrackElements(video, settings) {
    const extra = video.parentElement ? [...video.parentElement.querySelectorAll("track")] : [];
    const elements = [...video.querySelectorAll("track"), ...extra];
    for (const element of elements) {
      if (!element.src) continue;
      try {
        const response = await fetch(element.src);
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
    for (let index = captured.length - 1; index >= 0; index -= 1) {
      const cues = TingyiSubs.parseCaptionFile(captured[index].text);
      if (cues.length) {
        return { cues, sourceLang: "", skipTranslation: false, note: "" };
      }
    }
    return null;
  }

  async function loadBilibili(settings) {
    const bvid = location.pathname.match(/BV[0-9A-Za-z]+/)?.[0];
    if (!bvid) return null;
    const viewResponse = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
      credentials: "include",
      signal: AbortSignal.timeout(4000),
    });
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
    const player = await playerResponse.json();
    const subs = player?.data?.subtitle?.subtitles || [];
    if (!subs.length) return null;
    const ranked = [...subs].sort((a, b) => {
      const score = (item) => (TingyiLang.sameLanguage(biliLang(item.lan), settings.targetLang) ? 2 : 0)
        + (settings.sourceLang !== "auto" && TingyiLang.sameLanguage(biliLang(item.lan), settings.sourceLang) ? 1 : 0);
      return score(b) - score(a);
    });
    const chosen = ranked[0];
    const url = String(chosen.subtitle_url || "");
    if (!url) return null;
    const full = url.startsWith("http") ? url : `https:${url}`;
    const body = await fetch(full, { credentials: "include" }).then((response) => response.json());
    const cues = TingyiSubs.parseCueJson(body);
    if (!cues?.length) return null;
    const sourceLang = biliLang(chosen.lan);
    const skip = TingyiLang.sameLanguage(sourceLang, settings.targetLang);
    return {
      cues,
      sourceLang,
      skipTranslation: skip,
      note: "",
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
  injectHook();
  TingyiEngine.maybeStart({
    id: site.id,
    video: mainVideo,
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
    injectHooks() {},
  });
})();
