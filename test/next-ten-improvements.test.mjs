import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateExtensionFiles } from "../scripts/pack-extension.mjs";

const ROOT = resolve(fileURLToPath(import.meta.url), "../..");

function readRepo(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}

function loadSandbox(files, extra = {}) {
  const box = {
    console,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    Intl,
    Math,
    Date,
    RegExp,
    Map,
    Set,
    Promise,
    Uint8Array,
    Float32Array,
    Int16Array,
    ArrayBuffer,
    DataView,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    crypto: globalThis.crypto,
    ...extra,
  };
  box.globalThis = box;
  box.window = box.window || box;
  for (const rel of files) {
    vm.runInNewContext(readRepo(rel), box, { filename: rel });
  }
  return box;
}

test("1. Playback Web Audio fallback race, SPA boot deferral, and study notes auto sourceLang", () => {
  const engineSrc = readRepo("content/engine.js");
  assert.ok(engineSrc.includes("const fallbackToWebAudio = () =>"), "missing idempotent fallbackToWebAudio()");
  assert.ok(engineSrc.includes("if (!started && buffer) {\n          fallbackToWebAudio();"), "audio.onerror must fall back to Web Audio before finishing");
  assert.ok(engineSrc.includes("if (!adapter.video?.()) {"), "boot() must defer for all adapters when video is missing");
  assert.ok(!engineSrc.includes('if (adapter.id === "youtube" && !adapter.video?.())'), "YouTube-only boot deferral must be removed");
  const studySection = engineSrc.slice(engineSrc.indexOf("async function translateStudyFields"));
  assert.ok(studySection.includes('const studySource = state.sourceLang || "auto";'), "study notes must default unknown sourceLang to auto");
  assert.ok(!studySection.includes('state.sourceLang || "en"'), "hardcoded en fallback in study notes must be removed");
});

