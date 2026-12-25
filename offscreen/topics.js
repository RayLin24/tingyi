import { env, pipeline } from "../lib/vendor/transformers.min.js";

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("lib/vendor/");
  env.backends.onnx.wasm.numThreads = 1;
}

let embedder = null;

function load() {
  if (!embedder) {
    const task = pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { quantized: true })
      .catch((error) => {
        if (embedder === task) embedder = null;
        throw error;
      });
    embedder = task;
  }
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
  const denom = Math.sqrt(leftNorm * rightNorm);
  return denom ? dot / denom : 0;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "topics-offscreen") return undefined;
  load().then(async (model) => {
    const scores = [];
    const vectors = new Map();
    const embed = async (raw) => {
      const text = String(raw || "");
      if (!vectors.has(text)) {
        const vector = (await model(text, { pooling: "mean", normalize: true })).data;
        if (vectors.size >= 512) vectors.clear();
        vectors.set(text, vector);
      }
      return vectors.get(text);
    };
    for (const pair of message.pairs || []) {
      const left = await embed(pair?.[0]);
      const right = await embed(pair?.[1]);
      scores.push(cosine(left, right));
    }
    sendResponse({ ok: true, scores });
  }).catch((error) => sendResponse({ ok: false, error: error?.message || String(error), scores: [] }));
  return true;
});
