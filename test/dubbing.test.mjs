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

test("removing inline music preserves the timed sentence boundary and the next short word", () => {
  const words = ["Ready", "[music]", "now?", "Start"].map((text, i) => ({
    text, start: i / 4, end: (i + 1) / 4,
  }));
  const rows = segmentCues([
    { start: 0, end: 1, text: "Ready [music] now? Start", words },
    { start: 1, end: 3, text: "again.", words: [{ text: "again.", start: 1, end: 3 }] },
  ]);
  assert.deepEqual(rows.map((row) => row.text), ["Ready now?", "Start again."]);
  assert.deepEqual(rows.flatMap((row) => row.words), words.filter((_, i) => i !== 1).concat({ text: "again.", start: 1, end: 3 }));
  assert.equal(rows[1].start, 0.75);
});

test("editorial line breaks are not word timings or necessarily sentence endings", () => {
  const cues = [
    "We learn a great deal by testing our", "ideas in a safe place When we",
    "try again we often notice a new", "detail But did you know that a",
    "machine can do this too",
  ].map((text, i) => ({ text, start: i * 3, end: i * 3 + 3 }));
  const rows = segmentCues(cues);
  assert.equal(rows.map((row) => row.text).join(" "), cues.map((row) => row.text).join(" "));
  assert.equal(rows[0].start, 0);
  assert.equal(rows.at(-1).end, 15);
  assert.ok(rows.every((row) => !row.words && row.end > row.start));
  assert.ok(rows.some((row) => row.text.startsWith("When we")));
  assert.ok(rows.some((row) => row.text.startsWith("But did you")));
});

test("combine rapid cues only within one turn, without merging their revisions", () => {
  const { narrationEnd } = globalThis.TingyiSegment;
  const { joinSpeech } = globalThis.TingyiDubbing;
  const rows = ["往下看。", "再抬头。", "看见了吗？", "在这里。", "好了。", "结束。"].map((translated, i) =>
    ({ translated, text: "Sentence.", start: i, end: i + 1 }));
  assert.equal(narrationEnd(rows, 0), 4);
  assert.equal(joinSpeech(rows.slice(0, 4), target), "往下看，再抬头，看见了吗？在这里。");
  assert.equal(rows[0].translated, "往下看。");
  rows[3].speakerChange = true;
  assert.equal(narrationEnd(rows, 0), 2);
  rows[2].correction = "用户修订";
  assert.equal(narrationEnd(rows, 0), 1);
  assert.equal(narrationEnd(rows, 2), 2);
  rows[1].start = 1.5;
  assert.equal(narrationEnd(rows, 0), 0);
});

test("speaker markers share the same coordinate system as the timed words", () => {
  const part = (text, start, end) => ({ text, start, end });
  const rows = segmentCues([
    { ...part(">> Red or blue? Blue,", 0, 2.5), words: [
      part(">> Red", 0, .7), part("or", .7, 1), part("blue?", 1, 1.7), part("Blue,", 1.7, 2.5),
    ] },
    { ...part("please.", 2.5, 3), words: [part("please.", 2.5, 3)] },
    { ...part(">> OK.", 3, 3.8), words: [part(">>", 3, 3.1), part("OK.", 3.1, 3.8)] },
    part("- Next speaker.", 4, 5),
    part("-5 degrees.", 5, 7),
  ]);
  assert.deepEqual(rows.map((r) => r.text), ["Red or blue?", "Blue, please.", "OK.", "Next speaker.", "-5 degrees."]);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.start), [0, 1.7, 3.1]);
  for (const row of rows.slice(0, 3)) assert.equal(row.words.map((w) => w.text).join(" "), row.text);
  assert.equal(TingyiSegment.narrationEnd(rows, 1), 1);
});

