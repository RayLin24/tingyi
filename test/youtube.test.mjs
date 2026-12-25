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

test("parseTimedText handles srv3 XML with word timing, classic XML, VTT, and JSON3", () => {
  const srv3 = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
    <p t="1000" d="4000"><s ac="0">the</s><s t="250"> only</s><s t="600"> way&#39;s &amp; here</s></p>
    <p t="3200" d="1500">next &quot;line&quot;</p>
  </body></timedtext>`;
  const cues = TingyiCaptions.parseTimedText(srv3);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "the only way's & here");
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 3.2);
  assert.equal(cues[0].words.length, 3);
  assert.equal(cues[0].words[1].start, 1.25);
  assert.equal(cues[0].words[2].end, 3.2);
  assert.equal(cues[1].text, 'next "line"');

  const classic = `<transcript><text start="0.5" dur="2.2">Hello &lt;world&gt;</text></transcript>`;
  const classicCues = TingyiCaptions.parseTimedText(classic);
  assert.equal(classicCues.length, 1);
  assert.equal(classicCues[0].text, "Hello <world>");
  assert.equal(classicCues[0].start, 0.5);

  const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nBritish English practice\n";
  const vttCues = TingyiCaptions.parseTimedText(vtt);
  assert.equal(vttCues.length, 1);
  assert.equal(vttCues[0].text, "British English practice");

  const prefixedJson = `)]}'\n{"events":[{"tStartMs":500,"dDurationMs":1500,"segs":[{"utf8":"Hi"}]}]}`;
  assert.equal(TingyiCaptions.parseTimedText(prefixedJson)[0].text, "Hi");
});

test("applyAuthParams attaches WEB PO token without mixing ANDROID URLs or untrusted hosts", () => {
  const meta = TingyiCaptions.extractTimedTextMeta(
    "https://www.youtube.com/api/timedtext?v=wOHrMYlkk10&lang=en-GB&pot=TOKEN123&potc=1&c=WEB&xorb=2",
  );
  assert.equal(meta.videoId, "wOHrMYlkk10");
  assert.equal(meta.pot, "TOKEN123");
  const webSigned = new URL(TingyiCaptions.applyAuthParams(
    "https://www.youtube.com/api/timedtext?v=wOHrMYlkk10&lang=zh-Hans",
    meta.authParams,
  ));
  assert.equal(webSigned.searchParams.get("pot"), "TOKEN123");
  assert.equal(webSigned.searchParams.get("potc"), "1");
  assert.equal(webSigned.searchParams.get("c"), "WEB");
  assert.equal(webSigned.searchParams.get("fmt"), "json3");

  const androidUrl = new URL(TingyiCaptions.applyAuthParams(
    "https://www.youtube.com/api/timedtext?v=wOHrMYlkk10&lang=en&c=ANDROID",
    meta.authParams,
  ));
  assert.equal(androidUrl.searchParams.get("pot"), null);
  assert.equal(TingyiCaptions.extractTimedTextMeta("https://evil.example/api/timedtext?pot=x"), null);
});

test("ANDROID LOGIN_REQUIRED recovers from intercepted timedtext body without extra fetches", async () => {
  const videoId = "wOHrMYlkk10";
  const hits = [];
  const video = { textTracks: [], querySelectorAll: () => [] };
  const location = { href: `https://www.youtube.com/watch?v=${videoId}`, pathname: "/watch" };
  const window = new EventTarget();
  const capturedBody = JSON.stringify({
    events: [{ tStartMs: 1000, dDurationMs: 2500, segs: [{ utf8: "the only way for you to understand" }] }],
  });
  window.postMessage = (msg) => {
    if (msg?.type !== "ping") return;
    const event = new Event("message");
    event.source = window;
    event.data = {
      source: "tingyi",
      type: "tracks",
      videoId,
      tracks: [{
        languageCode: "en-GB",
        kind: "",
        baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en-GB&exp=xpe`,
      }],
      captured: [{
        videoId,
        url: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en-GB&fmt=json3&pot=LIVEPOT&potc=1&c=WEB`,
        lang: "en-GB",
        kind: "",
        tlang: "",
        body: capturedBody,
      }],
    };
    window.dispatchEvent(event);
  };
  let adapter;
  runInNewContext(script, {
    URL, window, location, document: { querySelector: () => null }, setTimeout, clearTimeout, AbortSignal,
    TingyiCaptions, TingyiLang, TingyiSubs, TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    fetch: async (url) => {
      const hit = new URL(url);
      if (hit.pathname === "/youtubei/v1/player") {
        return Response.json({ playabilityStatus: { status: "LOGIN_REQUIRED" } });
      }
      hits.push(hit.toString());
      return new Response("");
    },
  });
  const result = await adapter.loadCues(video, settings);
  assert.equal(result.sourceLang, "en-GB");
  assert.equal(result.cues[0].text, "the only way for you to understand");
  assert.deepEqual(hits, []);
});

