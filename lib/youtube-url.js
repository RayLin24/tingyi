(function (root) {
  const ID = /^[\w-]{4,}$/;
  const PATH_PREFIX = /^(?:embed|shorts|live|v|e)$/i;
  const RESERVED_IDS = new Set(["videoseries", "streams", "live_stream", "feed", "channel", "results", "watch", "shorts", "embed", "live"]);

  function hostnameOf(href) {
    try { return new URL(String(href || ""), "https://www.youtube.com").hostname.replace(/^www\./, "").toLowerCase(); }
    catch { return ""; }
  }

  function isYoutubeHost(hostname) {
    const host = String(hostname || "").replace(/^www\./, "").toLowerCase();
    return host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be"
      || host === "youtube-nocookie.com" || host.endsWith(".youtube.com")
      || host.endsWith(".youtube-nocookie.com");
  }

  function validId(value) {
    const id = String(value || "").trim();
    if (!ID.test(id) || RESERVED_IDS.has(id.toLowerCase())) return "";
    return id;
  }

  function videoIdFromHref(href) {
    let url;
    try { url = new URL(String(href || ""), "https://www.youtube.com"); }
    catch { return ""; }
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);
    if (host === "youtu.be") return validId(parts[0]);
    const queryId = validId(url.searchParams.get("v"));
    if (queryId) return queryId;
    if (parts.length >= 2 && PATH_PREFIX.test(parts[0])) return validId(parts[1]);
    return "";
  }

  function isEmbedPage(href, framed) {
    let url;
    try { url = new URL(String(href || ""), "https://www.youtube.com"); }
    catch { return Boolean(framed); }
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (framed) return true;
    if (host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com")) return true;
    return /^\/(?:embed|v|e)(?:\/|$)/i.test(path);
  }

  function looksLikeVideoPage(href) {
    let url;
    try { url = new URL(String(href || ""), "https://www.youtube.com"); }
    catch { return false; }
    if (!isYoutubeHost(url.hostname)) return false;
    if (videoIdFromHref(url.href)) return true;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return /^\/(?:watch|embed|shorts|live|v|e)(?:\/|$)/i.test(path) || url.hostname.replace(/^www\./, "") === "youtu.be";
  }

  function missingVideoMessage(href) {
    return looksLikeVideoPage(href)
      ? "无法识别这个页面的 YouTube 视频，请打开完整观看页后重试"
      : "";
  }

  function overlaps(a, b, pad = 0) {
    return a.left < b.right + pad && a.right > b.left - pad
      && a.top < b.bottom + pad && a.bottom > b.top - pad;
  }

  function embedFloatPosition(videoBox, options = {}) {
    const size = options.size || 36;
    const gap = options.gap || 8;
    const toolsGap = options.toolsGap || 42;
    const obstacles = Array.isArray(options.obstacles) ? options.obstacles.filter(Boolean) : [];
    const boxWidth = videoBox.right - videoBox.left;
    const minLeft = boxWidth >= size + toolsGap + gap * 2 ? videoBox.left + gap + toolsGap : videoBox.left + gap;
    let left = videoBox.right - size - 12;
    let top = videoBox.bottom - size - 72;
    const clamp = () => {
      left = Math.min(Math.max(minLeft, left), videoBox.right - size - gap);
      top = Math.min(Math.max(videoBox.top + gap, top), videoBox.bottom - size - gap);
    };
    clamp();
    const groupBox = () => ({ left: Math.max(videoBox.left + gap, left - toolsGap), top, right: left + size, bottom: top + size });
    for (let pass = 0; pass < 6; pass += 1) {
      let moved = false;
      for (const obstacle of obstacles) {
        if (!overlaps(groupBox(), obstacle, 4)) continue;
        const above = obstacle.top - size - gap;
        const beside = obstacle.left - size - gap;
        if (above >= videoBox.top + gap) {
          top = Math.min(top, above);
          moved = true;
        } else if (beside >= minLeft) {
          left = Math.min(left, beside);
          moved = true;
        } else {
          top = Math.max(videoBox.top + gap, obstacle.bottom + gap);
          moved = true;
        }
        clamp();
      }
      if (!moved) break;
    }
    return { left, top, toolsLeft: Math.max(videoBox.left + gap, left - toolsGap), size };
  }

  root.TingyiYoutubeUrl = {
    videoIdFromHref,
    isYoutubeHost,
    isEmbedPage,
    looksLikeVideoPage,
    missingVideoMessage,
    embedFloatPosition,
    hostnameOf,
  };
})(globalThis);
