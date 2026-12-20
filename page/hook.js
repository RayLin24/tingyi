(function () {
  if (window.__tingyiHook) return;
  window.__tingyiHook = true;

  function videoId() {
    const url = new URL(location.href);
    if (url.pathname.startsWith("/shorts/")) {
      return url.pathname.split("/").filter(Boolean)[1] || "";
    }
    return url.searchParams.get("v") || "";
  }

  function publish() {
    const player = location.pathname.startsWith("/shorts/")
      ? document.querySelector("ytd-reel-video-renderer[is-active] #shorts-player") || document.querySelector("#shorts-player")
      : document.querySelector("#movie_player");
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
