import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildZip,
  collectReferencedFiles,
  parseZip,
  validateExtensionFiles,
} from "../scripts/pack-extension.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function readRepo(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}

function loadSandbox(files, extra = {}) {
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    crypto: globalThis.crypto,
    ...extra,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  for (const file of files) {
    vm.runInNewContext(readRepo(file), sandbox, { filename: file });
  }
  return sandbox;
}

// Suite 1: Background, Offscreen, and Settings (#1-#10)
test("Suite 1 (#1-#10): background allow-origin/Retry-After, offscreen guards, Whisper langs, and settings normalization", async () => {
  // #1-#5: background.js message validation & translatePublic Retry-After HTTP-date
  let runtimeListener = null;
  let installedListener = null;
  let startupListener = null;
  let registered = [];
  let permissionsGranted = false;
  let fetchResponder = null;
  const bg = loadSandbox(["background.js"], {
    importScripts: () => {},
    fetch: (url, opts) => fetchResponder(url, opts),
    TingyiTTS: { synthesize: async () => "AA==" },
    TingyiDRM: { TOKEN: "t", VERSION: "v", token: () => "tok" },
    TingyiLang: {
      unsupportedVoiceError: () => false,
      markVoiceFailed: () => {},
      clearVoiceFailed: () => {},
      failedVoiceList: () => [],
      loadVoiceHealth: () => {},
    },
    TingyiErrors: { friendly: (e, fb) => (typeof e === "string" ? e : e?.message || fb) },
    chrome: {
      runtime: {
        id: "ext-id",
        getURL: (p) => `chrome-extension://ext-id/${p}`,
        getContexts: async () => [],
        onMessage: { addListener: (fn) => { runtimeListener = fn; } },
        onConnect: { addListener: () => {} },
        onInstalled: { addListener: (fn) => { installedListener = fn; } },
        onStartup: { addListener: (fn) => { startupListener = fn; } },
        sendMessage: async () => ({ ok: true }),
      },
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {},
        },
      },
      permissions: {
        contains: async () => permissionsGranted,
        onRemoved: { addListener: () => {} },
      },
      scripting: {
        getRegisteredContentScripts: async () => registered,
        registerContentScripts: async (items) => { registered.push(...items); },
        unregisterContentScripts: async () => {},
        executeScript: async () => {},
        insertCSS: async () => {},
      },
      tabs: {
        onRemoved: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
        sendMessage: async () => {},
        get: async () => ({ id: 1, url: "https://example.com/v" }),
      },
      tts: {
        getVoices: (cb) => cb([{ voiceName: "TestVoice", lang: "zh_CN", remote: false }]),
        stop: () => {},
        speak: () => {},
      },
      offscreen: {
        createDocument: async () => {},
        closeDocument: async () => {},
      },
    },
  });

  assert.equal(typeof installedListener, "function");
  assert.equal(typeof startupListener, "function");

  const askBg = (message, sender = { id: "ext-id", url: "chrome-extension://ext-id/popup/popup.html" }) =>
    new Promise((resolve) => {
      const handled = runtimeListener(message, sender, resolve);
      if (!handled) resolve(undefined);
    });

  // #1: reject external sender, invalid pattern, and ungranted permission
  const badSender = await askBg({ type: "allow-origin", pattern: "https://example.com/*" }, { id: "other", url: "https://evil.com" });
  assert.equal(badSender.ok, false);
  const badPattern = await askBg({ type: "allow-origin", pattern: "<all_urls>" });
  assert.equal(badPattern.ok, false);
  permissionsGranted = false;
  const ungranted = await askBg({ type: "allow-origin", pattern: "https://example.com/*" });
  assert.equal(ungranted.ok, false);

  // #3: system-voices normalizes underscores to hyphens
  const voices = await askBg({ type: "system-voices" });
  assert.equal(Array.isArray(voices), true);
  assert.equal(voices[0].lang, "zh-CN");

  // #2: translate-public rejects non-string and handles HTTP-date Retry-After on 429
  const nonStr = await askBg({ type: "translate-public", text: 12345, source: "en", target: "zh-CN" });
  assert.equal(nonStr.ok, false);
  const futureDate = new Date(Date.now() + 90_000).toUTCString();
  fetchResponder = async () => ({
    ok: false,
    status: 429,
    headers: { get: (k) => (k.toLowerCase() === "retry-after" ? futureDate : null) },
    text: async () => "rate limited",
  });
  const limited = await askBg({ type: "translate-public", text: "Hello world", source: "en", target: "zh-CN" });
  assert.equal(limited.ok, false);
  assert.match(limited.error, /限流/);

  // #6: Kokoro validates voice format, membership, and empty ids
  const kokoroSrc = readRepo("offscreen/kokoro-tts.js").replace(/^import\s+.*$/gm, "");
  const fakeTts = {
    voices: { jf_alpha: {} },
    tokenizer: () => ({ input_ids: { dims: [1, 2], data: new BigInt64Array([0n, 0n]) } }),
  };
  const kBox = {
    console,
    TextEncoder,
    TextDecoder,
    URL,
    Promise,
    Uint8Array,
    DataView,
    ArrayBuffer,
    Int16Array,
    Float32Array,
    BigInt64Array,
    btoa: globalThis.btoa,
    TingyiJaPhoneme: { phonemizeReadings: () => "a." },
    KokoroTTS: { from_pretrained: async () => fakeTts },
    env: { backends: { onnx: { wasm: {} } } },
    kuromoji: { builder: () => ({ build: (cb) => cb(null, { tokenize: () => [{ reading: "ア" }] }) }) },
    chrome: { runtime: { getURL: (p) => p } },
  };
  kBox.globalThis = kBox;
  vm.runInNewContext(kokoroSrc, kBox, { filename: "offscreen/kokoro-tts.js" });
  await assert.rejects(() => kBox.TingyiKokoro.speak("こんにちは", "../evil"), /不支持的本机日语音色/);
  await assert.rejects(() => kBox.TingyiKokoro.speak("こんにちは", "jf_missing"), /不支持的本机日语音色/);
  await assert.rejects(() => kBox.TingyiKokoro.speak("こんにちは", "jf_alpha"), /没有读出有效的日语音素/);

  // #8: Whisper maps extended catalog languages to transformers.js-supported names
  const whisperSrc = readRepo("offscreen/whisper.js");
  for (const pair of ['fil: "tagalog"', 'tl: "tagalog"', 'yue: "chinese"', 'my: "myanmar"', 'jv: "javanese"', 'si: "sinhala"']) {
    assert.ok(whisperSrc.includes(pair), `missing whisper lang mapping ${pair}`);
  }

  // #9 & #10: Settings clamp, normalize allowlist, import BOM/version, trailing DNS dot, glossary parser
  const sBox = loadSandbox(["lib/catalog.js", "lib/languages.js", "lib/settings.js"]);
  const { normalize, importPayload, knownDubHost, siteAccessPlan, parseGlossaryText } = sBox.TingyiSettings;

  const norm = normalize({
    original: null,
    dubbed: "",
    subtitleSize: true,
    targetLang: "auto",
    sourceLang: "xx-INVALID",
    extraSneakyKey: "nope",
    glossary: [
      { source: "GPU", target: "显卡" },
      { source: "gpu", target: "重复忽略" },
      { source: "x".repeat(150), target: "y".repeat(150) },
    ],
  });
  assert.equal(norm.original, 20);
  assert.equal(norm.dubbed, 100);
  assert.equal(norm.subtitleSize, 18);
  assert.equal(norm.targetLang, "zh-CN");
  assert.equal(norm.sourceLang, "auto");
  assert.equal("extraSneakyKey" in norm, false);
  assert.equal(norm.glossary.length, 2);
  assert.equal(norm.glossary[0].target, "显卡");
  assert.equal(norm.glossary[1].source.length, 100);

  const bomJson = "\uFEFF" + JSON.stringify({ app: "tingyi", version: 1, settings: { targetLang: "ja-JP", glossary: [{ source: "LLM", target: "大模型" }] } });
  const imported = importPayload(bomJson);
  assert.equal(imported.targetLang, "ja-JP");
  assert.throws(() => importPayload(JSON.stringify({ app: "tingyi", version: 2, settings: {} })));

  assert.equal(knownDubHost("www.youtube.com."), true);
  assert.equal(siteAccessPlan("https://www.youtube.com./watch?v=abc", false).known, true);
  assert.equal(siteAccessPlan("https://chromewebstore.google.com./detail/abc", false).restricted, true);

  const parsedGloss = parseGlossaryText(
    "A == B\t等式\nFirst -> 第一\nSecond = 第二\nFirst = 更新第一\nOld = 新",
    [{ source: "Old", target: "旧" }],
    80,
  );
  assert.equal(parsedGloss.added, 3);
  assert.equal(parsedGloss.updated, 1);
  assert.equal(parsedGloss.glossary[0].source, "A == B");
  assert.equal(parsedGloss.glossary[0].target, "等式");
  assert.equal(parsedGloss.glossary[1].source, "First");
  assert.equal(parsedGloss.glossary[1].target, "更新第一");
  assert.equal(parsedGloss.glossary[2].source, "Second");
  assert.equal(parsedGloss.glossary[2].target, "第二");
  assert.equal(parsedGloss.glossary[3].source, "Old");
  assert.equal(parsedGloss.glossary[3].target, "新");
});

