import { env, pipeline } from "../lib/vendor/transformers.min.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("lib/vendor/");
  env.backends.onnx.wasm.numThreads = 1;
}

let transcriber = null;
let loading = null;
let currentModel = "";

const WHISPER_LANGUAGE = {
  af: "afrikaans",
  am: "amharic",
  ar: "arabic",
  az: "azerbaijani",
  be: "belarusian",
  bg: "bulgarian",
  bn: "bengali",
  bs: "bosnian",
  ca: "catalan",
  cs: "czech",
  cy: "welsh",
  da: "danish",
  de: "german",
  el: "greek",
  en: "english",
  es: "spanish",
  et: "estonian",
  eu: "basque",
  fa: "persian",
  fi: "finnish",
  fil: "tagalog",
  fr: "french",
  gl: "galician",
  gu: "gujarati",
  he: "hebrew",
  hi: "hindi",
  hr: "croatian",
  hu: "hungarian",
  hy: "armenian",
  id: "indonesian",
  in: "indonesian",
  is: "icelandic",
  it: "italian",
  iw: "hebrew",
  ja: "japanese",
  jv: "javanese",
  ka: "georgian",
  kk: "kazakh",
  km: "khmer",
  kn: "kannada",
  ko: "korean",
  lo: "lao",
  lt: "lithuanian",
  lv: "latvian",
  mk: "macedonian",
  ml: "malayalam",
  mn: "mongolian",
  mr: "marathi",
  ms: "malay",
  mt: "maltese",
  my: "myanmar",
  nb: "norwegian",
  ne: "nepali",
  nl: "dutch",
  no: "norwegian",
  pa: "punjabi",
  pl: "polish",
  ps: "pashto",
  pt: "portuguese",
  ro: "romanian",
  ru: "russian",
  si: "sinhala",
  sk: "slovak",
  sl: "slovenian",
  so: "somali",
  sq: "albanian",
  sr: "serbian",
  su: "sundanese",
  sv: "swedish",
  sw: "swahili",
  ta: "tamil",
  te: "telugu",
  th: "thai",
  tl: "tagalog",
  tr: "turkish",
  uk: "ukrainian",
  ur: "urdu",
  uz: "uzbek",
  vi: "vietnamese",
  yue: "chinese",
  zh: "chinese",
};

function whisperLanguage(code) {
  const base = String(code || "").trim().toLowerCase().replaceAll("_", "-").split("-")[0];
  return WHISPER_LANGUAGE[base] || "";
}

function modelFor(language) {
  if (!language || language === "english") return "Xenova/whisper-base";
  return "Xenova/whisper-small";
}

function withInferLock(task) {
  const prev = globalThis.__tingyiOrtLock || Promise.resolve();
  const run = prev.then(task, task);
  globalThis.__tingyiOrtLock = run.catch(() => {});
  return run;
}

function disposeQuiet(instance) {
  try {
    const result = instance?.dispose?.();
    if (result && typeof result.catch === "function") result.catch(() => {});
  } catch { /* already disposed */ }
}

function decodePcm(base64) {
  if (typeof base64 !== "string" || !base64) throw new Error("无效的音频数据");
  const binary = atob(base64);
  if (!binary.length || binary.length % 4 !== 0) throw new Error("无效的音频数据");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Float32Array(bytes.buffer);
}

function load(language) {
  const model = modelFor(language);
  if (transcriber && currentModel === model) return Promise.resolve(transcriber);
  if (!loading || currentModel !== model) {
    const previous = transcriber;
    currentModel = model;
    transcriber = null;
    if (previous) disposeQuiet(previous);
    const task = pipeline("automatic-speech-recognition", model, {
      quantized: true,
    }).then((loaded) => {
      if (currentModel === model) {
        transcriber = loaded;
        return loaded;
      }
      disposeQuiet(loaded);
      return loading && loading !== task ? loading : load(language);
    }, (error) => {
      if (loading === task) {
        loading = null;
        currentModel = "";
      }
      throw error;
    });
    loading = task;
  }
  return loading;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "asr-offscreen") return undefined;
  Promise.resolve()
    .then(async () => {
      const samples = decodePcm(message.audio);
      const language = whisperLanguage(message.language);
      const options = { task: "transcribe", return_timestamps: false };
      if (language) options.language = language;
      // whisper-small with one beam hears 正午; five beams on that model collapsed.
      // English stays on whisper-base, which already matches the spoken line.
      // Word-level timestamps stay off. On Xenova/whisper-base quantized, a 2.33s
      // clip with return_timestamps "word" ran for about 79 minutes and returned
      // one wrong token past the end of the audio. Segment timestamps repeated
      // one word for about two minutes. Chunks are still copied when a result
      // actually includes them.
      return withInferLock(async () => {
        const model = await load(language);
        return model(samples, options);
      });
    })
    .then((result) => {
      const words = (Array.isArray(result?.chunks) ? result.chunks : []).map((chunk) => {
        const span = Array.isArray(chunk?.timestamp) ? chunk.timestamp : [];
        const text = String(chunk?.text || "").trim();
        const start = Number(span[0]);
        const end = Number(span[1]);
        if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
        return { text, start, end };
      }).filter(Boolean);
      sendResponse({ ok: true, text: String(result?.text || "").trim(), words });
    })
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});

globalThis.__tingyiWhisperReady = true;
if (typeof globalThis.dispatchEvent === "function" && typeof Event === "function") {
  globalThis.dispatchEvent(new Event("tingyi-whisper-ready"));
}
