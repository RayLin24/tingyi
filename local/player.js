const video = document.querySelector("video");
const videoInput = document.querySelector("[data-video]");
const subsInput = document.querySelector("[data-subs]");
const stage = document.querySelector(".ty-stage");
const localHint = document.querySelector("[data-local-hint]");
const fullscreenBtn = document.querySelector("[data-fullscreen]");
const MAX_SUBTITLE_BYTES = 10 * 1024 * 1024;
let cues = null;
let key = "";
let revision = 0;
let videoTitle = "";
let subToken = 0;
let mediaToken = 0;
let objectUrl = "";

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

function revokeObjectUrl() {
  if (!objectUrl) return;
  try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
  objectUrl = "";
}

function loadVideoFile(file, resetSubs = true, hintOverride = null) {
  if (!file) return;
  mediaToken += 1;
  if (objectUrl || video.src) {
    revokeObjectUrl();
    if (resetSubs) {
      // Keep captions selected before the first media file, but never read
      // the previous recording's words over a new file.
      subToken += 1;
      cues = null;
      if (subsInput) subsInput.value = "";
    }
  }
  videoTitle = stripExt(file.name);
  document.title = videoTitle ? `${videoTitle} · 听译` : "听译 · 本地视频";
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl;
  key = `local:${++revision}`;
  if (hintOverride) {
    showHint(hintOverride.text, hintOverride.kind);
  } else {
    showHint(`已加载媒体：${file.name}`, "info");
  }
}

async function parseSubtitleFile(file) {
  if (!file) return { ok: false, cues: null, text: "", kind: "error" };
  if (typeof file.size === "number" && file.size > MAX_SUBTITLE_BYTES) {
    return {
      ok: false,
      cues: null,
      text: `字幕文件过大（超过 10 MB）：${file.name}`,
      kind: "error",
    };
  }
  try {
    const rawText = typeof file.arrayBuffer === "function" && typeof TingyiSubs.decodeSubtitleBytes === "function"
      ? TingyiSubs.decodeSubtitleBytes(await file.arrayBuffer())
      : await file.text();
    const parsed = TingyiSubs.parseCaptionFile(rawText);
    if (!parsed.length) {
      return {
        ok: false,
        cues: null,
        text: `未能从 ${file.name} 解析出有效字幕，请检查是否为 SRT / VTT / ASS 格式。`,
        kind: "error",
      };
    }
    return {
      ok: true,
      cues: parsed,
      text: `已加载字幕：${file.name}（共 ${parsed.length} 条）`,
      kind: "info",
    };
  } catch (error) {
    return {
      ok: false,
      cues: null,
      text: globalThis.TingyiErrors?.friendly(error, "读取字幕文件失败，请重试。") || "读取字幕文件失败，请重试。",
      kind: "error",
    };
  }
}

async function loadSubtitleFile(file) {
  if (!file) return;
  const token = ++subToken;
  const result = await parseSubtitleFile(file);
  if (token !== subToken) return;
  if (result.ok) {
    cues = result.cues;
    if (video.src) key = `local:${++revision}`;
    showHint(result.text, result.kind);
  } else {
    const suffix = cues?.length ? "（已保留当前字幕）" : "";
    showHint(`${result.text}${suffix}`, result.kind);
  }
}

videoInput.addEventListener("change", () => {
  const file = videoInput.files?.[0];
  if (file) loadVideoFile(file, true);
  videoInput.blur();
});

subsInput.addEventListener("change", async () => {
  const file = subsInput.files?.[0];
  if (file) await loadSubtitleFile(file);
  subsInput.value = "";
  subsInput.blur();
});

video.addEventListener("error", () => {
  if (!video.src) return;
  showHint("无法播放该媒体文件，浏览器可能不支持此编码格式。", "error");
});

function toggleStageFullscreen() {
  if (!stage) return;
  if (document.fullscreenElement === stage) {
    document.exitFullscreen?.().catch(() => {});
  } else {
    stage.requestFullscreen?.().catch(() => {});
  }
}

function syncFullscreenButton() {
  if (!fullscreenBtn) return;
  const active = Boolean(stage && document.fullscreenElement === stage);
  fullscreenBtn.textContent = active ? "退出全屏" : "全屏";
  fullscreenBtn.setAttribute("aria-label", active ? "退出全屏" : "全屏播放");
  fullscreenBtn.setAttribute("aria-pressed", String(active));
}

if (fullscreenBtn && stage) {
  fullscreenBtn.addEventListener("click", toggleStageFullscreen);
  video.addEventListener("dblclick", (event) => {
    event.preventDefault();
    toggleStageFullscreen();
  });
  document.addEventListener("fullscreenchange", syncFullscreenButton);
  syncFullscreenButton();
}

let dragDepth = 0;
function setDropActive(active) {
  stage?.classList.toggle("ty-drop-active", active);
}
function resetDragState() {
  dragDepth = 0;
  setDropActive(false);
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

window.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) {
    resetDragState();
    return;
  }
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) setDropActive(false);
});

window.addEventListener("dragend", resetDragState);
window.addEventListener("blur", resetDragState);

window.addEventListener("drop", async (event) => {
  resetDragState();
  const files = [...(event.dataTransfer?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  const media = files.find(isMediaFile);
  const sub = files.find(isSubtitleFile);
  if (!media && !sub) {
    showHint("暂不支持拖入该文件类型，请拖入视频/音频或 SRT / VTT / ASS 字幕。", "error");
    return;
  }
  if (media && sub) {
    const startMediaToken = mediaToken;
    const token = ++subToken;
    const subResult = await parseSubtitleFile(sub);
    if (mediaToken !== startMediaToken || token !== subToken) return;
    cues = subResult.ok ? subResult.cues : null;
    if (videoInput) videoInput.value = "";
    if (subsInput) subsInput.value = "";
    const hint = subResult.ok
      ? { text: `已加载媒体：${media.name} · 字幕：${sub.name}（共 ${subResult.cues.length} 条）`, kind: "info" }
      : { text: `已加载媒体：${media.name}；${subResult.text}`, kind: "error" };
    loadVideoFile(media, false, hint);
    return;
  }
  if (media) {
    if (videoInput) videoInput.value = "";
    loadVideoFile(media, true);
  }
  if (sub) {
    if (subsInput) subsInput.value = "";
    await loadSubtitleFile(sub);
  }
});

const engine = TingyiEngine.start({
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

window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  engine?.stop?.();
  revokeObjectUrl();
});
