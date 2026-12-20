import test from "node:test";
import assert from "node:assert/strict";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/settings.js");
await import("../lib/captions.js");
await import("../lib/segment.js");
await import("../lib/translate.js");
await import("../lib/dubbing.js");

const { rankTracks, parseJson3, tracksFromPlayer } = globalThis.TingyiCaptions;
const { segmentCues, alignOriginal, nextIndex, speechRate, speechEnd } = globalThis.TingyiSegment;
const { protectLines, restore } = globalThis.TingyiTranslate;
const { createSession, spokenEnglish, validate } = globalThis.TingyiDubbing;
const source = "en-US", target = "zh-CN";
const fail = async () => { throw new Error("unexpected provider"); };
function session(lines, overrides = {}) {
  const segments = lines.map((text) => ({ text }));
  return createSession({ segments, source, target, local: fail, online: fail, ...overrides });
}

test("prefer an exact manual target, then the spoken language, not the first alphabetical translation", () => {
  const tracks = tracksFromPlayer({ captions: { playerCaptionsTracklistRenderer: {
    captionTracks: ["ar", "zh", "en", "zh-CN", "ja"].map((languageCode) => ({ languageCode, baseUrl: "#" + languageCode })),
    audioTracks: [{ defaultCaptionTrackIndex: 2 }],
  } } });
  assert.deepEqual(rankTracks(tracks, target, "auto").slice(0, 3).map((item) => item.languageCode), ["zh-CN", "zh", "en"]);
  const selected = rankTracks(tracks, "fr-FR", "ja-JP")[0];
  assert.equal(selected.languageCode, "ja");
  const asr = { baseUrl: "#speech", languageCode: "en", kind: "asr" };
  assert.equal(rankTracks([tracks[0], asr], target, "auto")[0].baseUrl, "#speech");
  assert.equal(rankTracks([tracks[0], asr, tracks[2]], target, "auto")[0].baseUrl, "#en");
});

test("rolling JSON3 display overlap never stretches the final word over the next cue", () => {
  const cues = parseJson3({ events: [
    { tStartMs: 1000, dDurationMs: 6000, segs: [{ utf8: "Welcome", tOffsetMs: 0 }, { utf8: " back.", tOffsetMs: 520 }] },
    { tStartMs: 2100, dDurationMs: 1200, segs: [{ utf8: "Next topic.", tOffsetMs: 100 }] },
  ] });
  assert.equal(cues[0].words.at(-1).end, 2.2);
  assert.equal(cues[0].end, 2.2);
  const rows = segmentCues(cues);
  assert.equal(rows[1].start, 2.2);
  assert.equal(rows[0].words.length, 2);
});

test("reconstruct sentences across manual captions without fabricating word times", () => {
  const rows = segmentCues([
    { start: 0, end: 3.6, text: "[Music] We are starting with" },
    { start: 3.6, end: 7, text: "Python. Here is our" },
    { start: 7, end: 9, text: "first example." },
    { start: 9, end: 10, text: "[Applause]" },
    { start: 10, end: 12, text: "Dr. Smith uses version 3.5." },
  ]);
  assert.deepEqual(rows.map((row) => row.text), ["We are starting with Python.", "Here is our first example.", "Dr. Smith uses version 3.5."]);
  assert.equal(rows[0].end, rows[1].start);
  assert.ok(rows.every((row) => !row.words));
});

test("a short ellipsis, a long clause and an explicit speaker change", () => {
  const rows = segmentCues([
    { start: 0, end: 2.5, text: "It was really..." },
    { start: 2.5, end: 7.4, text: "really really exciting!" },
    { start: 7.4, end: 8, text: "One" },
    { start: 8, end: 9, text: ">> Two." },
    { start: 9, end: 10, text: "(aaaaahhh!)" },
  ]);
  assert.deepEqual(rows.map((item) => item.text), ["It was really... really really exciting!", "One", "Two."]);
  assert.equal(spokenEnglish(rows[0].text), "It was very exciting!");
});

