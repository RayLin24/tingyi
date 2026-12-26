import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { parseZip, validateExtensionFiles } from "../scripts/pack-extension.mjs";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/settings.js");
await import("../lib/errors.js");
await import("../lib/subs.js");
await import("../lib/segment.js");
await import("../lib/translate.js");
await import("../lib/dubbing.js");
await import("../lib/notes.js");
await import("../lib/tts.js");
await import("../lib/ja-phoneme.js");
await import("../lib/captions.js");
await import("../lib/youtube-url.js");

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("1. Kokoro TTS serializes concurrent ONNX runs and offscreen.js waits for readiness event", async () => {
  const kokoroSrc = readFileSync(resolve(rootDir, "offscreen/kokoro-tts.js"), "utf8").replace(/^import\s+.*$/m, "");
  let activeRuns = 0;
  let maxConcurrent = 0;
  const listeners = new Map();
  const ctx = {
    Event,
    Uint8Array,
    btoa,
    Error,
    Promise,
    String,
    env: {},
    chrome: { runtime: { getURL: (p) => `chrome-extension://ext/${p}` } },
    kuromoji: {
      builder: () => ({
        build: (cb) => cb(null, { tokenize: (text) => [{ pronunciation: text }] }),
      }),
    },
    TingyiJaPhoneme: globalThis.TingyiJaPhoneme,
    KokoroTTS: {
      from_pretrained: async () => ({
        tokenizer: (phonemes) => ({ input_ids: [phonemes.length] }),
        generate_from_ids: async () => {
          activeRuns += 1;
          maxConcurrent = Math.max(maxConcurrent, activeRuns);
          await new Promise((r) => setTimeout(r, 25));
          activeRuns -= 1;
          return { toWav: () => new Uint8Array([82, 73, 70, 70]).buffer };
        },
      }),
    },
    addEventListener(name, fn) {
      listeners.set(name, [...(listeners.get(name) || []), fn]);
    },
    removeEventListener(name, fn) {
      listeners.set(name, (listeners.get(name) || []).filter((item) => item !== fn));
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) fn(event);
      return true;
    },
  };
  ctx.globalThis = ctx;

  // Register offscreen.js before kokoro-tts.js finishes evaluating (cold start).
  let onMessage = null;
  const offscreenSrc = readFileSync(resolve(rootDir, "offscreen/offscreen.js"), "utf8");
  ctx.chrome.runtime.onMessage = { addListener: (fn) => { onMessage = fn; } };
  ctx.setTimeout = setTimeout;
  ctx.clearTimeout = clearTimeout;
  runInNewContext(offscreenSrc, ctx);

  const pendingMsg = new Promise((done) => {
    onMessage({ type: "tts-offscreen", voice: "kokoro:jf_alpha", text: "キョウ" }, {}, done);
  });
  runInNewContext(kokoroSrc, ctx);
  const coldReply = await pendingMsg;
  assert.equal(coldReply.ok, true);
  assert.ok(coldReply.audio);

  const [a, b] = await Promise.all([
    ctx.TingyiKokoro.speak("キョウ", "kokoro:jf_alpha"),
    ctx.TingyiKokoro.speak("アシタ", "kokoro:jf_alpha"),
  ]);
  assert.ok(a.audio && b.audio);
  assert.equal(maxConcurrent, 1, "Kokoro ONNX inference must never run concurrently");
});

