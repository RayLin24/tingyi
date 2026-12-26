import { KokoroTTS, env } from "../lib/kokoro/kokoro.web.js";

env.wasmPaths = chrome.runtime.getURL("lib/kokoro/");

let tokenizerPromise = null;
let modelPromise = null;

function tokenizer() {
  if (!tokenizerPromise) {
    const task = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath: "/lib/kuromoji/dict" }).build((error, built) => {
        if (error) reject(error);
        else resolve(built);
      });
    }).catch((error) => {
      if (tokenizerPromise === task) tokenizerPromise = null;
      throw error;
    });
    tokenizerPromise = task;
  }
  return tokenizerPromise;
}

function model() {
  if (!modelPromise) {
    const task = KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      dtype: "q8",
      device: "wasm",
    }).catch((error) => {
      if (modelPromise === task) modelPromise = null;
      throw error;
    });
    modelPromise = task;
  }
  return modelPromise;
}

function bytesToBase64(bytes) {
  let binary = "";
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}

let inferChain = Promise.resolve();

function withInferLock(task) {
  const run = inferChain.then(task, task);
  inferChain = run.catch(() => {});
  return run;
}

const KOKORO_VOICE_RE = /^[a-z]{2}_[a-z0-9_]+$/i;

async function speak(text, voiceId) {
  const spoken = String(text || "").trim();
  if (!spoken) throw new Error("没有可朗读的文本");
  const voice = String(voiceId || "jf_alpha").replace(/^kokoro:/, "") || "jf_alpha";
  if (!KOKORO_VOICE_RE.test(voice)) throw new Error("不支持的本机日语音色");
  const tokens = (await tokenizer()).tokenize(spoken);
  const phonemes = globalThis.TingyiJaPhoneme.phonemizeReadings(tokens);
  if (!phonemes) throw new Error("这句话没有读出日语音素");
  const tts = await model();
  if (tts?.voices && typeof tts.voices === "object" && !Object.prototype.hasOwnProperty.call(tts.voices, voice)) {
    throw new Error("不支持的本机日语音色");
  }
  const { input_ids: ids } = tts.tokenizer(phonemes, { truncation: true });
  const tokenCount = Array.isArray(ids?.dims)
    ? (ids.dims.at(-1) ?? 0)
    : (Array.isArray(ids) ? ids.length + 2 : 0);
  if (tokenCount <= 2) throw new Error("这句话没有读出有效的日语音素");
  // ONNX Runtime Web rejects overlapping runs on the same WASM session.
  const audio = await withInferLock(() => tts.generate_from_ids(ids, { voice, speed: 1 }));
  const wav = new Uint8Array(audio.toWav());
  return { audio: bytesToBase64(wav), phonemes, bytes: wav.byteLength };
}

globalThis.TingyiKokoro = { speak };
if (typeof globalThis.dispatchEvent === "function" && typeof Event === "function") {
  globalThis.dispatchEvent(new Event("tingyi-kokoro-ready"));
}
