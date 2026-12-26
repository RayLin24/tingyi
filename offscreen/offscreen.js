function waitForKokoro(timeoutMs = 5000) {
  if (globalThis.TingyiKokoro?.speak) return Promise.resolve(globalThis.TingyiKokoro.speak);
  if (typeof globalThis.addEventListener !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      globalThis.removeEventListener("tingyi-kokoro-ready", onReady);
      resolve(globalThis.TingyiKokoro?.speak || null);
    };
    const onReady = () => finish();
    const timer = setTimeout(finish, timeoutMs);
    globalThis.addEventListener("tingyi-kokoro-ready", onReady, { once: true });
    if (globalThis.TingyiKokoro?.speak) finish();
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "asr-offscreen" && !globalThis.__tingyiWhisperReady) {
    sendResponse({ ok: false, warming: true, error: "听写模块正在加载" });
    return false;
  }
  if (message?.type === "topics-offscreen" && !globalThis.__tingyiTopicsReady) {
    sendResponse({ ok: false, warming: true, error: "章节分析模块正在加载", scores: [] });
    return false;
  }
  if (message?.type !== "tts-offscreen") return undefined;
  if (String(message.voice || "").startsWith("kokoro:")) {
    waitForKokoro()
      .then((speak) => {
        if (!speak) throw new Error("本机日语音色还没加载");
        return speak(message.text, message.voice);
      })
      .then((result) => sendResponse({ ok: true, audio: result.audio, phonemes: result.phonemes, bytes: result.bytes }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  globalThis.TingyiTTS.synthesize(message.text, message.voice)
    .then((audio) => sendResponse({ ok: true, audio }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