test("2. Whisper offscreen safely catches invalid audio, serializes inference, and disposes replaced models", async () => {
  const whisperSrc = readFileSync(resolve(rootDir, "offscreen/whisper.js"), "utf8").replace(/^import\s+.*$/m, "");
  let onMessage = null;
  let disposed = 0;
  let active = 0;
  let maxActive = 0;
  runInNewContext(whisperSrc, {
    Uint8Array,
    Float32Array,
    String,
    Number,
    Array,
    Error,
    Promise,
    atob,
    env: { backends: { onnx: { wasm: {} } } },
    chrome: {
      runtime: {
        getURL: (p) => p,
        onMessage: { addListener: (fn) => { onMessage = fn; } },
      },
    },
    pipeline: async (_task, modelName) => {
      const fn = async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return { text: modelName, chunks: [] };
      };
      fn.dispose = () => { disposed += 1; };
      return fn;
    },
  });

  const bad = await new Promise((done) => onMessage({ type: "asr-offscreen", audio: "!!!not-base64!!!", language: "en" }, {}, done));
  assert.equal(bad.ok, false);
  const misaligned = await new Promise((done) => onMessage({ type: "asr-offscreen", audio: Buffer.from([1, 2, 3]).toString("base64"), language: "en" }, {}, done));
  assert.equal(misaligned.ok, false);

  const pcm = Buffer.from(new Float32Array([0.1, 0.2]).buffer).toString("base64");
  const [en1, en2] = await Promise.all([
    new Promise((done) => onMessage({ type: "asr-offscreen", audio: pcm, language: "en" }, {}, done)),
    new Promise((done) => onMessage({ type: "asr-offscreen", audio: pcm, language: "en" }, {}, done)),
  ]);
  assert.equal(en1.ok, true);
  assert.equal(en2.ok, true);
  assert.equal(maxActive, 1);

  const ja = await new Promise((done) => onMessage({ type: "asr-offscreen", audio: pcm, language: "ja" }, {}, done));
  assert.equal(ja.ok, true);
  assert.equal(ja.text, "Xenova/whisper-small");
  assert.equal(disposed, 1, "switching Whisper models should dispose the previous pipeline");
});

test("3. TingyiLang preserves regional locales and normalizes underscore BCP-47 tags", () => {
  assert.equal(TingyiLang.migrateCode("zh-tw"), "zh-TW");
  assert.equal(TingyiLang.migrateCode("zh_TW"), "zh-TW");
  assert.equal(TingyiLang.migrateCode("zh-Hant"), "zh-TW");
  assert.equal(TingyiLang.migrateCode("zh-hk"), "zh-HK");
  assert.equal(TingyiLang.migrateCode("yue"), "zh-HK");
  assert.equal(TingyiLang.migrateCode("en-gb"), "en-GB");
  assert.equal(TingyiLang.migrateCode("pt-pt"), "pt-PT");

  assert.equal(TingyiLang.gtxCode("en_US"), "en");
  assert.equal(TingyiLang.gtxCode("fr_CA"), "fr");
  assert.equal(TingyiLang.gtxCode("es_419"), "es");
  assert.equal(TingyiLang.gtxCode("zh_TW"), "zh-TW");
  assert.equal(TingyiLang.gtxCode("zh_HK"), "yue");
  assert.match(TingyiLang.gtxCode("en_US"), /^[a-zA-Z-]{2,15}$/);
  assert.match(TingyiLang.gtxCode("es_419"), /^[a-zA-Z-]{2,15}$/);

  assert.equal(TingyiLang.translatorCode("en_US"), "en");
  assert.equal(TingyiLang.translatorCode("ja_JP"), "ja");
  assert.equal(TingyiLang.translatorCode("zh_TW"), "zh-Hant");
  assert.equal(TingyiLang.translatorCode("zh_HK"), "");
});

test("4. TingyiJaPhoneme prefers phonetic pronunciation, keeps palatal j glide, and handles unknown loanwords", () => {
  assert.equal(
    TingyiJaPhoneme.phonemizeReadings([
      { surface_form: "は", reading: "ハ", pronunciation: "ワ" },
      { surface_form: "へ", reading: "ヘ", pronunciation: "エ" },
    ]),
    "wae.",
  );
  assert.equal(TingyiJaPhoneme.moraToPhone("キョウ"), "kjoː");
  assert.equal(TingyiJaPhoneme.moraToPhone("リョウリ"), "rjoːri");
  assert.equal(TingyiJaPhoneme.moraToPhone("ウィキ"), "wiki");
  assert.equal(TingyiJaPhoneme.moraToPhone("ヴァイオリン"), "vaioriɴ");
  assert.equal(
    TingyiJaPhoneme.phonemizeReadings([{ surface_form: "ヴァイオリン" }, { surface_form: "ひらがな" }]),
    "vaioriɴçiragana.",
  );
});

