import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/segment.js", import.meta.url), "utf8"));
eval(readFileSync(new URL("../lib/captions.js", import.meta.url), "utf8"));

const { segmentCues, indexAt } = globalThis.TingyiSegment;
const { chooseTrack, parseJson3 } = globalThis.TingyiCaptions;

const sentences = segmentCues([
  { start: 0, end: 1.2, text: "Hello" },
  { start: 1.2, end: 2.4, text: "there." },
  { start: 2.5, end: 3.2, text: "[Music]" },
  { start: 6, end: 7, text: "Next line" },
  { start: 7, end: 8, text: "continues" },
]);

if (sentences.length !== 2) {
  console.error("expected 2 sentences", sentences);
  process.exit(1);
}
if (sentences[0].text !== "Hello there.") {
  console.error("merge failed", sentences[0]);
  process.exit(1);
}
if (indexAt(sentences, 1.5) !== 0 || indexAt(sentences, 4) !== -1 || indexAt(sentences, 6.2) !== 1) {
  console.error("index failed", indexAt(sentences, 1.5), indexAt(sentences, 4), indexAt(sentences, 6.2));
  process.exit(1);
}

const cues = parseJson3({
  events: [
    { tStartMs: 0, dDurationMs: 500, segs: [{ utf8: "Hi\n" }] },
    { tStartMs: 800, dDurationMs: 400, segs: [{ utf8: "there" }] },
  ],
});
if (cues[0].text !== "Hi" || cues[1].start !== 0.8) {
  console.error("json3 failed", cues);
  process.exit(1);
}

const chosen = chooseTrack([
  { baseUrl: "https://example.com/en", languageCode: "en", kind: "asr" },
  { baseUrl: "https://example.com/zh", languageCode: "zh-Hans", kind: "" },
], "zh");
if (!chosen.skipTranslation || !chosen.baseUrl.endsWith("/zh")) {
  console.error("track pick failed", chosen);
  process.exit(1);
}

const original = chooseTrack([
  { baseUrl: "https://example.com/en", languageCode: "en", kind: "" },
  { baseUrl: "https://example.com/asr", languageCode: "en", kind: "asr" },
], "zh");
if (original.skipTranslation || original.kind === "asr") {
  console.error("should prefer manual source", original);
  process.exit(1);
}

const lyrics = segmentCues([
  { start: 0, end: 2, text: "♪ one ♪" },
  { start: 2, end: 4, text: "♪ two ♪" },
]);
if (lyrics.length !== 2) {
  console.error("lyrics should stay separate", lyrics);
  process.exit(1);
}

const long = segmentCues(Array.from({ length: 10 }, (_, index) => ({
  start: index,
  end: index + 1,
  text: "word",
})));
if (long.length < 2) {
  console.error("long run should split", long);
  process.exit(1);
}

console.log("segment ok", sentences.map((sentence) => sentence.text).join(" | "));
