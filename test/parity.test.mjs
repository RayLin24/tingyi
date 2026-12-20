import { readFileSync } from "node:fs";

function load(path) {
  eval(readFileSync(new URL(path, import.meta.url), "utf8"));
}

load("../lib/catalog.js");
load("../lib/languages.js");
load("../lib/settings.js");
load("../lib/subs.js");
load("../lib/translate.js");
load("../lib/notes.js");
load("../lib/ja-phoneme.js");
const phone = globalThis.TingyiJaPhoneme.phonemizeReadings([
  { reading: "デンシャ" }, { reading: "ハ" }, { reading: "ショウゴ" }, { reading: "ニ" },
  { reading: "シュッパツ" }, { reading: "シ" }, { reading: "マス" },
]);
assert(phone === "deɴɕahaɕoːgoniɕɯppaʦɯɕimasɯ.", phone);
load("../lib/captions.js");
load("../lib/segment.js");

const { stats, byCode, voiceFor, labelOf, sameLanguage } = globalThis.TingyiLang;
const { normalize } = globalThis.TingyiSettings;
const { parseSrt, parseVtt, parseCaptionFile } = globalThis.TingyiSubs;
const { protectLines, restore, translateLines, needsPublicPlayerSense, fitContext, packContext, planContextRequests } = globalThis.TingyiTranslate;
const { buildStudy, toMarkdown, isChatter, stripMarkers, toDocx, jpegPagesToPdf } = globalThis.TingyiNotes;
const { chooseTrack } = globalThis.TingyiCaptions;

function assert(condition, message) {
  if (!condition) {
    console.error(message);
    process.exit(1);
  }
}

const counts = stats();
assert(counts.languages === 75, `languages ${counts.languages}`);
assert(counts.voices >= 300, `voices ${counts.voices}`);
assert(counts.locales >= 140, `locales ${counts.locales}`);
const japanese = byCode("ja-JP");
assert(labelOf("ja-JP") === "日本語", japanese.label);
assert(japanese.voices.length === 7, `ja voices ${japanese.voices.length}`);
assert(japanese.voices.some((voice) => voice.id === "kokoro:jf_alpha" && voice.name === "こころ"), "kokoro");
assert(japanese.voices.some((voice) => voice.id === "kokoro:jm_kumo" && voice.gender === "male"), "kumo");
assert(japanese.voices.some((voice) => voice.name === "七海" && voice.gender === "female"), "nanami");
assert(japanese.voices.some((voice) => voice.id === "ja-JP-KeitaNeural" && voice.name === "圭太"), "keita");
assert(byCode("es-MX").voices.some((voice) => voice.name === "Jorge" && voice.gender === "male"), "jorge");
assert(voiceFor({ targetLang: "ja-JP", gender: "female", voice: "" }) === "ja-JP-NanamiNeural", "default nanami");

const migrated = normalize({
  targetLang: "zh",
  voice: "zh-CN-YunxiNeural",
  duck: 18,
  subtitles: true,
});
assert(migrated.targetLang === "zh-CN", migrated.targetLang);
assert(migrated.gender === "male", migrated.gender);
assert(migrated.voice === "zh-CN-YunxiNeural", migrated.voice);
assert(migrated.original === 18, `kept duck ${migrated.original}`);
assert(migrated.subtitleMode === "bilingual", migrated.subtitleMode);
assert(migrated.subtitleSize === 18 && migrated.subtitlePosition === 12, "subtitle defaults");

const fresh = normalize({});
assert(fresh.original === 20 && fresh.dubbed === 100, "new volume defaults");
assert(fresh.sourceLang === "auto" && fresh.gender === "female", "new source and gender");
assert(fresh.voice === "zh-CN-XiaoxiaoNeural", fresh.voice);

const srt = parseSrt("1\n00:00:01,000 --> 00:00:02,500\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,000\nNext line\n");
assert(srt.length === 2 && srt[0].start === 1 && srt[0].text === "Hello there.", JSON.stringify(srt));
const vtt = parseVtt("WEBVTT\n\n00:00:00.000 --> 00:00:01.200\n<c>Hi</c> there\n");
assert(vtt.length === 1 && vtt[0].text === "Hi there", JSON.stringify(vtt));
const bili = parseCaptionFile(JSON.stringify({ body: [{ from: 1, to: 2, content: "你好" }] }));
assert(bili.length === 1 && bili[0].text === "你好", JSON.stringify(bili));

const glossary = [{ source: "GPU", target: "显卡" }];
const hidden = protectLines(["The GPU is fast"], glossary);
assert(hidden.texts[0].includes("{{0}}") && !hidden.texts[0].includes("GPU"), hidden.texts[0]);
assert(restore(hidden.texts[0], hidden.maps[0]) === "The GPU is fast".replace("GPU", "显卡"), restore(hidden.texts[0], hidden.maps[0]));

const translated = await translateLines(["Hello GPU.", "Second line."], {
  source: "en",
  target: "zh-CN",
  glossary,
  translateText: async (text) => text.split("\n").map((line) => `译:${line}`).join("\n"),
});
assert(translated[0] === "译:Hello 显卡.", JSON.stringify(translated));
assert(translated[1] === "译:Second line.", translated[1]);

const withContext = await translateLines(["It stores the model."], {
  source: "en",
  target: "zh-CN",
  glossary: [],
  contextBefore: "The GPU is fast.\nIt is small.",
  translateText: async (text) => {
    const lines = text.split("\n");
    if (lines.length !== 3 || lines[0] !== "The GPU is fast." || lines[1] !== "It is small." || lines[2] !== "It stores the model.") {
      throw new Error(text);
    }
    return lines.map((line) => `译:${line}`).join("\n");
  },
});
assert(withContext[0] === "译:It stores the model.", JSON.stringify(withContext));

const tail = fitContext(["alpha", "beta", "gamma", "delta"], "Go.", 16);
assert(JSON.stringify(tail) === JSON.stringify(["gamma", "delta"]), JSON.stringify(tail));
const many = Array.from({ length: 6 }, (_, index) => `Earlier line ${index}.`);
const wide = fitContext(many, "Now.", 8000);
assert(wide.length === 6 && wide[5] === "Earlier line 5.", JSON.stringify(wide));
const packedSame = packContext(["alpha", "beta", "gamma"], "Go.", 8000);
assert(JSON.stringify(packedSame) === JSON.stringify(["alpha", "beta", "gamma"]), JSON.stringify(packedSame));
const longContext = Array.from({ length: 40 }, (_, index) => `Sentence ${index} about the river bridge market and the old stone road.`);
const plans = planContextRequests(longContext, "Now the player starts.", 420);
assert(plans[0].carriesCurrent && !plans[0].omittedSlice, JSON.stringify(plans.map((plan) => plan.earliestIndex)));
assert(plans.some((plan) => plan.omittedSlice && plan.text.endsWith("Now the player starts.")), "omitted lines go out with the current sentence");
assert(plans[0].chars <= 420 && plans[0].chars === plans[0].text.length, String(plans[0].chars));
assert(plans[0].originalIndexes.includes(0) && plans[0].originalIndexes.includes(39), plans[0].originalIndexes.join(","));
assert(plans[0].omittedIndexes.length > 0, "some lines cannot share the one free request");
assert(plans[0].text.startsWith(longContext[0]) && plans[0].text.endsWith("Now the player starts."), plans[0].text.slice(0, 80));
assert(!plans[0].text.includes("Terms:") && !plans[0].text.includes(";"), "no digest");
const marked = longContext.map((line, index) => (index === 19 ? "ZYMOSCOPE marks the middle of the lecture." : line));
const markedPlans = planContextRequests(marked, "Now ZYMOSCOPE.", 500);
const markedText = markedPlans.map((plan) => plan.text).join("\n");
assert(markedText.includes("ZYMOSCOPE marks the middle of the lecture."), markedText.slice(0, 240));
assert(markedPlans[0].originalIndexes.includes(0) && markedPlans[0].originalIndexes.includes(19) && markedPlans[0].originalIndexes.includes(39), markedPlans[0].originalIndexes.join(","));
const buried = Array.from({ length: 80 }, (_, index) => `Filler sentence ${index} describes the river bridge market and the old stone road.`);
[10, 20, 30].forEach((index) => { buried[index] = `ZYMOSCOPE marks point ${index} in the middle of the whole lecture.`; });
const buriedPlans = planContextRequests(buried, "Now ZYMOSCOPE.", 700);
const buriedText = buriedPlans.map((plan) => plan.text).join("\n");
assert(buriedText.includes("ZYMOSCOPE marks point 10 in the middle of the whole lecture."), buriedText.slice(0, 300));
assert(buriedPlans.every((plan) => plan.chars <= 700), buriedPlans.map((plan) => plan.chars).join(","));
const contextLog = [];
const logged = await translateLines(["Current sentence."], {
  source: "en",
  target: "zh-CN",
  glossary: [],
  contextBefore: longContext.join("\n"),
  contextBudget: 500,
  translateText: async (text) => text.split("\n").map((line) => `译:${line}`).join("\n"),
  onContext: (info) => contextLog.push({
    chars: info.chars,
    verbatim: info.verbatim,
    earliestIndex: info.earliestIndex,
    originalIndexes: info.originalIndexes,
    carriesCurrent: info.carriesCurrent,
    usedForCurrent: info.usedForCurrent,
    omittedSlice: info.omittedSlice,
  }),
});
assert(logged[0] === "译:Current sentence.", logged[0]);
assert(contextLog.length > 1, JSON.stringify(contextLog));
assert(contextLog.some((row) => row.omittedSlice), JSON.stringify(contextLog));
assert(contextLog.some((row) => row.earliestIndex === 0 && row.verbatim === true && row.carriesCurrent), JSON.stringify(contextLog));
assert(contextLog.every((row) => row.chars <= 500 && typeof row.verbatim === "boolean"), JSON.stringify(contextLog));
assert(contextLog.some((row) => row.usedForCurrent && row.originalIndexes.includes(0) && row.originalIndexes.includes(39)), JSON.stringify(contextLog));
const bridgeLines = [
  "The river market opens at dawn beside the stone road.",
  "BRIDGEWORD marks the middle of the lecture about the old bridge.",
  "People cross the road after the market closes for the night.",
];
const bridgeLog = [];
const bridged = await translateLines(["BRIDGEWORD is the point of this line."], {
  source: "en",
  target: "zh-CN",
  glossary: [],
  contextBefore: bridgeLines.join("\n"),
  contextBudget: 120,
  translateText: async (text) => text.split("\n").map((line) => (
    line.startsWith("BRIDGEWORD is")
      ? (text.includes("marks the middle") ? "中段译法：桥词就是这一点。" : "近处译法：桥词就是这一点。")
      : `译:${line}`
  )).join("\n"),
  onContext: (info) => bridgeLog.push({
    earliestIndex: info.earliestIndex,
    originalIndexes: info.originalIndexes,
    usedForCurrent: info.usedForCurrent,
    carriesCurrent: info.carriesCurrent,
  }),
});
assert(bridged[0] === "中段译法：桥词就是这一点。", bridged[0]);
assert(bridgeLog.some((row) => row.usedForCurrent && row.originalIndexes.includes(1)), JSON.stringify(bridgeLog));
const seenContext = [];
const withPlayer = await translateLines(["This is the Bilibili player."], {
  source: "en",
  target: "zh-CN",
  glossary: [],
  contextBefore: many.join("\n"),
  translateText: async (text) => {
    seenContext.push(text);
    if (text.includes("\n")) {
      return `${many.map((line) => `前文:${line}`).join("\n")}\n这是比利比利球员。`;
    }
    return "这是Bilibili播放器。";
  },
});
assert(withPlayer[0] === "这是Bilibili播放器。", withPlayer[0]);
assert(seenContext[0].split("\n").length === 7, seenContext[0]);
assert(seenContext.includes("This is the Bilibili player."), seenContext.join(" || "));

assert(needsPublicPlayerSense("This is the Bilibili player.", "这是比利比利球员。"), "named player person sense");
assert(needsPublicPlayerSense("This is the Coursera player.", "这是 Coursera 玩家。"), "coursera person sense");
assert(!needsPublicPlayerSense("This is the X player.", "这是X播放器。"), "one-letter name already says media player");
assert(!needsPublicPlayerSense("The player paused the video.", "播放器暂停了视频。"), "media reading stays");
assert(!needsPublicPlayerSense("The basketball player is fast.", "篮球运动员很快。"), "sport collocation is not retouched");
assert(!needsPublicPlayerSense("The game player reached the next level.", "游戏玩家达到了下一个层次。"), "game collocation is not retouched");

const onDevice = {
  "This is the Bilibili player.": "这是比利比利球员。",
  "This is the Coursera player.": "这是 Coursera 玩家。",
  "This is the Gumroad player.": "这是Gumroad玩家。",
  "This is the X player.": "这是X播放器。",
  "This is the Lakers player.": "这是湖人队的球员。",
  "The player paused the video.": "播放器暂停了视频。",
  "The game player reached the next level.": "游戏玩家达到了下一个层次。",
};
const publicSense = {
  "This is the Bilibili player.": "这是Bilibili播放器。",
  "This is the Coursera player.": "这是 Coursera 播放器。",
  "This is the Gumroad player.": "这是Gumroad播放器。",
  "This is the Lakers player.": "这是湖人队球员。",
};
const alone = [];
const sensed = await translateLines(Object.keys(onDevice), {
  source: "en",
  target: "zh-CN",
  glossary: [],
  batchSize: 8,
  translateText: async (text) => {
    if (!text.includes("\n")) alone.push(text);
    if (text.includes("\n")) return text.split("\n").map((line) => onDevice[line]).join("\n");
    return publicSense[text] || onDevice[text];
  },
});
assert(sensed[0] === "这是Bilibili播放器。", sensed[0]);
assert(sensed[1] === "这是 Coursera 播放器。", sensed[1]);
assert(sensed[2] === "这是Gumroad播放器。", sensed[2]);
assert(sensed[3] === "这是X播放器。", sensed[3]);
assert(sensed[4] === "这是湖人队球员。", sensed[4]);
assert(sensed[5] === "播放器暂停了视频。", sensed[5]);
assert(sensed[6] === "游戏玩家达到了下一个层次。", sensed[6]);
assert(alone.includes("This is the Bilibili player.") && alone.includes("This is the Lakers player."), alone.join("|"));
assert(!alone.includes("This is the X player.") && !alone.includes("The player paused the video."), alone.join("|"));
assert(!alone.includes("The game player reached the next level."), alone.join("|"));

let errors = 0;
const failed = await translateLines(["Keep me"], {
  source: "en",
  target: "zh-CN",
  glossary: [],
  translateText: async () => { throw new Error("down"); },
  onError: () => { errors += 1; },
});
assert(failed[0] === "Keep me" && errors > 0, "translation failure falls back");

assert(isChatter("Please subscribe to my channel today"), "chatter");
const short = buildStudy([
  { start: 0, end: 4, text: "Too short for chapters and notes here." },
], []);
assert(!short.ok && short.reason.includes("5 分钟"), short.reason);

const longSegments = Array.from({ length: 8 }, (_, index) => ({
  start: index * 50,
  end: index * 50 + 20,
  text: `Chapter point ${index} explains the main idea with enough words to keep.`,
}));
longSegments[7].end = 360;
const study = buildStudy(longSegments, glossary);
assert(study.ok && study.chapters.length >= 4, JSON.stringify(study.chapters?.map((chapter) => chapter.title)));
const markdown = toMarkdown(study, "笔记");
assert(markdown.includes("## 概要") && !markdown.includes("GPU → 显卡"), markdown.slice(-180));
const gpuStudy = buildStudy(longSegments.map((segment, index) => (
  index === 0 ? { ...segment, text: "The GPU is fast enough for this chapter point with enough words." } : segment
)), glossary);
assert(toMarkdown(gpuStudy, "笔记").includes("GPU → 显卡"), "gpu term stays when the caption says GPU");
assert(!markdown.includes("这是免费抽取式笔记") && !markdown.includes("第一点"), "no placeholder copy");
const listed = globalThis.TingyiNotes.withTranslatedSummary(
  "- The old bridge is the only way.\n\n- People cross every morning.",
  ["旧桥是唯一的路。", "人们每天早上过桥。"],
);
assert(listed === "- 旧桥是唯一的路。\n\n- 人们每天早上过桥。", listed);

