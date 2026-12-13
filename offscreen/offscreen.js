chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "tts-offscreen") return undefined;
  if (String(message.voice || "").startsWith("kokoro:")) {
    const speak = globalThis.TingyiKokoro?.speak;
    if (!speak) {
      sendResponse({ ok: false, error: "本机日语音色还没加载" });
      return true;
    }
    speak(message.text, message.voice)
      .then((result) => sendResponse({ ok: true, audio: result.audio, phonemes: result.phonemes, bytes: result.bytes }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  globalThis.TingyiTTS.synthesize(message.text, message.voice)
    .then((audio) => sendResponse({ ok: true, audio }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