test("short bilingual pages preserve numbers, both full sentences and real word timings", () => {
  const { subtitleFrames } = globalThis.TingyiSegment;
  const text = "The file size is now 3.5 MB and it takes 12 seconds to finish the upload.";
  const translated = "文件现在有 3.5 MB，上传需要 12 秒才能完成。";
  const words = text.split(" ").map((text, i) => ({ text, start: i * 0.4, end: (i + 1) * 0.4 }));
  const row = { text, translated, words, start: 0, end: words.at(-1).end };
  const pages = subtitleFrames(row, 330, 18, row.end);
  assert.ok(pages.length > 1);
  assert.equal(pages.map((p) => p.text).join(" "), text);
  assert.equal(pages.map((p) => p.translated).join("").replace(/\s/g, ""), translated.replace(/\s/g, ""));
  assert.deepEqual(pages.flatMap((p) => p.words), words);
  assert.ok(pages.every((p) => p.words[0].start === p.start && p.end > p.start));
  assert.ok(pages.some((p) => p.translated.includes("3.5")));
  assert.ok(pages.some((p) => p.translated.includes("12 秒")));
  assert.equal(subtitleFrames(row, 330, 18, 2).length, 1);
  assert.ok(subtitleFrames({ ...row, words: undefined }, 330, 18, row.end).every((p) => !p.words));
});