test("dual manual tracks keep original lines intact across small timing shifts", () => {
  const targetRows = [{ start: 1, end: 4.2 }, { start: 4.2, end: 8 }];
  alignOriginal(targetRows, [
    { start: 1, end: 4, text: "A first clause," },
    { start: 4, end: 8, text: "but this part comes later." },
  ]);
  assert.equal(targetRows[0].original, "A first clause,");
  assert.equal(targetRows[1].original, "but this part comes later.");
  const uneven = alignOriginal([{ start: 0, end: 2 }, { start: 2, end: 4 }], [{ start: 0, end: 4, text: "one two three four" }]);
  assert.deepEqual(uneven.map((s) => s.original), ["one two", "three four"]);
});

test("bounded speech rate and binary search for a future sentence in a long pause", () => {
  const list = [{ start: 2, end: 4 }, { start: 6, end: 7 }];
  assert.equal(nextIndex(list, 0), 0);
  assert.equal(nextIndex(list, 5), 1);
  assert.equal(nextIndex(list, 9), 2);
  assert.equal(speechRate(list[0], list[1], 2, 2.6), 1);
  assert.equal(speechRate(list[0], list[1], 3.95, 4.8, 1.5), 1.45);
});

test("speech timing respects the video end even if the last rolling caption ends later", () => {
  const last = { start: 150.24, end: 157.6 };
  assert.equal(speechRate(last, null, 150.35, 8.08, 1, 155.781), 1.45);
  assert.ok(speechRate(last, null, 150.35, 8.08, 1, 200) < 1.2);
  assert.equal(speechRate(last, null, 150.35, 8.08, 1, NaN), speechRate(last, null, 150.35, 8.08));
});

test("only sustained tail silence is expendable, including on a quiet second channel", () => {
  const channels = [new Float32Array(4000), new Float32Array(4000)];
  const buffer = { duration: 4, length: 4000, sampleRate: 1000, numberOfChannels: 2, getChannelData: (n) => channels[n] };
  assert.equal(speechEnd(buffer), 4);
  channels[0][2999] = 0.2;
  channels[1][3499] = -0.0006;
  assert.equal(speechEnd(buffer), 3.64);
  channels[0][3860] = 0.005;
  assert.equal(speechEnd(buffer), 4);
});

test("glossary matches only full Latin terms, supports C++ and restores edited delimiters", () => {
  const source = "AI training with C++ and a neural network. AI技术";
  const result = protectLines([source], [
    { source: "AI", target: "人工智能" }, { source: "C++", target: "C++语言" },
    { source: "network", target: "网络" }, { source: "neural network", target: "神经网络" },
  ]);
  assert.equal(result.maps[0].length, 4);
  assert.equal(restore(result.texts[0].replace("{{0}}", "｛ ｛ 0 ｝ ｝"), result.maps[0]),
    "人工智能 training with C++语言 and a 神经网络. 人工智能技术");
});

test("single-line Chrome requests, de-duplicated in flight, preserve results even when they finish out of order", async () => {
  const calls = [];
  const lines = ["First sentence.", "Second sentence.", "Third sentence.", "Fourth sentence."];
  const queue = session(lines, { local: async (input) => {
    calls.push(input);
    const i = lines.indexOf(input);
    await new Promise((finish) => setTimeout(finish, (4 - i) * 5));
    return "译文" + i;
  } });
  const results = await Promise.all([0, 1, 2, 0, 3, 2].map((i) => queue.get(i)));
  assert.deepEqual(calls, lines);
  assert.deepEqual(results.map((r) => r.text), ["译文0", "译文1", "译文2", "译文0", "译文3", "译文2"]);
  assert.equal((await queue.get(3)).provider, "chrome");
  assert.equal(calls.length, 4);
});

