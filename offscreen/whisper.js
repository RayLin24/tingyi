import { env, pipeline } from "../lib/vendor/transformers.min.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("lib/vendor/");
  env.backends.onnx.wasm.numThreads = 1;
}

let transcriber = null;
let loading = null;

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

function load() {
  if (!loading) {
    loading = pipeline("automatic-speech-recognition", "Xenova/whisper-base", {
      quantized: true,
    }).then((model) => {
      transcriber = model;
      return model;
    });
  }
  return loading;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "asr-offscreen") return undefined;
  const binary = atob(message.audio || "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const samples = new Float32Array(bytes.buffer);
  const language = whisperLanguage(message.language);
  const options = { task: "transcribe", return_timestamps: false };
  if (language) options.language = language;
  // Beam search helps the multilingual model on non-English speech.
  // English already matches the spoken line with one beam, and stays faster.
  if (language && language !== "english") options.num_beams = 5;
  load()
    .then((model) => model(samples, options))
    .then((result) => sendResponse({ ok: true, text: String(result?.text || "").trim() }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