test("performance resource PO token recovers empty 200 tracks and ignores tlang body while keeping its pot", async () => {
  const videoId = "wOHrMYlkk10";
  const fetched = [];
  const video = { textTracks: [], querySelectorAll: () => [] };
  const location = { href: `https://www.youtube.com/watch?v=${videoId}`, pathname: "/watch" };
  const window = new EventTarget();
  window.postMessage = (msg) => {
    if (msg?.type !== "ping") return;
    const event = new Event("message");
    event.source = window;
    event.data = {
      source: "tingyi",
      type: "tracks",
      videoId,
      tracks: [
        { languageCode: "en", kind: "asr", isDefault: true, baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr&exp=xpe` },
      ],
      captured: [{
        videoId,
        url: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr&tlang=zh-Hans&pot=POTFROMTLANG&potc=1&c=WEB`,
        lang: "en",
        kind: "asr",
        tlang: "zh-Hans",
        body: JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "不应直接当原文的机翻" }] }] }),
      }],
      resourceUrls: [
        `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr&tlang=zh-Hans&pot=POTFROMTLANG&potc=1&c=WEB`,
      ],
    };
    window.dispatchEvent(event);
  };
  let adapter;
  runInNewContext(script, {
    URL, window, location, document: { querySelector: () => null }, setTimeout, clearTimeout, AbortSignal,
    TingyiCaptions, TingyiLang, TingyiSubs, TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    fetch: async (url) => {
      const hit = new URL(url);
      if (hit.pathname === "/youtubei/v1/player") {
        return Response.json({ playabilityStatus: { status: "LOGIN_REQUIRED" } });
      }
      fetched.push(hit.toString());
      if (hit.searchParams.get("pot") === "POTFROMTLANG" && !hit.searchParams.get("tlang")) {
        return caption("Original English caption with PO token.");
      }
      return new Response("");
    },
  });
  const result = await adapter.loadCues(video, settings);
  assert.equal(result.sourceLang, "en");
  assert.equal(result.cues[0].text, "Original English caption with PO token.");
  assert.equal(fetched.length, 1);
  assert.equal(new URL(fetched[0]).searchParams.get("pot"), "POTFROMTLANG");
  assert.equal(new URL(fetched[0]).searchParams.get("tlang"), null);
});

