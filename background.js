let opening = null;

const GENERIC_FILES = [
  "lib/catalog.js",
  "lib/languages.js",
  "lib/settings.js",
  "lib/segment.js",
  "lib/captions.js",
  "lib/subs.js",
  "lib/translate.js",
  "lib/notes.js",
  "lib/asr.js",
  "content/controls.js",
  "content/engine.js",
  "content/sites/multi.js",
];

const ALLOWED_KEY = "tingyiAllowed";
const topVideoAt = new Map();

function scriptId(pattern) {
  let hash = 7;
  for (const char of pattern) hash = Math.imul(hash, 33) + char.charCodeAt(0);
  return `ty${(hash >>> 0).toString(36)}`;
}

async function registerPattern(pattern) {
  const id = scriptId(pattern);
  const existing = await chrome.scripting.getRegisteredContentScripts();
  if (existing.some((script) => script.id === id)) return;
  try {
    await chrome.scripting.registerContentScripts([{
      id,
      matches: [pattern],
      js: GENERIC_FILES,
      css: ["content/panel.css"],
      runAt: "document_idle",
      allFrames: true,
      persistAcrossSessions: true,
    }]);
  } catch (error) {
    if (!String(error?.message || error).toLowerCase().includes("duplicate")) throw error;
  }
}

async function restoreAllowed() {
  const stored = await chrome.storage.local.get(ALLOWED_KEY);
  const patterns = stored[ALLOWED_KEY] || [];
  await Promise.all(patterns.map((pattern) => registerPattern(pattern).catch(() => {})));
}

function channelDead(error) {
  return /Receiving end|message channel closed|无回应|没有回应|Extension context|denial|closed/i.test(String(error || ""));
}

// All offscreen create/close operations run one after another, so concurrent
// tabs cannot race into "Only a single offscreen document may be created."
let offscreenChain = Promise.resolve();
function withOffscreenLock(task) {
  const run = offscreenChain.then(task, task);
  offscreenChain = run.catch(() => {});
  return run;
}

async function offscreenExists() {
  if (chrome.runtime.getContexts) {
    try {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
      return contexts.length > 0;
    } catch {
      /* fall through to hasDocument */
    }
  }
  return chrome.offscreen.hasDocument().catch(() => false);
}

async function closeOffscreenQuiet() {
  return withOffscreenLock(async () => {
    try {
      if (chrome.offscreen?.closeDocument && await offscreenExists()) await chrome.offscreen.closeDocument();
    } catch {
      /* already gone */
    }
  });
}

async function ensureOffscreen() {
  if (await offscreenExists()) return;
  return withOffscreenLock(async () => {
    if (await offscreenExists()) return;
    try {
      await chrome.offscreen.createDocument({
        url: "offscreen/offscreen.html",
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Generate dubbed speech in sync with the video.",
      });
    } catch (error) {
      if (/single offscreen/i.test(String(error?.message || error))) return;
      throw error;
    }
  });
}

