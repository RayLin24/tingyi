(function () {
  if (window.__tingyiHook) return;
  window.__tingyiHook = true;

  function videoId() {
    const url = new URL(location.href);
    const host = url.hostname.replace(/^www\./, "");
    const parts = url.pathname.split("/").filter(Boolean);
    const ok = (value) => (/^[\w-]{4,}$/.test(value || "") ? value : "");
    if (host === "youtu.be") return ok(parts[0]);
    const queryId = ok(url.searchParams.get("v"));
    if (queryId) return queryId;
    if (parts.length >= 2 && /^(?:embed|shorts|live|v|e)$/i.test(parts[0])) return ok(parts[1]);
    return "";
  }

  function publish() {
    const player = location.pathname.startsWith("/shorts/")
      ? document.querySelector("ytd-reel-video-renderer[is-active] #shorts-player") || document.querySelector("#shorts-player")
      : document.querySelector("#movie_player") || document.querySelector(".html5-video-player");
    const response = player?.getPlayerResponse?.() || window.ytInitialPlayerResponse;
    const id = videoId();
    const renderer = response?.captions?.playerCaptionsTracklistRenderer;
    const tracks = renderer?.captionTracks || [];
    const audio = renderer?.audioTracks || [];
    const defaultIndex = (audio[renderer?.defaultAudioTrackIndex] || audio[0])?.defaultCaptionTrackIndex;
    if (!id || (response?.videoDetails?.videoId && response.videoDetails.videoId !== id)) return;
    window.postMessage({
      source: "tingyi",
      type: "tracks",
      videoId: id,
      tracks: tracks.map((track, index) => ({
        baseUrl: track.baseUrl,
        languageCode: track.languageCode,
        isDefault: index === defaultIndex,
        isAutoTranslated: Boolean(track.isAutoTranslated),
        kind: track.kind || "",
        name: track.name?.simpleText
          || track.name?.runs?.map((run) => run.text).join("")
          || track.languageCode,
      })),
    }, location.origin);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi-cs") return;
    if (event.data.type === "ping") publish();
  });
  document.addEventListener("yt-navigate-finish", () => setTimeout(publish, 300));
  setTimeout(publish, 600);
})();