test("one online batch for a late seek, no retransmission of an entire lecture", async () => {
  const lines = Array.from({ length: 1200 }, (_, i) => "The current lecture sentence number " + i + ".");
  const requests = [];
  const queue = session(lines, { online: async (text) => {
    requests.push(text);
    return text.split("\n").map((line) => "句子" + line.match(/\d+/)[0]).join("\n");
  } });
  const results = await Promise.all([800, 801, 802, 803].map((i) => queue.get(i)));
  assert.deepEqual(requests, [lines.slice(800, 804).join("\n")]);
  assert.equal(results[2].text, "句子802");
});

test("only missing lines use the fallback and merged online responses are realigned individually", async () => {
  const sent = [];
  const queue = session(["First.", "Next.", "Last."], {
    local: async (input) => input === "Next." ? "接下来。" : input,
    online: async (input) => {
      sent.push(input);
      return input.includes("\n") ? "错误合并。" : input === "First." ? "第一句。" : "最后一句。";
    },
  });
  const results = await Promise.all([0, 1, 2].map((i) => queue.get(i)));
  assert.deepEqual(sent, ["First.\nLast.", "First.", "Last."]);
  assert.deepEqual(results.map((r) => r.text), ["第一句。", "接下来。", "最后一句。"]);
});

test("manual term beats automatic sense, natural and literal styles stay separate", async () => {
  const natural = session(["About machine learning.", "A transformer handles tokens."], {
    glossary: [{ source: "tokens", target: "标记" }],
    local: async (input) => input.startsWith("A XQ") ? "XQ0Z 处理 xq1z。" : "机器学习。",
  });
  assert.equal((await natural.get(1)).text, "Transformer 处理标记。");
  let text;
  const literal = session(["Uh, let's go ahead and try this."], {
    style: "literal", local: async (line) => { text = line; return "试试。"; },
  });
  await literal.get(0);
  assert.equal(text, "Uh, let's go ahead and try this.");
  assert.equal(TingyiSettings.normalize({ translationStyle: "bad" }).translationStyle, "natural");
});

test("placeholder damage, a changed decimal, and a missing percentage are rejected", () => {
  const row = { input: "The {{0}} is 3.5 seconds and saves 12%.", map: [{ token: "{{0}}", target: "显卡" }] };
  assert.equal(validate(row, "XQ0Z 为 3.5 秒，节省 12%。", target), "显卡为 3.5 秒，节省 12%。");
  for (const bad of ["为 3.5 秒，节省 12%。", "XQ0Z 为 35 秒，节省 12%。", "XQ0Z 为 3.5 秒。", "XQ1Z 为 3.5 秒，节省 12%。"]) {
    assert.equal(validate(row, bad, target), "");
  }
});

test("a failed translation cannot be voiced as English or cached as a successful translation", async () => {
  let online = false;
  const queue = session(["Hello world."], { online: async () => {
    if (!online) throw new Error("limited");
    return "你好，世界。";
  } });
  assert.equal((await queue.get(0)).text, "");
  online = true;
  assert.equal((await queue.get(0)).text, "你好，世界。");
});

test("closing a session settles pending readers and stops late fallback requests", async () => {
  let unblock;
  let sent = 0;
  const queue = session(["Old video."], {
    local: () => new Promise((resolve) => { unblock = resolve; }),
    online: () => { sent++; },
  });
  const done = queue.get(0);
  queue.close();
  unblock("");
  assert.equal(await done, null);
  assert.equal(await queue.get(0), null);
  assert.equal(sent, 0);
});

