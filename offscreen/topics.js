import { env, pipeline } from "../lib/vendor/transformers.min.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("lib/vendor/");
  env.backends.onnx.wasm.numThreads = 1;
}

let embedder = null;

function load() {
  if (!embedder) embedder = pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { quantized: true });
  return embedder;
}

function cosine(left, right) {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }
  return dot / Math.sqrt(leftNorm * rightNorm);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "topics-offscreen") return undefined;
  load().then(async (model) => {
    const scores = [];
    for (const pair of message.pairs || []) {
      const left = (await model(String(pair[0] || ""), { pooling: "mean", normalize: true })).data;
      const right = (await model(String(pair[1] || ""), { pooling: "mean", normalize: true })).data;
      scores.push(cosine(left, right));
    }
    sendResponse({ ok: true, scores });
  }).catch((error) => sendResponse({ ok: false, error: error?.message || String(error), scores: [] }));
  return true;
});