test("5. TingyiSubs, TingyiSegment, and TingyiDubbing handle whitespace blank lines, code braces, skipTranslation SRT, simultaneous cues, and mixed-case domain terms", () => {
  const srtWithSpaces = "1\n00:00:01,000 --> 00:00:02,000\nUse const { a, b } = obj\n   \n2\n00:00:03,000 --> 00:00:04,000\nSecond line\n";
  const parsed = TingyiSubs.parseSrt(srtWithSpaces);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, "Use const { a, b } = obj");
  assert.equal(parsed[1].text, "Second line");

  const assWithDrawing = `[Script Info]
Title: Demo
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 100{\\p0}Hello {code}
`;
  const assCues = TingyiSubs.parseAss(assWithDrawing);
  assert.equal(assCues.length, 1);
  assert.equal(assCues[0].text, "Hello {code}");

  const srtPublished = TingyiSubs.formatSrt(
    [{ start: 0, end: 2, text: "神经网络从示例中学习。", original: "A neural network learns from examples." }],
    "translation",
    { skipTranslation: true },
  );
  assert.match(srtPublished, /神经网络从示例中学习。/);
  assert.doesNotMatch(srtPublished, /learns from examples/);

  const simultaneous = TingyiSegment.segmentCues([
    { start: 1, end: 3, text: "Speaker one." },
    { start: 1, end: 3.5, text: "Speaker two." },
    { start: 4, end: 6, text: "Next line." },
  ]);
  assert.equal(simultaneous.length, 2);
  assert.match(simultaneous[0].text, /Speaker one.*Speaker two/);

  const terms = TingyiDubbing.topicTerms(
    "In Python, Guido van Rossum designed the language.",
    "Python programming language tutorial with Guido van Rossum",
  );
  assert.ok(terms.some((item) => item.source === "Guido van Rossum"));
});

test("6. siteAccessPlan emits port-free Chrome match patterns and knownDubHost matches manifest.json", () => {
  const localPort = TingyiSettings.siteAccessPlan("http://localhost:8096/web/index.html", false);
  assert.equal(localPort.blocked, false);
  assert.equal(localPort.optional, true);
  assert.equal(localPort.pattern, "http://localhost/*");

  const ipv6 = TingyiSettings.siteAccessPlan("http://[::1]:8080/video", false);
  assert.equal(ipv6.blocked, true);

  assert.equal(TingyiSettings.knownDubHost("x.com"), true);
  assert.equal(TingyiSettings.knownDubHost("www.x.com"), false);
  assert.equal(TingyiSettings.knownDubHost("www.youtube-nocookie.com"), true);
  assert.equal(TingyiSettings.knownDubHost("sub.youtube-nocookie.com"), false);
  assert.equal(TingyiSettings.knownDubHost("www.udemy.com"), true);
});

test("7. TingyiTTS strips unpaired UTF-16 surrogates while preserving valid emoji pairs", () => {
  const validEmoji = "\uD83D\uDE00";
  const withLoneSurrogates = `A\uD800B${validEmoji}C\uDC00D`;
  const escaped = TingyiTTS.escapeXml(withLoneSurrogates);
  assert.equal(escaped, `AB${validEmoji}CD`);
});

test("8. page/hook.js triggerCaptions does not coalesce across different video IDs", async () => {
  const hookSrc = readFileSync(resolve(rootDir, "page/hook.js"), "utf8");
  let currentId = "videoAAAAAA";
  const posted = [];
  const win = new EventTarget();
  win.postMessage = (data) => posted.push(data);
  const player = {
    classList: { contains: () => false },
    loadModule() {},
    getOption(_mod, key) {
      if (key === "tracklist") return [{ languageCode: "en", vss_id: ".en" }];
      if (key === "track") return {};
      return null;
    },
    setOption(_mod, _key, track) {
      if (track?.languageCode) {
        const idAtCall = currentId;
        setTimeout(() => {
          win.fetch(`https://www.youtube.com/api/timedtext?v=${idAtCall}&lang=en&pot=tok_${idAtCall}`);
        }, idAtCall === "videoAAAAAA" ? 80 : 20);
      }
    },
    querySelector: () => null,
  };
  win.fetch = async (url) => ({
    ok: true,
    url: String(url),
    clone() {
      return { text: async () => JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: `line for ${url}` }] }] }) };
    },
  });
  runInNewContext(hookSrc, {
    URL,
    Event,
    EventTarget,
    Promise,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Date,
    JSON,
    RegExp,
    setTimeout,
    clearTimeout,
    window: win,
    location: {
      origin: "https://www.youtube.com",
      get href() { return `https://www.youtube.com/watch?v=${currentId}`; },
      get pathname() { return "/watch"; },
    },
    document: {
      documentElement: { dataset: {} },
      addEventListener() {},
      querySelector: (sel) => (sel === "#movie_player" ? player : null),
    },
    performance: { getEntriesByType: () => [] },
  });

  const dispatchTrigger = (id) => {
    const ev = new Event("message");
    ev.source = win;
    ev.data = { source: "tingyi-cs", type: "trigger-captions", videoId: id, track: { languageCode: "en" } };
    win.dispatchEvent(ev);
  };

  dispatchTrigger("videoAAAAAA");
  await new Promise((r) => setTimeout(r, 15));
  currentId = "videoBBBBBB";
  dispatchTrigger("videoBBBBBB");
  await new Promise((r) => setTimeout(r, 250));

  const resultsB = posted.filter((m) => m.type === "trigger-result" && m.videoId === "videoBBBBBB");
  assert.ok(resultsB.length >= 1, "Video B should receive its own trigger-result");
  assert.equal(resultsB[0].ok, true);
  assert.ok(resultsB[0].captured?.length >= 1, "Video B should trigger and capture its own captions");
});

