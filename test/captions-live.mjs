import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/captions.js", import.meta.url), "utf8"));
eval(readFileSync(new URL("../lib/segment.js", import.meta.url), "utf8"));

const videoId = "jNQXAC9IVRw";
const response = await fetch(`https://www.youtube.com/watch?v=${videoId}&bpctr=9999999999&has_verified=1`, {
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
  },
});
const html = await response.text();
const player = globalThis.TingyiCaptions.extractAssigned(html, "ytInitialPlayerResponse");
if (!player) {
  console.error("no player response", response.status, html.slice(0, 120).replace(/\s+/g, " "));
  process.exit(1);
}
const tracks = globalThis.TingyiCaptions.tracksFromPlayer(player);
const chosen = globalThis.TingyiCaptions.chooseTrack(tracks, "zh");
console.log("tracks", tracks.map((track) => `${track.languageCode}:${track.kind || "manual"}`).join(", ") || "(none)");
if (!chosen) {
  console.log("no captions on this video");
  process.exit(0);
}
const timed = await fetch(globalThis.TingyiCaptions.timedTextUrl(chosen.baseUrl), {
  headers: { "User-Agent": "Mozilla/5.0" },
});
let raw = await timed.text();
if (raw.startsWith(")]}'")) raw = raw.slice(raw.indexOf("\n") + 1);
const cues = globalThis.TingyiCaptions.parseJson3(JSON.parse(raw));
const sentences = globalThis.TingyiSegment.segmentCues(cues);
console.log("chosen", chosen.languageCode, chosen.kind || "manual", "cues", cues.length, "sentences", sentences.length);
console.log(sentences.slice(0, 2).map((sentence) => sentence.text).join(" / "));
if (!sentences.length) process.exit(1);
