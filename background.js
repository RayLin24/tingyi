let opening = null;

async function ensureOffscreen() {
  if (!opening) {
    opening = (async () => {
      const exists = await chrome.offscreen.hasDocument();
      if (exists) return;
      await chrome.offscreen.createDocument({
        url: "offscreen/offscreen.html",
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Generate dubbed speech in sync with the YouTube video.",
      });
    })().catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

async function askOffscreen(text, voice) {
  let lastError = "语音页面没有回应";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await chrome.runtime.sendMessage({ type: "tts-offscreen", text, voice });
      if (result) return result;
      lastError = "语音页面没有回应";
    } catch (error) {
      lastError = error?.message || lastError;
    }
    await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
  }
  return { ok: false, error: lastError };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "tts") return undefined;
  ensureOffscreen()
    .then(() => askOffscreen(message.text, message.voice))
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