// Suite 2: YouTube, Captions, Multi-site, Local Player, Notes Page (#11-#30)
test("Suite 2 (#11-#30): YouTube URLs, caption parsing, declarative caption hook, multi-site, local player, and notes UI", () => {
  // #12: live_stream reserved ID
  const ytBox = loadSandbox(["lib/youtube-url.js"]);
  assert.equal(ytBox.TingyiYoutubeUrl.videoIdFromHref("https://www.youtube.com/embed/live_stream?channel=UC123"), "");
  assert.equal(ytBox.TingyiYoutubeUrl.videoIdFromHref("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");

  // #18 & #19: extractAssigned + srv3 interleaved bare text + required start attr + prev.end clamp
  const capBox = loadSandbox(["lib/subs.js", "lib/captions.js"]);
  const { parseTimedText, extractAssigned, tracksFromPlayer } = capBox.TingyiCaptions;

  const html = `var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=1","languageCode":"en"}]}}};`;
  assert.equal(tracksFromPlayer(extractAssigned(html, "ytInitialPlayerResponse")).length, 1);

  const srv3 = `<timedtext><body><p t="1000" d="2000">Intro <s>word</s> outro</p><p t="500" d="100">Overlap</p></body></timedtext>`;
  const cuesSrv3 = parseTimedText(srv3);
  assert.equal(cuesSrv3[0].text, "Intro word outro");
  assert.ok(cuesSrv3[0].end >= cuesSrv3[0].start);

  const classicXml = `<transcript><text dur="1">Missing start</text><text start="2.0" dur="1.5">Valid line</text></transcript>`;
  const cuesXml = parseTimedText(classicXml);
  assert.equal(cuesXml.length, 1);
  assert.equal(cuesXml[0].text, "Valid line");

  // #20: manifest.json registers declarative document_start MAIN-world page/caption-hook.js
  const manifest = JSON.parse(readRepo("manifest.json"));
  const capHookEntry = manifest.content_scripts.find((entry) => (entry.js || []).includes("page/caption-hook.js"));
  assert.ok(capHookEntry, "missing declarative page/caption-hook.js content_scripts entry");
  assert.equal(capHookEntry.run_at, "document_start");
  assert.equal(capHookEntry.world, "MAIN");
  assert.ok(readRepo("page/caption-hook.js").includes("sourceUrl"));

  // #21-#24: multi.js static sanity (site hoisted, Bilibili credentials omit & -101, X controls: [])
  const multiSrc = readRepo("content/sites/multi.js");
  assert.ok(multiSrc.indexOf("const site = profile()") < multiSrc.indexOf('window.addEventListener("message"'));
  assert.ok(multiSrc.includes('credentials: "omit"'));
  assert.ok(multiSrc.includes("-101"));
  assert.ok(multiSrc.includes("controls: []"));

  // #25-#30: local player fullscreen & 10MB cap + notes page WCAG AA / aria-busy / disabled buttons
  const playerHtml = readRepo("local/player.html");
  const playerJs = readRepo("local/player.js");
  assert.ok(playerHtml.includes("data-fullscreen"));
  assert.ok(playerJs.includes("MAX_SUBTITLE_BYTES"));
  assert.ok(playerJs.includes("pagehide"));

  const notesHtml = readRepo("local/notes.html");
  const notesJs = readRepo("local/notes.js");
  assert.ok(notesHtml.includes("#147a43"));
  assert.ok(notesHtml.includes("viewport"));
  assert.ok(/data-pdf[^>]*disabled/.test(notesHtml));
  assert.ok(/data-word[^>]*disabled/.test(notesHtml));
  assert.ok(notesJs.includes("aria-busy"));
});

// Suite 3: Subs, Segment, Translate, and Dubbing (#31-#50)
test("Suite 3 (#31-#50): subtitle parsing, segmentation, translation caching/context, and dubbing rules", async () => {
  const box = loadSandbox([
    "lib/catalog.js",
    "lib/languages.js",
    "lib/subs.js",
    "lib/segment.js",
    "lib/translate.js",
    "lib/dubbing.js",
  ]);
  const { parseSrt, parseVtt, parseAss, parseCueJson } = box.TingyiSubs;
  const { speechRate, segmentCues, alignOriginal, subtitleFrames, narrationPauses } = box.TingyiSegment;
  const { translateLines, protectLines, restore } = box.TingyiTranslate;
  const { collapseStutter, speechText, validate, topicTerms, createSession } = box.TingyiDubbing;

  // #31: preserve < and > comparison operators in cleanCue
  const mathSrt = parseSrt("1\n00:00:01,000 --> 00:00:03,000\nIf x < 5 and y > 2 then <b>ok</b>\n");
  assert.equal(mathSrt[0].text, "If x < 5 and y > 2 then ok");

  // #32: clamp inline timestamps inside cue bounds
  const vttWords = parseVtt("WEBVTT\n\n00:00:05.000 --> 00:00:07.000\n<00:00:01.000>Early <00:00:09.000>Late\n");
  assert.ok(vttWords[0].words.every((w) => w.start >= 5 && w.end <= 7 && w.end >= w.start));

  // #33: multi-tag ASS drawing block stripped
  const ass = `[Script Info]\nTitle: T\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\an7\\p1}m 0 0 l 50 50{\\p0}Visible text\n`;
  assert.equal(parseAss(ass)[0].text, "Visible text");

  // #34: parseCueJson rejects non-objects and non-finite timings
  assert.deepEqual(parseCueJson([null, "bad", { start: NaN, end: 2, text: "x" }, { start: 1, end: 2, text: "good" }]).map((c) => c.text), ["good"]);

  // #35 & #36: speechRate finite clamp & CJK corner brackets in splitCue
  assert.equal(speechRate({ start: 0, end: 2 }, null, 0, 1, 0, 10), 1);
  assert.ok(speechRate({ start: 0, end: 2 }, null, 0, 1, NaN, 10) >= 0.5);
  const cjkBracketSegs = segmentCues([
    { start: 0, end: 2, text: "他说「好了。」" },
    { start: 2.1, end: 4, text: "然后继续前进。" },
  ]);
  assert.equal(cjkBracketSegs.length, 2);

  // #37 & #38: alignOriginal cleans noise & simultaneous cue dedup
  const targets = [{ start: 0, end: 3, text: "你好" }];
  alignOriginal(targets, [{ start: 0, end: 3, text: "[Music] Hello" }]);
  assert.equal(targets[0].original, "Hello");
  const dupSegs = segmentCues([
    { start: 1, end: 3, text: "Same line." },
    { start: 1, end: 3, text: "Same line." },
  ]);
  assert.equal(dupSegs.length, 1);

  // #40: subtitleFrames (pageBreaks) & narrationPauses zero-total safety
  const pages = subtitleFrames({ start: 0, end: 4, text: "A long sentence here.", translated: "这是一句很长的中文翻译用来测试分页逻辑。" }, 120, 18, 10, true);
  assert.ok(pages.length >= 1);
  assert.equal(narrationPauses(pages, null), null);
  const sampleRate = 1000;
  const bufData = new Float32Array(2000);
  bufData.fill(0.5, 0, 500);
  bufData.fill(0.5, 1000, 1500);
  assert.equal(narrationPauses([{ translated: "" }, { translated: "" }], {
    numberOfChannels: 1,
    sampleRate,
    length: bufData.length,
    duration: 2,
    getChannelData: () => bufData,
  }), null);

  // #42 & #44: glossary-aware cache key & preserving existing {{0}} + full-width digits
  const prot = protectLines(["Use {{0}} with GPU"], [{ source: "GPU", target: "显卡" }]);
  assert.equal(prot.texts[0], "Use {{0}} with {{1}}");
  assert.equal(restore(prot.texts[0].replace("{{1}}", "｛｛１｝｝"), prot.maps[0]), "Use {{0}} with 显卡");
  let callCount = 0;
  const cache = new Map();
  const translateText = async (text) => { callCount += 1; return text.replace("Hello", "你好"); };
  const r1 = await translateLines(["Hello GPU"], { source: "en", target: "zh-CN", glossary: [{ source: "GPU", target: "显卡" }], cache, translateText });
  const r2 = await translateLines(["Hello GPU"], { source: "en", target: "zh-CN", glossary: [{ source: "GPU", target: "图形处理器" }], cache, translateText });
  assert.equal(r1[0], "你好 显卡");
  assert.equal(r2[0], "你好 图形处理器");
  assert.equal(callCount, 2);

  // #47-#50: dubbing deduplication, isChinese, hex speechText, non-Latin passthrough, scaled numbers
  assert.equal(collapseStutter("仔细看看"), "仔细看看");
  assert.equal(collapseStutter("高高兴兴"), "高高兴兴");
  assert.equal(collapseStutter("好啦好啦好啦好啦"), "好啦");
  assert.ok(speechText("0x10 bytes", "zh-CN").includes("0x10"));
  assert.ok(speechText("0x10 bytes", "zh-TW").includes("0x10"));
  const rowOf = (source) => ({ source, input: source, map: [], natural: true });
  assert.equal(validate(rowOf("こんにちは世界"), "こんにちは世界", "zh-CN"), "");
  assert.equal(validate(rowOf("こんにちは世界"), "こんにちは世界", "en-US"), "");
  assert.equal(validate(rowOf("It is 50% faster"), "速度快了百分之五十", "zh-CN"), "速度快了百分之五十");
  assert.equal(validate(rowOf("Over 2.5 million users"), "超过 250 万用户", "zh-CN"), "超过 250 万用户");
  assert.equal(validate(rowOf("Use {{name}} here"), "这里用 {{name}}", "zh-CN"), "这里用 {{name}}");
  assert.equal(validate(rowOf("Do not touch it"), "别碰它", "zh-CN"), "别碰它");
  assert.equal(topicTerms("Baking bread in the oven", "How to bake bread").length, 0);

  // Session closed check
  const session = createSession({
    segments: [{ text: "Hello world" }],
    source: "en-US",
    target: "zh-CN",
    local: async () => "你好世界",
    online: async () => "你好世界",
  });
  session.close();
  assert.equal(await session.get(0), null);
});

// Suite 4: ASR, Japanese Phonemes, TTS, Languages, and Errors (#51-#60)
test("Suite 4 (#51-#60): ASR peak trim, cross-token ja-phoneme, TTS close code precedence, language aliases, and error classification", async () => {
  const box = loadSandbox([
    "lib/catalog.js",
    "lib/languages.js",
    "lib/errors.js",
    "lib/asr.js",
    "lib/ja-phoneme.js",
    "lib/drm.js",
    "lib/tts.js",
  ]);

  // #56: trimSilence peak-scans 10ms windows so 100Hz sine wave crossing zero at window edges is NOT trimmed away
  const rate = 16000;
  const samples = new Float32Array(rate); // 1 second
  for (let i = 0; i < samples.length; i += 1) {
    // 100Hz sine wave: sin(2*pi*100*i/16000) is EXACTLY 0 at every 160-sample (10ms) boundary!
    samples[i] = 0.25 * Math.sin((2 * Math.PI * 100 * i) / rate);
  }
  const trimmed = box.TingyiASR.trimSilence(samples, rate);
  assert.ok(trimmed && trimmed.samples.length === rate, "100Hz sine wave zero-crossings must not be trimmed as silence");

  // #57: cross-token gemination, o+u long vowel, "*" fallback, and Japanese punctuation
  const { phonemizeReadings } = box.TingyiJaPhoneme;
  assert.equal(phonemizeReadings([{ reading: "イッ" }, { reading: "タ" }]), "itta.");
  assert.equal(phonemizeReadings([{ reading: "ヨ" }, { reading: "ウ" }]), "joː.");
  assert.equal(phonemizeReadings([{ surface_form: "は", reading: "ハ", pronunciation: "*" }]), "ha.");
  assert.equal(
    phonemizeReadings([{ reading: "コンニチハ" }, { surface_form: "、" }, { reading: "ゲンキ" }, { surface_form: "？" }]),
    "koɴniʨiha,geɴki?",
  );
  assert.equal(phonemizeReadings([{ surface_form: "。" }]), "");

  // #58: TTS rejects missing voice, control-char-only text, and lets onclose 1007 beat generic onerror
  const ttsBox = loadSandbox(["lib/drm.js", "lib/tts.js"], {
    WebSocket: class MockWebSocket {
      constructor() {
        setTimeout(() => {
          this.onerror?.(new Event("error"));
          setTimeout(() => this.onclose?.({ code: 1007, reason: "Unsupported voice" }), 5);
        }, 5);
      }
      close() {}
      send() {}
    },
  });
  await assert.rejects(() => ttsBox.TingyiTTS.synthesize("Hello", ""), /音色/);
  await assert.rejects(() => ttsBox.TingyiTTS.synthesize("\x00\uD800", "zh-CN-XiaoxiaoNeural"), /文本/);
  await assert.rejects(() => ttsBox.TingyiTTS.synthesize("Hello", "zh-CN-BadVoice"), /1007/);

  // #59: TingyiLang aliases, gtxCode validation, cross-gender fallback, case-insensitive isAuto
  const { family, sameLanguage, gtxCode, fallbackVoice, markVoiceFailed, clearVoiceFailed, byCode, labelOf } = box.TingyiLang;
  assert.equal(family("no"), "nb");
  assert.equal(sameLanguage("no", "nb-NO"), true);
  assert.equal(sameLanguage("tl", "fil-PH"), true);
  assert.equal(sameLanguage("iw", "he-IL"), true);
  assert.equal(sameLanguage("in", "id-ID"), true);
  assert.equal(gtxCode("en.vtt"), "auto");
  assert.equal(gtxCode("und"), "auto");
  assert.equal(labelOf(" AUTO "), "Auto-detect");

  const koVoices = byCode("ko-KR").voices;
  const koFemales = koVoices.filter((v) => v.gender === "female");
  koFemales.forEach((v) => markVoiceFailed(v.id));
  const crossFallback = fallbackVoice({ targetLang: "ko-KR", gender: "female", voice: koFemales[0].id });
  assert.equal(koVoices.find((v) => v.id === crossFallback)?.gender, "male");
  koFemales.forEach((v) => clearVoiceFailed(v.id));

  // #60: TingyiErrors DOMException name, MV3 disconnect, 1007, QuotaExceeded, 401/403, 1006, bare numeric code
  const { friendly } = box.TingyiErrors;
  assert.equal(friendly({ name: "AbortError", message: "aborted" }), "请求超时，请稍后重试");
  assert.equal(friendly({ name: "TimeoutError", message: "timed" }), "请求超时，请稍后重试");
  assert.equal(friendly({ name: "QuotaExceededError", message: "disk full" }), "存储空间不足，请清理后重试");
  assert.equal(friendly("Could not establish connection. Receiving end does not exist."), "扩展连接已断开，请刷新页面后重试");
  assert.equal(friendly("1007 Unsupported voice"), "当前音色暂不可用，请切换其他音色");
  assert.equal(friendly("HTTP 403 Forbidden"), "服务拒绝访问，请稍后重试");
  assert.equal(friendly("1006"), "语音连接已中断，请稍后重试");
  assert.equal(friendly("404", "自定义兜底"), "自定义兜底");
  assert.equal(friendly("1008", "自定义兜底"), "自定义兜底");
});

// Suite 5: Controls, Popup, and Panel CSS (#61-#70)
test("Suite 5 (#61-#70): controls ARIA/search/a11y, popup guards, and panel.css isolation", () => {
  const controlsSrc = readRepo("content/controls.js");
  assert.ok(controlsSrc.includes('"自动识别 自动检测 auto".includes(q)'));
  assert.ok(controlsSrc.includes('role="dialog" aria-modal="true"'));
  assert.ok(controlsSrc.includes('aria-haspopup="dialog"'));
  assert.ok(controlsSrc.includes('aria-valuetext'));
  assert.ok(controlsSrc.includes("data-sheet-status") || controlsSrc.includes("sheetStatus"));
  assert.ok(controlsSrc.includes("trapTab"));
  assert.ok(controlsSrc.includes("previewCtx.close?.()"));

  const popupSrc = readRepo("popup/popup.js");
  assert.ok(popupSrc.includes("MAX_IMPORT_BYTES"));
  assert.ok(popupSrc.includes("正在停止…"));
  assert.ok(popupSrc.includes("停止失败"));
  assert.ok(popupSrc.includes("currentWindowId"));
  assert.ok(popupSrc.includes('window.addEventListener("pagehide"'));

  const css = readRepo("content/panel.css");
  assert.ok(css.includes("word-spacing: normal;"));
  assert.ok(css.includes("button.ty-btn:focus-visible"));
  assert.ok(css.includes(".ty-badge.ty-retryable button:focus-visible"));
  assert.ok(css.includes(".ty-badge.ty-retryable::before { margin: 0; }"));
  assert.ok(css.includes(".ty-popup .ty-action kbd { display: none; }"));
  assert.ok(!css.includes(".ty-overlay .ty-action kbd"));
  assert.ok(css.includes("height: 16px;") && css.includes("margin-top: -6px;"));
  assert.ok(css.includes(".ty-sheet-status"));
});

// Suite 6: Notes Export, Packaging, Repo Check, and CI (#71-#90)
test("Suite 6 (#71-#90): notes edge cases, H3/A4 PDF/DOCX/filename safety, ZIP bounds/root layout, and CI config", () => {
  const box = loadSandbox(["lib/notes.js"]);
  const { clock, buildStudy, condenseStudy, toMarkdown, markdownToHtml, toDocx, toWordHtml, jpegPagesToPdf, safeFilename } = box.TingyiNotes;

  // #71: non-finite clock
  assert.equal(clock(Infinity), "0:00");
  assert.equal(clock(NaN), "0:00");
  assert.equal(clock(-5), "0:00");
  assert.equal(clock(3661), "1:01:01");

  // #72: buildStudy filters chatter on .source and non-finite timings
  const studyBad = buildStudy([
    { start: 0, end: 10, text: "欢迎回来", source: "Thanks for watching and subscribe to my channel" },
    { start: NaN, end: 400, text: "无效时间" },
  ], []);
  assert.equal(studyBad.ok, false);

  // #73: finishSentence preserves Latin period instead of appending Chinese 。
  const enStudy = {
    ok: true,
    chapters: [{ start: 0, end: 200, title: "Intro", bullets: ["Neural networks learn representations"] }],
  };
  condenseStudy(enStudy);
  assert.equal(enStudy.chapters[0].bullets[0], "Neural networks learn representations.");

  // #74 & #75 & #80: toMarkdown flattening, missing fields, H3 across HTML & DOCX, leading blank trim
  const md = toMarkdown({
    ok: true,
    overview: "概览",
    chapters: [{ start: 0, end: 10, title: "第一\n节", bullets: ["要点\n一"] }],
    terms: [{ source: "GPU\n1", target: "显卡\n1" }, { source: "Empty", target: "   " }],
  }, "标题\n换行");
  assert.ok(md.startsWith("# 标题 换行\n"));
  assert.ok(md.includes("## 0:00 第一 节"));
  assert.ok(md.includes("- 要点 一"));
  assert.ok(md.includes("- GPU 1 → 显卡 1"));
  assert.ok(!md.includes("Empty"));

  const html = markdownToHtml("\n\n# 主标题\n### 小节标题\n- 项目一\n段落");
  assert.ok(html.includes("<h1>主标题</h1>"));
  assert.ok(html.includes("<h3>小节标题</h3>"));
  assert.ok(html.includes("<ul><li>项目一</li></ul>"));
  assert.ok(html.includes("<p>段落</p>"));

  const docx = parseZip(Buffer.from(toDocx("\n\n# 已有标题\n### 三级标题\n- 要点", "后备标题")));
  const docXml = docx.read("word/document.xml").toString("utf8");
  assert.ok(docXml.includes("已有标题") && !docXml.includes("后备标题"));
  assert.ok(docXml.includes('<w:sz w:val="24"/>') && docXml.includes("三级标题"));

  // #76: jpegPagesToPdf validation & A4 MediaBox vs image pixels
  assert.throws(() => jpegPagesToPdf([{ jpeg: "not-bytes", width: 10, height: 10 }]));
  assert.throws(() => jpegPagesToPdf([{ jpeg: new Uint8Array([1, 2]), width: -1, height: 10 }]));
  const a4Pdf = new TextDecoder().decode(jpegPagesToPdf([{
    jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    width: 1240,
    height: 1754,
    pageWidth: 595.28,
    pageHeight: 841.89,
  }]));
  assert.ok(a4Pdf.includes("/MediaBox [0 0 595.28 841.89]"));
  assert.ok(a4Pdf.includes("/Width 1240 /Height 1754"));

  // #78 & #79: safeFilename code points (emoji never split), post-slice dot trim, suffix/ext clean; toWordHtml CSS & control strip
  const emojiTitle = "😀".repeat(70);
  const safeEmoji = safeFilename(emojiTitle, "笔记/1", "..pdf!");
  assert.ok(!/[\uD800-\uDFFF]/.test(safeEmoji.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")), "must not leave lone surrogate");
  assert.ok(safeEmoji.endsWith("-笔记 1.pdf"));
  assert.equal(safeFilename("...hidden...", "", "md"), "hidden.md");
  const wordHtml = toWordHtml("# 标题", "坏\x00标题\uD800");
  assert.ok(wordHtml.includes("<title>坏标题</title>"));
  assert.ok(wordHtml.includes("<style>"));

  // #81-#86: buildZip traversal/dup/empty checks, parseZip EOCD comment check, validateExtensionFiles MV3 version & DNR IDs, 12 Kuromoji dicts
  assert.throws(() => buildZip([{ name: "", data: Buffer.from("a") }]));
  assert.throws(() => buildZip([{ name: "../escape.txt", data: Buffer.from("a") }]));
  assert.throws(() => buildZip([{ name: "dup.txt", data: Buffer.from("a") }, { name: "dup.txt", data: Buffer.from("b") }]));

  const validZip = buildZip([{ name: "manifest.json", data: Buffer.from("{}") }]);
  assert.throws(() => parseZip(Buffer.concat([validZip, Buffer.from("junk")])));
  assert.throws(() => parseZip(Buffer.from("short")));

  const refs = collectReferencedFiles(ROOT);
  assert.equal(refs.filter((f) => f.startsWith("lib/kuromoji/dict/")).length, 12);

  // Temp invalid manifest version & duplicate DNR IDs
  const tmp = mkdtempSync(join(tmpdir(), "tingyi-pack-test-"));
  try {
    mkdirSync(join(tmp, "icons"), { recursive: true });
    writeFileSync(join(tmp, "background.js"), 'importScripts("a.js", "b.js");\n');
    writeFileSync(join(tmp, "a.js"), "");
    writeFileSync(join(tmp, "b.js"), "");
    writeFileSync(join(tmp, "rules.json"), JSON.stringify([
      { id: 1, action: { type: "modifyHeaders" }, condition: { urlFilter: "x" } },
      { id: 1, action: { type: "modifyHeaders" }, condition: { urlFilter: "y" } },
    ]));
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify({
      manifest_version: 3,
      name: "Test",
      version: "1.0.0-beta",
      background: { service_worker: "background.js" },
      declarative_net_request: { rule_resources: [{ id: "r", enabled: true, path: "rules.json" }] },
    }));
    const multiRefs = collectReferencedFiles(tmp);
    assert.ok(multiRefs.includes("a.js") && multiRefs.includes("b.js"));
    const audit = validateExtensionFiles(tmp);
    assert.equal(audit.ok, false);
    assert.ok(audit.errors.some((e) => e.includes("version")));
    assert.ok(audit.errors.some((e) => e.includes("ID")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // #89 & #90: CI workflow hardening & package.json engines/test:tts
  const ci = readRepo(".github/workflows/ci.yml");
  assert.ok(ci.includes("permissions:") && ci.includes("contents: read"));
  assert.ok(ci.includes("concurrency:"));
  assert.ok(ci.includes("timeout-minutes:"));
  assert.ok(ci.includes("workflow_dispatch:"));
  const pkg = JSON.parse(readRepo("package.json"));
  assert.equal(pkg.engines?.node, ">=22.0.0");
  assert.equal(pkg.scripts?.["test:tts"], "node test/tts.test.mjs");
});