test("9. TingyiNotes fixes PDF bullet wrapping, DOCX control chars, C++/.NET glossary matching, and Summarizer modelOverview", () => {
  const ctx = { measureText: (s) => ({ width: [...s].length * 10 }) };
  const wrapped = TingyiNotes.wrapCanvasLine(ctx, "• 这是一个很长的中文要点需要自动换行", 100);
  assert.ok(wrapped[0].startsWith("• 这"), `bullet must stay attached to text, got: ${JSON.stringify(wrapped)}`);
  assert.ok(wrapped.length >= 2);

  const docx = TingyiNotes.toDocx("# 笔记\n\n测试\x00\x0B\x1F内容\uD800完成", "笔记");
  const parsedZip = parseZip(Buffer.from(docx));
  const xml = parsedZip.read("word/document.xml").toString("utf8");
  assert.doesNotMatch(xml, /[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF]/);
  assert.match(xml, /测试内容完成/);

  const segments = [];
  for (let i = 0; i < 40; i += 1) {
    segments.push({
      start: i * 10,
      end: i * 10 + 9,
      text: i % 2 === 0 ? "Learn C++ and .NET and C# today." : "这里讲中文GPU加速训练模型。",
      source: i % 2 === 0 ? "Learn C++ and .NET and C# today." : "这里讲中文GPU加速训练模型。",
    });
  }
  const study = TingyiNotes.buildStudy(segments, [
    { source: "C++", target: "C++ 语言" },
    { source: "C#", target: "C# 语言" },
    { source: ".NET", target: ".NET 平台" },
    { source: "GPU", target: "显卡" },
  ]);
  assert.equal(study.ok, true);
  const matchedSources = study.terms.map((t) => t.source).sort();
  assert.deepEqual(matchedSources, [".NET", "C#", "C++", "GPU"]);

  const md = TingyiNotes.toMarkdown({
    ok: true,
    method: "summarizer",
    overview: "",
    excerpt: "",
    modelOverview: "本视频介绍了反向传播的核心推导。",
    chapters: [{ start: 0, end: 120, title: "梯度下降", bullets: ["按梯度方向更新参数。"] }],
    terms: [],
  }, "测试");
  assert.match(md, /## 概要\n\n本视频介绍了反向传播的核心推导。/);
});

test("10. youtube-url rejects reserved non-ID segments, keeps toolsLeft in bounds, and pack validator checks rules/imports", () => {
  assert.equal(TingyiYoutubeUrl.videoIdFromHref("https://www.youtube.com/embed/videoseries?list=PL123"), "");
  assert.equal(TingyiYoutubeUrl.videoIdFromHref("https://www.youtube.com/live/streams"), "");

  const placed = TingyiYoutubeUrl.embedFloatPosition(
    { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 },
    { obstacles: [{ left: 200, top: 150, right: 320, bottom: 200 }] },
  );
  assert.ok(placed.toolsLeft >= 8, `toolsLeft should stay inside video bounds, got ${placed.toolsLeft}`);

  const audit = validateExtensionFiles(rootDir);
  assert.equal(audit.ok, true, audit.errors.join("; "));
  assert.ok(audit.referenced.includes("lib/vendor/transformers.min.js"));
  assert.ok(audit.referenced.includes("lib/kokoro/kokoro.web.js"));
  assert.ok(audit.referenced.includes("lib/vendor/ort-wasm-simd.wasm"));
});
