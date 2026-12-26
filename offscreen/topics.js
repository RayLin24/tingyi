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

function withInferLock(task) {
  const prev = globalThis.__tingyiOrtLock || Promise.resolve();
  const run = prev.then(task, task);
  globalThis.__tingyiOrtLock = run.catch(() => {});
  return run;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "topics-offscreen") return undefined;
  const pairs = Array.isArray(message.pairs) ? message.pairs.slice(0, 500) : [];
  const budgetMs = Math.min(10000, Math.max(800, Number(message.budgetMs) || 3200));
  const deadline = Date.now() + budgetMs;
  withInferLock(async () => {
    const model = await load();
    const scores = [];
    const vectors = new Map();
    let embeds = 0;
    const embed = async (raw) => {
      const text = String(raw || "").slice(0, 512);
      if (!vectors.has(text)) {
        const vector = (await model(text, { pooling: "mean", normalize: true })).data;
        if (vectors.size >= 512) vectors.clear();
        vectors.set(text, vector);
        embeds += 1;
        if (embeds % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      }
      return vectors.get(text);
    };
    let partial = false;
    for (const pair of pairs) {
      if (Date.now() > deadline) {
        partial = true;
        break;
      }
      const left = await embed(pair?.[0]);
      const right = await embed(pair?.[1]);
      scores.push(cosine(left, right));
    }
    return { ok: true, scores, partial };
  })
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), scores: [] }));
  return true;
});

globalThis.__tingyiTopicsReady = true;
if (typeof globalThis.dispatchEvent === "function" && typeof Event === "function") {
  globalThis.dispatchEvent(new Event("tingyi-topics-ready"));
}