test("2. YouTube PO-token delayed response, stale dataset cleanup, and caption-hook early buffering", async () => {
  // 2a: page/hook.js waits past 250ms dispatch for slow PO-token timedtext body and clears dataset.tingyiVideoId on leave
  const posted = [];
  const listeners = new Map();
  const docListeners = new Map();
  let currentHref = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  let fakeFetchResolve = null;
  const dataset = {};
  let hookWin = null;
  const player = {
    classList: { contains: () => false },
    getBoundingClientRect: () => ({ width: 640, height: 360 }),
    getAttribute: () => "dQw4w9WgXcQ",
    loadModule: () => {},
    getOption: (_mod, key) => (key === "tracklist" ? [{ languageCode: "en", vss_id: ".en" }] : {}),
    setOption: (_mod, key, val) => {
      if (key === "track" && val?.languageCode) {
        hookWin.fetch("https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&pot=TESTPOT123");
      }
    },
  };
  const hookBox = {
    console,
    URL,
    URLSearchParams,
    TextDecoder,
    Map,
    Set,
    Promise,
    setTimeout,
    clearTimeout,
    performance: { getEntriesByType: () => [] },
    location: {
      get href() { return currentHref; },
      get pathname() { return new URL(currentHref).pathname; },
      get origin() { return "https://www.youtube.com"; },
    },
    document: {
      documentElement: { dataset },
      querySelector: (sel) => (sel.includes("movie_player") || sel.includes("html5-video-player") ? player : null),
      querySelectorAll: () => [player],
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    postMessage: (data) => posted.push(data),
    fetch: () => new Promise((resolve) => { fakeFetchResolve = resolve; }),
  };
  const hookCtx = vm.createContext(hookBox);
  hookWin = vm.runInContext("this.window = this; this.globalThis = this; this;", hookCtx);
  vm.runInContext(readRepo("page/hook.js"), hookCtx, { filename: "page/hook.js" });

  // Trigger captions: fetch dispatches immediately with pot, response arrives at 360ms (> old 250ms cutoff)
  const triggerPromise = (async () => {
    for (const fn of listeners.get("message") || []) {
      fn({ source: hookWin, data: { source: "tingyi-cs", type: "trigger-captions", videoId: "dQw4w9WgXcQ", track: { languageCode: "en" } } });
    }
    await new Promise((r) => setTimeout(r, 360));
    fakeFetchResolve({
      ok: true,
      url: "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&pot=TESTPOT123",
      clone: () => ({ text: async () => "<transcript><text start=\"0\" dur=\"2\">Hello slow body</text></transcript>" }),
    });
    await new Promise((r) => setTimeout(r, 60));
  })();
  await triggerPromise;
  const triggerRes = posted.find((m) => m.type === "trigger-result");
  assert.ok(triggerRes?.ok, "trigger-result should succeed");
  assert.ok(triggerRes.captured.some((c) => c.body.includes("Hello slow body")), "slow PO-token response body at 360ms must be captured");

  // Leaving video route clears dataset.tingyiVideoId
  dataset.tingyiVideoId = "dQw4w9WgXcQ";
  currentHref = "https://www.youtube.com/";
  player.getBoundingClientRect = () => ({ width: 0, height: 0 });
  for (const fn of listeners.get("message") || []) {
    fn({ source: hookWin, data: { source: "tingyi-cs", type: "ping" } });
  }
  assert.equal(dataset.tingyiVideoId, undefined, "leaving video route must clear stale dataset.tingyiVideoId");

  // 2b: page/caption-hook.js buffers early captions and replays on caption-ping
  const capPosted = [];
  const capListeners = [];
  const capBox = {
    console,
    URL,
    TextDecoder,
    ArrayBuffer,
    Promise,
    location: { href: "https://example.com/course/1", origin: "https://example.com" },
    document: { documentElement: { dataset: {} } },
    addEventListener: (type, fn) => { if (type === "message") capListeners.push(fn); },
    postMessage: (data) => capPosted.push(data),
    fetch: async () => ({
      ok: true,
      url: "https://cdn.example.com/subtitles/lesson.zh-CN.vtt",
      clone: () => ({ text: async () => "WEBVTT\nLanguage: zh-CN\n\n00:00:00.000 --> 00:00:02.000\n你好世界\n" }),
    }),
  };
  const capCtx = vm.createContext(capBox);
  const capWin = vm.runInContext("this.window = this; this.globalThis = this; this;", capCtx);
  vm.runInContext(readRepo("page/caption-hook.js"), capCtx, { filename: "page/caption-hook.js" });
  await capWin.fetch("https://cdn.example.com/subtitles/lesson.zh-CN.vtt");
  await new Promise((r) => setTimeout(r, 15));
  capPosted.length = 0; // simulate content script attaching later at document_idle
  for (const fn of capListeners) {
    fn({ source: capWin, data: { source: "tingyi-cs", type: "caption-ping" } });
  }
  assert.equal(capPosted.length, 1, "caption-ping must replay buffered early subtitle payload");
  assert.match(capPosted[0].text, /你好世界/);
});

test("3. Idiom $1 leak, spoken percent/decimal validation, and word-boundary Chinese stutter protection", () => {
  const box = loadSandbox(["lib/catalog.js", "lib/languages.js", "lib/translate.js", "lib/dubbing.js"]);
  const { applyIdioms } = box.TingyiTranslate;
  const { validate, collapseStutter, publishedText } = box.TingyiDubbing;

  // Literal $1 leak fixed
  assert.equal(applyIdioms("It will cost an arm and a leg.").text, "It will be very expensive.");
  assert.equal(applyIdioms("This could cost an arm and a leg!").text, "This could be very expensive!");

  // Spoken percentages and trimmed trailing zeros accepted
  const rowOf = (source, map = []) => ({ source, input: source, map, natural: true });
  assert.equal(validate(rowOf("About 90 percent of users agreed"), "大约 90% 的用户同意", "zh-CN"), "大约 90% 的用户同意");
  assert.equal(validate(rowOf("Up 12.5 percent this year"), "今年增长了 12.5%", "zh-CN"), "今年增长了 12.5%");
  assert.equal(validate(rowOf("It costs $10.00 today"), "今天只要 10 美元", "zh-CN"), "今天只要 10 美元");

  // Normal Chinese compounds and idioms stay intact while real MT stutters collapse
  for (const phrase of [
    "哔哩哔哩",
    "英文文章",
    "美国国家",
    "大大提高",
    "可可粉",
    "源源不断且息息相关",
    "现在在家",
    "直接接触",
    "个个都很棒",
  ]) {
    assert.equal(collapseStutter(phrase), phrase, `must not corrupt ${phrase}`);
  }
  assert.equal(collapseStutter("我们会会开始开始。"), "我们会开始。");
  assert.equal(collapseStutter("可以可以继续。"), "可以继续。");
  assert.equal(collapseStutter("好啦好啦好啦好啦"), "好啦");

  // Native Chinese captions in publishedText never suffer stutter collapsing
  assert.equal(publishedText("他们正在会会老朋友", "zh-CN"), "他们正在会会老朋友");

  // Glossary terms restored after collapseStutter remain intact even if repeated
  const glossRow = {
    source: "Open TestBrand now",
    input: "Open {{0}} now",
    map: [{ token: "{{0}}", target: "测试测试" }],
    natural: true,
  };
  assert.equal(validate(glossRow, "现在打开 {{0}}", "zh-CN"), "现在打开测试测试");
});

test("4. Background offscreen timeout recovery, SW session persistence, zombie TTS stop, and topics deadline", async () => {
  const sessionStore = {
    tingyiTopVideoTabs: { "77": Date.now() },
    tingyiTranslateRetryAfter: Date.now() + 120000,
  };
  const localStore = {};
  let bgListener = null;
  let ttsStopCalls = 0;
  let offscreenClosed = 0;
  let hasDoc = true;
  const bgBox = loadSandbox(["lib/errors.js"], {
    importScripts: () => {},
    fetch: async () => { throw new Error("should be blocked by persisted retryAfter"); },
    chrome: {
      runtime: {
        id: "ext-id",
        getURL: (p) => `chrome-extension://ext-id/${p}`,
        sendMessage: () => new Promise(() => {}), // hangs forever to simulate wedged offscreen
        onMessage: { addListener: (fn) => { bgListener = fn; } },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onConnect: { addListener: () => {} },
        getContexts: async () => (hasDoc ? [{}] : []),
      },
      offscreen: {
        hasDocument: async () => hasDoc,
        createDocument: async () => { hasDoc = true; },
        closeDocument: async () => { offscreenClosed += 1; hasDoc = false; },
      },
      storage: {
        local: {
          get: async () => localStore,
          set: async (obj) => Object.assign(localStore, obj),
        },
        session: {
          get: async () => sessionStore,
          set: async (obj) => Object.assign(sessionStore, obj),
        },
      },
      tabs: {
        onRemoved: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
        sendMessage: async () => {},
      },
      tts: {
        stop: () => { ttsStopCalls += 1; },
        getVoices: (cb) => cb([]),
      },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => {},
        unregisterContentScripts: async () => {},
      },
      permissions: {
        contains: async () => true,
        onRemoved: { addListener: () => {} },
      },
    },
  });
  vm.runInNewContext(readRepo("background.js"), bgBox, { filename: "background.js" });
  const askBg = (msg, sender = {}) => new Promise((resolve) => bgListener(msg, sender, resolve));

  // Persisted topVideoAt blocks late iframe mount even immediately after SW restart
  const mayIframe = await askBg({ type: "ty-may-iframe" }, { tab: { id: 77 } });
  assert.equal(mayIframe.ok, false, "persisted topVideoAt must survive SW restart");

  // Persisted retryAfter still rate-limits translate-public after SW restart
  const transRes = await askBg({ type: "translate-public", text: "Hello", source: "en", target: "zh-CN" });
  assert.equal(transRes.ok, false);
  assert.match(transRes.error, /限流/);

  // Zombie OS TTS stop works even when activeSpeech is null (after SW restart)
  await askBg({ type: "system-tts-stop" }, { tab: { id: 99 } });
  assert.equal(ttsStopCalls, 1, "stopSystemTts must invoke chrome.tts.stop() when activeSpeech is null");

  // Shared ORT lock and topics deadline check
  let topicsListener = null;
  const topicsSrc = readRepo("offscreen/topics.js").replace(/^import\s+.*$/gm, "");
  let embedCalls = 0;
  const tBox = {
    console,
    Date,
    Math,
    Map,
    Promise,
    setTimeout,
    env: { backends: { onnx: { wasm: {} } } },
    pipeline: async () => async () => {
      embedCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { data: new Float32Array([1, 0]) };
    },
    chrome: {
      runtime: {
        getURL: (p) => p,
        onMessage: { addListener: (fn) => { topicsListener = fn; } },
      },
    },
  };
  tBox.globalThis = tBox;
  vm.runInNewContext(topicsSrc, tBox, { filename: "offscreen/topics.js" });
  const pairs = Array.from({ length: 40 }, (_, i) => [`A${i}`, `B${i}`]);
  const topicRes = await new Promise((resolve) => topicsListener({ type: "topics-offscreen", pairs, budgetMs: 800 }, {}, resolve));
  assert.equal(topicRes.ok, true);
  assert.equal(topicRes.partial, true, "topics.js must stop early past budgetMs instead of stalling offscreen");
  assert.ok(topicRes.scores.length < pairs.length && embedCalls < pairs.length * 2);
  assert.ok(readRepo("offscreen/whisper.js").includes("__tingyiOrtLock"));
  assert.ok(readRepo("offscreen/topics.js").includes("__tingyiOrtLock"));
  assert.equal(offscreenClosed, 0);
});