async function askOffscreen(text, voice) {
  let lastError = "语音页面没有回应";
  let misses = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let dead = false;
    try {
      await ensureOffscreen();
      const result = await chrome.runtime.sendMessage({ type: "tts-offscreen", target: "offscreen", text, voice });
      if (result?.ok && result.audio) return result;
      lastError = result?.error || lastError;
      dead = !result || channelDead(result.error);
    } catch (error) {
      lastError = error?.message || lastError;
      dead = channelDead(lastError) || /single offscreen/i.test(lastError);
    }
    if (dead) {
      misses += 1;
      // A freshly created document may not listen yet; only rebuild when the
      // page stays silent across attempts.
      if (misses >= 2) {
        await closeOffscreenQuiet();
        misses = 0;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  return { ok: false, error: lastError };
}

function speakSystemTts(message) {
  return new Promise((resolve) => {
    const text = String(message?.text || "").trim();
    if (!text) {
      resolve({ ok: false, error: "没有可朗读的文本", via: "none" });
      return;
    }
    if (!chrome.tts?.speak) {
      resolve({ ok: false, error: "系统语音不可用", via: "none" });
      return;
    }
    try { chrome.tts.stop(); } catch { /* ignore */ }
    const options = {
      lang: message.lang || "zh-CN",
      rate: Math.min(2, Math.max(0.5, Number(message.rate) || 1)),
      volume: Math.min(1, Math.max(0, Number(message.volume) || 1)),
      enqueue: false,
      onEvent: (event) => {
        if (!event?.type) return;
        if (event.type === "start" || event.type === "word" || event.type === "sentence") {
          resolve({ ok: true, via: "chrome.tts", started: true });
        } else if (event.type === "error") {
          resolve({ ok: false, error: event.errorMessage || "系统语音失败", via: "chrome.tts" });
        } else if (event.type === "end") {
          resolve({ ok: true, via: "chrome.tts", ended: true });
        }
      },
    };
    if (message.voiceName) options.voiceName = message.voiceName;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    // A silent timeout is not success. Linux Chrome often has no TTS engine;
    // reporting ok here skipped the page speechSynthesis fallback and never spoke.
    const timer = setTimeout(() => finish({ ok: false, error: "系统语音未开始", via: "chrome.tts", timedOut: true }), 1500);
    const startSpeak = () => {
      try {
        chrome.tts.speak(text, {
          ...options,
          onEvent: (event) => {
            options.onEvent(event);
            if (event?.type === "start") {
              clearTimeout(timer);
              finish({ ok: true, via: "chrome.tts", started: true });
            } else if (event?.type === "error") {
              clearTimeout(timer);
              finish({ ok: false, error: event.errorMessage || "系统语音失败", via: "chrome.tts" });
            }
          },
        });
      } catch (error) {
        clearTimeout(timer);
        finish({ ok: false, error: error?.message || String(error), via: "none" });
      }
    };
    try {
      chrome.tts.getVoices((voices) => {
        if (settled) return;
        if (!Array.isArray(voices) || !voices.length) {
          clearTimeout(timer);
          finish({ ok: false, error: "没有可用的系统语音", via: "none" });
          return;
        }
        startSpeak();
      });
    } catch (error) {
      clearTimeout(timer);
      finish({ ok: false, error: error?.message || String(error), via: "none" });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  restoreAllowed();
});
restoreAllowed();

function transcribeOffscreen(audio, language) {
  return ensureOffscreen().then(async () => {
    let result = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        result = await chrome.runtime.sendMessage({
          type: "asr-offscreen",
          audio,
          language: language || "",
        });
      } catch (error) {
        result = { ok: false, error: error?.message || String(error) };
      }
      if (result?.ok || (result && !/没有回应|Receiving end|message channel closed/.test(result.error || ""))) return result;
      if (channelDead(result?.error)) await closeOffscreenQuiet();
      await ensureOffscreen().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return result || { ok: false, error: "听写页面没有回应" };
  });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "tingyi-asr") return;
  port.onMessage.addListener((message) => {
    if (message?.type !== "asr-transcribe") return;
    transcribeOffscreen(message.audio, message.language)
      .then((result) => {
        try { port.postMessage(result); } catch { /* the page already moved on */ }
      })
      .catch((error) => {
        try { port.postMessage({ ok: false, error: error?.message || String(error) }); } catch { /* gone */ }
      });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "asr-ping") {
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "asr-transcribe") {
    transcribeOffscreen(message.audio, message.language)
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  if (message?.type === "system-voices") {
    chrome.tts.getVoices((voices) => {
      sendResponse((voices || [])
        .filter((voice) => /^ja\b/i.test(String(voice.lang || "")))
        .map((voice) => ({ name: voice.voiceName, lang: voice.lang })));
    });
    return true;
  }
  if (message?.type === "system-tts-stop") {
    try { chrome.tts?.stop?.(); } catch { /* ignore */ }
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "system-tts-speak") {
    speakSystemTts(message)
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), via: "none" }));
    return true;
  }
  if (message?.type === "topics") {
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ type: "topics-offscreen", pairs: message.pairs || [] }))
      .then((result) => sendResponse(result || { ok: false, scores: [] }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), scores: [] }));
    return true;
  }
  if (message?.type === "tts") {
    ensureOffscreen()
      .then(() => askOffscreen(message.text, message.voice))
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  if (message?.type === "ty-top-video" && sender.tab?.id != null) {
    topVideoAt.set(sender.tab.id, Date.now());
    chrome.tabs.sendMessage(sender.tab.id, { type: "ty-stop-frames" }).catch(() => {});
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "ty-may-iframe" && sender.tab?.id != null) {
    const at = topVideoAt.get(sender.tab.id) || 0;
    sendResponse({ ok: Date.now() - at > 1200 });
    return false;
  }
  if (message?.type === "open-notes" && typeof message.markdown === "string") {
    chrome.storage.session.set({
      tingyiNotes: { title: message.title || "听译笔记", markdown: message.markdown },
    }).then(() => chrome.tabs.create({ url: chrome.runtime.getURL("local/notes.html") }))
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  if (message?.type === "allow-origin" && typeof message.pattern === "string") {
    chrome.storage.local.get(ALLOWED_KEY).then(async (stored) => {
      const patterns = new Set(stored[ALLOWED_KEY] || []);
      patterns.add(message.pattern);
      await chrome.storage.local.set({ [ALLOWED_KEY]: [...patterns] });
      await registerPattern(message.pattern);
      if (message.tabId) {
        await chrome.scripting.insertCSS({
          target: { tabId: message.tabId, allFrames: true },
          files: ["content/panel.css"],
        }).catch(() => {});
        await chrome.scripting.executeScript({
          target: { tabId: message.tabId, allFrames: true },
          files: GENERIC_FILES,
        }).catch(() => {});
      }
      sendResponse({ ok: true });
    }).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }
  return undefined;
});