test("narration uses a measured interior pause and falls back for continuous or silent audio", () => {
  const { subtitleFrames, narrationPauses } = globalThis.TingyiSegment;
  const row = { start: 12, end: 18, text: "It was raining this morning, but the sun came out this afternoon.",
    translated: "上午还在下雨，下午太阳就出来了。" };
  const frames = subtitleFrames(row, 760, 18, 20);
  assert.deepEqual(frames.map((f) => f.translated), ["上午还在下雨，", "下午太阳就出来了。"]);
  const channels = [new Float32Array(5000), new Float32Array(5000)];
  const buffer = { duration: 5, sampleRate: 1000, length: 5000, numberOfChannels: 2, getChannelData: (n) => channels[n] };
  assert.equal(narrationPauses(frames, buffer), null);
  channels[0].fill(.2, 100, 1750);
  channels[1].fill(.07, 2040, 4250);
  assert.deepEqual(narrationPauses(frames, buffer), [0, 1.895]);
  channels[1].fill(.2, 1300, 2250);
  assert.equal(narrationPauses(frames, buffer), null);
  assert.equal(row.start, 12);
  assert.equal(row.end, 18);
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
  assert.equal(speechRate({ start: 24, end: 25.5 }, null, 24.5, 1.7, 1, 28), 1);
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

test("leading padding keeps the earliest consonant on either channel and deliberate long pauses", () => {
  const { speechStart } = TingyiSegment;
  const left = new Float32Array(1000), right = new Float32Array(1000);
  const buffer = { length: 1000, numberOfChannels: 2, sampleRate: 1000, getChannelData: (i) => i ? right : left };
  assert.equal(speechStart(buffer), 0);
  left[700] = 1;
  assert.equal(speechStart(buffer), 0);
  left[240] = -0.02;
  assert.equal(speechStart(buffer), 0.12);
  right[160] = -0.0004;
  assert.ok(Math.abs(speechStart(buffer) - 0.095) < 1e-8);
  left[60] = 0.0005;
  assert.equal(speechStart(buffer), 0);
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

test("only a crowded time slot gets the shorter spoken form, keeping names, numbers and negatives", async () => {
  const line = "If you want to watch more about Atlas, please like this video. You do not need 12 hours.";
  const translate = async (end, style) => {
    const work = createSession({
      segments: [{ start: 0, end, text: line }], source, target, style,
      glossary: [{ source: "Atlas", target: "开发人员手册" }],
      local: async () => "如果你想观看更多有关 XQ0Z 的内容，请给这个视频一个赞。你不需要 12 小时。",
      online: fail,
    });
    const result = await work.get(0);
    work.close();
    return result.text;
  };
  assert.equal(await translate(4, "natural"), "想看更多有关开发人员手册的内容，请点个赞。你不需要 12 小时。");
  for (const [time, style] of [[15, "natural"], [4, "literal"]]) {
    assert.equal(await translate(time, style), "如果你想观看更多有关开发人员手册的内容，请给这个视频一个赞。你不需要 12 小时。");
  }
});

test("a protected marker in a clause retry can have a nonzero index", () => {
  const row = {
    input: "Use the {{3}}.", source: "Use the package manager.", natural: true, technical: true,
    map: [{ token: "{{3}}", target: "包管理器" }], slot: 1,
  };
  assert.equal(validate(row, "使用 pip XQ3Z 安装。", target), "使用 pip 包管理器安装。");
});

test("café replies use nearby context without changing unrelated sentences or user terms", async () => {
  const order = session(["At a coffee shop.", "Medium, please.", "For here or to go?", "To go, please."], {
    local: async () => "在咖啡店。",
  });
  const outcomes = await Promise.all([1, 2, 3].map((i) => order.get(i)));
  assert.deepEqual(outcomes.map((x) => x.text), ["中杯，谢谢。", "堂食还是外带？", "外带，谢谢。"]);
  for (const [context, line] of [
    ["Ordering coffee", "We have to go home."],
    ["Painting for beginners", "Medium, please."],
    ["At a coffee shop", "Choose a medium steak."],
  ]) assert.deepEqual(TingyiDubbing.topicTerms(context, line), []);
  const preferred = session(["Medium, please."], { title: "Ordering coffee",
    glossary: [{ source: "Medium, please.", target: "要常规杯。" }] });
  assert.equal((await preferred.get(0)).text, "要常规杯。");
});

test("stove heat is distinct from room heating, even in a cooking tutorial", async () => {
  const tutorial = session(["Lower the heat.", "Lower the heat on your thermostat."], {
    title: "Cooking in a skillet",
    local: async (text) => /stove/i.test(text) ? "降低炉子的热量。" : "调低恒温器的温度。",
  });
  assert.equal((await tutorial.get(0)).text, "把火调小。");
  assert.equal((await tutorial.get(1)).text, "调低恒温器的温度。");
  assert.equal(spokenEnglish("Turn my pan on.", "A camera pan"), "Turn my pan on.");
  assert.equal(spokenEnglish("Lower the heat.", "A thermostat"), "Lower the heat.");
  assert.equal(TingyiDubbing.topicTerms("Cooking with eggs", "an over-easy egg")[0].target, "双面煎溏心蛋");
});

test("a short cooking slot keeps the instruction and condition without speeding up a long aside", async () => {
  async function translate(end, input, translation) {
    const queue = session([input], {
      title: "Cooking in a skillet",
      segments: [{ start: 0, end, text: input }],
      local: async () => translation,
    });
    return (await queue.get(0)).text;
  }
  const conditional = "If you try to flip the pancake here, it's a real problem.";
  const literal = "如果你尝试在此处翻面，这是一个真正的问题。";
  assert.equal(await translate(2, conditional, literal), "这时要是翻面，就麻烦了。");
  assert.equal(await translate(7, conditional, literal), literal);
  assert.equal(await translate(0.9, "I'm going to raise the heat.", "我要把火调大。"), "调大火。");
});

test("placeholder damage, a changed decimal, and a missing percentage are rejected", () => {
  const row = { input: "The {{0}} is 3.5 seconds and saves 12%.", map: [{ token: "{{0}}", target: "显卡" }] };
  assert.equal(validate(row, "XQ0Z 为 3.5 秒，节省 12%。", target), "显卡为 3.5 秒，节省 12%。");
  for (const bad of ["为 3.5 秒，节省 12%。", "XQ0Z 为 35 秒，节省 12%。", "XQ0Z 为 3.5 秒。", "XQ1Z 为 3.5 秒，节省 12%。"]) {
    assert.equal(validate(row, bad, target), "");
  }
});

test("physical instructions and astronomy keep local word senses, numbers and glossary precedence", async () => {
  const context = "A fitted sheet and a duvet cover";
  const match = (line) => TingyiDubbing.topicTerms(context, line).some((item) => item.source === "sheet");
  assert.equal(match("Fold the whole sheet in half."), true);
  assert.equal(match("Fold a sheet of paper."), false);
  assert.equal(match("Use a balance sheet to record payments."), false);
  const queue = session(["Fitted sheet.", "Pillowcase."], {
    glossary: [{ source: "pillowcase", target: "枕头套" }],
  });
  assert.equal((await queue.get(0)).text, "床笠。");
  assert.equal((await queue.get(1)).text, "枕头套。");
  assert.equal(spokenEnglish("If you fall in one week.", "Black holes"), "If you fall in one week.");
  assert.match(spokenEnglish("If you fall in one, it may be hard to leave.", "Black holes"), /fall into one of them/);
  const dark = "If you shine a beam and light up the room.";
  assert.equal(spokenEnglish(dark, "Black holes and a beam of light"), dark);
  const optics = "if you shine a beam and light up it falls back down";
  assert.match(spokenEnglish(optics, "Black holes reflect a beam of light"), /beam of light upwards/);
  assert.doesNotMatch(spokenEnglish(optics, "Bright lights"), /upwards/);
  assert.equal(TingyiDubbing.speechText("玛丽·琼斯 (Mary Jones) 讲了 3.5 秒。", target), "玛丽·琼斯 讲了 3.5 秒。");
  assert.equal(TingyiDubbing.speechText("空间站（ISS）", target), "空间站（ISS）");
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
  assert.equal(speechText("运行 test.py 和 demo.ipynb。", target), "运行 test点 P Y 和 demo点 I P Y N B。");
  assert.equal(speechText("foo.pyramid", target), "foo.pyramid");
  assert.equal(speechText("ROYGBIV", target), "红橙黄绿蓝靛紫");
});

test("title resolves an ambiguous instruction locally and never becomes a translation request", async () => {
  const requests = [];
  const queue = session(["Hold the wide end."], {
    title: "A guide to tying a tie | demo",
    local: async () => "",
    online: async (input) => { requests.push(input); return "握住{{0}}。"; },
  });
  assert.equal((await queue.get(0)).text, "握住宽端。");
  assert.deepEqual(requests, ["Hold the {{0}}."]);
  const custom = session(["Hold the wide end."], {
    title: "A guide to tying a tie",
    glossary: [{ source: "wide end", target: "大剑" }],
    local: async () => "握住XQ0Z。",
  });
  assert.equal((await custom.get(0)).text, "握住大剑。");
  assert.deepEqual(TingyiDubbing.topicTerms("Measuring a guitar", "Find the wide end."), []);
  assert.equal(spokenEnglish("Back up.", "We are looking at the database. Look down."), "Back up.");
  assert.equal(spokenEnglish("Back up.", "Look down. Back up."), "Look upwards again.");
  assert.equal(spokenEnglish("Blue bounces all over the field.", "We play baseball."), "Blue bounces all over the field.");
});

test("a dropped negative cannot be spoken, and split retries keep the negative and protected terms", async () => {
  const row = { input: "These checks are not required.", source: "These checks are not required.", map: [], natural: true };
  assert.equal(validate(row, "这些检查是必需的。", target), "");
  assert.equal(validate(row, "无需进行这些检查。", target), "无需进行这些检查。");
  const calls = [];
  const queue = session(["You can activate Orbit, but the extra checks are not required."], {
    glossary: [{ source: "Orbit", target: "轨道" }],
    local: async (input) => {
      calls.push(input);
      if (input.includes(",")) return "可以启用 XQ0Z，必须额外检查。";
      return input.startsWith("You") ? "可以启用 XQ0Z。" : "但无需额外检查。";
    },
  });
  assert.equal((await queue.get(0)).text.replace(/\s/g, ""), "可以启用轨道，但无需额外检查。");
  assert.ok(calls.length >= 3);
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

test("a standalone final word with punctuation stays part of its timed sentence", () => {
  const original = "this is the first thing we need to know but on the other hand we have to consider a second".split(" ");
  const cues = [];
  for (let i = 0; i < original.length; i += 5) {
    const words = original.slice(i, i + 5).map((text, j) => ({ text, start: (i + j) / 2, end: (i + j + 1) / 2 }));
    cues.push({ start: words[0].start, end: words.at(-1).end, text: words.map((w) => w.text).join(" "), words });
  }
  const end = original.length / 2;
  cues.push({ start: end, end: end + 0.65, text: "possibility." });
  const rows = segmentCues(cues);
  assert.ok(rows.some((row) => row.text.startsWith("but on the other hand")));
  assert.match(rows.at(-1).text, /second possibility\.$/);
  assert.equal(rows.at(-1).words.at(-1).start, end);
  assert.equal(rows.at(-1).end, end + 0.65);
  assert.equal(rows.map((row) => row.text).join(" "), [...original, "possibility."].join(" "));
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