test("5. ASR CORS-tainted video guard and persistent silence detection", async () => {
  let createSourceCalls = 0;
  let silenceMessage = "";
  const asrBox = loadSandbox(["lib/errors.js", "lib/asr.js"], {
    location: { href: "https://site.example.com/watch", origin: "https://site.example.com" },
    document: { documentElement: { dataset: {} } },
    AudioContext: class FakeCtx {
      constructor() { this.sampleRate = 16000; this.state = "running"; }
      createMediaElementSource() { createSourceCalls += 1; throw new Error("must not be called on CORS-tainted video"); }
    },
  });
  const { isLikelyCorsTainted, start } = asrBox.TingyiASR;
  assert.equal(isLikelyCorsTainted({ currentSrc: "https://cdn.other.com/video.mp4", crossOrigin: null }), true);
  assert.equal(isLikelyCorsTainted({ currentSrc: "https://cdn.other.com/video.mp4", crossOrigin: "anonymous" }), false);
  assert.equal(isLikelyCorsTainted({ currentSrc: "blob:https://site.example.com/123", crossOrigin: null }), false);
  assert.equal(isLikelyCorsTainted({ currentSrc: "https://site.example.com/video.mp4", crossOrigin: null }), false);

  const handle = start({
    video: { currentSrc: "https://cdn.other.com/video.mp4", crossOrigin: null, paused: false },
    onSilence: (msg) => { silenceMessage = msg; },
  });
  await new Promise((r) => setTimeout(r, 20));
  handle.stop();
  assert.equal(createSourceCalls, 0, "must not call createMediaElementSource on CORS-tainted cross-origin video");
  assert.match(silenceMessage, /跨域/);
});

