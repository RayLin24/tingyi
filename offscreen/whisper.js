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
  en: "english",
  ja: "japanese",
  zh: "chinese",
  ko: "korean",
  es: "spanish",
  fr: "french",
  de: "german",
  pt: "portuguese",
  ru: "russian",
  it: "italian",
  hi: "hindi",
  ar: "arabic",
  th: "thai",
  vi: "vietnamese",
  id: "indonesian",
  tr: "turkish",
  nl: "dutch",
  pl: "polish",
  uk: "ukrainian",
};

function whisperLanguage(code) {
  const base = String(code || "").toLowerCase().split("-")[0];
  return WHISPER_LANGUAGE[base] || "";
}

function modelFor(language) {
  if (!language || language === "english") return "Xenova/whisper-base";
  return "Xenova/whisper-small";
}

let inferChain = Promise.resolve();

function withInferLock(task) {
  const run = inferChain.then(task, task);
  inferChain = run.catch(() => {});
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
      return loading || loaded;
    }, (error) => {
      if (loading === task) loading = null;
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
