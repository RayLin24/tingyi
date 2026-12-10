chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "tts-offscreen") return undefined;
  globalThis.TingyiTTS.synthesize(message.text, message.voice)
    .then((audio) => sendResponse({ ok: true, audio }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
