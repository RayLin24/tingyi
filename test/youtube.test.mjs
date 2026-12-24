import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/subs.js");
await import("../lib/captions.js");
await import("../lib/youtube-url.js");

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
    TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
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

test("default authored captions beat an inconsistent automatic language, including for bilingual playback", async () => {
  const tracks = [track("pl", "asr"), track("en")];
  const app = harness(tracks, (lang) => caption(lang), undefined, 1);
  assert.equal((await app.load()).sourceLang, "en");
  assert.deepEqual(app.hits, ["en"]);
  assert.equal((await app.load({ ...settings, sourceLang: "pl-PL" })).sourceLang, "pl");
  const bilingual = harness([...tracks, track("zh-CN")], (lang) => caption(lang), undefined, 1);
  const chosen = await bilingual.load();
  assert.equal(chosen.originalLang, "en");
  assert.equal((await chosen.originalTask)[0].text, "en");
  assert.deepEqual(bilingual.hits, ["en", "zh-CN"]);
});

test("the original audio's ASR takes precedence over captions of dubbed tracks", async () => {
  const tracks = [track("ar", "asr"), track("pl", "asr"), track("en", "asr")];
  const app = harness(tracks, caption, undefined, 2);
  assert.equal((await app.load()).sourceLang, "en");
  assert.deepEqual(app.hits, ["en"]);
  const explicit = harness(tracks, caption, undefined, 2);
  assert.equal((await explicit.load({ ...settings, sourceLang: "pl" })).sourceLang, "pl");
  const bilingual = harness([...tracks, track("zh-Hans")], caption, undefined, 2);
  const result = await bilingual.load();
  assert.equal(result.originalLang, "en");
  assert.equal((await result.originalTask)[0].text, "en");
  const empty = harness(tracks, (lang) => lang === "en" ? new Response("") : caption(lang),
    tracks.map((t) => ({ ...t, isDefault: t.languageCode === "en" })), 2);
  assert.equal(await empty.load(), null);
  assert.deepEqual(empty.hits, ["en"]);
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

test("embed URLs still resolve the video ID and load captions", async () => {
  const app = harness([track("en")], (lang) => caption(lang));
  app.location.href = "https://www.youtube.com/embed/sample?autoplay=1";
  const result = await app.load();
  assert.equal(result.cues[0].text, "en");
  assert.deepEqual(app.hits, ["en"]);
});