test("long raw events keep every word and make practical sentence slots", () => {
  const first = "We start by finding the volume of the first container,";
  const second = "then we measure 1,000 milliliters of water for the second experiment";
  const text = first + " " + second;
  const words = text.split(" ").map((text, i) => ({ text, start: i * 0.75, end: i * 0.75 + 0.6 }));
  const end = words.at(-1).end;
  for (const cue of [{ text, start: 0, end, words }, { text, start: 0, end }]) {
    const result = segmentCues([cue]);
    assert.deepEqual(result.map((item) => item.text), [first, second]);
    assert.ok(result.every((item) => item.end - item.start < 10));
    if (cue.words) {
      assert.deepEqual(result.flatMap((item) => item.words), words);
      assert.equal(result[1].start, words[first.split(" ").length].start);
    } else assert.ok(result.every((item) => !item.words));
  }
});

test("a user term survives a longer automatic phrase, brands retain their spelling", async () => {
  const requests = [];
  const queue = session(["Read the source code in TensorFlow.", "Install TensorFlow."], {
    glossary: [{ source: "code", target: "程序" }],
    local: async (line) => {
      requests.push(line);
      return line.startsWith("Read") ? "请阅读 XQ1Z 的源 XQ0Z。" : "安装 XQ0Z。";
    },
  });
  assert.equal((await queue.get(0)).text, "请阅读 TensorFlow 的源程序。");
  assert.equal((await queue.get(1)).text, "安装 TensorFlow。");
  assert.deepEqual(requests, ["Read the source XQ0Z in XQ1Z.", "Install XQ0Z."]);
});

test("literal readings of lunch, banks and attention survive unrelated contexts", () => {
  assert.equal(spokenEnglish("Let's eat our lunch."), "Let's eat our lunch.");
  assert.match(spokenEnglish("They will eat our lunch.", "Our competitors are gaining market share."), /business/);
  assert.equal(spokenEnglish("We are on the same page.", "Open the book."), "We are on the same page.");
  assert.equal(spokenEnglish("Make sure everyone is on the same page."), "Make sure everyone has the same understanding.");
  const { topicTerms } = TingyiDubbing;
  assert.deepEqual(topicTerms("He went to the river.", "Open a bank account."), []);
  assert.deepEqual(topicTerms("Neural networks and deep learning.", "Pay attention to this."), []);
  assert.deepEqual(topicTerms("We are watching elephants.", "Open the trunk of the car."), []);
});

test("published Chinese is legible and unit pronunciation is independent of subtitle text", () => {
  const { publishedText, speechText } = TingyiDubbing;
  const text = publishedText("这 是一个28x28像素的图像", "zh-CN");
  assert.equal(text, "这是一个 28×28 像素的图像");
  assert.equal(speechText(text, "zh-CN"), "这是一个 28乘28 像素的图像");
  assert.equal(speechText("耗时 1.25ms，速度达 72 km/h。", "zh-CN"), "耗时 1.25毫秒，速度达 每小时72公里。");
  assert.equal(speechText("C++ and 30Hz", "en-US"), "C++ and 30Hz");
});

test("a broken row does not erase other successful online translations", async () => {
  const queue = session(["Test one.", "Test two.", "Test three."], {
    online: async (input) => {
      if (input.includes("\n")) return "Test one.\n第二句。\n第三句。";
      throw new Error("limited");
    },
  });
  const results = await Promise.all([0, 1, 2].map((i) => queue.get(i)));
  assert.deepEqual(results.map((r) => r.text), ["", "第二句。", "第三句。"]);
  assert.equal(results[0].error, "limited");
});

test("source language fallback for a multitrack lecture and persisted system voice", () => {
  const tracks = ["ar", "de", "en", "fr"].map((languageCode) => ({ languageCode, baseUrl: "#" + languageCode }));
  assert.equal(rankTracks(tracks, target, "auto")[0].languageCode, "en");
  tracks[1].isDefault = true;
  assert.equal(rankTracks(tracks, target, "auto")[0].languageCode, "de");
  const voice = "system:Microsoft example (zh-CN)";
  assert.equal(TingyiSettings.normalize({ voice, targetLang: target }).voice, voice);
});

