const video = document.querySelector("video");
const videoInput = document.querySelector("[data-video]");
const subsInput = document.querySelector("[data-subs]");
let cues = null;
let key = "";
let revision = 0;

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (!file) return;
  if (video.src) {
    URL.revokeObjectURL(video.src);
    // Keep captions selected before the first media file, but never read
    // the previous recording’s words over a new file.
    cues = null;
    subsInput.value = "";
  }
  video.src = URL.createObjectURL(file);
  key = `local:${++revision}`;
});

subsInput.addEventListener("change", async () => {
  const file = subsInput.files?.[0];
  if (!file) return;
  const parsed = TingyiSubs.parseCaptionFile(await file.text());
  if (subsInput.files?.[0] !== file) return;
  cues = parsed;
  key = `local:${++revision}`;
});

TingyiEngine.start({
  id: "local",
  video: () => video,
  videoKey: () => (video.src ? key || video.src : ""),
  controls: () => document.querySelector(".ty-local-bar"),
  mount: () => document.querySelector(".ty-stage"),
  isAd: () => false,
  loadCues(_video, settings) {
    if (!cues?.length) return null;
    const sourceLang = settings.sourceLang && settings.sourceLang !== "auto" ? settings.sourceLang : "";
    return {
      cues,
      sourceLang,
      skipTranslation: Boolean(sourceLang) && TingyiLang.sameLanguage(sourceLang, settings.targetLang),
    };
  },
});
