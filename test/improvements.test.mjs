import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { buildZip, parseZip, validateExtensionFiles } from "../scripts/pack-extension.mjs";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/settings.js");
await import("../lib/errors.js");
await import("../lib/subs.js");
await import("../lib/notes.js");
await import("../lib/tts.js");
await import("../lib/captions.js");
await import("../lib/youtube-url.js");

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("1. pure-Node ZIP builder round-trips deflate and store entries with forward slashes and valid manifest", () => {
  const repeated = Buffer.from("hello tingyi ".repeat(400), "utf8");
  const small = Buffer.from("abc", "utf8");
  const zip = buildZip([
    { name: "tingyi\\nested\\text.txt", data: repeated },
    { name: "tingyi/small.png", data: small },
  ]);
  const parsed = parseZip(zip);
  assert.deepEqual(parsed.entries.map((e) => e.name), ["tingyi/nested/text.txt", "tingyi/small.png"]);
  assert.equal(parsed.entries[0].method, 8);
  assert.equal(parsed.entries[1].method, 0);
  assert.deepEqual(parsed.read("tingyi/nested/text.txt"), repeated);
  assert.deepEqual(parsed.read("tingyi/small.png"), small);

  const audit = validateExtensionFiles(rootDir);
  assert.equal(audit.ok, true, audit.errors.join("; "));
  assert.ok(audit.referenced.includes("manifest.json"));
  assert.ok(audit.referenced.includes("lib/errors.js"));
  assert.ok(audit.referenced.includes("page/hook.js"));
});

test("2. offscreen loaders (topics/whisper/kokoro) clear cached promises on failure and topics caches embeddings without NaN", async () => {
  const topicsSrc = readFileSync(resolve(rootDir, "offscreen/topics.js"), "utf8").replace(/^import\s+.*$/m, "");
  let loadCalls = 0;
  let embedCalls = 0;
  let onMsg = null;
  runInNewContext(topicsSrc, {
    Math,
    Map,
    String,
    Float32Array,
    env: { backends: { onnx: { wasm: {} } } },
    chrome: {
      runtime: {
        getURL: (p) => p,
        onMessage: { addListener: (fn) => { onMsg = fn; } },
      },
    },
    pipeline: async () => {
      loadCalls += 1;
      if (loadCalls === 1) throw new Error("transient network error");
      return async (text) => {
        embedCalls += 1;
        if (!text) return { data: new Float32Array([0, 0]) };
        return { data: new Float32Array([1, text.length]) };
      };
    },
  });
  const callTopics = (pairs) => new Promise((resolveDone) => onMsg({ type: "topics-offscreen", pairs }, {}, resolveDone));
  const first = await callTopics([["a", "b"]]);
  assert.equal(first.ok, false);
  const second = await callTopics([["one", "two"], ["two", "three"], ["", "three"]]);
  assert.equal(second.ok, true);
  assert.equal(loadCalls, 2);
  assert.equal(embedCalls, 4, "duplicate sentence 'two' and 'three' should be cached");
  assert.equal(second.scores[2], 0, "zero vector cosine should return 0 instead of NaN");
  assert.ok(second.scores.every((value) => Number.isFinite(value)));

  // Whisper loader also recovers after transient rejection.
  const whisperSrc = readFileSync(resolve(rootDir, "offscreen/whisper.js"), "utf8").replace(/^import\s+.*$/m, "");
  let whisperLoads = 0;
  let onWhisper = null;
  runInNewContext(whisperSrc, {
    atob,
    Uint8Array,
    Float32Array,
    Promise,
    String,
    Number,
    Array,
    env: { backends: { onnx: { wasm: {} } } },
    chrome: {
      runtime: {
        getURL: (p) => p,
        onMessage: { addListener: (fn) => { onWhisper = fn; } },
      },
    },
    pipeline: async () => {
      whisperLoads += 1;
      if (whisperLoads === 1) throw new Error("offline");
      return async () => ({ text: "hello world", chunks: [] });
    },
  });
  const pcmBase64 = Buffer.from(new Float32Array([0.1, 0.2]).buffer).toString("base64");
  const w1 = await new Promise((done) => onWhisper({ type: "asr-offscreen", audio: pcmBase64, language: "en" }, {}, done));
  assert.equal(w1.ok, false);
  const w2 = await new Promise((done) => onWhisper({ type: "asr-offscreen", audio: pcmBase64, language: "en" }, {}, done));
  assert.equal(w2.ok, true);
  assert.equal(w2.text, "hello world");
  assert.equal(whisperLoads, 2);
});

