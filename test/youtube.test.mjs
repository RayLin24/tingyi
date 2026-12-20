import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/subs.js");
await import("../lib/captions.js");

const script = readFileSync(new URL("../content/sites/youtube.js", import.meta.url), "utf8");
const settings = { targetLang: "zh-CN", sourceLang: "auto" };
const track = (languageCode, kind = "", key = languageCode) =>
  ({ languageCode, kind, baseUrl: "https://www.youtube.com/api/timedtext?lang=" + key });
const caption = (utf8) => Response.json({ events: [{ tStartMs: 0, dDurationMs: 2500, segs: [{ utf8 }] }] });

function harness(tracks, response, pageTracks = tracks, defaultCaptionTrackIndex = 0) {
  const hits = [];
  const video = { textTracks: [], querySelectorAll: () => [] };
  const location = { href: "https://www.youtube.com/watch?v=sample" };
  const window = new EventTarget();
  window.postMessage = () => {
    const event = new Event("message");
    event.source = window;
    event.data = { source: "tingyi", type: "tracks", videoId: "sample", tracks: pageTracks };
    window.dispatchEvent(event);
  };
  let adapter;
  runInNewContext(script, {
    URL, window, location, setTimeout, clearTimeout, AbortSignal, TingyiCaptions, TingyiLang, TingyiSubs,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    fetch: async (url) => {
      const hit = new URL(url);
      if (hit.pathname === "/youtubei/v1/player") {
        return Response.json({ captions: { playerCaptionsTracklistRenderer: {
          captionTracks: tracks, audioTracks: [{ defaultCaptionTrackIndex }],
        } } });
      }
      assert.equal(hit.hostname, "www.youtube.com");
      assert.equal(hit.searchParams.get("fmt"), "json3");
      const key = hit.searchParams.get("lang");
      hits.push(key);
      return response(key);
    },
  });
  return { hits, video, location, load: (config = settings) => adapter.loadCues(video, config) };
}

test("fetch original and target concurrently, even when target finishes first; cache only this recording", async () => {
  let finish;
  const source = new Promise((resolve) => { finish = resolve; });
  const app = harness([track("ar"), track("en"), track("en", "asr", "asr"), track("zh-Hans")],
    (lang) => lang === "en" ? source : caption("你好。"), undefined, 3);
  const result = await app.load();
  assert.equal(result.skipTranslation, true);
  assert.equal(result.sourceLang, "zh-Hans");
  assert.equal(result.originalLang, "en");
  finish(caption("Hello."));
  assert.equal((await result.originalTask)[0].text, "Hello.");
  await app.load();
  assert.deepEqual(app.hits, ["en", "zh-Hans"]);
  app.location.href = "https://www.youtube.com/watch?v=next";
  await app.load();
  assert.equal(app.hits.length, 4);
});

test("an empty preferred track reuses the original request without falling back to the wrong language", async () => {
  const app = harness([track("ar"), track("en"), track("zh-CN")],
    (lang) => lang === "en" ? caption("Hello.") : new Response(""), undefined, 1);
  const result = await app.load();
  assert.equal(result.sourceLang, "en");
  assert.equal(result.skipTranslation, false);
  assert.deepEqual(app.hits, ["en", "zh-CN"]);
});

test("a new player URL can recover empty captions and identical URLs are not tried twice", async () => {
  const app = harness([track("en")], (lang) => lang === "updated" ? caption("Ready.") : new Response(""),
    [track("en", "", "updated")]);
  assert.equal((await app.load()).cues[0].text, "Ready.");
  assert.deepEqual(app.hits, ["en", "updated"]);
  const empty = harness([track("en")], () => new Response(""));
  assert.equal(await empty.load(), null);
  assert.deepEqual(empty.hits, ["en"]);
});

test("a rate limit stops retries; usable native captions stay available", async () => {
  const app = harness([track("en"), track("en", "asr", "asr")], () => new Response("", { status: 429 }));
  app.video.textTracks.push({ kind: "subtitles", mode: "showing", language: "en", cues: [
    { startTime: 0, endTime: 1, text: "On the player." },
  ] });
  for (let i = 0; i < 2; i++) assert.equal((await app.load()).cues[0].text, "On the player.");
  assert.equal(app.video.textTracks[0].mode, "showing");
  assert.deepEqual(app.hits, ["en"]);
});

test("untrusted track hosts and unrelated automatic translations are ignored", async () => {
  const app = harness([
    { ...track("zh-CN"), isAutoTranslated: true },
    { ...track("en"), baseUrl: "https://example.com/api/timedtext" },
    { ...track("en"), baseUrl: "https://www.youtube.com/other" },
  ], () => caption("Do not use."));
  assert.equal(await app.load(), null);
  assert.deepEqual(app.hits, []);
});