const topics = [
  { start: 0, end: 20, text: "光合作用把阳光、水和二氧化碳变成植物能用的糖。" },
  { start: 22, end: 40, text: "叶绿体是进行光合作用的地方。" },
  { start: 70, end: 90, text: "法国大革命从巴黎的巴士底狱开始。" },
  { start: 92, end: 110, text: "巴士底狱被攻占之后，国民议会宣布人权。" },
  { start: 140, end: 160, text: "酸面团靠野生酵母慢慢发酵。" },
  { start: 162, end: 180, text: "面团醒发时会产生二氧化碳，所以面包会膨胀。" },
  { start: 220, end: 240, text: "天空呈蓝色是因为空气把蓝光散射得更多。" },
  { start: 242, end: 260, text: "日落时阳光穿过更厚的大气，红光留下来。" },
  { start: 300, end: 320, text: "水循环包括蒸发、凝结和降水。" },
  { start: 322, end: 340, text: "云里的水滴变大以后就会落到地面。" },
];
const topical = buildStudy(topics, []);
assert(topical.ok, topical.reason);
const blob = topical.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`).join(" | ");
assert(blob.includes("光合作用") && blob.includes("法国大革命") && blob.includes("酸面团") && blob.includes("水循环"), blob);
assert(topical.chapters.every((chapter) => chapter.title && chapter.bullets.length), JSON.stringify(topical.chapters));
const splitTopics = buildStudy([
  { start: 0, end: 4, text: "The GPU is fast." },
  { start: 260, end: 278, text: "The sky is blue because air scatters blue light." },
  { start: 280, end: 298, text: "Sunset leaves the red light behind." },
  { start: 320, end: 338, text: "The water cycle includes evaporation, condensation and rain." },
  { start: 340, end: 358, text: "The old bridge is the only way across the river." },
], []);
assert(splitTopics.ok, splitTopics.reason);
const splitBlob = splitTopics.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`);
const waterChapter = splitBlob.find((line) => line.includes("water cycle"));
const bridgeChapter = splitBlob.find((line) => line.includes("bridge"));
assert(waterChapter && bridgeChapter && waterChapter !== bridgeChapter, splitBlob.join(" | "));
assert(!waterChapter.includes("bridge") && !bridgeChapter.includes("water"), splitBlob.join(" | "));
const keptTogether = buildStudy([
  { start: 0, end: 4, text: "The GPU is fast." },
  { start: 120, end: 138, text: "The French Revolution began at the Bastille in Paris." },
  { start: 140, end: 158, text: "The assembly announced the rights of citizens." },
  { start: 190, end: 208, text: "Sourdough rises because wild yeast makes carbon dioxide." },
  { start: 210, end: 228, text: "The dough expands while it rests." },
  { start: 260, end: 278, text: "The sky is blue because air scatters blue light." },
  { start: 280, end: 298, text: "Sunset leaves the red light behind." },
  { start: 358, end: 360, text: "The old bridge is the only way across the river." },
], []);
const keptBlob = keptTogether.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`);
assert(keptBlob.some((line) => line.includes("Sourdough") && line.includes("expands")), keptBlob.join(" | "));
const skyChapter = keptBlob.find((line) => line.includes("sky"));
const sunsetChapter = keptBlob.find((line) => line.includes("Sunset"));
assert(skyChapter && sunsetChapter && skyChapter !== sunsetChapter, keptBlob.join(" | "));
const vetoed = buildStudy([
  { start: 0, end: 4, text: "The GPU is fast." },
  { start: 120, end: 138, text: "The French Revolution began at the Bastille in Paris." },
  { start: 140, end: 158, text: "The assembly announced the rights of citizens." },
  { start: 190, end: 208, text: "Sourdough rises because wild yeast makes carbon dioxide." },
  { start: 210, end: 228, text: "The dough expands while it rests." },
  { start: 260, end: 278, text: "The sky is blue because air scatters blue light." },
  { start: 280, end: 298, text: "Sunset leaves the red light behind." },
  { start: 358, end: 360, text: "The old bridge is the only way across the river." },
], [], () => true);
const vetoBlob = vetoed.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`);
assert(vetoBlob.some((line) => line.includes("French Revolution") && line.includes("assembly")), vetoBlob.join(" | "));
assert(vetoBlob.some((line) => line.includes("Sourdough") && line.includes("expands")), vetoBlob.join(" | "));
assert(!vetoBlob.some((line) => line.includes("sky") && line.includes("Sunset")), vetoBlob.join(" | "));
const withMeaning = buildStudy([
  { start: 0, end: 4, text: "The GPU is fast." },
  { start: 120, end: 138, text: "The French Revolution began at the Bastille in Paris." },
  { start: 140, end: 158, text: "The assembly announced the rights of citizens." },
  { start: 320, end: 338, text: "The water cycle includes evaporation, condensation and rain." },
  { start: 340, end: 358, text: "The old bridge is the only way across the river." },
], [], (left, right) => /revolution/i.test(left) && /assembly/i.test(right));
const meaningBlob = withMeaning.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`);
assert(meaningBlob.some((line) => line.includes("French Revolution") && line.includes("assembly")), meaningBlob.join(" | "));
assert(!meaningBlob.some((line) => line.includes("water cycle") && line.includes("bridge")), meaningBlob.join(" | "));
const groundedKept = globalThis.TingyiNotes.keepGrounded(
  ["本讲座使用显卡进行模型训练。", "它的保存或修复对于周边地区至关重要。"],
  ["显卡速度很快。", "本讲座使用显卡进行模型训练。"],
);
assert(groundedKept.some((line) => line.includes("显卡速度很快")), groundedKept.join(" | "));
assert(groundedKept.some((line) => line.includes("模型训练")), groundedKept.join(" | "));
assert(!groundedKept.some((line) => line.includes("保存或修复")), groundedKept.join(" | "));
const energy = globalThis.TingyiNotes.keepGrounded(
  ["光合作用将阳光转化为糖形式的化学能。", "光合作用利用阳光、水和二氧化碳来产生糖。"],
  ["光合作用将阳光、水和二氧化碳转化为糖。", "叶绿体是光合作用发生的场所。"],
);
assert(!energy.some((line) => line.includes("化学能")), energy.join(" | "));
assert(energy.some((line) => line.includes("转化为糖")), energy.join(" | "));
assert(energy.some((line) => line.includes("叶绿体")), energy.join(" | "));
assert(globalThis.TingyiNotes.resolvePronoun("它是过河的唯一选择。", "老桥") === "老桥是过河的唯一选择。", "pronoun");
assert(globalThis.TingyiTranslate.bindMention(
  "That pigment is the point of this line.",
  "The lecturer identifies the hidden pigment as BRONZELUME.",
).text === "BRONZELUME is the point of this line.", "bind pigment");
assert(globalThis.TingyiTranslate.bindMention(
  "That pigment is the point of this line.",
  "The lecturer names the pigment Mira.",
).text === "Mira is the point of this line.", "bind ordinary name");
assert(globalThis.TingyiTranslate.bindMention(
  "That remark is the point of this line.",
  "The lecturer also names a vessel called Mira during the lecture.",
).text === "Mira is the point of this line.", "bind remark from summary");
assert(globalThis.TingyiTranslate.bindMention(
  "This line stays in the original wording.",
  "The lecture names the vessel Mira during a long discussion of the river market and the stone road. Later this line stays in the original wording and this line stays long.",
).text === "This line stays in the original wording.", "leave a repeated this line");
const filler = "The lecture keeps talking about the river market, the stone road, and the afternoon light over the old town. Detail stays in the original wording so this line stays long enough to cross the free request budget.";
const packedPrevious = Array.from({ length: 90 }, (_, index) => (
  index === 40 ? `The lecturer names the vessel Mira. ${filler}` : `Sentence ${String(index).padStart(3, "0")} ${filler}`
));
const packedPlan = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That remark is the point of this line.", 12000)
  .find((plan) => plan.carriesCurrent);
assert(packedPlan.omittedIndexes.includes(40), `omitted ${packedPlan.omittedIndexes.slice(0, 8).join(",")}`);
assert(!packedPlan.originalIndexes.includes(40), "definition was packed");
const omittedPlan = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That remark is the point of this line.", 12000)
  .find((plan) => plan.omittedSlice);
assert(omittedPlan.originalIndexes.includes(40) && omittedPlan.originalIndexes.includes(27) && omittedPlan.originalIndexes.includes(63), omittedPlan.originalIndexes.join(","));
assert(omittedPlan.text.includes("names the vessel Mira") && omittedPlan.text.endsWith("That remark is the point of this line."), omittedPlan.text.slice(-80));
assert(omittedPlan.chars <= 12000, String(omittedPlan.chars));
assert(!packedPlan.text.includes("names the vessel Mira"), "defining sentence stayed out of the packed request");
const prosePlan = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That remark is the point of this line.", 12000)
  .find((plan) => plan.omittedProse);
assert(prosePlan && !prosePlan.text.includes("\n"), "continuous text has no line break");
assert(prosePlan.text.includes("names the vessel Mira") && prosePlan.text.endsWith("That remark is the point of this line."), prosePlan.text.slice(-90));
assert(prosePlan.chars <= 12000, String(prosePlan.chars));
const resolvePlan = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That remark is the point of this line.", 12000)
  .find((plan) => plan.omittedResolve);
assert(resolvePlan && resolvePlan.nameSource === "omitted-original" && resolvePlan.resolveIndex === 40, JSON.stringify(resolvePlan && { name: resolvePlan.name, index: resolvePlan.resolveIndex }));
assert(resolvePlan.text === `${resolvePlan.name} is the point of this line.`, resolvePlan.text);
assert(!resolvePlan.text.includes("names the"), resolvePlan.text);
const otherName = globalThis.TingyiTranslate.resolveFromOmitted("That remark is the point of this line.", [
  { index: 3, text: "The guide names the river Lumen." },
]);
assert(otherName.text === "Lumen is the point of this line." && otherName.index === 3, JSON.stringify(otherName));
const definingOnly = [{ index: 40, text: "The lecturer names the vessel Mira." }];
assert(globalThis.TingyiTranslate.resolveFromOmitted("That road is long.", definingOnly).text === "That road is long.", "leave road");
assert(globalThis.TingyiTranslate.resolveFromOmitted("That lecture is long.", definingOnly).text === "That lecture is long.", "leave lecture");
assert(globalThis.TingyiTranslate.resolveFromOmitted("That point is important.", definingOnly).text === "That point is important.", "leave point");
assert(globalThis.TingyiTranslate.resolveFromOmitted("That river is long.", [
  { index: 3, text: "The guide names the river Lumen." },
]).text === "That river is long.", "that plus named head stays");
const repeatedRemark = [
  { index: 3, text: "The guide names the river Lumen." },
  { index: 4, text: "Another remark follows the first remark." },
];
assert(globalThis.TingyiTranslate.resolveFromOmitted("That remark is the point of this line.", repeatedRemark).text === "That remark is the point of this line.", "leave a repeated remark");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That road is long.", 12000).some((plan) => plan.omittedResolve), "road does not open a resolve request");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That lecture is long.", 12000).some((plan) => plan.omittedResolve), "lecture does not open a resolve request");
const attachedRemark = globalThis.TingyiTranslate.attachReferredContent("That remark is the point of this line.", definingOnly);
assert(attachedRemark.attached && attachedRemark.rewritten, "remark attaches the sentence");
assert(attachedRemark.text === "The remark that the lecturer names the vessel Mira is the point of this line.", attachedRemark.text);
assert(attachedRemark.text.endsWith("is the point of this line."), attachedRemark.text);
assert(globalThis.TingyiTranslate.attachReferredContent("That road is long.", definingOnly).text === "That road is long.", "road stays");
assert(globalThis.TingyiTranslate.attachReferredContent("That lecture is long.", definingOnly).text === "That lecture is long.", "lecture stays");
assert(globalThis.TingyiTranslate.attachReferredContent("That point is important.", definingOnly).text === "That point is important.", "point stays");
const attachedLumen = globalThis.TingyiTranslate.attachReferredContent("That remark is the point of this line.", [
  { index: 3, text: "The guide names the river Lumen." },
]);
assert(attachedLumen.text === "The remark that the guide names the river Lumen is the point of this line.", attachedLumen.text);
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point does not attach");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That road is long.", 12000).some((plan) => plan.omittedAttach), "road does not attach");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That lecture is long.", 12000).some((plan) => plan.omittedAttach), "lecture does not attach");
const attachPlan = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That remark is the point of this line.", 12000)
  .find((plan) => plan.omittedAttach);
assert(attachPlan && attachPlan.englishRewritten && attachPlan.nameSource === "omitted-original", "attach plan");
assert(attachPlan.text.includes("is the point of this line.") && attachPlan.text.includes("names the vessel"), attachPlan.text);
const theRemark = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The remark is the point of this line.", 12000).find((plan) => plan.omittedAttach);
assert(theRemark && theRemark.text === "The remark that the lecturer names the vessel Mira is the point of this line.", theRemark && theRemark.text);
const theStatement = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The statement is clear.", 12000).find((plan) => plan.omittedAttach);
assert(theStatement && theStatement.text === "The statement that the lecturer names the vessel Mira is clear.", theStatement && theStatement.text);
for (const line of ["The point is important.", "The naming is important.", "The naming red boat arrived.", "That point is important.", "This vessel is ready.", "The weather is cold.", "Please ignore the remark.", "The line is long."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).some((plan) => plan.omittedAttach && /The (?:point|naming|line|remark) that the lecturer/.test(plan.text) && line !== "The remark is the point of this line."), line);
}
const attachedFinal = await globalThis.TingyiTranslate.translateLines(["That remark is the point of this line."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (
    text.includes("The remark that") && text.includes("is the point of this line")
      ? "讲师将这艘船命名为米拉的言论是这句话的重点。"
      : "米拉是这条线的点。"
  ),
});
assert(attachedFinal[0] === "讲师将这艘船命名为米拉的言论是这句话的重点。", attachedFinal[0]);
const remarkUse = [];
await globalThis.TingyiTranslate.translateLines(["That remark is the point of this line."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (
    text.includes("The remark that") && text.includes("names the vessel")
      ? "讲师把船命名为米拉的那句话是重点。"
      : "米拉是这句话的重点。"
  ),
  onContext: (info) => remarkUse.push(info),
});
assert(remarkUse.some((row) => row.usedForCurrent && row.omittedAttach && row.sent.includes("names the vessel")), "final remark uses the omitted sentence");
assert(!remarkUse.some((row) => row.usedForCurrent && row.omittedResolve), "name-only remark is not the final translation");
const shortNamed = packedPrevious.slice();
shortNamed[40] = `They named Mira. ${filler}`;
const shortRemark = globalThis.TingyiTranslate.planContextRequests(shortNamed, "That remark is the point of this line.", 12000).find((plan) => plan.omittedAttach);
assert(shortRemark && shortRemark.text === "The remark that they named Mira is the point of this line.", shortRemark && shortRemark.text);
assert(shortRemark.text.includes("named Mira") && shortRemark.text !== "Mira is the point of this line.", shortRemark.text);
const summarized = async (line) => {
  const seen = [];
  const final = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: packedPrevious.join("\n"),
    summarizeText: async () => "The lecturer names the vessel Mira during the lecture.",
    translateText: async (text) => {
      seen.push(text);
      const last = text.split("\n").pop();
      return text.split("\n").map((part) => (part === last ? `LAST:${part}` : `CTX:${part}`)).join("\n");
    },
  });
  return { final: final[0], seen };
};
const pointSummary = await summarized("That point is important.");
assert(pointSummary.final === "LAST:That point is important.", pointSummary.final);
assert(!pointSummary.seen.some((text) => text.split("\n").pop() === "Mira is important."), pointSummary.seen.map((text) => text.split("\n").pop()).join(" | "));
for (const line of ["This vessel is ready.", "That vessel is ready."]) {
  const kept = await summarized(line);
  assert(kept.final === `LAST:${line}`, `${line} -> ${kept.final}`);
}
assert(globalThis.TingyiTranslate.bindMention(
  "That point is important.",
  "The lecturer names the vessel Mira during the lecture.",
).text === "That point is important.", "summary leaves that point");
assert(globalThis.TingyiTranslate.bindMention(
  "That vessel is ready.",
  "The lecturer names the vessel Mira during the lecture.",
).text === "That vessel is ready.", "summary leaves that vessel");
assert(globalThis.TingyiTranslate.bindMention(
  "This vessel is ready.",
  "The lecturer names the vessel Mira during the lecture.",
).text === "This vessel is ready.", "summary leaves this vessel");
const flowLog = [];
const flowFinal = await globalThis.TingyiTranslate.translateLines(["The flow continues."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => {
    const flat = String(text || "").replace(/\s+/g, " ").trim();
    if (!text.includes("\n") && flat.endsWith("The flow continues.") && flat.length > "The flow continues.".length) {
      return flat.includes("names the vessel Mira") ? "讲师把船命名为米拉。流程继续。" : "预算流程继续。";
    }
    if (!text.includes("\n") && flat === "The flow continues.") return "流程仍在继续。";
    if (!text.includes("\n")) return "预算。";
    return text.split("\n").map((line) => (line === "The flow continues." ? "流程仍在继续。" : `译:${line}`)).join("\n");
  },
  onContext: (info) => flowLog.push(info),
});
assert(flowFinal[0] === "流程仍在继续。", flowFinal[0]);
assert(!flowLog.some((row) => row.usedForCurrent && !String(row.sent || "").includes("\n") && String(row.sent || "").endsWith("The flow continues.") && String(row.sent || "").length > "The flow continues.".length), "same-line wording is not the current sentence");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The flow continues.", 12000).some((plan) => plan.omittedAttach), "flow does not take a naming attachment");
assert(!/讲师|命名|米拉|Mira/.test(flowFinal[0]), flowFinal[0]);
for (const line of ["That point is important.", "This vessel is ready.", "That vessel is ready."]) {
  const keptLine = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: packedPrevious.join("\n"),
    translateText: async (text) => {
      if (!text.includes("\n") && text.endsWith(line)) return `前文。改写了${line}`;
      if (!text.includes("\n")) return "前文。";
      return text.split("\n").map((part) => (part === line ? `保持:${line}` : "CTX")).join("\n");
    },
  });
  assert(keptLine[0] === `保持:${line}`, `${line} -> ${keptLine[0]}`);
}
const hugeFact = `The archive keeps every earlier page. ${"Page stays in the original wording. ".repeat(800)}`;
assert(hugeFact.length > 12000, String(hugeFact.length));
const hugeLines = packedPrevious.slice();
hugeLines[45] = hugeFact;
const hugePlans = globalThis.TingyiTranslate.planContextRequests(hugeLines, "The flow continues.", 12000);
assert(hugePlans.every((plan) => plan.chars <= 12000), hugePlans.filter((plan) => plan.chars > 12000).map((plan) => plan.chars).join(","));
assert(!hugePlans.some((plan) => String(plan.text || "").includes("The flow continues.") && String(plan.text || "").includes("Page stays in the original wording")), "a long omitted line is not joined onto the current sentence");
assert(!hugePlans.some((plan) => plan.omittedProse && (plan.originalIndexes || []).includes(45)), "the oversized line is not a same-line current request");
["It sails at dawn.", "It rained all night.", "It failed yesterday.", "It costs a lot.", "It works.", "It looks fine.", "It is a nice day.", "The sky is clear."].forEach((line) => {
  assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).some((plan) => plan.omittedAttach), line);
});
const calledMira = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "It was called Mira.", 12000).find((plan) => plan.omittedAttach);
assert(calledMira && calledMira.text === "It was called Mira, the vessel that the lecturer names the vessel Mira.", calledMira && calledMira.text);
const namedMira = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "It was named Mira.", 12000).find((plan) => plan.omittedAttach);
assert(namedMira && namedMira.text === "It was named Mira, the vessel that the lecturer names the vessel Mira.", namedMira && namedMira.text);
const lowerMira = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "mira was chosen.", 12000).find((plan) => plan.omittedAttach);
assert(lowerMira && lowerMira.text === "mira, the vessel that the lecturer names the vessel Mira, was chosen.", lowerMira && lowerMira.text);
const upperMira = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "MIRA was chosen.", 12000).find((plan) => plan.omittedAttach);
assert(upperMira && upperMira.text === "MIRA, the vessel that the lecturer names the vessel Mira, was chosen.", upperMira && upperMira.text);
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "mira's cabin is small.", 12000).some((plan) => plan.omittedAttach), "lowercase possessive stays");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point stays beside case");
const adjunctPad = "Detail stays in the original wording. ".repeat(400);
const adjunctLines = packedPrevious.slice();
adjunctLines[40] = packedPrevious[41];
adjunctLines[45] = `The lecturer names the vessel Mira in the morning. ${adjunctPad}`;
const morningStop = globalThis.TingyiTranslate.planContextRequests(adjunctLines, "The lecturer stopped in the morning.", 12000).find((plan) => plan.omittedAttach);
assert(morningStop && morningStop.text === "The lecturer stopped in the morning (The lecturer names the vessel Mira in the morning).", morningStop && morningStop.text);
for (const line of ["The weather is cold in the morning.", "The sky is clear in the morning.", "The market is closed in the morning.", "The lesson is long in the morning.", "That point is important.", "This vessel is ready.", "The lecturer continues."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(adjunctLines, line, 12000).some((plan) => plan.omittedAttach && /in the morning \(The lecturer names/.test(plan.text)), line);
}
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The lecturer stopped in the morning.", 12000).some((plan) => plan.omittedAttach && /in the morning \(The lecturer/.test(plan.text)), "no morning phrase stays");
const morningSlow = adjunctLines.slice();
morningSlow[45] = `The lecturer spoke slowly in the morning. ${adjunctPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(morningSlow, "The lecturer stopped in the morning.", 12000).some((plan) => plan.omittedAttach), "slow morning does not attach");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "This vessel is ready.", 12000).some((plan) => plan.omittedAttach), "this vessel stays beside case");
const namingOnly = [{ index: 40, text: "The lecturer names the vessel Mira." }];
assert(globalThis.TingyiTranslate.attachItContent("It rained all night.", namingOnly).text === "It rained all night.", "rain stays");
assert(globalThis.TingyiTranslate.attachItContent("It sails at dawn.", namingOnly).text === "It sails at dawn.", "unconfirmed sail stays");
for (const line of [
  "Students remember the example.",
  "The crew waits.",
  "The weather is cold.",
  "Please open the door.",
  "The lecturer continues.",
  "It rained all night.",
  "This vessel is ready.",
  "That vessel is ready.",
  "As mentioned, the crew waits.",
  "That point is important.",
]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(namingOnly, line, 12000).some((plan) => plan.omittedAttach), line);
}
assert(globalThis.TingyiTranslate.resolveFromOmitted("That point is important.", namingOnly).text === "That point is important.", "point stays beside naming");
for (const line of [
  "The weather is cold.",
  "Please open the door.",
  "The lecturer continues.",
  "The sky is clear.",
  "The market is closed.",
  "The problem is serious.",
  "The topic is difficult.",
  "Students remember the example.",
  "The crew waits.",
  "Everyone waits.",
  "That point is important.",
  "The point of that remark is clear.",
  "I wrote that word down.",
  "The meaning of that name is unclear.",
  "Please ignore that note.",
  "I lost that quote.",
  "They changed that title.",
  "Look at that label.",
  "I forgot that term.",
]) {
  const plans = globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000);
  assert(!plans.some((plan) => plan.omittedAttach || plan.englishRewritten), line);
  assert(globalThis.TingyiTranslate.resolveFromOmitted(line, packedPrevious.map((text, index) => ({ index, text }))).text === line, line);
}
for (const line of [
  "Students remember the example.",
  "The crew waits.",
  "The weather is cold.",
  "Please open the door.",
  "The lecturer continues.",
  "The sky is clear.",
  "They remembered the story.",
  "The audience waits outside.",
  "The crew waits for the boat.",
  "The boat waited.",
  "I wait.",
  "Please wait.",
  "Nobody waits.",
  "We remember the example.",
  "The students still remember the example.",
  "Everyone waits.",
  "Someone waits.",
  "The captain waits.",
  "The audience waits.",
  "People wait.",
  "Later the crew waits.",
  "Then the students remember the example.",
]) {
  const plans = globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000);
  assert(!plans.some((plan) => plan.omittedAttach), line);
  assert(globalThis.TingyiTranslate.resolveFromOmitted(line, [{ index: 40, text: "The lecturer names the vessel Mira." }]).text === line, line);
}
async function productSailFinal(lines) {
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, "It sails at dawn.", 12000);
  const attach = plans.find((plan) => plan.omittedAttach);
  assert(attach && attach.text === "The vessel that the lecturer names the vessel Mira sails at dawn.", attach && attach.text);
  const final = await globalThis.TingyiTranslate.translateLines(["It sails at dawn."], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (
      text.includes("The vessel that") && text.includes("names the vessel") && text.includes("sails at dawn")
        ? "讲师将其命名为“米拉”的船只在黎明起航。"
        : "它在黎明时起航。"
    ),
  });
  assert(final[0] === "讲师将其命名为“米拉”的船只在黎明起航。", final[0]);
}
for (const index of [30, 41, 50]) {
  const lines = packedPrevious.slice();
  lines[index] = "The vessel sails toward the harbor.";
  await productSailFinal(lines);
  lines[index] = "The vessel sails.";
  await productSailFinal(lines);
}
const sameLine = packedPrevious.slice();
sameLine[40] = "The lecturer names the vessel Mira. The vessel sails.";
await productSailFinal(sameLine);
const sailLines = packedPrevious.slice();
sailLines[41] = "The vessel sails toward the harbor.";
const rainBesideSail = await globalThis.TingyiTranslate.translateLines(["It rained all night."], {
  source: "en",
  target: "zh-CN",
  contextBefore: sailLines.join("\n"),
  translateText: async (text) => (text === "It rained all night." ? "下了整整一夜的雨。" : "讲师将其命名为“米拉”的船只整夜都在下雨。"),
});
assert(rainBesideSail[0] === "下了整整一夜的雨。", rainBesideSail[0]);
const vesselFinal = await globalThis.TingyiTranslate.translateLines(["The vessel is ready."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (
    text.includes("The vessel that") && text.includes("names the vessel") && text.includes("is ready")
      ? "讲师命名为米拉的船已经准备好了。"
      : "船已经准备好了。"
  ),
});
const vesselPlans = globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The vessel is ready.", 12000);
const vesselPacked = vesselPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(vesselPacked.omittedIndexes.includes(40), vesselPacked.omittedIndexes.join(","));
assert(vesselFinal[0] === "讲师命名为米拉的船已经准备好了。", vesselFinal[0]);
for (const [line, expected] of [
  ["The same vessel is ready.", "The same vessel that the lecturer names the vessel Mira is ready."],
  ["The named vessel is ready.", "The named vessel that the lecturer names the vessel Mira is ready."],
  ["The vessel's deck is wet.", "The deck of the vessel that the lecturer names the vessel Mira is wet."],
  ["The vessel's upper deck is wet.", "The upper deck of the vessel that the lecturer names the vessel Mira is wet."],
  ["The same vessel's deck is wet.", "The deck of the same vessel that the lecturer names the vessel Mira is wet."],
  ["The same vessel's upper deck is wet.", "The upper deck of the same vessel that the lecturer names the vessel Mira is wet."],
  ["The named vessel's deck is wet.", "The deck of the named vessel that the lecturer names the vessel Mira is wet."],
  ["The vessel, which is ready, leaves.", "The vessel that the lecturer names the vessel Mira, which is ready, leaves."],
  ["After lunch the same vessel leaves.", "After lunch the same vessel that the lecturer names the vessel Mira leaves."],
]) {
  const attach = globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).find((plan) => plan.omittedAttach);
  assert(attach && attach.text === expected && attach.name === "Mira", attach && attach.text);
}
for (const line of ["The other vessel is ready.", "The new vessel is ready.", "Our vessel is ready.", "A vessel is ready.", "Another vessel is ready."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).some((plan) => plan.omittedAttach), line);
}
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The deck is wet.", 12000).some((plan) => plan.omittedAttach), "deck stays without a part link");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "Mira's cabin is small.", 12000).some((plan) => plan.omittedAttach), "name possessive stays");
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "The vessel's upper deck remains wet.", 12000).some((plan) => plan.omittedAttach), "unparsed possessive stays");
for (const line of ["What the lecturer names is ready.", "What the teacher names is ready.", "What names is ready.", "I know what the lecturer names.", "What the baby named is cute.", "I want to sail at dawn.", "To sail at dawn is the plan.", "The naming surprised everyone.", "The naming is important.", "The naming red boat arrived.", "The naming of the child surprised everyone.", "The naming ceremony ended.", "The naming students arrived."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).some((plan) => plan.omittedAttach), line);
}
const sailLinesForInfinitive = packedPrevious.slice();
sailLinesForInfinitive[41] = "The vessel sails toward the harbor.";
const infinitive = globalThis.TingyiTranslate.planContextRequests(sailLinesForInfinitive, "To sail at dawn is the plan.", 12000).find((plan) => plan.omittedAttach);
assert(infinitive && infinitive.text === "For the vessel that the lecturer names the vessel Mira to sail at dawn is the plan." && infinitive.name === "Mira", infinitive && infinitive.text);
for (const line of ["I want to sail at dawn.", "To wait outside is hard.", "To open the door is easy.", "The weather is cold.", "What the lecturer names is ready.", "The vessel's upper deck remains wet."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(sailLinesForInfinitive, line, 12000).some((plan) => plan.omittedAttach), line);
}
for (const line of [
  "Once named, the crew sits.",
  "A child named, the crew sits.",
  "The baby named, the parents smiled.",
  "They named, the crew sits.",
  "Named, the crew sits.",
  "They called, the crew sits.",
]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000).some((plan) => plan.omittedAttach || plan.englishRewritten), line);
}
for (const [link, line] of [
  ["The deck of the vessel was cleaned.", "The deck is wet."],
  ["The crew of the vessel stayed aboard.", "The crew waits."],
  ["The color of the vessel is blue.", "The color is fading."],
  ["The door of the vessel is shut.", "Please open the door."],
]) {
  const lines = packedPrevious.slice();
  lines[41] = link;
  assert(!globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).some((plan) => plan.omittedAttach), `${line} after ${link}`);
}
const skyFinal = await globalThis.TingyiTranslate.translateLines(["The sky is clear."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (text === "The sky is clear." ? "天空是晴朗的。" : "讲师命名了船。"),
});
assert(skyFinal[0] === "天空是晴朗的。", skyFinal[0]);
for (const line of ["This vessel is ready.", "That vessel is ready.", "This vessel sails at dawn.", "That vessel waits."]) {
  const final = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: packedPrevious.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(final[0] === "ORIGINAL", `${line} -> ${final[0]}`);
}
const harborLines = packedPrevious.slice();
harborLines[41] = "The vessel sails toward the harbor.";
const harborPlans = globalThis.TingyiTranslate.planContextRequests(harborLines, "The harbor is quiet.", 12000);
const harborPacked = harborPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(harborPacked.omittedIndexes.includes(40) && !harborPacked.originalIndexes.includes(40), harborPacked.omittedIndexes.join(","));
assert(harborPacked.originalIndexes.includes(41), "bridge sentence stays packed");
const harborAttach = harborPlans.find((plan) => plan.omittedAttach);
assert(harborAttach && harborAttach.text === "The harbor that the vessel that the lecturer names the vessel Mira sails toward is quiet.", harborAttach && harborAttach.text);
const quietHarbor = globalThis.TingyiTranslate.planContextRequests(harborLines, "The quiet harbor is still.", 12000).find((plan) => plan.omittedAttach);
assert(quietHarbor && quietHarbor.text === "The quiet harbor that the vessel that the lecturer names the vessel Mira sails toward is still.", quietHarbor && quietHarbor.text);
assert(!globalThis.TingyiTranslate.planContextRequests(harborLines, "The very old quiet harbor is still.", 12000).some((plan) => plan.omittedAttach), "three modifiers stay");
const towardMarket = packedPrevious.slice();
towardMarket[41] = "The vessel sails toward the market.";
assert(!globalThis.TingyiTranslate.planContextRequests(towardMarket, "The quiet market is closed.", 12000).some((plan) => plan.omittedAttach), "toward the market stays");
assert(!globalThis.TingyiTranslate.planContextRequests(towardMarket, "The market is closed.", 12000).some((plan) => plan.omittedAttach), "market stays");
const omittedSail = packedPrevious.slice();
omittedSail[45] = `The vessel sails toward the harbor. ${"Detail stays in the original wording. ".repeat(800)}`;
const omittedHarborPlans = globalThis.TingyiTranslate.planContextRequests(omittedSail, "The quiet harbor is still.", 12000);
const omittedHarborPacked = omittedHarborPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(omittedHarborPacked.omittedIndexes.includes(45), "long sailing sentence is omitted");
const omittedHarbor = omittedHarborPlans.find((plan) => plan.omittedAttach);
assert(omittedHarbor && omittedHarbor.text === "The quiet harbor that the vessel that the lecturer names the vessel Mira sails toward is still.", omittedHarbor && omittedHarbor.text);
const harborFinal = await globalThis.TingyiTranslate.translateLines(["The harbor is quiet."], {
  source: "en",
  target: "zh-CN",
  contextBefore: harborLines.join("\n"),
  translateText: async (text) => (
    text.includes("names the vessel") && text.includes("is quiet")
      ? "港口（讲师把船命名为米拉）是安静的。"
      : "港口是安静的。"
  ),
});
assert(harborFinal[0] === "港口（讲师把船命名为米拉）是安静的。", harborFinal[0]);
for (const line of ["The sails are torn.", "Toward the end it fails."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(harborLines, line, 12000).some((plan) => plan.omittedAttach), line);
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: harborLines.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${line} -> ${stayed[0]}`);
}
const riverLines = packedPrevious.slice();
riverLines[40] = "The lecturer names the vessel Mira. The lecture keeps talking about the market, the stone road, and the afternoon light over the old town. Detail stays in the original wording so this line stays long enough to cross the free request budget.";
riverLines[41] = "The vessel crosses the river.";
const riverPlans = globalThis.TingyiTranslate.planContextRequests(riverLines, "The river is wide.", 12000);
const riverPacked = riverPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(riverPacked.omittedIndexes.includes(40), riverPacked.omittedIndexes.join(","));
assert(!riverPlans.some((plan) => plan.omittedAttach), "river does not attach");
const riverFinal = await globalThis.TingyiTranslate.translateLines(["The river is wide."], {
  source: "en",
  target: "zh-CN",
  contextBefore: riverLines.join("\n"),
  translateText: async (text) => (text === "The river is wide." ? "ORIGINAL" : "REWRITTEN"),
});
assert(riverFinal[0] === "ORIGINAL", riverFinal[0]);
for (const bridge of ["The vessel sails toward the harbor.", "The vessel sails into the harbor."]) {
  for (const index of [30, 35, 41, 50, 55]) {
    const lines = packedPrevious.slice();
    lines[index] = bridge;
    const plans = globalThis.TingyiTranslate.planContextRequests(lines, "The harbor is quiet.", 12000);
    const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
    assert(packed.omittedIndexes.includes(40) && packed.originalIndexes.includes(index), `${bridge} @${index}`);
    const attach = plans.find((plan) => plan.omittedAttach);
    assert(attach && attach.text.includes("names the vessel") && attach.text.includes("is quiet."), attach && attach.text);
  }
}
const intoLines = packedPrevious.slice();
intoLines[41] = "The vessel sails into the harbor.";
const intoFinal = await globalThis.TingyiTranslate.translateLines(["The harbor is quiet."], {
  source: "en",
  target: "zh-CN",
  contextBefore: intoLines.join("\n"),
  translateText: async (text) => (
    text.includes("names the vessel") && text.includes("is quiet")
      ? "港口（讲师把船命名为米拉）是安静的。"
      : "港口是安静的。"
  ),
});
assert(intoFinal[0] === "港口（讲师把船命名为米拉）是安静的。", intoFinal[0]);
for (const [bridge, line] of [
  ["The vessel returns from the market.", "The market is closed."],
  ["The vessel belongs to the lecture.", "The lecture continues slowly."],
  ["The vessel crosses across the river.", "The river is wide."],
  ["The vessel runs into the problem.", "The problem is serious."],
  ["The vessel turns onto the topic.", "The topic is difficult."],
  ["The vessel sails into the market.", "The market is closed."],
]) {
  const lines = packedPrevious.slice();
  lines[41] = bridge;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(40) && packed.originalIndexes.includes(41), `${line} pack`);
  assert(!plans.some((plan) => plan.omittedAttach), line);
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${line} -> ${stayed[0]}`);
}
for (const [line, marker, translated] of [
  ["The deck of the vessel is wet.", "is wet", "甲板（讲师把船命名为米拉）是湿的。"],
  ["They painted the vessel blue.", "painted the vessel", "他们把船漆成了蓝色。"],
  ["Mira leaves at dawn.", "leaves at dawn", "米拉（讲师把船命名为米拉）黎明离开。"],
  ["The crew calls Mira later.", "calls Mira", "船员后来叫米拉。"],
  ["As mentioned, the vessel is ready.", "As mentioned, the vessel", "如前所述，船已经准备好了。"],
]) {
  const plans = globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(40) && !packed.originalIndexes.includes(40), `${line} omitted`);
  const attach = plans.find((plan) => plan.omittedAttach);
  assert(attach && attach.text.includes("names the vessel") && attach.text.includes(marker), attach && attach.text);
  const final = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: packedPrevious.join("\n"),
    translateText: async (text) => (
      text.includes("names the vessel") && text.includes(marker) ? translated : "ORIGINAL"
    ),
  });
  assert(final[0] === translated, `${line} -> ${final[0]}`);
}
for (const line of [
  "As mentioned, the crew waits.",
  "As stated, the crew waits.",
  "As noted, the crew waits.",
  "As said, the crew waits.",
  "As mentioned, the weather changed.",
  "The window is open.",
  "The sky is clear.",
  "That point is important.",
]) {
  const plans = globalThis.TingyiTranslate.planContextRequests(packedPrevious, line, 12000);
  assert(!plans.some((plan) => plan.omittedAttach), line);
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: packedPrevious.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${line} -> ${stayed[0]}`);
}
const unnamed = packedPrevious.slice();
unnamed[40] = unnamed[0];
const unnamedMention = await globalThis.TingyiTranslate.translateLines(["As mentioned, the crew waits."], {
  source: "en",
  target: "zh-CN",
  contextBefore: unnamed.join("\n"),
  translateText: async (text) => (text === "As mentioned, the crew waits." ? "ORIGINAL" : "REWRITTEN"),
});
assert(unnamedMention[0] === "ORIGINAL", unnamedMention[0]);
const windowLines = packedPrevious.slice();
const windowFact = "The classroom keeps a tall window.";
windowLines[45] = `${windowFact} ${"Detail stays in the original wording. ".repeat(400)}`;
assert(windowLines[45].length > 12000, String(windowLines[45].length));
const windowPlans = globalThis.TingyiTranslate.planContextRequests(windowLines, "The window is open.", 12000);
const windowPacked = windowPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(windowPacked.omittedIndexes.includes(45) && !windowPacked.originalIndexes.includes(45), windowPacked.omittedIndexes.join(","));
const windowAttach = windowPlans.find((plan) => plan.omittedAttach);
assert(windowAttach && windowAttach.text === "The window (the classroom keeps a tall window) is open.", windowAttach && windowAttach.text);
assert(!windowAttach.text.includes("names the vessel"), windowAttach.text);
const windowFinal = await globalThis.TingyiTranslate.translateLines(["The window is open."], {
  source: "en",
  target: "zh-CN",
  contextBefore: windowLines.join("\n"),
  translateText: async (text) => (
    text.includes("classroom keeps a tall window") && text.includes("is open")
      ? "窗户（教室有一扇高窗）开着。"
      : "ORIGINAL"
  ),
});
assert(windowFinal[0] === "窗户（教室有一扇高窗）开着。", windowFinal[0]);
const skyBesideWindow = await globalThis.TingyiTranslate.translateLines(["The sky is clear."], {
  source: "en",
  target: "zh-CN",
  contextBefore: windowLines.join("\n"),
  translateText: async (text) => (text === "The sky is clear." ? "ORIGINAL" : "REWRITTEN"),
});
assert(skyBesideWindow[0] === "ORIGINAL", skyBesideWindow[0]);
const riverBesideWindow = globalThis.TingyiTranslate.planContextRequests(windowLines, "The river is wide.", 12000);
assert(!riverBesideWindow.some((plan) => plan.omittedAttach), "river stays beside the window fact");
const longPad = "Detail stays in the original wording. ".repeat(400);
for (const [fact, line] of [
  ["The cleaner broke the window last winter.", "The window is open."],
  ["Nobody mentioned a window in the hall.", "The window is open."],
  ["The door of the hall was painted green.", "The door is closed."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(45), fact);
  assert(!plans.some((plan) => plan.omittedAttach), fact);
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${fact} -> ${stayed[0]}`);
}
const bothWindows = packedPrevious.slice();
bothWindows[45] = `${windowFact} ${longPad}`;
bothWindows[50] = `The hall has a wide window. ${longPad}`;
const bothPlans = globalThis.TingyiTranslate.planContextRequests(bothWindows, "The window is open.", 12000);
const bothPacked = bothPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(bothPacked.omittedIndexes.includes(45) && bothPacked.omittedIndexes.includes(50), bothPacked.omittedIndexes.join(","));
const bothAttach = bothPlans.find((plan) => plan.omittedAttach);
assert(bothAttach && bothAttach.text === "The window (the classroom keeps a tall window; the hall has a wide window) is open.", bothAttach && bothAttach.text);
const mixedWindows = packedPrevious.slice();
mixedWindows[45] = `${windowFact} ${longPad}`;
mixedWindows[50] = `Nobody mentioned a window in the hall. ${longPad}`;
const mixedAttach = globalThis.TingyiTranslate.planContextRequests(mixedWindows, "The window is open.", 12000).find((plan) => plan.omittedAttach);
assert(mixedAttach && mixedAttach.text === "The window (the classroom keeps a tall window) is open.", mixedAttach && mixedAttach.text);
for (const line of ["A window is open.", "The windows are open."]) {
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: windowLines.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${line} -> ${stayed[0]}`);
}
assert(!globalThis.TingyiTranslate.planContextRequests(windowLines, "The crew waits.", 12000).some((plan) => plan.omittedAttach), "crew waits does not take the naming sentence");
const shortWindow = packedPrevious.slice();
shortWindow[45] = windowFact;
const shortPlans = globalThis.TingyiTranslate.planContextRequests(shortWindow, "The window is open.", 12000);
const shortPacked = shortPlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(!shortPacked.omittedIndexes.includes(45), "short window fact is packed");
assert(!shortPlans.some((plan) => plan.omittedAttach), "packed window fact does not attach");
const namedWindow = packedPrevious.slice();
namedWindow[40] = `The lecturer names the window Mira. ${filler}`;
const namedWindowAttach = globalThis.TingyiTranslate.planContextRequests(namedWindow, "The window is open.", 12000).find((plan) => plan.omittedAttach);
assert(namedWindowAttach && namedWindowAttach.text === "The window that the lecturer names the window Mira is open.", namedWindowAttach && namedWindowAttach.text);
for (const [fact, expected] of [
  ["The classroom keeps a window.", "The window (the classroom keeps a window) is open."],
  ["There is a tall window in the classroom.", "The window (there is a tall window in the classroom) is open."],
  ["The classroom keeps a tall window closed.", "The window (the classroom keeps a tall window closed) is open."],
  ["The classroom keeps a window open.", "The window (the classroom keeps a window open) is open."],
  ["The classroom has a window open.", "The window (the classroom has a window open) is open."],
  ["The lecture hall keeps a tall window.", "The window (the lecture hall keeps a tall window) is open."],
  ["The lecture hall has a window open.", "The window (the lecture hall has a window open) is open."],
  ["The meeting room keeps a tall window.", "The window (the meeting room keeps a tall window) is open."],
  ["The house has a free window.", "The window (the house has a free window) is open."],
  ["The classroom has a free window.", "The window (the classroom has a free window) is open."],
  ["The lecture hall has a free window.", "The window (the lecture hall has a free window) is open."],
  ["The library has a short window.", "The window (the library has a short window) is open."],
  ["The apartment has a free window.", "The window (the apartment has a free window) is open."],
  ["There is a short window.", "The window (there is a short window) is open."],
  ["The classroom has an open window.", "The window (the classroom has an open window) is open."],
  ["There is an open window.", "The window (there is an open window) is open."],
  ["There is a narrow window.", "The window (there is a narrow window) is open."],
  ["The studio has a narrow window.", "The window (the studio has a narrow window) is open."],
  ["The kitchen has a narrow window.", "The window (the kitchen has a narrow window) is open."],
  ["The house has an open window.", "The window (the house has an open window) is open."],
  ["The library has an open window.", "The window (the library has an open window) is open."],
  ["The lecture hall has an open window.", "The window (the lecture hall has an open window) is open."],
  ["The meeting room has an open window.", "The window (the meeting room has an open window) is open."],
  ["There is a tall window facing the street.", "The window (there is a tall window facing the street) is open."],
  ["There is a tall window that faces the street.", "The window (there is a tall window that faces the street) is open."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, "The window is open.", 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(45), fact);
  const attach = plans.find((plan) => plan.omittedAttach);
  assert(attach && attach.text === expected, attach && attach.text);
  const stayed = await globalThis.TingyiTranslate.translateLines(["The window is open."], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (text === expected ? "ATTACHED" : "ORIGINAL"),
  });
  assert(stayed[0] === "ATTACHED", `${fact} -> ${stayed[0]}`);
}
const timeWindow = packedPrevious.slice();
timeWindow[45] = `The lecture has a long window of time. ${longPad}`;
const timePlans = globalThis.TingyiTranslate.planContextRequests(timeWindow, "The window is open.", 12000);
const timePacked = timePlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(timePacked.omittedIndexes.includes(45), "time window stays omitted");
assert(!timePlans.some((plan) => plan.omittedAttach), "window of time does not attach");
const timeFinal = await globalThis.TingyiTranslate.translateLines(["The window is open."], {
  source: "en",
  target: "zh-CN",
  contextBefore: timeWindow.join("\n"),
  translateText: async (text) => (text === "The window is open." ? "ORIGINAL" : "REWRITTEN"),
});
assert(timeFinal[0] === "ORIGINAL", timeFinal[0]);
for (const fact of [
  "The carriage has a window seat.",
  "The shop has a window display.",
  "The carriage keeps a window seat.",
  "The shop holds a window display.",
  "The carriage keeps a window seat reserved.",
  "There is a short window of opportunity.",
  "The lecture has a window free.",
  "The shop has a window clear.",
  "The lecture has a free window.",
  "The course has a free window.",
  "The lecture has an open window.",
  "The schedule has a short window.",
  "The meeting has a narrow window.",
  "The course has an available window.",
  "The launch has a brief window.",
  "The project has a limited window.",
  "The class has an open window.",
  "There is an available window.",
  "The session has an open window.",
  "The lesson has an open window.",
  "The seminar has an open window.",
  "The interview has an open window.",
  "The launch has an open window.",
  "The launch has a short window.",
  "The project has an open window.",
  "The project has a narrow window.",
  "The deadline has a narrow window.",
  "The opportunity has a narrow window.",
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, "The window is open.", 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(45), fact);
  assert(!plans.some((plan) => plan.omittedAttach), fact);
  const stayed = await globalThis.TingyiTranslate.translateLines(["The window is open."], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (text === "The window is open." ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${fact} -> ${stayed[0]}`);
}
const exampleLines = packedPrevious.slice();
exampleLines[45] = `The example concerns the old stone bridge. ${longPad}`;
const examplePlans = globalThis.TingyiTranslate.planContextRequests(exampleLines, "Students remember the example.", 12000);
const examplePacked = examplePlans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
assert(examplePacked.omittedIndexes.includes(45), examplePacked.omittedIndexes.join(","));
const exampleAttach = examplePlans.find((plan) => plan.omittedAttach);
assert(exampleAttach && exampleAttach.text === "Students remember the example (the example concerns the old stone bridge).", exampleAttach && exampleAttach.text);
const mentionedExample = packedPrevious.slice();
mentionedExample[45] = `The example marks the old stone tower. ${longPad}`;
const mentionedAttach = globalThis.TingyiTranslate.planContextRequests(mentionedExample, "As mentioned, the example is useful.", 12000).find((plan) => plan.omittedAttach);
assert(mentionedAttach && mentionedAttach.text === "As mentioned, the example (the example marks the old stone tower) is useful.", mentionedAttach && mentionedAttach.text);
assert(!globalThis.TingyiTranslate.planContextRequests(mentionedExample, "As mentioned, the weather changed.", 12000).some((plan) => plan.omittedAttach), "as mentioned weather stays");
assert(!globalThis.TingyiTranslate.planContextRequests(mentionedExample, "As mentioned, the crew waits.", 12000).some((plan) => plan.omittedAttach), "as mentioned crew stays");
const exampleFinal = await globalThis.TingyiTranslate.translateLines(["Students remember the example."], {
  source: "en",
  target: "zh-CN",
  contextBefore: exampleLines.join("\n"),
  translateText: async (text) => (
    text.includes("concerns the old stone bridge") && text.includes("Students remember the example")
      ? "学生们记得那个例子（那个例子说的是老石桥）。"
      : "ORIGINAL"
  ),
});
assert(exampleFinal[0] === "学生们记得那个例子（那个例子说的是老石桥）。", exampleFinal[0]);
const crewLines = packedPrevious.slice();
crewLines[45] = `The crew kept the night watch. ${longPad}`;
const crewAttach = globalThis.TingyiTranslate.planContextRequests(crewLines, "The crew waits.", 12000).find((plan) => plan.omittedAttach);
assert(crewAttach && crewAttach.text === "The crew (the crew kept the night watch) waits.", crewAttach && crewAttach.text);
const keepsWatchLines = packedPrevious.slice();
keepsWatchLines[45] = `The crew kept the night watch. ${longPad}`;
const keepsWatchAttach = globalThis.TingyiTranslate.planContextRequests(keepsWatchLines, "The crew keeps watch.", 12000).find((plan) => plan.omittedAttach);
assert(keepsWatchAttach && keepsWatchAttach.text === "The crew (the crew kept the night watch) keeps watch.", keepsWatchAttach && keepsWatchAttach.text);
assert(!globalThis.TingyiTranslate.planContextRequests(keepsWatchLines, "The crew is ready.", 12000).some((plan) => plan.omittedAttach), "ready stays beside the night watch");
const watchLines = packedPrevious.slice();
watchLines[45] = `The crew kept watch beside the gate. ${longPad}`;
const watchAttach = globalThis.TingyiTranslate.planContextRequests(watchLines, "The crew waits.", 12000).find((plan) => plan.omittedAttach);
assert(watchAttach && watchAttach.text === "The crew (the crew kept watch beside the gate) waits.", watchAttach && watchAttach.text);
const keepsLines = packedPrevious.slice();
keepsLines[45] = `The crew keeps watch beside the gate. ${longPad}`;
const keepsAttach = globalThis.TingyiTranslate.planContextRequests(keepsLines, "The crew waits.", 12000).find((plan) => plan.omittedAttach);
assert(keepsAttach && keepsAttach.text === "The crew (the crew keeps watch beside the gate) waits.", keepsAttach && keepsAttach.text);
const stoodLines = packedPrevious.slice();
stoodLines[45] = `The crew stood watch beside the gate. ${longPad}`;
const stoodAttach = globalThis.TingyiTranslate.planContextRequests(stoodLines, "The crew waits.", 12000).find((plan) => plan.omittedAttach);
assert(stoodAttach && stoodAttach.text === "The crew (the crew stood watch beside the gate) waits.", stoodAttach && stoodAttach.text);
const plainExample = await globalThis.TingyiTranslate.translateLines(["Students remember the example."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (text === "Students remember the example." ? "ORIGINAL" : "REWRITTEN"),
});
assert(plainExample[0] === "ORIGINAL", plainExample[0]);
for (const fact of [
  "The old example concerns the stone bridge.",
  "The famous example concerns the stone bridge.",
  "The very famous example concerns the stone bridge.",
  "The example concerned the old stone bridge.",
  "The example refers to the old stone bridge.",
  "The example concerns old stone bridges.",
  "The example is about bridges.",
  "The example was about bridges.",
  "The example is the story of the old stone bridge.",
  ...["shows", "means", "describes", "explains", "illustrates", "represents", "stands for", "deals with"].map((verb) => `The example ${verb} the old stone bridge.`),
  "The example shows the bridge.",
  "The example means rain.",
  "The example describes a bridge.",
  ...["showed", "described", "meant", "explained"].map((verb) => `The example ${verb} the old stone bridge.`),
  ...["denotes", "indicates", "signifies", "defines", "depicts", "expresses", "relates to"].map((verb) => `The example ${verb} the old stone bridge.`),
  "The example is defined as the old stone bridge.",
  "The example was defined as the old stone bridge.",
  "The example denotes the bridge.",
  "The example indicates rain.",
  "The example signifies a bridge.",
  "The example depicts the bridge.",
  "The example defines a bridge.",
  ...["denoted", "indicated", "signified", "defined", "depicted", "expressed", "related to"].map((verb) => `The example ${verb} the old stone bridge.`),
  ...["symbolizes", "implies", "suggests", "designates", "identifies", "portrays", "conveys", "characterizes", "corresponds to", "equals", "specifies", "clarifies"].map((verb) => `The example ${verb} the old stone bridge.`),
  "The example symbolized the old stone bridge.",
  "The example is known as the old stone bridge.",
  "The example was known as the old stone bridge.",
  "The example symbolizes an old stone bridge.",
  "The example implies an old stone bridge.",
  "The example symbolizes old stone bridges.",
  "The example symbolizes the bridge.",
  ...["embodies", "epitomizes", "exemplifies", "encapsulates", "typifies", "personifies", "signposts", "heralds", "betokens", "foreshadows", "presages", "connotes", "evokes", "matches", "parallels", "mirrors", "echoes", "reflects", "captures", "signals", "labels"].map((verb) => `The example ${verb} the old stone bridge.`),
  ...["summarizes", "outlines", "demonstrates", "reveals", "highlights", "emphasizes", "underscores", "proves", "confirms", "establishes", "articulates", "communicates", "manifests", "allegorizes", "marks"].map((verb) => `The example ${verb} the old stone bridge.`),
  "The example points to the old stone bridge.",
  "The example points toward the old stone bridge.",
  "The example serves as the old stone bridge.",
  "The example counts as the old stone bridge.",
  "The example amounts to the old stone bridge.",
  "The example refers back to the old stone bridge.",
  "The example symbolises the old stone bridge.",
  "The example epitomises the old stone bridge.",
  "The example summarises the old stone bridge.",
  "The example summarizes the old stone tower.",
  "The example demonstrates the old stone gate.",
  "The example marks the old stone tower.",
  "The example outlines the river market.",
  "The example reveals the hidden harbor.",
  "The example points to the old stone tower.",
  "The example serves as the old stone tower.",
  "The example counts as the old stone tower.",
  "The example amounts to the old stone tower.",
  "The example refers back to the old stone tower.",
  "The example symbolizes the old stone tower.",
  "The example embodies the old stone tower.",
  "The example defines the old stone tower.",
  "The example summarises the old stone tower.",
  "The example marks the old stone door.",
  "The example summarizes the old stone door.",
  "The example serves as the old stone door.",
  "The example points to the old stone door.",
  "The example summarizes the attendance sheet.",
  "The example marks the pale marble tower.",
  "The example points to the pale marble tower.",
  "The example summarizes the pale marble tower.",
  "The example marks the old stone idea.",
  "The example points to the old custom.",
  "The example serves as the old lesson.",
  "The example marks the old poem.",
  "The example demonstrates the old argument.",
  "The example outlines the old story.",
  "The example reveals the hidden meaning.",
  "The example marks the old stone road.",
  "The example points to the old stone road.",
  "The example highlights the old stone gate.",
  "The example marks the old stone house.",
  "The example marks the old concept.",
  "The example points to the old theory.",
  "The example serves as the old rule.",
  "The example demonstrates the old principle.",
  "The example outlines the old claim.",
  "The example reveals the hidden definition.",
  "The example marks the old symbol.",
  "The example summarizes the old concept.",
  "The example marks the old stone city.",
  "The example points to the old town.",
  "The example serves as the old station.",
  "The example marks the old river.",
  "The example marks the old stone library.",
  "The example marks the next idea.",
  "The example marks an old concept.",
  "The example marks the first concept.",
  "The example marks the ancient concept.",
  "The example points to the quiet theory.",
  "The example serves as the central rule.",
  "The example marks the wooden desk.",
  "The example marks the last idea.",
  "The example marks the second concept.",
  "The example marks the main argument.",
  "The example marks the small concept.",
  "The example points to the long theory.",
  "The example serves as the early rule.",
  "The example marks the whole idea.",
  "The example marks the same argument.",
  "The example marks the other story.",
  "The example marks the only lesson.",
  "The example marks the red symbol.",
  "The example marks the dark concept.",
  "The example marks the market concept.",
  "The example marks the small ancient concept.",
  "The example points to the long quiet theory.",
  "The example marks the small red symbol.",
  "The example serves as the early central rule.",
  "The example marks the very small concept.",
  "The example marks the old small concept.",
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const attach = globalThis.TingyiTranslate.planContextRequests(lines, "Students remember the example.", 12000).find((plan) => plan.omittedAttach);
  const expected = `Students remember the example (${fact.replace(/[.。]\s*$/, "").replace(/^[A-Z]/, (letter) => letter.toLowerCase())}).`;
  assert(attach && attach.text === expected, attach && attach.text);
}
for (const fact of [
  "The example summarizes the old stone tower.",
  "The example points to the old stone tower.",
  "The example serves as the old stone tower.",
  "The example refers to the old stone tower.",
  "The example symbolizes the old stone tower.",
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const attach = globalThis.TingyiTranslate.planContextRequests(lines, "The example is useful.", 12000).find((plan) => plan.omittedAttach);
  const expected = `The example (${fact.replace(/[.。]\s*$/, "").replace(/^[A-Z]/, (letter) => letter.toLowerCase())}) is useful.`;
  assert(attach && attach.text === expected, attach && attach.text);
}
for (const [fact, line] of [
  ["The example marks the old stone tower.", "The example is important."],
  ["The example points to the old stone tower.", "The example is important."],
  ["The example marks the old stone tower.", "The example is clear."],
  ["The example marks the old stone tower.", "The example is careful."],
  ["The example summarizes the old stone tower.", "The example is important."],
  ["The crew marks the old stone tower.", "The crew remembers the example."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const attach = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).find((plan) => plan.omittedAttach);
  const clause = fact.replace(/[.。]\s*$/, "").replace(/^[A-Z]/, (letter) => letter.toLowerCase());
  assert(attach && attach.text.includes(`(${clause})`), attach && attach.text);
}
for (const [fact, line, expected] of [
  ["The crew summarizes the old stone tower.", "The crew waits.", "The crew (the crew summarizes the old stone tower) waits."],
  ["The sky summarizes the old stone tower.", "The sky is clear.", "The sky (the sky summarizes the old stone tower) is clear."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const attach = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).find((plan) => plan.omittedAttach);
  assert(attach && attach.text === expected, attach && attach.text);
}
const bareFiller = "The lecture keeps talking about the lesson, the written note, and the afternoon light over the quiet hall. Detail stays in the original wording so this line stays long enough to cross the free request budget.";
const barePrevious = Array.from({ length: 90 }, (_, index) => (
  index === 40 ? `The lecturer names the vessel Mira. ${bareFiller}` : `Sentence ${String(index).padStart(3, "0")} ${bareFiller}`
));
for (const fact of [
  "The example marks the old stone tower.",
  "The example points to the old stone tower.",
  "The example serves as the old stone tower.",
  "The example demonstrates the old stone gate.",
  "The example outlines the river market.",
  "The example summarizes the old stone tower.",
  "The example symbolizes the old stone tower.",
  "The example marks the pale marble tower.",
  "The example points to the pale marble tower.",
  "The example summarizes the pale marble tower.",
]) {
  const lines = barePrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, "Students remember the example.", 12000);
  const packed = plans.find((plan) => plan.carriesCurrent && plan.omittedIndexes);
  assert(packed.omittedIndexes.includes(45) && !/\b(?:old|stone|river)\b/i.test(bareFiller), "bare context");
  const attach = plans.find((plan) => plan.omittedAttach);
  const expected = `Students remember the example (${fact.replace(/[.。]\s*$/, "").replace(/^[A-Z]/, (letter) => letter.toLowerCase())}).`;
  assert(attach && attach.text === expected, attach && attach.text);
}
for (const [verb, line] of [
  ["symbolizes", "Students discuss the example."],
  ["symbolizes", "Students study the example."],
  ["denotes", "Students discuss the example."],
  ["shows", "Students discuss the example."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `The example ${verb} the old stone bridge. ${longPad}`;
  const attach = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).find((plan) => plan.omittedAttach);
  const expected = line.replace(/the example\./i, `the example (the example ${verb} the old stone bridge).`);
  assert(attach && attach.text === expected, attach && attach.text);
}
for (const [fact, line] of [
  ["The example marks the old stone tower.", "The old stone tower is tall."],
  ["The example marks the old stone desk.", "The old stone desk is heavy."],
  ["The example proves the idea ready.", "The idea ready is useful."],
  ["The example marks the old stone notebook.", "The old stone notebook is missing."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  assert(!globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).some((plan) => plan.omittedAttach), line);
}
const todayLines = packedPrevious.slice();
todayLines[45] = `The example marks the old stone tower. ${longPad}`;
const todayAttach = globalThis.TingyiTranslate.planContextRequests(todayLines, "Students remember the example today.", 12000).find((plan) => plan.omittedAttach);
assert(todayAttach && todayAttach.text === "Students remember the example (the example marks the old stone tower) today.", todayAttach && todayAttach.text);
assert(!globalThis.TingyiTranslate.planContextRequests(packedPrevious, "Students remember the example today.", 12000).some((plan) => plan.omittedAttach), "today does not take the naming sentence");
for (const [fact, line] of [
  ["The students marks the old stone tower.", "The students arrived late."],
  ["The lecturer marks the old stone tower.", "The lecturer arrived late."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  assert(!globalThis.TingyiTranslate.planContextRequests(lines, line, 12000).some((plan) => plan.omittedAttach), line);
}
const roadLines = packedPrevious.slice();
roadLines[45] = `The stone road concerns the old bridge. ${longPad}`;
const roadAttach = globalThis.TingyiTranslate.planContextRequests(roadLines, "They walked the stone road.", 12000).find((plan) => plan.omittedAttach);
assert(roadAttach && roadAttach.text === "They walked the stone road (the stone road concerns the old bridge).", roadAttach && roadAttach.text);
const routeLines = packedPrevious.slice();
routeLines[45] = `The stone road is the old trade route. ${longPad}`;
const routeAttach = globalThis.TingyiTranslate.planContextRequests(routeLines, "They walked the stone road.", 12000).find((plan) => plan.omittedAttach);
assert(routeAttach && routeAttach.text === "They walked the stone road (the stone road is the old trade route).", routeAttach && routeAttach.text);
for (const [fact, line] of [
  ["The example is blue.", "Students remember the example."],
  ["The example was printed on the last page of the notebook.", "Students remember the example."],
  ["The example carried a notebook.", "Students remember the example."],
  ["The example lost a page.", "Students remember the example."],
  ["The crew ate lunch beside the canal.", "The crew waits."],
  ["The crew waited for the signal.", "The crew waits."],
  ["The stone road was repaired in spring.", "They walked the stone road."],
  ["The lecture mentioned a quiet harbor.", "The lecture is long."],
  ["The town kept the old custom.", "People left the town."],
  ["The road was covered with wet leaves.", "The road is long."],
  ["The river was frozen all winter.", "The river is wide."],
  ["The example was painted bright blue yesterday.", "Students remember the example."],
  ["The example stayed closed all morning.", "Students remember the example."],
  ["The market sold fresh bread yesterday morning.", "The market is closed."],
  ["The example holds a pencil.", "Students remember the example."],
  ["The example contains a typo.", "Students remember the example."],
  ["The example costs three dollars.", "Students remember the example."],
  ["The example follows the diagram.", "Students remember the example."],
  ["The example belongs to the teacher.", "Students remember the example."],
  ["The example holds a small blue pencil.", "Students remember the example."],
  ["The example sells fresh bread every morning.", "Students remember the example."],
  ["The example mentions a quiet old harbor.", "Students remember the example."],
  ["The example carries three heavy notebooks.", "Students remember the example."],
  ["The example costs three silver dollars today.", "Students remember the example."],
  ["The example follows the printed diagram carefully.", "Students remember the example."],
  ["The example belongs to the old village teacher.", "Students remember the example."],
  ["The example opens the heavy wooden door.", "Students remember the example."],
  ["The example breaks the old stone bridge.", "Students remember the example."],
  ...["discusses", "examines", "repeats", "damages", "crosses", "covers", "visits", "repairs", "photographs"].map((verb) => [`The example ${verb} the old stone bridge.`, "Students remember the example."]),
  ["The example mentions the quiet old harbor.", "Students remember the example."],
  ["The example carries the three heavy notebooks.", "Students remember the example."],
  ["The example follows the printed old diagram.", "Students remember the example."],
  ...["likes", "needs", "sees", "wants", "uses", "loves", "hates", "owns", "buys", "reads", "hears", "finds", "takes", "gives", "brings", "moves", "touches", "watches", "studies", "hides", "closes", "builds", "cuts", "throws"].map((verb) => [`The example ${verb} the old stone bridge.`, "Students remember the example."]),
  ["The crew likes the old stone gate.", "The crew waits."],
  ["The crew sees the old stone gate.", "The crew waits."],
  ["The crew mounted guard beside the gate.", "The crew waits."],
  ["The sky turned orange before dinner.", "The sky is clear."],
  ["The example marks the attendance sheet.", "Students remember the example."],
  ["The example points to the side door.", "Students remember the example."],
  ["The example serves as a chair for the speaker.", "Students remember the example."],
  ["The example counts as one vote.", "Students remember the example."],
  ["The example amounts to three pages.", "Students remember the example."],
  ["The example refers back to the first page.", "Students remember the example."],
  ["The example proves the theorem.", "Students remember the example."],
  ["The example confirms the booking.", "Students remember the example."],
  ["The example establishes a new record.", "Students remember the example."],
  ["The example highlights the margin.", "Students remember the example."],
  ["The example reveals a hidden error.", "Students remember the example."],
  ["The example communicates with the office.", "Students remember the example."],
  ["The example outlines the route on the map.", "Students remember the example."],
  ["The crew points to the old stone gate.", "The crew waits."],
  ["The crew serves as the night guard.", "The crew waits."],
  ["The crew counts as the winning team.", "The crew waits."],
  ["The crew refers back to the old map.", "The crew waits."],
  ["The sky points toward the horizon.", "The sky is clear."],
  ["The example marks the old bridge ticket.", "Students remember the example."],
  ["The example points to the bridge ticket.", "Students remember the example."],
  ["The example proves the bridge toll.", "Students remember the example."],
  ["The example highlights the bridge railing.", "Students remember the example."],
  ["The example outlines the bridge route.", "Students remember the example."],
  ["The example communicates with the bridge office.", "Students remember the example."],
  ["The example refers to the first page.", "Students remember the example."],
  ["The crew points to the old stone bridge.", "The crew waits."],
  ["The crew serves as the bridge guard.", "The crew waits."],
  ["The crew refers back to the old bridge.", "The crew waits."],
  ["The sky points toward the old bridge.", "The sky is clear."],
  ["The example marks the old notebook.", "Students remember the example."],
  ["The example points to the old lamp.", "Students remember the example."],
  ["The example serves as a bench.", "Students remember the example."],
  ["The example counts as one coin.", "Students remember the example."],
  ["The example amounts to three letters.", "Students remember the example."],
  ["The example refers back to the first card.", "Students remember the example."],
  ["The example refers to the receipt.", "Students remember the example."],
  ["The example proves the old formula.", "Students remember the example."],
  ["The example confirms the reservation.", "Students remember the example."],
  ["The example highlights the corner.", "Students remember the example."],
  ["The example reveals a spelling mistake.", "Students remember the example."],
  ["The example outlines the path.", "Students remember the example."],
  ["The example communicates with the clerk.", "Students remember the example."],
  ["The crew points to the old stone tower.", "Later the crew waits."],
  ["The crew serves as the old stone tower.", "Later the crew waits."],
  ["The crew refers back to the old stone tower.", "Later the crew waits."],
  ["The example marks the old stone notebook.", "Students remember the example."],
  ["The example points to the old stone lamp.", "Students remember the example."],
  ["The example serves as the old stone bench.", "Students remember the example."],
  ["The example proves the old stone formula.", "Students remember the example."],
  ["The example highlights the old stone corner.", "Students remember the example."],
  ["The example summarizes the old notebook.", "Students remember the example."],
  ["The example summarizes the receipt.", "Students remember the example."],
  ["The example summarizes a bench.", "Students remember the example."],
  ["The crew marks the old stone tower.", "The crew waits."],
  ["The crew marks the old stone tower.", "Later the crew waits."],
  ["The crew proves the old stone tower.", "The crew waits."],
  ["The sky marks the old stone tower.", "The sky is clear."],
  ["The sky points toward the old stone tower.", "The sky is clear."],
  ["The example marks the old poem with a pencil.", "Students remember the example."],
  ["The example points to the old story on the wall.", "Students remember the example."],
  ["The example marks the old concept beside the river.", "Students remember the example."],
  ["The example marks the old concept during the lecture.", "Students remember the example."],
  ["The example marks the old concept before lunch.", "Students remember the example."],
  ["The example points to the old theory from the book.", "Students remember the example."],
  ["The example proves the old idea wrong.", "Students remember the example."],
  ["The example proves the old idea false.", "Students remember the example."],
  ["The example proves the old idea correct.", "Students remember the example."],
  ["The example marks the old concept of freedom.", "Students remember the example."],
  ["The example points to the old theory about memory.", "Students remember the example."],
  ["The example marks the old idea as the turning point.", "Students remember the example."],
  ["The example serves as the old rule for students.", "Students remember the example."],
  ["The example marks the old concept that the lecturer explained.", "Students remember the example."],
  ["The example marks the old concept, which the lecturer explained.", "Students remember the example."],
  ["The example highlights the old lesson date.", "Students remember the example."],
  ["The example marks the lesson date.", "Students remember the example."],
  ["The example proves the old idea ready.", "Students remember the example."],
  ["The example marks the old idea open.", "Students remember the example."],
  ["The example proves the old idea empty.", "Students remember the example."],
  ["The example marks the old idea clear.", "Students remember the example."],
  ["The example highlights the old lesson time.", "Students remember the example."],
  ["The example marks the old lesson day.", "Students remember the example."],
  ["The example proves the old time ready.", "Students remember the example."],
  ["The example marks the old day open.", "Students remember the example."],
  ["The example proves the old place empty.", "Students remember the example."],
  ["The example marks the old hand clear.", "Students remember the example."],
  ["The example highlights the old work time.", "Students remember the example."],
  ["The example marks the old class day.", "Students remember the example."],
  ["The crew marks the old stone tower.", "The crew waits for the boat."],
  ["The example is painted as the old stone bridge.", "Students remember the example."],
  ["The example is written as the old stone bridge.", "Students remember the example."],
  ["The crew carries three heavy boxes.", "The crew waits."],
  ["The crew sells fresh bread every morning.", "The crew waits."],
  ["The market sells fresh bread.", "The market is closed."],
  ["The lecture mentions a quiet harbor.", "The lecture is long."],
  ["The crew forgot the watch.", "The crew waits."],
  ["The crew lost a watch.", "The crew waits."],
  ["The crew checked the watch.", "The crew waits."],
]) {
  const lines = packedPrevious.slice();
  lines[45] = `${fact} ${longPad}`;
  const plans = globalThis.TingyiTranslate.planContextRequests(lines, line, 12000);
  assert(!plans.some((plan) => plan.omittedAttach), fact);
  const stayed = await globalThis.TingyiTranslate.translateLines([line], {
    source: "en",
    target: "zh-CN",
    contextBefore: lines.join("\n"),
    translateText: async (text) => (text === line ? "ORIGINAL" : "REWRITTEN"),
  });
  assert(stayed[0] === "ORIGINAL", `${fact} -> ${stayed[0]}`);
  assert(!stayed[0].includes("the stone ("), stayed[0]);
}
const grainLines = packedPrevious.slice();
grainLines[45] = `The vessel carried grain across the lake. ${longPad}`;
const grainAttach = globalThis.TingyiTranslate.planContextRequests(grainLines, "The vessel is ready.", 12000).find((plan) => plan.omittedAttach);
assert(grainAttach && grainAttach.text.includes("The vessel that") && !grainAttach.text.includes("carried grain"), grainAttach && grainAttach.text);
const storedGrain = globalThis.TingyiTranslate.planContextRequests(grainLines, "They stored the grain.", 12000).find((plan) => plan.omittedAttach);
assert(storedGrain && storedGrain.text === "They stored the grain (the vessel carried grain across the lake).", storedGrain && storedGrain.text);
const keptGrain = packedPrevious.slice();
keptGrain[40] = packedPrevious[41];
keptGrain[10] = "The vessel carried grain across the lake.";
keptGrain[45] = `The lecturer names the vessel Mira. ${longPad}`;
const keptStored = globalThis.TingyiTranslate.planContextRequests(keptGrain, "They stored the grain.", 12000).find((plan) => plan.omittedAttach);
assert(keptStored && keptStored.text === "They stored the grain (the vessel that the lecturer names the vessel Mira carried grain across the lake).", keptStored && keptStored.text);
for (const line of ["The grain is dry.", "They bought the bread.", "The weather is cold.", "That point is important.", "Students remember the example.", "The crew waits.", "The market is closed."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(keptGrain, line, 12000).some((plan) => plan.omittedAttach && /carried grain across the lake/.test(plan.text)), line);
}
const keptMarket = keptGrain.slice();
keptMarket[10] = "The vessel sails toward the market.";
assert(!globalThis.TingyiTranslate.planContextRequests(keptMarket, "The market is closed.", 12000).some((plan) => plan.omittedAttach), "kept market stays");
assert(!globalThis.TingyiTranslate.planContextRequests(keptMarket, "They closed the market.", 12000).some((plan) => plan.omittedAttach), "closed market stays");
const besideLines = packedPrevious.slice();
besideLines[45] = `They discussed the example beside the river. ${longPad}`;
const besideAttach = globalThis.TingyiTranslate.planContextRequests(besideLines, "They discussed the example beside.", 12000).find((plan) => plan.omittedAttach);
assert(besideAttach && besideAttach.text === "They discussed the example beside the river.", besideAttach && besideAttach.text);
const letterLines = packedPrevious.slice();
letterLines[45] = `She wrote the letter before lunch. ${longPad}`;
const letterAttach = globalThis.TingyiTranslate.planContextRequests(letterLines, "She wrote the letter before.", 12000).find((plan) => plan.omittedAttach);
assert(letterAttach && letterAttach.text === "She wrote the letter before lunch.", letterAttach && letterAttach.text);
const pronounLines = packedPrevious.slice();
pronounLines[45] = `They discussed the example beside the river. ${longPad}`;
const pronounAttach = globalThis.TingyiTranslate.planContextRequests(pronounLines, "They discussed it beside the river.", 12000).find((plan) => plan.omittedAttach);
assert(pronounAttach && pronounAttach.text === "They discussed the example beside the river.", pronounAttach && pronounAttach.text);
assert(!globalThis.TingyiTranslate.planContextRequests(pronounLines, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point stays beside discussed it");
assert(!globalThis.TingyiTranslate.planContextRequests(pronounLines, "The weather is cold.", 12000).some((plan) => plan.omittedAttach), "weather stays beside discussed it");
const morningLines = packedPrevious.slice();
morningLines[45] = `The lecturer names the vessel Mira in the morning. ${longPad}`;
const morningAttach = globalThis.TingyiTranslate.planContextRequests(morningLines, "The lecturer names it in the morning.", 12000).find((plan) => plan.omittedAttach);
assert(morningAttach && morningAttach.text === "The lecturer names the vessel Mira in the morning.", morningAttach && morningAttach.text);
assert(!globalThis.TingyiTranslate.planContextRequests(morningLines, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point stays beside names it");
assert(!globalThis.TingyiTranslate.planContextRequests(morningLines, "This vessel is ready.", 12000).some((plan) => plan.omittedAttach), "this vessel stays beside names it");
const shortNaming = packedPrevious.slice();
shortNaming[40] = packedPrevious[41];
shortNaming[45] = `The lecturer names the vessel Mira. ${longPad}`;
const namedMorning = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer names it in the morning.", 12000).find((plan) => plan.omittedAttach);
assert(namedMorning && namedMorning.text === "The lecturer that names the vessel Mira names it in the morning.", namedMorning && namedMorning.text);
assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer continues.", 12000).some((plan) => plan.omittedAttach), "lecturer continues stays");
assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer names the students in the morning.", 12000).some((plan) => plan.omittedAttach), "names the students stays");
assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point stays beside short naming");
assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, "The weather is cold.", 12000).some((plan) => plan.omittedAttach), "weather stays beside short naming");
const askedLecturer = globalThis.TingyiTranslate.planContextRequests(shortNaming, "Students asked the lecturer.", 12000).find((plan) => plan.omittedAttach);
assert(askedLecturer && askedLecturer.text === "Students asked the lecturer (The lecturer names the vessel Mira).", askedLecturer && askedLecturer.text);
for (const line of ["The lecturer continues.", "Yesterday the lecturer stopped.", "That is why the lecturer stops.", "This is why the lecturer stops.", "And which is why the lecturer stops.", "Which means the lecturer stops.", "What the lecturer names is ready.", "I know what the lecturer names.", "That point is important.", "The weather is cold.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /asked the lecturer|the lecturer \(The lecturer/.test(plan.text)), line);
}
const askedAndLate = shortNaming.slice();
askedAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(askedAndLate, "Students asked the lecturer.", 12000).some((plan) => plan.omittedAttach), "naming plus late does not mark the lecturer");
const askedLateOnly = shortNaming.slice();
askedLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(askedLateOnly, "Students asked the lecturer.", 12000).some((plan) => plan.omittedAttach), "late does not mark the lecturer");
const whichWhy = globalThis.TingyiTranslate.planContextRequests(shortNaming, "Which is why the lecturer stops.", 12000).find((plan) => plan.omittedAttach);
assert(whichWhy && whichWhy.text === "The lecturer names the vessel Mira, which is why the lecturer stops.", whichWhy && whichWhy.text);
for (const line of ["Which is why the weather is cold.", "Which is why the crew waits.", "Which surprised the crew.", "That is why the lecturer stops.", "That point is important.", "The lecturer continues."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /which is why the lecturer stops/i.test(plan.text)), line);
}
const whichAndLate = shortNaming.slice();
whichAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(whichAndLate, "Which is why the lecturer stops.", 12000).some((plan) => plan.omittedAttach && /which is why/i.test(plan.text)), "two lecturer clauses stay");
const whichLateOnly = shortNaming.slice();
whichLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(whichLateOnly, "Which is why the lecturer stops.", 12000).some((plan) => plan.omittedAttach), "late is not the which antecedent");
const duringLines = shortNaming.slice();
duringLines[45] = `The lecturer names the vessel Mira during the lesson. ${longPad}`;
const duringLesson = globalThis.TingyiTranslate.planContextRequests(duringLines, "The lesson is long.", 12000).find((plan) => plan.omittedAttach);
assert(duringLesson && duringLesson.text === "The lesson (The lecturer names the vessel Mira during the lesson) is long.", duringLesson && duringLesson.text);
for (const line of ["The quiet lesson is long.", "During the lesson the crew waits.", "The lesson continues.", "The market is closed.", "The grain is dry.", "That point is important.", "The weather is cold.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(duringLines, line, 12000).some((plan) => plan.omittedAttach && /during the lesson/.test(plan.text)), line);
}
const twoDuring = duringLines.slice();
twoDuring[46] = `The crew waited during the lesson. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(twoDuring, "The lesson is long.", 12000).some((plan) => plan.omittedAttach && /during the lesson/.test(plan.text)), "two during clauses stay");
const saidVessel = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The said vessel in the harbor is quiet.", 12000).find((plan) => plan.omittedAttach);
assert(saidVessel && saidVessel.text === "The said vessel in the harbor that the lecturer names the vessel Mira is quiet.", saidVessel && saidVessel.text);
const saidStopped = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The said vessel stopped.", 12000).find((plan) => plan.omittedAttach);
assert(saidStopped && saidStopped.text === "The said vessel that the lecturer names the vessel Mira stopped.", saidStopped && saidStopped.text);
const oneHarbor = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The one in the harbor is quiet.", 12000).find((plan) => plan.omittedAttach);
assert(oneHarbor && oneHarbor.text === "The vessel that the lecturer names the vessel Mira in the harbor is quiet.", oneHarbor && oneHarbor.text);
for (const line of ["The said vessel's deck is wet.", "The new vessel is ready.", "The other vessel is ready.", "The quiet vessel is ready.", "It is the said vessel.", "This vessel is ready.", "That vessel is ready.", "That point is important.", "The one stopped.", "The lecturer continues.", "The market is closed.", "The weather is cold."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /^The said vessel that the lecturer/.test(plan.text)), line);
}
const saidTwo = shortNaming.slice();
saidTwo[46] = `The lecturer called the vessel Mira. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(saidTwo, "The said vessel is ready.", 12000).some((plan) => plan.omittedAttach), "said vessel stays with two naming clauses");
const saidLate = shortNaming.slice();
saidLate[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(saidLate, "The said vessel stopped.", 12000).some((plan) => plan.omittedAttach), "late does not fill the said vessel");
const itIsVessel = globalThis.TingyiTranslate.planContextRequests(shortNaming, "It is the vessel.", 12000).find((plan) => plan.omittedAttach);
assert(itIsVessel && itIsVessel.text === "It is the vessel that the lecturer names the vessel Mira.", itIsVessel && itIsVessel.text);
const itHarbor = globalThis.TingyiTranslate.planContextRequests(shortNaming, "It is the vessel in the harbor.", 12000).find((plan) => plan.omittedAttach);
assert(itHarbor && itHarbor.text === "It is the vessel in the harbor that the lecturer names the vessel Mira.", itHarbor && itHarbor.text);
for (const line of ["It is a vessel.", "It is a nice day.", "It sails at dawn.", "It is the vessel's deck.", "It is not the vessel.", "This vessel is ready.", "That vessel is ready.", "That is the vessel.", "This is the vessel.", "That point is important.", "The one stopped.", "The lecturer continues.", "The weather is cold.", "The market is closed."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /^It is the vessel that the lecturer/.test(plan.text)), line);
}
const itTwo = shortNaming.slice();
itTwo[46] = `The lecturer called the vessel Mira. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(itTwo, "It is the vessel.", 12000).some((plan) => plan.omittedAttach), "it is the vessel stays with two naming clauses");
const itLate = shortNaming.slice();
itLate[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(itLate, "It is the vessel.", 12000).some((plan) => plan.omittedAttach), "late does not fill it is the vessel");
const whichVessel = globalThis.TingyiTranslate.planContextRequests(shortNaming, "Which vessel in the harbor is quiet.", 12000).find((plan) => plan.omittedAttach);
assert(whichVessel && whichVessel.text === "Which vessel in the harbor that the lecturer names the vessel Mira is quiet.", whichVessel && whichVessel.text);
const whichStopped = globalThis.TingyiTranslate.planContextRequests(shortNaming, "Which vessel stopped.", 12000).find((plan) => plan.omittedAttach);
assert(whichStopped && whichStopped.text === "Which vessel that the lecturer names the vessel Mira stopped.", whichStopped && whichStopped.text);
for (const line of ["Which vessel's deck is wet.", "This vessel is ready.", "That vessel is ready.", "That point is important.", "The one stopped.", "The one arrived late.", "Which market is closed?", "What point is important?", "The market is closed.", "The lesson is long.", "The crew is ready.", "The students are ready.", "The lecturer continues.", "The weather is cold."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /^Which vessel that the lecturer/.test(plan.text)), line);
}
const whichTwo = shortNaming.slice();
whichTwo[46] = `The lecturer called the vessel Mira. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(whichTwo, "Which vessel is ready?", 12000).some((plan) => plan.omittedAttach), "which vessel stays with two naming clauses");
const whichLate = shortNaming.slice();
whichLate[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(whichLate, "Which vessel stopped.", 12000).some((plan) => plan.omittedAttach), "late does not fill which vessel");
const theOne = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The one is ready.", 12000).find((plan) => plan.omittedAttach);
assert(theOne && theOne.text === "The vessel that the lecturer names the vessel Mira is ready.", theOne && theOne.text);
const choseOne = globalThis.TingyiTranslate.planContextRequests(shortNaming, "They chose the one.", 12000).find((plan) => plan.omittedAttach);
assert(choseOne && choseOne.text === "They chose the vessel that the lecturer names the vessel Mira.", choseOne && choseOne.text);
for (const line of ["The one who left stayed.", "The one of them is ready.", "The one vessel is ready.", "That one is ready.", "This one is ready.", "One is ready.", "The ones are ready.", "That point is important.", "This vessel is ready.", "That vessel is ready.", "The market is closed.", "The lesson is long.", "The crew is ready.", "The students are ready.", "The lecturer continues.", "The naming is important.", "The naming ceremony ended.", "The weather is cold."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /the vessel that the lecturer names the vessel Mira/.test(plan.text) && !/The vessel is ready/.test(line)), line);
}
const oneAndCalled = shortNaming.slice();
oneAndCalled[46] = `The lecturer called the vessel Mira. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(oneAndCalled, "The one is ready.", 12000).some((plan) => plan.omittedAttach), "the one stays with two naming clauses");
const oneLateOnly = shortNaming.slice();
oneLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(oneLateOnly, "The one is ready.", 12000).some((plan) => plan.omittedAttach), "late does not fill the one");
const didSame = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer did the same.", 12000).find((plan) => plan.omittedAttach);
assert(didSame && didSame.text === "The lecturer did the same (The lecturer names the vessel Mira).", didSame && didSame.text);
for (const line of ["The lecturer did the same yesterday.", "The lecturer did the same thing.", "The lecturer does the same.", "The lecturer did so.", "The lecturer continues.", "The market is closed.", "The lesson is long.", "The crew is ready.", "The students are ready.", "That point is important.", "This vessel is ready.", "That vessel is ready.", "The weather is cold.", "The sky is clear."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /did the same \(The lecturer/.test(plan.text)), line);
}
const sameAndLate = shortNaming.slice();
sameAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(sameAndLate, "The lecturer did the same.", 12000).some((plan) => plan.omittedAttach), "did the same stays with two lecturer clauses");
const sameLateOnly = shortNaming.slice();
sameLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(sameLateOnly, "The lecturer did the same.", 12000).some((plan) => plan.omittedAttach), "late does not fill did the same");
const copulaReady = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer is ready.", 12000).find((plan) => plan.omittedAttach);
assert(copulaReady && copulaReady.text === "The lecturer that names the vessel Mira is ready.", copulaReady && copulaReady.text);
for (const line of ["The lecturers are ready.", "The old lecturer is ready.", "The lecturer is ready as well.", "The lecturer is ready then.", "And the lecturer is ready.", "The lecturer continues.", "The lecturer stopped.", "The lecturer waits.", "The weather is cold.", "The sky is clear.", "The market is closed.", "The lesson is long.", "The crew is ready.", "That point is important.", "This vessel is ready.", "That vessel is ready.", "The naming is important.", "It is a nice day."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /that names the vessel Mira is/.test(plan.text)), line);
}
const copulaAndLate = shortNaming.slice();
copulaAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(copulaAndLate, "The lecturer is ready.", 12000).some((plan) => plan.omittedAttach), "copula stays with two lecturer clauses");
const copulaLateOnly = shortNaming.slice();
copulaLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(copulaLateOnly, "The lecturer is ready.", 12000).some((plan) => plan.omittedAttach), "late does not fill a copula");
const andStopped = globalThis.TingyiTranslate.planContextRequests(shortNaming, "And the lecturer stopped.", 12000).find((plan) => plan.omittedAttach);
assert(andStopped && andStopped.text === "The lecturer names the vessel Mira, and the lecturer stopped.", andStopped && andStopped.text);
for (const line of ["And the lecturer stopped yesterday.", "And the lecturer quickly stopped.", "And the weather is cold.", "And the sky is clear.", "And the market is closed.", "And the crew waits.", "And that point is important.", "That point is important.", "This vessel is ready.", "The lecturer continues.", "The weather is cold."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /and the lecturer stopped/.test(plan.text) && line !== "And the lecturer stopped."), line);
}
const andAndLate = shortNaming.slice();
andAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(andAndLate, "And the lecturer stopped.", 12000).some((plan) => plan.omittedAttach), "and stays with two lecturer clauses");
const andLateOnly = shortNaming.slice();
andLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(andLateOnly, "And the lecturer stopped.", 12000).some((plan) => plan.omittedAttach), "late does not fill and");
const asWell = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer stopped as well.", 12000).find((plan) => plan.omittedAttach);
assert(asWell && asWell.text === "The lecturer names the vessel Mira. The lecturer stopped as well.", asWell && asWell.text);
for (const line of ["The lecturer stopped as well yesterday.", "The lecturer stopped as well as the crew.", "The lecturer quickly stopped as well.", "The weather is cold as well.", "The sky is clear as well.", "The market is closed as well.", "The crew waits as well.", "That point is important as well.", "The lesson is long as well.", "That point is important.", "The weather is cold.", "The lecturer continues.", "This vessel is ready.", "The lecturer quickly stopped then."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /stopped as well/.test(plan.text) && line !== "The lecturer stopped as well."), line);
}
const wellAndLate = shortNaming.slice();
wellAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(wellAndLate, "The lecturer stopped as well.", 12000).some((plan) => plan.omittedAttach), "as well stays with two lecturer clauses");
const wellLateOnly = shortNaming.slice();
wellLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(wellLateOnly, "The lecturer stopped as well.", 12000).some((plan) => plan.omittedAttach), "late does not fill as well");
const stoppedThen = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer stopped then.", 12000).find((plan) => plan.omittedAttach);
assert(stoppedThen && stoppedThen.text === "The lecturer names the vessel Mira, then the lecturer stopped.", stoppedThen && stoppedThen.text);
const continuesThen = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer continues then.", 12000).find((plan) => plan.omittedAttach);
assert(continuesThen && continuesThen.text === "The lecturer names the vessel Mira, then the lecturer continues.", continuesThen && continuesThen.text);
for (const line of ["The lecturer stopped then yesterday.", "Then the lecturer stopped.", "The lecturer then stopped.", "The weather is cold then.", "The sky is clear then.", "The market is closed then.", "The crew waits then.", "That point is important then.", "The lesson is long then.", "The lecturer stopped and then.", "The lecturer stopped back then.", "The lecturer stopped by then.", "The lecturer waited until then.", "The lecturer waited since then.", "The lecturer stopped even then.", "The lecturer stopped just then.", "The lecturer stopped right then.", "The lecturer stopped only then.", "The lecturer stopped, then.", "That point is important.", "The weather is cold.", "The lecturer continues.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /then the lecturer/.test(plan.text)), line);
}
const thenAndLate = shortNaming.slice();
thenAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(thenAndLate, "The lecturer stopped then.", 12000).some((plan) => plan.omittedAttach && /then the lecturer stopped/.test(plan.text)), "then stays with two lecturer clauses");
const thenLateOnly = shortNaming.slice();
thenLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(thenLateOnly, "The lecturer stopped then.", 12000).some((plan) => plan.omittedAttach), "late does not fill then");
const asFollows = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer spoke as follows.", 12000).find((plan) => plan.omittedAttach);
assert(asFollows && asFollows.text === "The lecturer spoke: the lecturer names the vessel Mira.", asFollows && asFollows.text);
for (const line of ["The lecturer spoke as follows yesterday.", "The weather is cold as follows.", "The sky is clear as follows.", "The market is closed as follows.", "The crew waits as follows.", "That point is important as follows.", "That point is important.", "The weather is cold.", "The lecturer continues.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /spoke: the lecturer names/.test(plan.text)), line);
}
const followsAndLate = shortNaming.slice();
followsAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(followsAndLate, "The lecturer spoke as follows.", 12000).some((plan) => plan.omittedAttach && /spoke:/.test(plan.text)), "as follows stays with two lecturer clauses");
const followsLateOnly = shortNaming.slice();
followsLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(followsLateOnly, "The lecturer spoke as follows.", 12000).some((plan) => plan.omittedAttach), "late does not fill as follows");
const otherWords = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer stopped, in other words.", 12000).find((plan) => plan.omittedAttach);
assert(otherWords && otherWords.text === "The lecturer names the vessel Mira, in other words, the lecturer stopped.", otherWords && otherWords.text);
for (const line of ["The weather is cold, in other words.", "The sky is clear, in other words.", "The market is closed, in other words.", "The crew waits, in other words.", "That point is important, in other words.", "That point is important.", "The weather is cold.", "The lecturer continues.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /in other words, the lecturer stopped/.test(plan.text)), line);
}
const wordsAndLate = shortNaming.slice();
wordsAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(wordsAndLate, "The lecturer stopped, in other words.", 12000).some((plan) => plan.omittedAttach), "in other words stays with two lecturer clauses");
const wordsLateOnly = shortNaming.slice();
wordsLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(wordsLateOnly, "The lecturer stopped, in other words.", 12000).some((plan) => plan.omittedAttach), "late does not fill in other words");
const saidSo = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer said so.", 12000).find((plan) => plan.omittedAttach);
assert(saidSo && saidSo.text === "The lecturer said that the lecturer names the vessel Mira.", saidSo && saidSo.text);
const saysSo = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer says so.", 12000).find((plan) => plan.omittedAttach);
assert(saysSo && saysSo.text === "The lecturer says that the lecturer names the vessel Mira.", saysSo && saysSo.text);
for (const line of ["The crew said so.", "The lecturer said so yesterday.", "The lecturer did so.", "The lecturer thinks so.", "So the lecturer stopped.", "That point is important.", "The weather is cold.", "The lecturer continues.", "Students remember the example.", "The crew waits."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /said that the lecturer names/.test(plan.text)), line);
}
const saidAndLate = shortNaming.slice();
saidAndLate[46] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(saidAndLate, "The lecturer said so.", 12000).some((plan) => plan.omittedAttach), "said so stays with two lecturer clauses");
const saidLateOnly = shortNaming.slice();
saidLateOnly[45] = `The lecturer arrived late after lunch. ${longPad}`;
assert(!globalThis.TingyiTranslate.planContextRequests(saidLateOnly, "The lecturer said so.", 12000).some((plan) => plan.omittedAttach), "late does not fill said so");
const becauseNaming = globalThis.TingyiTranslate.planContextRequests(shortNaming, "The lecturer stops because of it.", 12000).find((plan) => plan.omittedAttach);
assert(becauseNaming && becauseNaming.text === "The lecturer stops because the lecturer names the vessel Mira.", becauseNaming && becauseNaming.text);
const becauseFront = globalThis.TingyiTranslate.planContextRequests(shortNaming, "Because of it, the lecturer stops.", 12000).find((plan) => plan.omittedAttach);
assert(becauseFront && becauseFront.text === "Because the lecturer names the vessel Mira, the lecturer stops.", becauseFront && becauseFront.text);
for (const line of ["The weather is cold because of it.", "That point is important because of it.", "Because of it, the weather is cold.", "The lecturer continues.", "The crew waits.", "This vessel is ready."]) {
  assert(!globalThis.TingyiTranslate.planContextRequests(shortNaming, line, 12000).some((plan) => plan.omittedAttach && /because the lecturer names/.test(plan.text)), line);
}
assert(!globalThis.TingyiTranslate.planContextRequests(grainLines, "The grain is dry.", 12000).some((plan) => plan.omittedAttach && /carried grain/.test(plan.text)), "grain as subject stays");
const grainOnly = Array.from({ length: 90 }, (_, index) => (
  index === 45 ? `The vessel carried grain across the lake. ${longPad}` : `Sentence ${index} stays in the original wording about the afternoon light.`
));
assert(!globalThis.TingyiTranslate.planContextRequests(grainOnly, "The vessel is ready.", 12000).some((plan) => plan.omittedAttach), "carried grain does not attach");
assert(!globalThis.TingyiTranslate.planContextRequests(sailLines, "That point is important.", 12000).some((plan) => plan.omittedAttach), "point stays beside sail");
const rainFinal = await globalThis.TingyiTranslate.translateLines(["It rained all night."], {
  source: "en",
  target: "zh-CN",
  contextBefore: packedPrevious.join("\n"),
  translateText: async (text) => (text === "It rained all night." ? "整夜都在下雨。" : "讲师将其命名为“米拉”的船只整夜都在下雨。"),
});
assert(rainFinal[0] === "整夜都在下雨。", rainFinal[0]);
const terms = globalThis.TingyiTranslate.recurringTerms([
  "The GPU trains the model.",
  "The GPU is fast today.",
  "Mira appears once.",
  "Hello there.",
  "Hello again.",
  "New York is large.",
  "New York is old.",
]);
assert(terms.includes("GPU") && terms.includes("New York"), terms.join(","));
["The GPU", "York", "New", "The", "Hello", "Mira"].forEach((extra) => assert(!terms.includes(extra), `${extra} in ${terms.join(",")}`));
const lowerTerms = globalThis.TingyiTranslate.recurringTerms([
  "A transformer maps tokens.",
  "The transformer is small.",
  "This video is long today.",
  "This video is long again.",
]);
assert(lowerTerms.includes("transformer"), lowerTerms.join(","));
["video", "long", "today", "again", "small", "maps", "tokens", "This"].forEach((extra) => assert(!lowerTerms.includes(extra), `${extra} in ${lowerTerms.join(",")}`));
const ordinaryTerms = globalThis.TingyiTranslate.recurringTerms(["A small detail.", "Another small detail."]);
assert(!ordinaryTerms.includes("detail") && !ordinaryTerms.includes("small") && !ordinaryTerms.includes("[object Set]"), ordinaryTerms.join(",") || "none");
const scheduleTerms = globalThis.TingyiTranslate.recurringTerms(["The class schedules the lab.", "The lab schedules change."]);
assert(!scheduleTerms.includes("schedules") && !scheduleTerms.includes("schedule"), scheduleTerms.join(",") || "none");
const shaped = globalThis.TingyiTranslate.recurringTerms([
  "The kernel is fast.",
  "The kernel waits.",
  "The latency stays low.",
  "The latency stays high.",
]);
assert(!shaped.includes("kernel") && !shaped.includes("latency"), shaped.join(",") || "none");
const shorts = globalThis.TingyiTranslate.recurringTerms([
  "Use cuda here.",
  "The cuda kernel runs.",
  "Set the epoch now.",
  "The epoch ends soon.",
  "A token is missing.",
  "The token is missing.",
]);
assert(shorts.includes("cuda") && shorts.includes("epoch") && shorts.includes("token"), shorts.join(","));
["kernel", "missing", "here", "runs", "soon"].forEach((extra) => assert(!shorts.includes(extra), `${extra} in ${shorts.join(",")}`));
const people = globalThis.TingyiTranslate.recurringTerms([
  "The students understand the lecture.",
  "These students understand again.",
]);
assert(!people.includes("students") && !people.includes("understand"), people.join(",") || "none");
const headCuda = globalThis.TingyiTranslate.recurringTerms([
  "The cuda is fast.",
  "The cuda waits.",
]);
assert(headCuda.includes("cuda") && !headCuda.includes("kernel"), headCuda.join(",") || "none");
const tensors = globalThis.TingyiTranslate.recurringTerms([
  "The tensors map the data.",
  "The tensors stay small.",
]);
assert(tensors.includes("tensors") && !tensors.includes("students"), tensors.join(",") || "none");
const ordinaryPlurals = globalThis.TingyiTranslate.recurringTerms([
  "The words are short.",
  "These words stay short.",
  "The roads are long.",
  "These roads stay long.",
]);
assert(!ordinaryPlurals.includes("words") && !ordinaryPlurals.includes("roads"), ordinaryPlurals.join(",") || "none");
const loss = globalThis.TingyiTranslate.recurringTerms([
  "The loss is high.",
  "The loss stays high.",
]);
assert(!loss.includes("loss"), loss.join(",") || "none");
const headOrdinary = globalThis.TingyiTranslate.recurringTerms([
  "The idea is simple.",
  "The idea is clear.",
  "The area is large.",
  "The area is quiet.",
  "The data is small.",
  "The data is ready.",
]);
assert(!headOrdinary.includes("idea") && !headOrdinary.includes("area") && !headOrdinary.includes("data"), headOrdinary.join(",") || "none");
for (const word of ["adam", "rope", "lora", "node", "cuda"]) {
  const found = globalThis.TingyiTranslate.recurringTerms([`The ${word} is fast.`, `The ${word} waits.`]);
  assert(found.includes(word), `${word}: ${found.join(",") || "none"}`);
}
for (const word of ["idea", "area", "data", "code", "home", "sofa", "mode", "role"]) {
  const found = globalThis.TingyiTranslate.recurringTerms([`The ${word} is fast.`, `The ${word} waits.`]);
  assert(!found.includes(word), `${word} in ${found.join(",")}`);
}
const namedOnce = globalThis.TingyiTranslate.recurringTerms(["The lecturer names the vessel Mira."]);
assert(namedOnce.includes("Mira"), namedOnce.join(",") || "none");
const bareOnce = globalThis.TingyiTranslate.recurringTerms(["Mira appears once."]);
assert(!bareOnce.includes("Mira"), bareOnce.join(",") || "none");
const merged = globalThis.TingyiTranslate.mergeGlossary(
  [{ source: "GPU", target: "显卡" }],
  [{ source: "GPU", target: "图形处理器" }, { source: "transformer", target: "变换器" }],
);
assert(merged[0].target === "显卡" && merged.some((row) => row.source === "transformer" && row.target === "变换器"), JSON.stringify(merged));
const idiom = (text) => globalThis.TingyiTranslate.applyIdioms(text).text;
assert(idiom("they'll eat your lunch") === "they'll take your business", idiom("they'll eat your lunch"));
assert(idiom("it costs an arm and a leg") === "it is very expensive", "arm and a leg");
assert(idiom("don't pull my leg") === "don't tease me", idiom("don't pull my leg"));
assert(idiom("break a leg tonight") === "good luck tonight", idiom("break a leg tonight"));
assert(idiom("he broke his leg") === "he broke his leg", "broke his leg stays");
assert(idiom("I'm going to hit the sack") === "I'm going to go to sleep", idiom("I'm going to hit the sack"));
assert(idiom("hold your horses before you decide") === "wait a moment before you decide", idiom("hold your horses before you decide"));
assert(idiom("we will miss the boat") === "we will miss the chance", idiom("we will miss the boat"));
assert(idiom("you are barking up the wrong tree") === "you are looking in the wrong place", idiom("you are barking up the wrong tree"));
assert(idiom("don't cry over spilled milk") === "don't worry about what already happened", idiom("don't cry over spilled milk"));
assert(idiom("people ignore the elephant in the room") === "people ignore the obvious problem nobody mentions", idiom("people ignore the elephant in the room"));
assert(idiom("Now the ball is in your court") === "Now it is your turn to decide", idiom("Now the ball is in your court"));
assert(idiom("he is under the weather") === "he is feeling ill", idiom("he is under the weather"));
assert(idiom("I will believe that when pigs fly") === "I will never believe that", idiom("I will believe that when pigs fly"));
assert(idiom("that happens when pigs fly") === "that will never happen", idiom("that happens when pigs fly"));
assert(idiom("they threw him under the bus") === "they blamed him to protect themselves", idiom("they threw him under the bus"));
assert(idiom("they kicked the can down the road") === "they delayed the problem", idiom("they kicked the can down the road"));
assert(idiom("don't twist my arm") === "don't pressure me", idiom("don't twist my arm"));
assert(idiom("that's water under the bridge") === "that's already in the past", idiom("that's water under the bridge"));
assert(idiom("don't beat a dead horse") === "don't keep arguing about a settled matter", idiom("don't beat a dead horse"));
assert(idiom("let sleeping dogs lie") === "leave the old problem alone", idiom("let sleeping dogs lie"));
assert(idiom("don't count your chickens before they hatch") === "don't assume success before it happens", idiom("don't count your chickens before they hatch"));
assert(idiom("they are sitting on the fence") === "they have not decided", idiom("they are sitting on the fence"));
assert(idiom("it cost an arm and a leg") === "it was very expensive", idiom("it cost an arm and a leg"));
assert(idiom("this is the tip of the iceberg") === "this is the tip of the iceberg", "iceberg already meaningful");
assert(idiom("don't spill the beans") === "don't spill the beans", "beans already meaningful");
assert(idiom("bite the bullet") === "bite the bullet", "bullet already meaningful");
const wordCues = globalThis.TingyiCaptions.parseJson3({
  events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: "GPU", tOffsetMs: 400 }] }],
});
assert(wordCues[0].words[0].start === 1 && wordCues[0].words[0].end === 1.4 && wordCues[0].words[1].start === 1.4 && wordCues[0].words[1].end === 3, JSON.stringify(wordCues[0].words));
const gapJson = globalThis.TingyiCaptions.parseJson3({
  events: [{
    tStartMs: 1000,
    dDurationMs: 2000,
    segs: [{ utf8: "Hello", tOffsetMs: 0 }, { utf8: " ", tOffsetMs: 200 }, { utf8: "GPU", tOffsetMs: 1500 }],
  }],
});
assert(gapJson[0].words[0].end === 1.2 && gapJson[0].words[1].start === 2.5 && gapJson[0].words[1].end === 3, JSON.stringify(gapJson[0].words));
const timedSentence = globalThis.TingyiSegment.segmentCues(wordCues);
assert(timedSentence[0].start === 1 && timedSentence[0].end === 3 && timedSentence[0].words.length === 2, JSON.stringify(timedSentence[0]));
assert(timedSentence[0].words[0].start === 1 && timedSentence[0].words[1].start === 1.4, JSON.stringify(timedSentence[0].words));
const gapped = globalThis.TingyiSegment.segmentCues([{
  start: 1,
  end: 3,
  text: "Hello GPU",
  words: [{ text: "Hello", start: 1, end: 1.2 }, { text: "GPU", start: 2.5, end: 3 }],
}]);
const elapsed = globalThis.TingyiSegment.speechElapsed(gapped[0].words, 2);
assert(gapped[0].words.length === 2 && Math.abs(elapsed - 0.2) < 1e-9, `${elapsed} ${JSON.stringify(gapped[0])}`);
const paced = globalThis.TingyiSegment.dubPace(gapped[0].words, 2, 1.4);
const linearFit = (1.4 / 2) < 0.92 ? 1 : Math.min(1.4 / 2, 1.45);
assert(paced.offset !== (2 - 1) * linearFit, `word pace ${paced.offset} linear ${(2 - 1) * linearFit}`);
const plainCue = globalThis.TingyiSubs.parseVtt("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello GPU\n");
assert(!plainCue[0].words && !globalThis.TingyiSegment.segmentCues(plainCue)[0].words, "plain vtt has no word times");
const markedCue = globalThis.TingyiSubs.parseVtt("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<00:00:01.200>Hello <00:00:02.000>GPU\n");
assert(markedCue[0].words[0].start === 1.2 && markedCue[0].words[0].end === 2 && markedCue[0].words[1].start === 2, JSON.stringify(markedCue[0].words));
const gapCue = globalThis.TingyiSubs.parseVtt("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<00:00:01.000>Hello <00:00:01.200> <00:00:02.500>GPU\n");
assert(gapCue[0].words[0].start === 1 && gapCue[0].words[0].end === 1.2 && gapCue[0].words[1].start === 2.5 && gapCue[0].words[1].end === 3, JSON.stringify(gapCue[0].words));
const gapSentence = globalThis.TingyiSegment.segmentCues(gapCue);
const gapElapsed = globalThis.TingyiSegment.speechElapsed(gapSentence[0].words, 2);
assert(gapSentence[0].words[0].end === 1.2 && Math.abs(gapElapsed - 0.2) < 1e-9, `${gapElapsed} ${JSON.stringify(gapSentence[0].words)}`);
const clock = globalThis.TingyiSegment.playbackClock(gapSentence[0], 2, 1.4);
const plainClock = globalThis.TingyiSegment.playbackClock(globalThis.TingyiSegment.segmentCues(plainCue)[0], 1.4, 1.4);
assert(clock.source === "words" && Math.abs(clock.offset - 0.29) < 1e-9, JSON.stringify(clock));
assert(plainClock.source === "sentence" && !globalThis.TingyiSegment.segmentCues(plainCue)[0].words, JSON.stringify(plainClock));
const markedSentence = globalThis.TingyiSegment.segmentCues(markedCue);
assert(markedSentence[0].words[0].start === 1.2 && markedSentence[0].start === 1.2, JSON.stringify(markedSentence[0]));
const condensed = globalThis.TingyiNotes.condenseStudy(JSON.parse(JSON.stringify(topical)));
assert(condensed.method === "condensed" && condensed.overview.startsWith("这段内容分成"), condensed.overview);
const condensedBlob = condensed.chapters.map((chapter) => `${chapter.title} ${chapter.bullets.join(" ")}`).join(" | ");
assert(condensedBlob.includes("光合作用") && condensedBlob.includes("法国大革命") && condensedBlob.includes("酸面团") && condensedBlob.includes("水循环"), condensedBlob);
const originals = new Set(topics.map((segment) => segment.text.replace(/。$/, "")));
// Rewrites stay when restate() can flip a line. Unrewritable detail lines
// are kept on purpose so oven/cooling-style facts are not dropped.
assert(condensed.chapters.every((chapter) => chapter.bullets.every((bullet) => !/对应的是|要点：|这一节的标题是/.test(bullet))), condensedBlob);
assert(condensed.chapters.some((chapter) => chapter.bullets.some((bullet) => !originals.has(bullet.replace(/。$/, "")))), condensedBlob);
const condensedMarkdown = toMarkdown(condensed, "笔记");
assert(!condensedMarkdown.includes("完全一致") && !condensedMarkdown.includes("句式改写"), condensedMarkdown.slice(-80));
const sampleOverview = globalThis.TingyiNotes.overviewFrom([
  { title: "显卡 速度很快。", bullets: ["本讲座使用 显卡 来训练一个小模型。"] },
  { title: "天空是蓝色的，因为空气散射蓝光。", bullets: ["夕阳留下红光。"] },
  { title: "老桥是过河的唯一通道。", bullets: [] },
]);
assert(sampleOverview.includes("显卡的速度很快") && !sampleOverview.startsWith("显卡 速度很快"), sampleOverview);
assert(sampleOverview.includes("空气散射蓝光，所以天空是蓝色的"), sampleOverview);
assert(sampleOverview.includes("红光来自夕阳") && sampleOverview.includes("过河只能走老桥"), sampleOverview);
assert(!sampleOverview.includes("它"), sampleOverview);
const otherOverview = globalThis.TingyiNotes.overviewFrom([
  { title: "小提琴部分在音乐会前进行曲调。", bullets: ["指挥举起序曲指挥棒。"] },
  { title: "石拱门是运河上唯一的道路。", bullets: [] },
]);
assert(otherOverview.includes("小提琴部分会在音乐会开始前调好曲调"), otherOverview);
assert(otherOverview.includes("指挥会把序曲指挥棒举起来"), otherOverview);
assert(otherOverview.includes("过运河只能走石拱门") && !otherOverview.includes("它"), otherOverview);
const fluentStudy = globalThis.TingyiNotes.fluentChapters({
  chapters: [
    { title: "小提琴部分在音乐会前进行曲调。", bullets: ["指挥举起序曲指挥棒。"] },
    { title: "陶工在轮子上塑造粘土。", bullets: ["窑炉将粘土烧制直至其变硬。"] },
    { title: "显卡 速度很快。", bullets: ["本讲座使用 显卡 来训练一个小模型。"] },
    { title: "法国大革命始于巴黎巴士底狱。", bullets: ["议会宣布了公民的权利。"] },
    { title: "老桥是过河的唯一通道。", bullets: [] },
    { title: "沸水在水壶中变成蒸汽。", bullets: [] },
    { title: "石拱门是运河上唯一的道路。", bullets: [] },
    { title: "图书馆在黄昏时关闭。", bullets: [] },
    { title: "卡车将碎石运至采石场。", bullets: [] },
    { title: "天空是蓝色的，因为空气散射蓝光。", bullets: [] },
    { title: "夕阳留下红光。", bullets: [] },
    { title: "水循环包括蒸发、凝结和降雨。", bullets: [] },
  ],
});
const fluentMarkdown = toMarkdown({ ok: true, method: "summarizer", overview: "概要", excerpt: "", terms: [], chapters: fluentStudy.chapters }, "笔记");
assert(fluentMarkdown.includes("小提琴部分会在音乐会开始前调好曲调"), fluentMarkdown);
assert(fluentMarkdown.includes("指挥会把序曲指挥棒举起来"), fluentMarkdown);
assert(fluentMarkdown.includes("窑炉会把粘土烧到变硬"), fluentMarkdown);
assert(!fluentMarkdown.includes("进行曲调") && !fluentMarkdown.includes("烧制直至") && !fluentMarkdown.includes("由指挥举起"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 显卡的速度很快。\n\n- 训练一个小模型时用的是显卡。"), fluentMarkdown);
assert(!fluentMarkdown.includes("显卡 速度很快") && !fluentMarkdown.includes("显卡 来"), fluentMarkdown);
assert(fluentMarkdown.includes("法国大革命的起点是巴黎巴士底狱"), fluentMarkdown);
assert(fluentMarkdown.includes("公民的权利是议会宣布的"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 老桥\n\n- 过河只能走老桥。"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 夕阳\n\n- 红光来自夕阳。"), fluentMarkdown);
assert(fluentMarkdown.includes("空气散射蓝光，所以天空是蓝色的"), fluentMarkdown);
assert(!fluentMarkdown.includes("红光来…") && !fluentMarkdown.includes("夕阳留下红光"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 石拱门\n\n- 过运河只能走石拱门。"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 图书馆\n\n- 到了黄昏，图书馆会关闭。"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 沸水\n"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 卡车\n"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 天空\n"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 夕阳\n"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 水循环\n"), fluentMarkdown);
assert(fluentMarkdown.includes("## 0:00 老桥\n"), fluentMarkdown);
assert(!fluentMarkdown.includes("## 0:00 过运河") && !fluentMarkdown.includes("## 0:00 到了黄昏"), fluentMarkdown);
const duplicated = toMarkdown({
  ok: true,
  method: "summarizer",
  excerpt: "显卡是一种快速计算设备。",
  overview: "显卡是一种快速计算设备。",
  terms: [],
  chapters: [{
    start: 0,
    end: 40,
    title: "显卡是一个快速处理器。",
    bullets: ["显卡是一个快速处理器。", "本讲座使用显卡来训练小型模型。"],
    source: "summarizer",
  }],
}, "笔记");
assert(duplicated.includes("## 概要") && !duplicated.includes("## 摘录") && !duplicated.includes("## 本机摘要"), duplicated);
assert((duplicated.match(/显卡是一个快速处理器/g) || []).length === 1, duplicated);
assert(duplicated.includes("- 本讲座使用显卡来训练小型模型。"), duplicated);
const bridge = globalThis.TingyiNotes.condenseStudy({
  ok: true,
  chapters: [{
    start: 320,
    end: 358,
    title: "老桥是过河的唯一通道",
    bullets: ["水循环包括蒸发、凝结和降雨"],
  }],
});
assert(!bridge.chapters[0].bullets.join("").includes("说的是"), bridge.chapters[0].bullets.join(" | "));
assert(bridge.chapters[0].bullets.some((bullet) => bullet.includes("过河只能走")), bridge.chapters[0].bullets.join(" | "));

const chosen = chooseTrack([
  { baseUrl: "https://example.com/en", languageCode: "en", kind: "asr" },
  { baseUrl: "https://example.com/zh", languageCode: "zh-Hans", kind: "" },
], "zh-CN");
assert(chosen.skipTranslation && chosen.baseUrl.endsWith("/zh"), JSON.stringify(chosen));
const sourced = chooseTrack([
  { baseUrl: "https://example.com/ja", languageCode: "ja", kind: "" },
  { baseUrl: "https://example.com/en", languageCode: "en", kind: "" },
], "zh-CN", "ja-JP");
assert(sourced.baseUrl.endsWith("/ja") && !sourced.skipTranslation, JSON.stringify(sourced));
assert(sameLanguage("zh-TW", "zh-Hant") && !sameLanguage("zh-CN", "zh-TW"), "chinese families");

const store = { tingyi: normalize({ subtitleSize: 18, subtitlePosition: 12, enabled: true }) };
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { [key]: store[key] };
      },
      async set(values) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        Object.assign(store, values);
      },
    },
  },
};
const [savedSize, savedPosition] = await Promise.all([
  globalThis.TingyiSettings.save({ subtitleSize: 32 }),
  globalThis.TingyiSettings.save({ subtitlePosition: 28 }),
]);
assert(savedPosition.subtitleSize === 32 && savedPosition.subtitlePosition === 28, JSON.stringify(savedPosition));
assert(store.tingyi.subtitleSize === 32 && store.tingyi.subtitlePosition === 28, JSON.stringify(store.tingyi));
assert(savedSize.subtitleSize === 32, JSON.stringify(savedSize));

load("../lib/asr.js");
const repair = globalThis.TingyiASR.repairTranscript;
const heard = "This is a spoken caption test. The train leaves at noon and the sky is closed.";
const repaired = repair(heard);
assert(repaired === "This is a spoken caption test. The train leaves at noon and the sky is clear.", repaired);
assert(repair("The shop is closed for the night.") === "The shop is closed for the night.", "shop stays closed");
assert(repair("The door was closed.") === "The door was closed.", "door stays closed");
assert(repair("The sky's closed tonight.") === "The sky is clear tonight.", repair("The sky's closed tonight."));
assert(repair("The water looks closed from here.") === "The water looks clear from here.", "looks closed");
assert(repair("The whether forcast says a allot of rain.") === "The weather forecast says a lot of rain.", repair("The whether forcast says a allot of rain."));
assert(repair("We should of left.") === "We should have left.", "should of");
assert(repair("whether or not it rains") === "whether or not it rains", "whether stays");
assert(repair("Their going to the store.") === "They're going to the store.", repair("Their going to the store."));
assert(repair("Its a nice day.") === "It's a nice day.", repair("Its a nice day."));
assert(repair("Their store is open.") === "Their store is open.", "their store");
assert(repair("Its color is blue.") === "Its color is blue.", "its color");
assert(repair("Your store is open.") === "Your store is open.", "your store");
assert(repair("Your welcome.") === "You're welcome.", repair("Your welcome."));
assert(repair("to much rain") === "too much rain", "too much");
assert(repair("better then this") === "better than this", "than");
assert(repair("and then we left") === "and then we left", "then stays");
assert(repair("in the passed week") === "in the past week", "passed");
assert(repair("We must of left for all intensive purposes.") === "We must have left for all intents and purposes.", repair("We must of left for all intensive purposes."));
assert(repair("That is a case and point.") === "That is a case in point.", repair("That is a case and point."));
assert(repair("They are one in the same.") === "They are one and the same.", repair("They are one in the same."));
assert(repair("I'm suppose to leave.") === "I'm supposed to leave.", repair("I'm suppose to leave."));
assert(repair("I suppose tomorrow is fine.") === "I suppose tomorrow is fine.", "suppose stays");
assert(repair("The train leaves at noon and the sky is clear.") === "The train leaves at noon and the sky is clear.", "english period stays");
assert(repair("電車は正午に出発します. - 空は晴れています。") === "電車は正午に出発します。空は晴れています。", repair("電車は正午に出発します. - 空は晴れています。"));
assert(repair("電車は正午に出発します空は晴れています") === "電車は正午に出発します。空は晴れています。", repair("電車は正午に出発します空は晴れています"));
assert(repair("ますます良い") === "ますます良い", "no split inside ますます");
const down = globalThis.TingyiASR.resample(new Float32Array([0, 0, 1, 1, 0, 0]), 48000, 16000);
assert(down.length === 2, `resample ${down.length}`);

assert(stripMarkers("这座桥是过河的唯一*途径。") === "这座桥是过河的唯一途径。", "mid asterisk");
assert(stripMarkers("都会使用这座桥*。") === "都会使用这座桥。", "trailing asterisk");
assert(stripMarkers("这座桥位于*河对岸。") === "这座桥位于河对岸。", "leading word asterisk");
assert(stripMarkers("桥是唯一的*途径*。") === "桥是唯一的途径。", "paired asterisk");
assert(stripMarkers("* \\* The old stone bridge is the only access.") === "The old stone bridge is the only access.", "summarizer bullet");
assert(stripMarkers("GPU → 显卡") === "GPU → 显卡", "glossary stays");
const dirty = {
  ok: true,
  method: "summarizer",
  chapterMethod: "summarizer",
  excerpt: "唯一*途径。",
  overview: "都会使用这座桥*。",
  terms: [{ source: "GPU", target: "显卡" }],
  chapters: [{ start: 0, end: 40, title: "这座桥是过河的唯一*途径。", bullets: ["这座桥位于*河对岸。"] }],
};
const cleanMarkdown = toMarkdown(dirty, "笔记");
assert(!cleanMarkdown.includes("*"), cleanMarkdown);
const docx = toDocx(cleanMarkdown, "笔记");
assert(docx[0] === 0x50 && docx[1] === 0x4b, "docx zip");
const docxText = new TextDecoder().decode(docx);
assert(docxText.includes("word/document.xml"), "docx part");
const at = docxText.indexOf("唯一途径");
assert(at > 0 && !docxText.slice(at - 6, at + 8).includes("*"), docxText.slice(Math.max(0, at - 12), at + 12));
const pdf = jpegPagesToPdf([{ jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 2, height: 2 }]);
const pdfText = new TextDecoder().decode(pdf);
assert(pdfText.startsWith("%PDF-1.4") && pdfText.includes("%%EOF") && pdfText.includes("/DCTDecode"), "pdf header");
assert(!pdfText.includes("*途径"), "pdf wrapper has no note asterisks");

const access = globalThis.TingyiSettings.siteAccessPlan;
const firstVisit = access("https://example.com/watch/1", false);
assert(firstVisit.optional && firstVisit.needsRequest && firstVisit.pattern === "https://example.com/*", JSON.stringify(firstVisit));
const allowedAgain = access("https://example.com/watch/1", true);
assert(allowedAgain.optional && !allowedAgain.needsRequest, JSON.stringify(allowedAgain));
const youtubeVisit = access("https://www.youtube.com/watch?v=abc", false);
assert(youtubeVisit.known && !youtubeVisit.needsRequest && !youtubeVisit.optional, JSON.stringify(youtubeVisit));
const udemyVisit = access("https://www.udemy.com/course/demo/learn/", false);
assert(udemyVisit.known && !udemyVisit.needsRequest, JSON.stringify(udemyVisit));
const notUdemy = access("https://notudemy.com/watch", false);
assert(notUdemy.optional && notUdemy.needsRequest && !notUdemy.known, JSON.stringify(notUdemy));
const mobileYoutube = access("https://m.youtube.com/watch?v=abc", false);
assert(mobileYoutube.known && !mobileYoutube.needsRequest, JSON.stringify(mobileYoutube));
const courseraVisit = access("https://www.coursera.org/learn/demo", false);
assert(courseraVisit.known && !courseraVisit.needsRequest, JSON.stringify(courseraVisit));
const fileVisit = access("file:///tmp/video.mp4", false);
assert(fileVisit.blocked && !fileVisit.needsRequest, JSON.stringify(fileVisit));
const chromeVisit = access("chrome://extensions", false);
assert(chromeVisit.blocked && chromeVisit.internal && !chromeVisit.needsRequest, JSON.stringify(chromeVisit));
const aligned = globalThis.TingyiASR.alignWords([
  { text: "The", start: 0, end: 0.2 },
  { text: "sky", start: 0.2, end: 0.5 },
  { text: "is", start: 0.5, end: 0.7 },
  { text: "closed", start: 0.7, end: 1.1 },
], "The sky is clear", 12.5);
assert(aligned.map((word) => word.text).join(" ") === "The sky is clear", JSON.stringify(aligned));
assert(aligned[0].start === 12.5 && aligned[3].text === "clear" && aligned[3].start === 13.2 && aligned[3].end === 13.6, JSON.stringify(aligned));
const splitTiming = globalThis.TingyiASR.alignWords([
  { text: "all", start: 0, end: 0.2 },
  { text: "intensive", start: 0.2, end: 0.8 },
  { text: "purposes", start: 0.8, end: 1.3 },
], "all intents and purposes", 0);
assert(splitTiming.map((word) => word.text).join(" ") === "all intents and purposes", JSON.stringify(splitTiming));
assert(splitTiming.every((word) => word.end >= word.start), JSON.stringify(splitTiming));

// Closeout residual fixes: long-lecture chapters keep the opening market and
// the post-2:28 oven/cooling/ending market instead of dropping the tail at 12.
{
  const longVtt = `WEBVTT

1
00:00:00.000 --> 00:00:06.000
The river market opens before sunrise.

2
00:00:08.000 --> 00:00:14.000
Boats arrive with fruit and bread.

3
00:00:16.000 --> 00:00:22.000
Sellers arrange baskets along the stone path.

4
00:00:24.000 --> 00:00:30.000
Buyers ask about the morning price of apples.

5
00:00:32.000 --> 00:00:38.000
The market stays busy until the bells ring.

6
00:00:50.000 --> 00:00:56.000
After a long pause, the lecture turns to astronomy.

7
00:00:58.000 --> 00:01:04.000
Stars form inside cold clouds of gas.

8
00:01:06.000 --> 00:01:12.000
A telescope collects faint light from distant galaxies.

9
00:01:14.000 --> 00:01:20.000
Astronomers measure the color of a star to learn its heat.

10
00:01:22.000 --> 00:01:28.000
Some galaxies spin faster than the visible matter explains.

11
00:02:20.000 --> 00:02:26.000
Much later, the lesson moves to bread baking.

12
00:02:28.000 --> 00:02:34.000
Flour, water, salt, and yeast make a simple dough.

13
00:02:36.000 --> 00:02:42.000
The dough rests while the yeast produces gas.

14
00:02:44.000 --> 00:02:50.000
A hot oven sets the crust and opens the crumb.

15
00:02:52.000 --> 00:02:58.000
Bakers cool the loaf before slicing it.

16
00:05:00.000 --> 00:05:06.000
Near the end, the speaker returns to the river market.

17
00:05:08.000 --> 00:05:14.000
The same boats come back with the evening catch.

18
00:05:16.000 --> 00:05:22.000
Lanterns light the stone path after sunset.

19
00:05:24.000 --> 00:05:30.000
The market closes when the last basket is sold.
`;
  const cues = parseCaptionFile(longVtt);
  assert(cues.length === 19, String(cues.length));
  const longSegs = cues.map((cue) => ({ start: cue.start, end: cue.end, text: cue.text, source: cue.text }));
  const longStudy = buildStudy(longSegs, []);
  assert(longStudy.ok, longStudy.reason);
  assert(longStudy.chapters.length >= 2 && longStudy.chapters.length <= 12, String(longStudy.chapters.length));
  assert(Math.abs(longStudy.chapters[0].start - 0) < 0.01, String(longStudy.chapters[0].start));
  assert(longStudy.chapters.at(-1).end >= 330, String(longStudy.chapters.at(-1).end));
  const longBlob = longStudy.chapters.map((chapter) => chapter.title + ' ' + chapter.bullets.join(' ')).join(' | ');
  assert(/river market opens|market opens before|Boats arrive|Sellers arrange|Buyers ask|market stays busy/i.test(longBlob), longBlob.slice(0, 200));
  assert(!/After a long pause, the lecture turns to astronomy/i.test(longStudy.chapters[0].title), longStudy.chapters[0].title);
  assert(/oven|crust|crumb|cool the loaf|Bakers cool/i.test(longBlob), longBlob);
  assert(/evening catch|Lanterns|last basket|market closes/i.test(longBlob), longBlob);
  const longMd = toMarkdown(longStudy, '长字幕');
  assert(/river market opens|Boats arrive|Sellers arrange/i.test(longMd) && /oven|cool the loaf|Lanterns|last basket/i.test(longMd), longMd.slice(0, 240));
  const condensedLong = globalThis.TingyiNotes.condenseStudy(JSON.parse(JSON.stringify(longStudy)));
  const condensedBlob = condensedLong.chapters.map((chapter) => chapter.title + ' ' + chapter.bullets.join(' ')).join(' | ');
  assert(!/这一节的标题是/.test(condensedBlob), condensedBlob);
  assert(!/对应的是/.test(condensedBlob), condensedBlob);
  assert(!/Sellers arrange…|Some galaxies s…|Flour, water, s…|Near the end, t…/.test(condensedBlob), condensedBlob);
  assert(/oven|crust|cool|Lanterns|basket|market/i.test(condensedBlob), condensedBlob);
  // Chinese lecture notes keep concrete details after condense + short titles.
  const zhSegs = [
    { start: 0, end: 6, text: "河市在日出前开市。", source: "The river market opens before sunrise." },
    { start: 8, end: 14, text: "船运来水果和面包。", source: "Boats arrive with fruit and bread." },
    { start: 16, end: 22, text: "卖家沿石板路摆好篮子。", source: "Sellers arrange baskets along the stone path." },
    { start: 24, end: 30, text: "买家询问苹果的早市价。", source: "Buyers ask about the morning price of apples." },
    { start: 32, end: 38, text: "市集一直热闹到钟声响起。", source: "The market stays busy until the bells ring." },
    { start: 50, end: 56, text: "停顿之后，课程转向天文学。", source: "After a long pause, the lecture turns to astronomy." },
    { start: 58, end: 64, text: "恒星在寒冷气云中形成。", source: "Stars form inside cold clouds of gas." },
    { start: 66, end: 72, text: "望远镜收集遥远星系的微光。", source: "A telescope collects faint light from distant galaxies." },
    { start: 74, end: 80, text: "天文学家靠恒星颜色判断温度。", source: "Astronomers measure the color of a star to learn its heat." },
    { start: 82, end: 88, text: "有些星系转得比可见物质能解释的更快。", source: "Some galaxies spin faster than the visible matter explains." },
    { start: 140, end: 146, text: "很久以后，课程转向面包烘焙。", source: "Much later, the lesson moves to bread baking." },
    { start: 148, end: 154, text: "面粉、水、盐和酵母做成简单面团。", source: "Flour, water, salt, and yeast make a simple dough." },
    { start: 156, end: 162, text: "面团醒发时酵母会产生气体。", source: "The dough rests while the yeast produces gas." },
    { start: 164, end: 170, text: "热烤箱定住外皮并撑开内部组织。", source: "A hot oven sets the crust and opens the crumb." },
    { start: 172, end: 178, text: "面包师会先冷却再切片。", source: "Bakers cool the loaf before slicing it." },
    { start: 300, end: 306, text: "接近结尾时，讲述者又回到河市。", source: "Near the end, the speaker returns to the river market." },
    { start: 308, end: 314, text: "同一批船带着晚间渔获回来。", source: "The same boats come back with the evening catch." },
    { start: 316, end: 322, text: "日落后灯笼照亮石板路。", source: "Lanterns light the stone path after sunset." },
    { start: 324, end: 330, text: "卖完最后一篮，市集就打烊。", source: "The market closes when the last basket is sold." },
  ];
  const zhStudy = buildStudy(zhSegs, []);
  assert(zhStudy.ok, zhStudy.reason);
  const zhCondensed = globalThis.TingyiNotes.condenseStudy(JSON.parse(JSON.stringify(zhStudy)));
  const zhBlob = zhCondensed.chapters.map((chapter) => chapter.title + " " + chapter.bullets.join(" ")).join(" | ");
  const zhMd = toMarkdown(zhCondensed, "长字幕");
  assert(!/对应的是|Sellers arrange…|要点：/.test(zhBlob + zhMd), zhBlob.slice(0, 240));
  assert(/烤箱|冷却|灯笼|最后一篮|河市|面包|星系|天文/.test(zhBlob + zhMd), zhBlob.slice(0, 300));
  zhCondensed.chapters.forEach((chapter) => {
    assert(!/…$/.test(chapter.title) || /[\u4e00-\u9fff]/.test(chapter.title), chapter.title);
    assert(!/Sellers arrange|Some galaxies|Flour, water|Near the end/.test(chapter.title), chapter.title);
  });
  assert(!/对应的是/.test(globalThis.TingyiNotes.restate("Flour, water, salt, and yeast make a simple dough.") || ""), "restate must not invent 对应的是");
  assert(!/对应的是/.test(globalThis.TingyiNotes.restate("面粉，水") || ""), "restate Chinese comma");
}

// Service worker must proxy system TTS and rebuild a dropped offscreen page.
{
  const background = readFileSync(new URL('../background.js', import.meta.url), 'utf8');
  assert(background.includes('type === "system-tts-speak"'), 'missing system-tts-speak');
  assert(background.includes('type === "system-tts-stop"'), 'missing system-tts-stop');
  assert(background.includes('系统语音未开始'), 'timeout must fail so speechSynthesis can run');
  assert(background.includes('没有可用的系统语音'), 'empty chrome.tts voices must fail closed');
  assert(background.includes('closeOffscreenQuiet'), 'missing offscreen rebuild helper');
  assert(background.includes('chrome.offscreen.closeDocument'), 'missing closeDocument rebuild');
  const engine = readFileSync(new URL('../content/engine.js', import.meta.url), 'utf8');
  assert(engine.includes('type: "system-tts-speak"'), 'engine must proxy system TTS');
  assert(!/chrome\.tts\.speak\(/.test(engine), 'engine must not call chrome.tts.speak directly');
  assert(!/chrome\.tts\.stop\(/.test(engine), 'engine must not call chrome.tts.stop directly');
  assert(engine.includes('speechSynthesis'), 'engine must fall back to speechSynthesis');
  assert(engine.includes('正在合成配音'), 'ASR follow path must update status before TTS');
}

console.log(`parity ok ${counts.languages} languages / ${counts.voices} voices / ${counts.locales} locales`);
