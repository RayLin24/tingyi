importScripts("lib/errors.js");

const GENERIC_FILES = [
  "lib/catalog.js",
  "lib/languages.js",
  "lib/settings.js",
  "lib/errors.js",
  "lib/segment.js",
  "lib/captions.js",
  "lib/subs.js",
  "lib/translate.js",
  "lib/dubbing.js",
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
  const previous = existing.find((script) => script.id === id);
  if (previous) {
    if (previous.js?.join() !== GENERIC_FILES.join()) {
      await chrome.scripting.updateContentScripts([{ id, js: GENERIC_FILES }]);
    }
    return;
  }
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
  return /Receiving end|message (?:channel|port) closed|无回应|没有回应|Extension context/i.test(String(error || ""));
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

function offscreenWarming(error) {
  return /本机日语音色还没加载/.test(String(error || ""));
}

async function ensureOffscreen() {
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
    let warming = false;
    try {
      await ensureOffscreen();
      const result = await chrome.runtime.sendMessage({ type: "tts-offscreen", target: "offscreen", text, voice });
      if (result?.ok && result.audio) return result;
      lastError = result?.error || lastError;
      warming = offscreenWarming(result?.error);
      dead = !warming && (!result || channelDead(result.error));
      if (!dead && !warming) return { ok: false, error: lastError };
    } catch (error) {
      lastError = error?.message || lastError;
      warming = offscreenWarming(lastError);
      dead = !warming && (channelDead(lastError) || /single offscreen/i.test(lastError));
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

const VOICE_HEALTH_TTL_MS = 24 * 60 * 60 * 1000;

function pruneVoiceHealth(raw, now = Date.now()) {
  const failedAt = {};
  const sourceAt = raw?.failedAt && typeof raw.failedAt === "object" ? raw.failedAt : {};
  for (const [id, ts] of Object.entries(sourceAt)) {
    const at = Number(ts);
    if (id && Number.isFinite(at) && now - at < VOICE_HEALTH_TTL_MS) failedAt[id] = at;
  }
  for (const id of Array.isArray(raw?.failed) ? raw.failed : []) {
    if (!id || Object.prototype.hasOwnProperty.call(sourceAt, id)) continue;
    failedAt[id] = now;
  }
  return { failed: Object.keys(failedAt), failedAt };
}

async function rememberVoiceFailure(voice, error) {
  if (!voice || !/(?:^|\b)1007\b|Unsupported voice/i.test(String(error || ""))) return;
  try {
    const stored = await chrome.storage.local.get("tingyiVoiceHealth");
    const next = pruneVoiceHealth(stored.tingyiVoiceHealth);
    next.failedAt[voice] = Date.now();
    next.failed = Object.keys(next.failedAt);
    await chrome.storage.local.set({ tingyiVoiceHealth: next });
  } catch { /* health is advisory; speech already failed over */ }
}

async function clearVoiceFailure(voice) {
  if (!voice) return;
  try {
    const stored = await chrome.storage.local.get("tingyiVoiceHealth");
    const next = pruneVoiceHealth(stored.tingyiVoiceHealth);
    if (!Object.prototype.hasOwnProperty.call(next.failedAt, voice)) return;
    delete next.failedAt[voice];
    next.failed = Object.keys(next.failedAt);
    await chrome.storage.local.set({ tingyiVoiceHealth: next });
  } catch { /* health is advisory */ }
}

const pendingVoices = new Map();
function synthesizeOnce(text, voice) {
  const key = JSON.stringify([voice, text]);
  if (!pendingVoices.has(key)) {
    const request = askOffscreen(text, voice).finally(() => pendingVoices.delete(key));
    pendingVoices.set(key, request);
  }
  return pendingVoices.get(key);
}

let activeSpeech = null;

function speechOwner(sender) {
  return sender.documentId || [sender.tab?.id, sender.frameId, sender.url].join("|");
}

function stopSystemTts(sender) {
  if (!activeSpeech || activeSpeech.owner !== speechOwner(sender)) return;
  const current = activeSpeech;
  activeSpeech = null;
  if (current.started) {
    try { chrome.tts.stop(); } catch { /* the engine may already be gone */ }
  }
  current.finish({ ok: false, error: "已停止朗读" });
}

function stopSystemTtsByTab(tabId) {
  if (!activeSpeech || activeSpeech.tabId == null || activeSpeech.tabId !== tabId) return;
  const current = activeSpeech;
  activeSpeech = null;
  if (current.started) {
    try { chrome.tts.stop(); } catch { /* the engine may already be gone */ }
  }
  current.finish({ ok: false, error: "已停止朗读" });
}

function speakSystemTts(message, sender) {
  return new Promise((resolve) => {
    const text = String(message?.text || "").trim();
    if (!text || !chrome.tts?.speak) {
      resolve({ ok: false, error: "系统语音不可用" });
      return;
    }
    // getVoices and start are asynchronous. A seek/stop before either one
    // completes must not cause an old sentence to speak over the next one.
    if (activeSpeech) {
      const previous = activeSpeech;
      activeSpeech = null;
      if (previous.started) {
        try { chrome.tts.stop(); } catch { /* already stopped */ }
      }
      previous.finish({ ok: false, error: "已停止朗读" });
    }
    const speech = { owner: speechOwner(sender), tabId: sender.tab?.id ?? null, started: false, audible: false, finish };
    activeSpeech = speech;
    const timer = setTimeout(() => {
      const stop = activeSpeech === speech && speech.started;
      finish({ ok: false, error: "系统语音未开始" });
      if (stop) {
        try { chrome.tts.stop(); } catch { /* already stopped */ }
      }
    }, 1800);

    function finish(value) {
      clearTimeout(timer);
      if (!value.started && activeSpeech === speech) activeSpeech = null;
      resolve({ via: "chrome.tts", ...value });
    }
    function onEvent(event) {
      if (["start", "word", "sentence"].includes(event?.type)) {
        speech.audible = true;
        finish({ ok: true, started: true });
        return;
      }
      if (!["end", "interrupted", "cancelled", "error"].includes(event?.type)) return;
      if (event.type === "error") finish({ ok: false, error: event.errorMessage || "系统语音失败" });
      else finish({ ok: true, ended: true });
      // A failure before start is handled by the request callback, which
      // may switch to Web Speech. Once started, that promise was already
      // resolved, so the player also needs an explicit failure notification.
      if (sender.tab?.id != null && message.speechId != null && (event.type !== "error" || speech.audible)) {
        chrome.tabs.sendMessage(sender.tab.id, {
          type: "system-tts-finished", speechId: message.speechId, outcome: event.type,
        }, { frameId: sender.frameId || 0 }).catch(() => {});
      }
    }
    try {
      chrome.tts.getVoices((voices) => {
        if (activeSpeech !== speech) return finish({ ok: false, error: "已停止朗读" });
        if (!voices?.length) return finish({ ok: false, error: "没有可用的系统语音" });
        const options = {
          lang: message.lang || "zh-CN",
          rate: Math.min(1.45, Math.max(0.5, Number(message.rate) || 1)),
          volume: Math.min(1, Math.max(0, Number(message.volume ?? 1))),
          enqueue: false,
          onEvent,
        };
        if (message.voiceName) options.voiceName = message.voiceName;
        try {
          speech.started = true;
          chrome.tts.speak(text, options);
        } catch (error) {
          finish({ ok: false, error: error.message });
        }
      });
    } catch (error) {
      finish({ ok: false, error: error.message });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  restoreAllowed();
});
restoreAllowed();

chrome.tabs?.onRemoved?.addListener((tabId) => {
  topVideoAt.delete(tabId);
  stopSystemTtsByTab(tabId);
});

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo) => {
  if (changeInfo?.status === "loading" || changeInfo?.url) {
    topVideoAt.delete(tabId);
    stopSystemTtsByTab(tabId);
  }
});

chrome.permissions?.onRemoved?.addListener((removed) => {
  const origins = removed?.origins;
  if (!Array.isArray(origins) || !origins.length) return;
  const gone = new Set(origins);
  chrome.storage.local.get(ALLOWED_KEY).then(async (stored) => {
    const previous = stored[ALLOWED_KEY] || [];
    const kept = previous.filter((pattern) => !gone.has(pattern));
    if (kept.length !== previous.length) {
      await chrome.storage.local.set({ [ALLOWED_KEY]: kept });
    }
    const ids = [...gone].map(scriptId);
    if (ids.length && chrome.scripting?.unregisterContentScripts) {
      await Promise.all(ids.map((id) => chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {})));
    }
  }).catch(() => {});
});

async function transcribeOffscreen(audio, language, isAborted = () => false) {
  let result = null;
  let misses = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (isAborted()) return { ok: false, error: "听写已取消" };
    try {
      await ensureOffscreen();
      if (isAborted()) return { ok: false, error: "听写已取消" };
      result = await chrome.runtime.sendMessage({
        type: "asr-offscreen",
        audio,
        language: language || "",
      });
    } catch (error) {
      result = { ok: false, error: error?.message || String(error) };
    }
    const dead = !result || channelDead(result.error) || /single offscreen/i.test(result.error || "");
    if (result?.ok || !dead) return result;
    misses += 1;
    if (misses >= 2) {
      await closeOffscreenQuiet();
      misses = 0;
    }
    if (isAborted()) return { ok: false, error: "听写已取消" };
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return result || { ok: false, error: "听写页面没有回应" };
}

async function askTopicsOffscreen(pairs) {
  let lastError = "章节分析页面没有回应";
  let misses = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let dead = false;
    try {
      await ensureOffscreen();
      const result = await chrome.runtime.sendMessage({ type: "topics-offscreen", pairs: pairs || [] });
      if (result?.ok) return result;
      lastError = result?.error || lastError;
      dead = !result || channelDead(result.error);
      if (!dead) return result || { ok: false, error: lastError, scores: [] };
    } catch (error) {
      lastError = error?.message || lastError;
      dead = channelDead(lastError) || /single offscreen/i.test(lastError);
    }
    if (dead) {
      misses += 1;
      if (misses >= 2) {
        await closeOffscreenQuiet();
        misses = 0;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  return { ok: false, error: lastError, scores: [] };
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "tingyi-asr") return;
  let disconnected = false;
  port.onDisconnect?.addListener(() => {
    disconnected = true;
  });
  port.onMessage.addListener((message) => {
    if (message?.type !== "asr-transcribe" || disconnected) return;
    transcribeOffscreen(message.audio, message.language, () => disconnected)
      .then((result) => {
        if (disconnected) return;
        try { port.postMessage(result); } catch { /* the page already moved on */ }
      })
      .catch((error) => {
        if (disconnected) return;
        try { port.postMessage({ ok: false, error: error?.message || String(error) }); } catch { /* gone */ }
      });
  });
});

// Send only short, aligned batches from the extension origin. Network errors
// and rate limits must not trigger one retry per line in every open player.
const translations = new Map();
let retryAfter = 0;

async function translatePublic({ text, source, target }) {
  if (typeof text !== "string" || !text.trim() || text.length > 12000
    || !/^[a-zA-Z-]{2,15}$/.test(source) || !/^[a-zA-Z-]{2,15}$/.test(target)) {
    throw new Error("翻译请求无效");
  }
  if (Date.now() < retryAfter) throw new Error("在线翻译限流，已保留原声");
  const key = JSON.stringify([source, target, text]);
  if (translations.has(key)) return translations.get(key);
  const run = (async () => {
    const query = new URLSearchParams({ client: "gtx", sl: source, tl: target, dt: "t" });
    let response;
    try {
      response = await fetch("https://translate.googleapis.com/translate_a/single?" + query, {
        method: "POST",
        credentials: "omit",
        body: new URLSearchParams({ q: text }),
        signal: AbortSignal.timeout(6500),
      });
    } catch (error) {
      throw new Error(TingyiErrors.friendly(error, "网络连接失败，无法访问翻译服务"));
    }
    if (response.status === 429) {
      const seconds = Math.max(60, Number(response.headers.get("Retry-After")) || 0);
      retryAfter = Date.now() + seconds * 1000;
      throw new Error("在线翻译限流，已保留原声");
    }
    if (response.status >= 500) throw new Error("翻译服务暂时不可用，请稍后重试");
    if (!response.ok) throw new Error("在线翻译不可用，已保留原声");
    const payload = await response.json();
    const value = (payload[0] || []).map((part) => part[0]).join("");
    if (!value) throw new Error("译文为空，已保留原声");
    return value;
  })();
  translations.set(key, run);
  try { return await run; } finally { translations.delete(key); }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "translate-public") {
    translatePublic(message)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((error) => sendResponse({ ok: false, error: TingyiErrors.friendly(error, "无法访问翻译服务") }));
    return true;
  }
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
        .filter((voice) => /^(?:ja\b|zh(?:-CN|-Hans)?$)/i.test(String(voice.lang || "")) && !voice.remote)
        .map((voice) => ({ name: voice.voiceName, lang: voice.lang, gender: voice.gender })));
    });
    return true;
  }
  if (message?.type === "system-tts-stop") {
    stopSystemTts(sender);
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "system-tts-speak") {
    speakSystemTts(message, sender)
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), via: "none" }));
    return true;
  }
  if (message?.type === "topics") {
    askTopicsOffscreen(message.pairs || [])
      .then((result) => sendResponse(result || { ok: false, scores: [] }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), scores: [] }));
    return true;
  }
  if (message?.type === "tts") {
    synthesizeOnce(message.text, message.voice)
      .then(async (result) => {
        if (result?.ok) await clearVoiceFailure(message.voice);
        else await rememberVoiceFailure(message.voice, result?.error);
        sendResponse(result);
      })
      .catch(async (error) => {
        const text = error?.message || String(error);
        await rememberVoiceFailure(message.voice, text);
        sendResponse({ ok: false, error: text });
      });
    return true;
  }
  if (message?.type === "voice-health") {
    chrome.storage.local.get("tingyiVoiceHealth")
      .then((stored) => {
        const health = pruneVoiceHealth(stored.tingyiVoiceHealth);
        sendResponse({ ok: true, failed: health.failed, failedAt: health.failedAt });
      })
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error), failed: [] }));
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
    registerPattern(message.pattern).then(async () => {
      const stored = await chrome.storage.local.get(ALLOWED_KEY);
      const patterns = new Set(stored[ALLOWED_KEY] || []);
      patterns.add(message.pattern);
      await chrome.storage.local.set({ [ALLOWED_KEY]: [...patterns] });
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