test("6. zh-Hans-CN system voices, cross-gender fallback persistence, TTS length cap/headers, and 1007 cascade guard", async () => {
  const stored = { tingyi: { targetLang: "ko-KR", gender: "female", voice: "ko-KR-SunHiNeural" } };
  const box = loadSandbox(["lib/catalog.js", "lib/languages.js", "lib/settings.js", "lib/drm.js", "lib/tts.js"], {
    chrome: {
      runtime: {
        sendMessage: async () => [
          { name: "Tingting", lang: "zh-Hans-CN", gender: "female", remote: false },
        ],
      },
      storage: {
        local: {
          get: async () => ({ ...stored }),
          set: async (obj) => Object.assign(stored, obj),
        },
      },
    },
  });

  // zh-Hans-CN system voice is retained
  const added = await box.TingyiLang.attachSystemVoices();
  assert.ok(added.includes("Tingting"), "zh-Hans-CN system voice must not be dropped");

  // Saving cross-gender voice syncs gender so reload keeps the fallback voice
  const saved = await box.TingyiSettings.save({ voice: "ko-KR-InJoonNeural" });
  assert.equal(saved.voice, "ko-KR-InJoonNeural");
  assert.equal(saved.gender, "male");
  const reloaded = await box.TingyiSettings.load();
  assert.equal(reloaded.voice, "ko-KR-InJoonNeural");

  // parseBinary stores lowercased header keys
  const hdr = "Path:audio\r\nContent-Type:audio/mpeg\r\n";
  const hdrBytes = new TextEncoder().encode(hdr);
  const body = new Uint8Array([1, 2, 3, 4]);
  const frame = new Uint8Array(2 + hdrBytes.length + body.length);
  frame[0] = (hdrBytes.length >> 8) & 0xff;
  frame[1] = hdrBytes.length & 0xff;
  frame.set(hdrBytes, 2);
  frame.set(body, 2 + hdrBytes.length);
  const parsed = box.TingyiTTS.parseBinary(frame);
  assert.equal(parsed.headers.path, "audio");
  assert.equal(parsed.headers["content-type"], "audio/mpeg");

  // Oversized text is cleanly capped <= 1500 chars before sending SSML
  assert.ok(readRepo("lib/tts.js").includes("MAX_SPOKEN_CHARS = 1500"));

  // background.js fallbackFrom prevents bare 1007 cascade across healthy voices
  const healthStore = { tingyiVoiceHealth: { failed: ["zh-CN-XiaoxiaoNeural"], failedAt: { "zh-CN-XiaoxiaoNeural": Date.now() } } };
  let bgHandler = null;
  const bgBox = loadSandbox(["lib/errors.js"], {
    importScripts: () => {},
    chrome: {
      runtime: {
        id: "ext",
        sendMessage: async () => ({ ok: false, error: "1007" }),
        onMessage: { addListener: (fn) => { bgHandler = fn; } },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onConnect: { addListener: () => {} },
        getContexts: async () => [{}],
      },
      offscreen: { hasDocument: async () => true },
      storage: {
        local: {
          get: async () => healthStore,
          set: async (obj) => Object.assign(healthStore, obj),
        },
        session: { get: async () => ({}), set: async () => {} },
      },
      tabs: { onRemoved: { addListener: () => {} }, onUpdated: { addListener: () => {} } },
      permissions: { onRemoved: { addListener: () => {} } },
    },
  });
  vm.runInNewContext(readRepo("background.js"), bgBox, { filename: "background.js" });
  await new Promise((resolve) => bgHandler({
    type: "tts",
    text: "bad payload",
    voice: "zh-CN-XiaoyiNeural",
    fallbackFrom: "zh-CN-XiaoxiaoNeural",
  }, {}, resolve));
  assert.equal(healthStore.tingyiVoiceHealth.failed.includes("zh-CN-XiaoyiNeural"), false, "fallback voice must not be blacklisted on bare 1007");
  assert.equal(healthStore.tingyiVoiceHealth.failed.includes("zh-CN-XiaoxiaoNeural"), false, "speculative bare 1007 blacklist must be cleared");
});

