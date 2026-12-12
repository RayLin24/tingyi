const video = document.querySelector("video");
const videoInput = document.querySelector("[data-video]");
const subsInput = document.querySelector("[data-subs]");
let cues = null;
let key = "";

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (!file) return;
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
  key = `${file.name}:${file.size}:${file.lastModified}`;
});

subsInput.addEventListener("change", async () => {
  const file = subsInput.files?.[0];
  if (!file) return;
  cues = TingyiSubs.parseCaptionFile(await file.text());
  key = `${key}:subs:${file.name}:${file.size}`;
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