test("hook.js triggers player captions when CC is off, intercepts PO-token response, and restores CC off", async () => {
  const hookScript = readFileSync(new URL("../page/hook.js", import.meta.url), "utf8");
  const videoId = "wOHrMYlkk10";
  const window = new EventTarget();
  window.postMessage = (data) => {
    const event = new Event("message");
    event.source = window;
    event.data = data;
    setTimeout(() => window.dispatchEvent(event), 0);
  };
  const location = {
    href: `https://www.youtube.com/watch?v=${videoId}`,
    origin: "https://www.youtube.com",
    pathname: "/watch",
  };
  const optionCalls = [];
  let activeTrack = {};
  const srv3Body = `<timedtext format="3"><body><p t="0" d="2400"><s>Welcome</s><s t="400"> to British English</s></p></body></timedtext>`;
  const mockPlayer = {
    classList: { contains: () => false },
    getPlayerResponse: () => ({
      videoDetails: { videoId },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{
            languageCode: "en",
            kind: "",
            vssId: ".en",
            baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&exp=xpe`,
            name: { simpleText: "English" },
          }],
          audioTracks: [{ defaultCaptionTrackIndex: 0 }],
        },
      },
    }),
    loadModule: () => {},
    getOption: (mod, key) => {
      if (mod !== "captions") return undefined;
      if (key === "track") return activeTrack;
      if (key === "tracklist") return [{ languageCode: "en", kind: "", vss_id: ".en" }];
      return undefined;
    },
    setOption: (mod, key, value) => {
      if (mod !== "captions" || key !== "track") return;
      optionCalls.push(value);
      activeTrack = value || {};
      if (value?.languageCode) {
        // Simulate YouTube's base.js issuing the PO-token-signed timedtext fetch
        window.fetch(`https://www.youtube.com/api/timedtext?v=${videoId}&lang=${value.languageCode}&fmt=srv3&pot=FRESH_POT&potc=1&c=WEB`);
      }
    },
    querySelector: () => null,
  };
  const rawFetch = async (url) => {
    const hit = new URL(url);
    if (hit.pathname === "/youtubei/v1/player") {
      return Response.json({ playabilityStatus: { status: "LOGIN_REQUIRED" } });
    }
    if (hit.pathname === "/api/timedtext" && hit.searchParams.get("pot") === "FRESH_POT") {
      return new Response(srv3Body, { status: 200 });
    }
    return new Response("", { status: 200 });
  };
  window.fetch = rawFetch;
  const document = {
    querySelector: (selector) => selector.includes("#movie_player") ? mockPlayer : null,
    addEventListener: () => {},
  };
  // Load MAIN world hook.js first
  runInNewContext(hookScript, {
    URL, window, location, document, performance: { getEntriesByType: () => [] },
    setTimeout, clearTimeout, TextDecoder,
  });
  // Load isolated-world youtube.js talking over the same window message bus
  let adapter;
  runInNewContext(script, {
    URL, window, location, document, setTimeout, clearTimeout, AbortSignal,
    TingyiCaptions, TingyiLang, TingyiSubs, TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    fetch: rawFetch,
  });

  const video = { textTracks: [], querySelectorAll: () => [] };
  const result = await adapter.loadCues(video, settings);
  assert.ok(result);
  assert.equal(result.sourceLang, "en");
  assert.equal(result.cues[0].text, "Welcome to British English");
  assert.equal(result.cues[0].words.length, 2);
  // Original CC-off state must be restored cleanly after capture
  assert.equal(Object.keys(activeTrack).length, 0);
  assert.equal(optionCalls.length, 2);
  assert.equal(optionCalls[0].languageCode, "en");
  assert.equal(Object.keys(optionCalls[1]).length, 0);
});

test("stale ytInitialPlayerResponse does not block hook.js from delivering captured captions for the next video", async () => {
  const hookScript = readFileSync(new URL("../page/hook.js", import.meta.url), "utf8");
  const window = new EventTarget();
  window.ytInitialPlayerResponse = {
    videoDetails: { videoId: "oldVideo1234" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [track("fr")] } },
  };
  const posted = [];
  window.postMessage = (data) => {
    posted.push(data);
    const event = new Event("message");
    event.source = window;
    event.data = data;
    window.dispatchEvent(event);
  };
  const location = {
    href: "https://www.youtube.com/watch?v=newVideo5678",
    origin: "https://www.youtube.com",
    pathname: "/watch",
  };
  window.fetch = async () => new Response(JSON.stringify({
    events: [{ tStartMs: 0, dDurationMs: 1800, segs: [{ utf8: "Fresh video caption" }] }],
  }));
  const document = { querySelector: () => null, addEventListener: () => {} };
  runInNewContext(hookScript, {
    URL, window, location, document, performance: { getEntriesByType: () => [] },
    setTimeout, clearTimeout, TextDecoder,
  });
  await window.fetch("https://www.youtube.com/api/timedtext?v=newVideo5678&lang=en&fmt=json3&pot=NEWPOT");
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.postMessage({ source: "tingyi-cs", type: "ping" });
  const snap = posted.findLast((item) => item?.source === "tingyi" && item.type === "tracks");
  assert.ok(snap);
  assert.equal(snap.videoId, "newVideo5678");
  assert.equal(snap.tracks.length, 0);
  assert.equal(snap.captured.length, 1);
  assert.equal(snap.captured[0].lang, "en");
  assert.equal(snap.authParams.pot, "NEWPOT");
});