test("3. TingyiTTS fixes binary header offset, strips illegal XML control chars, and voice health supports TTL and self-healing", () => {
  const header = "X-RequestId:abc123\r\nContent-Type:audio/mpeg\r\nPath:audio\r\n";
  const headerBytes = Buffer.from(header, "latin1");
  const bodyBytes = Buffer.from([0xff, 0xf3, 0x44, 0x00]);
  const frame = Buffer.alloc(2 + headerBytes.length + bodyBytes.length);
  frame.writeUInt16BE(headerBytes.length, 0);
  headerBytes.copy(frame, 2);
  bodyBytes.copy(frame, 2 + headerBytes.length);

  const parsed = TingyiTTS.parseBinary(frame);
  assert.ok(parsed);
  assert.equal(parsed.headers["X-RequestId"], "abc123");
  assert.equal(parsed.headers["Content-Type"], "audio/mpeg");
  assert.equal(parsed.headers.Path, "audio");
  assert.deepEqual(Buffer.from(parsed.body), bodyBytes);

  const truncated = Buffer.from([0x00, 0x05, 0x41, 0x42]);
  assert.equal(TingyiTTS.parseBinary(truncated), null);

  const xml = TingyiTTS.ssml("zh-CN-'test'", "Hi\x00\x0B\x1F <world> & 'ok'");
  assert.doesNotMatch(xml, /[\x00-\x08\x0B\x0C\x0E-\x1F]/);
  assert.match(xml, /name='zh-CN-&apos;test&apos;'/);
  assert.match(xml, /Hi &lt;world&gt; &amp; &apos;ok&apos;/);

  const now = 1_700_000_000_000;
  TingyiLang.loadVoiceHealth({ failed: [] }, now);
  TingyiLang.markVoiceFailed("zh-CN-XiaoxiaoNeural", now);
  assert.equal(TingyiLang.voiceFailed("zh-CN-XiaoxiaoNeural", now + 1000), true);
  assert.equal(TingyiLang.voiceFailed("zh-CN-XiaoxiaoNeural", now + TingyiLang.VOICE_HEALTH_TTL_MS + 1), false);
  TingyiLang.markVoiceFailed("zh-CN-XiaoxiaoNeural", now);
  TingyiLang.clearVoiceFailed("zh-CN-XiaoxiaoNeural");
  assert.equal(TingyiLang.voiceFailed("zh-CN-XiaoxiaoNeural", now + 1000), false);
  TingyiLang.loadVoiceHealth({ failed: ["zh-CN-YunxiNeural"] }, now);
  assert.equal(TingyiLang.voiceFailed("zh-CN-YunxiNeural", now + 1000), true);
  TingyiLang.loadVoiceHealth({ failed: [] }, now);
});