test("7. Shift+D popup/input behavior, 378px kbd visibility CSS, and modal focus/a11y guards", () => {
  const controlsSrc = readRepo("content/controls.js");
  assert.ok(controlsSrc.includes('if (!popup || type !== "keydown") event.stopPropagation();'), "popup keydown must bubble so Shift+D works when controls have focus");
  assert.ok(controlsSrc.includes('header.querySelector("button")?.focus({ preventScroll: true });'), "openSheet must keep focus inside sheet");
  assert.ok(controlsSrc.includes('preview.lang = settings.targetLang || "zh-CN";'), "notes preview must use settings.targetLang");
  assert.ok(controlsSrc.includes("options.onSheetClosed?.()"), "closeSheet must fall back when container is hidden");
  assert.ok(controlsSrc.includes('["settings", "声音与字幕设置", "adjust"]'), "overlay menu must expose keyboard/touch settings entry");

  const css = readRepo("content/panel.css");
  assert.match(css, /@media\s*\(max-width:\s*320px\)\s*\{[\s\S]*\.ty-popup\s+\.ty-action\s+kbd\s*\{\s*display:\s*none;\s*\}/, "popup kbd must stay visible at 378px and only hide <= 320px");

  const popupSrc = readRepo("popup/popup.js");
  assert.ok(popupSrc.includes("isTextInput"), "popup Shift+D must allow non-text inputs like range sliders");
});

test("8. Balanced chapter merging on long continuous videos, bold PDF headings, and full-page notes reader", () => {
  const box = loadSandbox(["lib/notes.js"]);
  const { buildStudy } = box.TingyiNotes;

  // 60 consecutive 10s cues with zero gap (0:00-10:00)
  const cues = Array.from({ length: 60 }, (_, i) => ({
    start: i * 10,
    end: (i + 1) * 10,
    source: `UniqueTopic${i} explains concept alpha${i} beta${i} gamma${i}.`,
    text: `第 ${i + 1} 段主题词${i}详细讲解核心机制与实际应用效果。`,
  }));
  const study = buildStudy(cues, []);
  assert.equal(study.ok, true);
  assert.equal(study.chapters.length, 12);
  const maxSpan = Math.max(...study.chapters.map((ch) => ch.end - ch.start));
  const minSpan = Math.min(...study.chapters.map((ch) => ch.end - ch.start));
  assert.ok(maxSpan <= 120, `chapters must stay balanced, got maxSpan=${maxSpan}s (was 490s)`);
  assert.ok(minSpan >= 30, `chapters must not pile up tiny 10s stubs at end, got minSpan=${minSpan}s`);
  assert.equal(study.chapters[0].start, 0);
  assert.equal(study.chapters.at(-1).end, 600);

  // Bold PDF headings & full-page notes UI buttons
  const notesLibSrc = readRepo("lib/notes.js");
  assert.ok(notesLibSrc.includes('const fontSpec = `${block.bold ? "bold " : ""}${block.size}px ${font}`;'));
  assert.ok(readRepo("content/controls.js").includes("options.openNotes"));
  assert.ok(readRepo("content/engine.js").includes('type: "open-notes"'));
  const notesHtml = readRepo("local/notes.html");
  assert.ok(notesHtml.includes("data-md") && notesHtml.includes("data-copy") && notesHtml.includes("data-print"));
});

test("9. Non-UTF-8 subtitle decoding (UTF-16 LE/BE, GB18030, Shift_JIS) and local player safeguards", () => {
  const box = loadSandbox(["lib/subs.js"]);
  const { decodeSubtitleBytes, parseCaptionFile } = box.TingyiSubs;

  const srt = "1\n00:00:01,000 --> 00:00:03,000\n你好世界\n";
  // UTF-16 LE with BOM
  const le = new Uint8Array(2 + srt.length * 2);
  le[0] = 0xff;
  le[1] = 0xfe;
  for (let i = 0; i < srt.length; i += 1) {
    const code = srt.charCodeAt(i);
    le[2 + i * 2] = code & 0xff;
    le[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  assert.equal(parseCaptionFile(decodeSubtitleBytes(le))[0].text, "你好世界");

  // UTF-16 BE with BOM
  const be = new Uint8Array(2 + srt.length * 2);
  be[0] = 0xfe;
  be[1] = 0xff;
  for (let i = 0; i < srt.length; i += 1) {
    const code = srt.charCodeAt(i);
    be[2 + i * 2] = (code >> 8) & 0xff;
    be[2 + i * 2 + 1] = code & 0xff;
  }
  assert.equal(parseCaptionFile(decodeSubtitleBytes(be))[0].text, "你好世界");

  // GB18030 encoded Chinese bytes ("你好" = 0xC4 0xE3 0xBA 0xC3)
  const gbPrefix = new TextEncoder().encode("1\n00:00:01,000 --> 00:00:03,000\n");
  const gbBytes = new Uint8Array([...gbPrefix, 0xc4, 0xe3, 0xba, 0xc3, 0x0a]);
  assert.equal(parseCaptionFile(decodeSubtitleBytes(gbBytes))[0].text, "你好");

  // Shift_JIS encoded Japanese bytes ("こんにちは" = 82 B1 82 F1 82 C9 82 BF 82 CD)
  const sjisBytes = new Uint8Array([...gbPrefix, 0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x0a]);
  assert.equal(parseCaptionFile(decodeSubtitleBytes(sjisBytes))[0].text, "こんにちは");

  // Local player prevents native fullscreen and preserves existing cues on failed load
  assert.ok(readRepo("local/player.html").includes('controlslist="nofullscreen"'));
  const playerJs = readRepo("local/player.js");
  assert.ok(playerJs.includes("已保留当前字幕"));
  assert.ok(playerJs.includes("videoInput.blur()"));
});

test("10. Store readiness, minimal permissions, DNR tabIds, optional-site MAIN hook, and catalog blocklist", async () => {
  const manifest = JSON.parse(readRepo("manifest.json"));
  assert.equal(manifest.minimum_chrome_version, "116");
  assert.ok(manifest.permissions.includes("declarativeNetRequestWithHostAccess"));
  assert.equal(manifest.permissions.includes("declarativeNetRequest"), false);
  const warMatches = (manifest.web_accessible_resources || []).flatMap((item) => item.matches || []);
  assert.equal(warMatches.includes("<all_urls>"), false, "must not expose web_accessible_resources to <all_urls>");

  const rules = JSON.parse(readRepo("rules.json"));
  assert.equal(rules[0].condition.tabIds, undefined, "static DNR rules must not contain session-only tabIds");
  assert.deepEqual(rules[0].condition.requestDomains, ["speech.platform.bing.com"]);

  // build-catalog.mjs filters 5 broken ja-JP voices without eval()
  const buildCatalogSrc = readRepo("scripts/build-catalog.mjs");
  assert.ok(!/\beval\s*\(/.test(buildCatalogSrc));
  for (const voice of ["ja-JP-AoiNeural", "ja-JP-DaichiNeural", "ja-JP-MayuNeural", "ja-JP-NaokiNeural", "ja-JP-ShioriNeural"]) {
    assert.ok(buildCatalogSrc.includes(voice), `BLOCKED_VOICES must include ${voice}`);
  }

  // background.js registers MAIN-world hook for optional sites and rejects mismatched tab URL in allow-origin
  let bgHandler = null;
  const registered = [];
  const bgBox = loadSandbox(["lib/errors.js"], {
    importScripts: () => {},
    chrome: {
      runtime: {
        id: "ext-id",
        onMessage: { addListener: (fn) => { bgHandler = fn; } },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onConnect: { addListener: () => {} },
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        session: { get: async () => ({}), set: async () => {} },
      },
      tabs: {
        get: async () => ({ id: 5, url: "https://other.example.com/page" }),
        onRemoved: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
      },
      permissions: { contains: async () => true, onRemoved: { addListener: () => {} } },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async (items) => { registered.push(...items); },
        executeScript: async () => [],
        insertCSS: async () => {},
      },
    },
  });
  vm.runInNewContext(readRepo("background.js"), bgBox, { filename: "background.js" });
  const mismatch = await new Promise((resolve) => bgHandler({
    type: "allow-origin",
    pattern: "https://allowed.example.com/*",
    tabId: 5,
  }, { id: "ext-id" }, resolve));
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /不一致/);
  assert.ok(registered.some((s) => s.world === "MAIN" && s.runAt === "document_start" && s.js.includes("page/caption-hook.js")));

  // validateExtensionFiles checks minimum_chrome_version, description length > 132, and icon PNG dimensions
  const tmp = mkdtempSync(join(tmpdir(), "tingyi-store-audit-"));
  try {
    mkdirSync(join(tmp, "icons"), { recursive: true });
    writeFileSync(join(tmp, "background.js"), "");
    // Create a minimal 24-byte fake PNG header declaring 32x32 for a 16x16 slot
    const fakePng = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(fakePng, 0);
    fakePng.writeUInt32BE(32, 16);
    fakePng.writeUInt32BE(32, 20);
    writeFileSync(join(tmp, "icons/icon16.png"), fakePng);
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify({
      manifest_version: 3,
      name: "Test",
      version: "1.0.0",
      minimum_chrome_version: "bad-ver",
      description: "x".repeat(140),
      background: { service_worker: "background.js" },
      icons: { "16": "icons/icon16.png" },
    }));
    const audit = validateExtensionFiles(tmp);
    assert.equal(audit.ok, false);
    assert.ok(audit.errors.some((e) => e.includes("minimum_chrome_version")));
    assert.ok(audit.errors.some((e) => e.includes("132")));
    assert.ok(audit.errors.some((e) => e.includes("尺寸不匹配")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