test("bilingual dual tracks reuse captured original captions and share PO token with target track, isolated per video", async () => {
  const fetched = [];
  const video = { textTracks: [], querySelectorAll: () => [] };
  const location = { href: "https://www.youtube.com/watch?v=videoAlpha11", pathname: "/watch" };
  const window = new EventTarget();
  window.postMessage = (msg) => {
    if (msg?.type !== "ping") return;
    const id = new URL(location.href).searchParams.get("v");
    const event = new Event("message");
    event.source = window;
    event.data = id === "videoAlpha11"
      ? {
        source: "tingyi",
        type: "tracks",
        videoId: id,
        tracks: [
          { languageCode: "en", kind: "", isDefault: true, baseUrl: `https://www.youtube.com/api/timedtext?v=${id}&lang=en` },
          { languageCode: "zh-Hans", kind: "", isDefault: false, baseUrl: `https://www.youtube.com/api/timedtext?v=${id}&lang=zh-Hans` },
        ],
        captured: [{
          videoId: id,
          url: `https://www.youtube.com/api/timedtext?v=${id}&lang=en&fmt=json3&pot=ALPHAPOT&potc=1&c=WEB`,
          lang: "en",
          kind: "",
          tlang: "",
          body: JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "Alpha English" }] }] }),
        }],
      }
      : {
        source: "tingyi",
        type: "tracks",
        videoId: id,
        tracks: [{ languageCode: "en", kind: "", isDefault: true, baseUrl: `https://www.youtube.com/api/timedtext?v=${id}&lang=en` }],
      };
    window.dispatchEvent(event);
  };
  let adapter;
  runInNewContext(script, {
    URL, window, location, document: { querySelector: () => null }, setTimeout, clearTimeout, AbortSignal,
    TingyiCaptions, TingyiLang, TingyiSubs, TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    fetch: async (url) => {
      const hit = new URL(url);
      if (hit.pathname === "/youtubei/v1/player") {
        return Response.json({ playabilityStatus: { status: "LOGIN_REQUIRED" } });
      }
      fetched.push(hit.toString());
      if (hit.searchParams.get("v") === "videoAlpha11" && hit.searchParams.get("lang") === "zh-Hans"
        && hit.searchParams.get("pot") === "ALPHAPOT") {
        return caption("阿尔法中文");
      }
      return new Response("");
    },
  });

  const alpha = await adapter.loadCues(video, settings);
  assert.equal(alpha.skipTranslation, true);
  assert.equal(alpha.cues[0].text, "阿尔法中文");
  assert.equal((await alpha.originalTask)[0].text, "Alpha English");
  // Only zh-Hans should be fetched (with ALPHAPOT); en came from capture
  assert.equal(fetched.length, 1);
  assert.equal(new URL(fetched[0]).searchParams.get("lang"), "zh-Hans");
  assert.equal(new URL(fetched[0]).searchParams.get("pot"), "ALPHAPOT");

  // Switching to videoBeta22 must not reuse videoAlpha11's captured body or PO token
  location.href = "https://www.youtube.com/watch?v=videoBeta22";
  const beta = await adapter.loadCues(video, settings);
  assert.equal(beta, null);
  assert.equal(new URL(fetched.at(-1)).searchParams.get("pot"), null);
});