test("4. multi.js excludes youtube-nocookie/youtu.be, isolates captured captions per page, and supports Bilibili dual tracks", async () => {
  const multiSrc = readFileSync(resolve(rootDir, "content/sites/multi.js"), "utf8");
  let started = false;
  runInNewContext(multiSrc, {
    location: { hostname: "www.youtube-nocookie.com", pathname: "/embed/abc", href: "https://www.youtube-nocookie.com/embed/abc" },
    window: new EventTarget(),
    document: { documentElement: { dataset: {} }, querySelectorAll: () => [], createElement: () => ({}) },
    TingyiEngine: { maybeStart() { started = true; } },
  });
  assert.equal(started, false);

  let adapter = null;
  const win = new EventTarget();
  const loc = {
    hostname: "www.udemy.com",
    pathname: "/course/demo/lecture/101",
    search: "",
    href: "https://www.udemy.com/course/demo/lecture/101",
  };
  runInNewContext(multiSrc, {
    URL,
    AbortSignal,
    setTimeout,
    clearTimeout,
    location: loc,
    window: win,
    chrome: { runtime: { getURL: (p) => p } },
    document: {
      title: "Neural Nets - Udemy",
      documentElement: { dataset: {} },
      head: { append() {} },
      createElement: () => ({}),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    TingyiSubs,
    TingyiLang,
    TingyiEngine: { maybeStart(a) { adapter = a; } },
  });
  assert.equal(adapter.title(), "Neural Nets");
  const msg = new Event("message");
  msg.source = win;
  msg.data = {
    source: "tingyi",
    type: "caption-file",
    url: "https://cdn.example.com/101.vtt",
    text: "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nLecture 101 line",
  };
  win.dispatchEvent(msg);
  const video = { textTracks: [], querySelectorAll: () => [], parentElement: null };
  const first = await adapter.loadCues(video, { targetLang: "zh-CN", sourceLang: "auto" });
  assert.equal(first?.cues?.[0]?.text, "Lecture 101 line");

  loc.pathname = "/course/demo/lecture/202";
  loc.href = "https://www.udemy.com/course/demo/lecture/202";
  const second = await adapter.loadCues(video, { targetLang: "zh-CN", sourceLang: "auto" });
  assert.equal(second, null, "captured captions from lecture 101 must not leak to lecture 202");

  const hookSrc = readFileSync(resolve(rootDir, "page/caption-hook.js"), "utf8");
  const posted = [];
  let responseTextReads = 0;
  function FakeXHR() { this.listeners = []; }
  FakeXHR.prototype.open = function () {};
  FakeXHR.prototype.send = function () {
    this.status = 200;
    this.listeners.forEach((fn) => fn.call(this));
  };
  FakeXHR.prototype.addEventListener = function (_type, fn) { this.listeners.push(fn); };
  Object.defineProperty(FakeXHR.prototype, "responseText", {
    get() {
      responseTextReads += 1;
      return "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi";
    },
  });
  const hookWin = {
    postMessage(data, origin) { posted.push({ data, origin }); },
  };
  runInNewContext(hookSrc, {
    URL,
    window: hookWin,
    location: { origin: "null" },
    XMLHttpRequest: FakeXHR,
  });
  const segmentXhr = new FakeXHR();
  segmentXhr.open("GET", "https://cdn.example.com/chunk-001.m4s");
  segmentXhr.send();
  assert.equal(responseTextReads, 0, "non-caption XHR should not read responseText");
  const subXhr = new FakeXHR();
  subXhr.open("GET", "https://cdn.example.com/sub.vtt");
  subXhr.send();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].origin, "*", "sandboxed null origin should fall back to *");
});

test("5. TingyiSubs decodes HTML/numeric entities safely, skips VTT NOTE, parses ASS, and exports SRT/VTT", () => {
  assert.equal(TingyiSubs.cleanCue("It&#39;s &apos;fine&apos; &#x26; &amp;lt;b&amp;gt;<i>ok</i>"), "It's 'fine' & &lt;b&gt;ok");

  const vtt = `WEBVTT

NOTE
00:00:00.000 --> 00:00:01.000
Should be ignored

00:00:01.000 --> 00:00:03.000
Don&#39;t panic.`;
  const vttCues = TingyiSubs.parseCaptionFile(vtt);
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].text, "Don't panic.");

  const ass = `[Script Info]
Title: Demo

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:05.50,0:00:08.00,Default,,0,0,0,,{\\an8}Second, with comma
Dialogue: 0,0:00:01.25,0:00:04.00,Default,,0,0,0,,First\\Nline`;
  const assCues = TingyiSubs.parseCaptionFile(ass);
  assert.equal(assCues.length, 2);
  assert.equal(assCues[0].start, 1.25);
  assert.equal(assCues[0].text, "First line");
  assert.equal(assCues[1].text, "Second, with comma");

  const segments = [
    { start: 0.5, end: 2.25, text: "Hello world", translated: "你好世界", correction: "世界你好" },
    { start: 3, end: 5, text: "Next line", translated: "下一句" },
  ];
  const srt = TingyiSubs.formatSrt(segments, "bilingual");
  assert.match(srt, /^1\n00:00:00,500 --> 00:00:02,250\n世界你好\nHello world\n\n2\n/);
  const srtTrans = TingyiSubs.formatSrt(segments, "translation");
  assert.doesNotMatch(srtTrans, /Hello world/);
  const vttOut = TingyiSubs.formatVtt(segments, "original");
  assert.match(vttOut, /^WEBVTT\n\n00:00:00\.500 --> 00:00:02\.250\nHello world/);
});

