const video = document.querySelector("video");
const videoInput = document.querySelector("[data-video]");
const subsInput = document.querySelector("[data-subs]");
const stage = document.querySelector(".ty-stage");
const localHint = document.querySelector("[data-local-hint]");
let cues = null;
let key = "";
let revision = 0;
let videoTitle = "";
let subToken = 0;

function showHint(text = "", kind = "info") {
  if (!localHint) return;
  localHint.textContent = text;
  localHint.dataset.kind = kind;
  localHint.hidden = !text;
}

function stripExt(name) {
  return String(name || "").replace(/\.[^.]+$/, "").trim();
}

function isSubtitleFile(file) {
  return /\.(?:srt|vtt|ass|ssa)$/i.test(String(file?.name || ""));
}

function isMediaFile(file) {
  if (/^(?:video|audio)\//i.test(String(file?.type || ""))) return true;
  return /\.(?:mp4|webm|mkv|mov|m4v|ogv|mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(String(file?.name || ""));
}

function loadVideoFile(file, resetSubs = true) {
  if (!file) return;
  if (video.src) {
    URL.revokeObjectURL(video.src);
    if (resetSubs) {
      // Keep captions selected before the first media file, but never read
      // the previous recording's words over a new file.
      subToken += 1;
      cues = null;
      subsInput.value = "";
    }
  }
  videoTitle = stripExt(file.name);
  document.title = videoTitle ? `${videoTitle} · 听译` : "听译 · 本地视频";
  video.src = URL.createObjectURL(file);
  key = `local:${++revision}`;
  showHint(`已加载媒体：${file.name}`, "info");
}

async function loadSubtitleFile(file) {
  if (!file) return;
  const token = ++subToken;
  try {
    const parsed = TingyiSubs.parseCaptionFile(await file.text());
    if (token !== subToken) return;
    if (!parsed.length) {
      cues = null;
      if (video.src) key = `local:${++revision}`;
      showHint(`未能从 ${file.name} 解析出有效字幕，请检查是否为 SRT / VTT / ASS 格式。`, "error");
      return;
    }
    cues = parsed;
    key = `local:${++revision}`;
    showHint(`已加载字幕：${file.name}（共 ${parsed.length} 条）`, "info");
  } catch (error) {
    if (token !== subToken) return;
    cues = null;
    if (video.src) key = `local:${++revision}`;
    showHint(globalThis.TingyiErrors?.friendly(error, "读取字幕文件失败，请重试。") || "读取字幕文件失败，请重试。", "error");
  }
}

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (file) loadVideoFile(file, true);
});

subsInput.addEventListener("change", () => {
  const file = subsInput.files?.[0];
  if (file) loadSubtitleFile(file);
});

let dragDepth = 0;
function setDropActive(active) {
  stage?.classList.toggle("ty-drop-active", active);
}

window.addEventListener("dragenter", (event) => {
  if (!event.dataTransfer?.types?.includes("Files")) return;
  event.preventDefault();
  dragDepth += 1;
  setDropActive(true);
});

window.addEventListener("dragover", (event) => {
  if (!event.dataTransfer?.types?.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) setDropActive(false);
});

window.addEventListener("drop", async (event) => {
  const files = [...(event.dataTransfer?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  dragDepth = 0;
  setDropActive(false);
  const media = files.find(isMediaFile);
  const sub = files.find(isSubtitleFile);
  if (!media && !sub) {
    showHint("暂不支持拖入该文件类型，请拖入视频/音频或 SRT / VTT / ASS 字幕。", "error");
    return;
  }
  if (media && sub) {
    await loadSubtitleFile(sub);
    loadVideoFile(media, false);
    return;
  }
  if (media) loadVideoFile(media, true);
  if (sub) await loadSubtitleFile(sub);
});

TingyiEngine.start({
  id: "local",
  video: () => video,
  title: () => videoTitle || "本地视频",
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