test("rolling speech breaks between clauses, not after a dangling article or connective", () => {
  const lines = [
    "a high level programming language can",
    "manage memory and schedule multiple tasks",
    "it was designed to be easy to learn",
    "and it can be used with any browser",
    "now we will write a function that",
    "returns two numbers from the array",
    "then we will run a test to confirm",
    "the result is exactly what we expected",
  ];
  let n = 0;
  const cues = lines.map((text) => {
    const words = text.split(" ").map((text) => ({ text, start: n * 0.32, end: ++n * 0.32 }));
    return { text, start: words[0].start, end: words.at(-1).end, words };
  });
  const rows = segmentCues(cues);
  assert.equal(rows[0].text, lines[0] + " " + lines[1]);
  assert.ok(rows.every((row) => !/\b(?:the|to|then|and|it|can|that)$/i.test(row.text)));
  assert.deepEqual(rows.flatMap((row) => row.words), cues.flatMap((cue) => cue.words));
  assert.equal(rows.map((row) => row.text).join(" "), lines.join(" "));
  assert.match(spokenEnglish("A high level programming language uses just in time compilation"), /high-level.*just-in-time/);
});

test("a repeated year is rejected and only the damaged sentence is retried by clause", async () => {
  const calls = [];
  const queue = session(["The project started in 2004 with the goal of giving everyone access."], {
    local: async (input) => {
      calls.push(input);
      if (input.length > 50) return "该项目于 2004 年在 2004 年启动。";
      return input.startsWith("The") ? "该项目于 2004 年启动。" : "目标是让所有人都能访问。";
    },
  });
  const result = await queue.get(0);
  assert.equal(calls.length, 3);
  assert.equal(result.provider, "chrome");
  assert.equal(result.text, "该项目于 2004 年启动，目标是让所有人都能访问。");
});

test("English returned unchanged around a protected Chinese term cannot pass validation", () => {
  const row = { input: "We'll train the {{0}} now.", map: [{ token: "{{0}}", target: "模型" }] };
  assert.equal(validate(row, "We'll train the XQ0Z now.", target), "");
  assert.equal(validate({ input: "HELLO WORLD", map: [] }, "HELLO WORLD", target), "");
  assert.equal(validate(row, "我们现在要训练 XQ0Z。", target), "我们现在要训练模型。");
});

test("one hour of rolling subtitles preserves the word sequence and source timestamps", () => {
  const phrase = "the next step is to compare the result with our original image now we can try another example it was designed for people learning how to program".split(" ");
  const cues = Array.from({ length: 1800 }, (_, index) => {
    const words = Array.from({ length: 8 }, (_, offset) => {
      const i = index * 8 + offset;
      return { text: phrase[i % phrase.length], start: i * 0.25, end: (i + 1) * 0.25 };
    });
    return { start: words[0].start, end: words.at(-1).end, text: words.map((w) => w.text).join(" "), words };
  });
  const rows = segmentCues(cues);
  assert.equal(rows[0].start, 0);
  assert.equal(rows.at(-1).end, 3600);
  assert.equal(rows.map((row) => row.text).join(" "), cues.map((cue) => cue.text).join(" "));
  assert.deepEqual(rows.flatMap((row) => row.words), cues.flatMap((row) => row.words));
  assert.ok(rows.every((row, i) => i === 0 || row.start >= rows[i - 1].end));
});

test("the transcription tap uses gain rather than changing the user's player volume", async () => {
  await import("../lib/asr.js");
  const tap = { duck: { gain: { value: 1 } }, ctx: { state: "running" } };
  const video = { volume: 0.37, __tingyiTap: tap };
  assert.equal(TingyiASR.setDuck(video, 0.2), true);
  assert.equal(tap.duck.gain.value, 0.2);
  assert.equal(video.volume, 0.37);
  assert.equal(TingyiASR.setDuck(video, 1), true);
  assert.equal(tap.duck.gain.value, 1);
  assert.equal(video.volume, 0.37);
});