test("6. TingyiSettings hardens importPayload against null/array/malformed JSON and blocks extension stores", () => {
  assert.throws(() => TingyiSettings.importPayload("{broken json"), /格式无效/);
  assert.throws(() => TingyiSettings.importPayload('{"app":"tingyi","settings":null}'), /听译设置文件/);
  assert.throws(() => TingyiSettings.importPayload('{"app":"tingyi","settings":[]}'), /听译设置文件/);
  assert.throws(() => TingyiSettings.importPayload("x".repeat(500001)), /过大/);

  const store = TingyiSettings.siteAccessPlan("https://chromewebstore.google.com/detail/abc", false);
  assert.equal(store.blocked, true);
  assert.equal(store.restricted, true);
  assert.equal(store.needsRequest, false);

  const legacyStore = TingyiSettings.siteAccessPlan("https://chrome.google.com/webstore/category/extensions", false);
  assert.equal(legacyStore.blocked, true);
  assert.equal(legacyStore.restricted, true);

  const edgeStore = TingyiSettings.siteAccessPlan("https://microsoftedge.microsoft.com/addons/detail/abc", false);
  assert.equal(edgeStore.blocked, true);
  assert.equal(edgeStore.restricted, true);
});

test("7. background.js stops active system TTS and cleans state when owner tab closes or permissions are revoked", async () => {
  const bgSrc = readFileSync(resolve(rootDir, "background.js"), "utf8");
  let onMessage = null;
  let onTabRemoved = null;
  let onPermRemoved = null;
  let ttsStopped = 0;
  let unregistered = [];
  const store = { tingyiAllowed: ["https://example.com/*", "https://keep.com/*"] };
  runInNewContext(bgSrc, {
    URLSearchParams,
    AbortSignal,
    Date,
    Map,
    Set,
    Promise,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    importScripts() {},
    TingyiErrors,
    chrome: {
      storage: {
        local: {
          get: async (key) => ({ [key]: store[key] }),
          set: async (patch) => { Object.assign(store, patch); },
        },
        session: { set: async () => {} },
      },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => {},
        updateContentScripts: async () => {},
        unregisterContentScripts: async ({ ids }) => { unregistered.push(...ids); },
      },
      tts: {
        getVoices: (cb) => cb([{ voiceName: "Mock", lang: "zh-CN" }]),
        speak: (_text, opts) => { opts.onEvent({ type: "start" }); },
        stop: () => { ttsStopped += 1; },
      },
      tabs: {
        sendMessage: async () => {},
        onRemoved: { addListener: (fn) => { onTabRemoved = fn; } },
      },
      permissions: {
        onRemoved: { addListener: (fn) => { onPermRemoved = fn; } },
      },
      runtime: {
        onInstalled: { addListener: () => {} },
        onConnect: { addListener: () => {} },
        onMessage: { addListener: (fn) => { onMessage = fn; } },
      },
    },
  });

  await new Promise((done) => onMessage({ type: "ty-top-video" }, { tab: { id: 42 } }, done));
  const beforeClose = await new Promise((done) => onMessage({ type: "ty-may-iframe" }, { tab: { id: 42 } }, done));
  assert.equal(beforeClose.ok, false);

  await new Promise((done) => onMessage({ type: "system-tts-speak", text: "你好", lang: "zh-CN" }, { tab: { id: 42 }, frameId: 0 }, done));
  onTabRemoved(42);
  assert.equal(ttsStopped, 1, "closing tab should stop its active system TTS");
  const afterClose = await new Promise((done) => onMessage({ type: "ty-may-iframe" }, { tab: { id: 42 } }, done));
  assert.equal(afterClose.ok, true, "topVideoAt entry should be cleaned up on tab close");

  onPermRemoved({ origins: ["https://example.com/*"] });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(store.tingyiAllowed, ["https://keep.com/*"]);
  assert.equal(unregistered.length, 2);
  assert.ok(unregistered.some((id) => id.endsWith("m")));
});

