import { env, pipeline } from "../lib/vendor/transformers.min.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("lib/vendor/");
  env.backends.onnx.wasm.numThreads = 1;
}

let transcriber = null;
let loading = null;

function load() {
  if (!loading) {
    loading = pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
      quantized: false,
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
  load()
    .then((model) => model(samples))
    .then((result) => sendResponse({ ok: true, text: String(result?.text || "").trim() }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