test("8. TingyiNotes.safeFilename sanitizes illegal characters for note and subtitle exports", () => {
  assert.equal(TingyiNotes.safeFilename('Demo: AI / ML * "Part 1"?', "听译笔记", "pdf"), "Demo AI ML Part 1-听译笔记.pdf");
  assert.equal(TingyiNotes.safeFilename("   ...  ", "双语字幕", "srt"), "tingyi-双语字幕.srt");
  assert.ok(TingyiNotes.safeFilename("a".repeat(120), "听译笔记", "docx").length < 85);
});

test("9. TingyiSettings.parseGlossaryText handles batch delimiters, comments, case-insensitive updates and cap", () => {
  const existing = [{ source: "GPU", target: "图形处理器" }];
  const input = [
    "# comment line",
    "// another comment",
    "",
    "gpu = 显卡",
    "Transformer -> Transformer 模型",
    "attention\t注意力机制",
    "token：词元",
    "invalid line without delimiter",
  ].join("\n");
  const result = TingyiSettings.parseGlossaryText(input, existing, 80);
  assert.equal(result.added, 3);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.overflow, 0);
  assert.equal(result.glossary.length, 4);
  assert.equal(result.glossary.find((row) => row.source.toLowerCase() === "gpu")?.target, "显卡");

  const capped = TingyiSettings.parseGlossaryText("A=1\nB=2\nC=3", [], 2);
  assert.equal(capped.glossary.length, 2);
  assert.equal(capped.added, 2);
  assert.equal(capped.overflow, 1);
});

test("10. hook.js marks documentElement.dataset.tingyiHook and youtube.js reports HTTP 429 when no native cues exist", async () => {
  const hookSrc = readFileSync(resolve(rootDir, "page/hook.js"), "utf8");
  const doc = { documentElement: { dataset: {} }, querySelector: () => null };
  runInNewContext(hookSrc, {
    URL,
    Map,
    Set,
    setTimeout,
    clearTimeout,
    window: { postMessage() {} },
    document: doc,
    location: { href: "https://www.youtube.com/watch?v=sample12345", origin: "https://www.youtube.com", pathname: "/watch" },
    performance: { getEntriesByType: () => [] },
  });
  assert.equal(doc.documentElement.dataset.tingyiHook, "1");

  const ytSrc = readFileSync(resolve(rootDir, "content/sites/youtube.js"), "utf8");
  const win = new EventTarget();
  win.postMessage = () => {};
  let adapter = null;
  runInNewContext(ytSrc, {
    URL,
    window: win,
    location: { href: "https://www.youtube.com/watch?v=sample12345", pathname: "/watch" },
    setTimeout,
    clearTimeout,
    AbortSignal,
    TingyiCaptions,
    TingyiLang,
    TingyiSubs,
    TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(a) { adapter = a; } },
    fetch: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/youtubei/v1/player") {
        return Response.json({
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [{ languageCode: "en", kind: "", baseUrl: "https://www.youtube.com/api/timedtext?lang=en" }],
              audioTracks: [{ defaultCaptionTrackIndex: 0 }],
            },
          },
        });
      }
      return new Response("", { status: 429 });
    },
  });
  const emptyVideo = { textTracks: [], querySelectorAll: () => [] };
  await assert.rejects(() => adapter.loadCues(emptyVideo, { targetLang: "zh-CN", sourceLang: "auto" }), /限流/);
});
