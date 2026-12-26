// Check the same track selection, parsing and fallback logic as the player.
// --browser uses a fresh headless Chromium profile and the real YouTube page.
// Neither path starts voice synthesis, transcription or translation.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";

const id = process.argv.slice(2).find((arg) => !arg.startsWith("--")) || "jNQXAC9IVRw";
if (!/^[\w-]{11}$/.test(id)) throw new Error("Expected a YouTube video ID");
const url = "https://www.youtube.com/watch?v=" + id;
const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const scripts = ["catalog", "languages", "youtube-url", "subs", "captions", "segment"]
  .map((lib) => source("lib/" + lib + ".js")).join("\n");
const adapter = source("content/sites/youtube.js");

async function inspect(site) {
  const loaded = await site.loadCues(site.video(), { sourceLang: "auto", targetLang: "zh-CN" });
  if (!loaded?.cues?.length) return null;
  const sentences = TingyiSegment.segmentCues(loaded.cues);
  const original = await loaded.originalTask;
  if (original) TingyiSegment.alignOriginal(sentences, original);
  return {
    captionLang: loaded.sourceLang, originalLang: loaded.originalLang,
    cues: loaded.cues.length, sentences: sentences.length,
    aligned: sentences.filter((row) => row.original).length,
    usesPublishedTranslation: loaded.skipTranslation,
  };
}

async function browserCheck() {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch({
    executablePath: process.env.TY_CHROME || undefined,
    headless: true, args: ["--mute-audio"],
  });
  try {
    const page = await browser.newPage();
    await page.addInitScript({ content: scripts + "\n" + source("page/hook.js")
      + "\nglobalThis.TingyiEngine = { maybeStart(site) { globalThis.testSite = site; } };\n" + adapter });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 40000 });
    await page.waitForFunction(() => testSite.video() && !testSite.isAd(testSite.video()), undefined, { timeout: 45000 });
    return await page.evaluate("(" + inspect.toString() + ")(globalThis.testSite)");
  } finally {
    await browser.close();
  }
}

async function directCheck() {
  const window = new EventTarget();
  window.postMessage = () => {
    const event = new Event("message");
    event.source = window;
    event.data = { source: "tingyi", type: "tracks", videoId: id, tracks: [] };
    window.dispatchEvent(event);
  };
  const context = {
    location: { href: url, pathname: "/watch" }, window, document: { querySelector: () => null },
    URL, setTimeout, clearTimeout, AbortSignal,
    fetch: async (...args) => {
      try {
        const response = await fetch(...args);
        if (!response.ok) console.warn(new URL(args[0]).pathname, response.status);
        return response;
      } catch (error) {
        console.warn(new URL(args[0]).pathname, error.cause?.code || error.message);
        throw error;
      }
    },
    TingyiEngine: { maybeStart(site) { context.site = site; } },
  };
  runInNewContext(scripts + "\n" + adapter, context);
  return runInNewContext("(" + inspect.toString() + ")(site)", context);
}

const report = await (process.argv.includes("--browser") ? browserCheck() : directCheck());
if (!report?.sentences) {
  console.error("No usable captions. Track URLs can be empty, unavailable or rate-limited. Try the player with --browser.");
  process.exitCode = 1;
} else {
  console.log({ id, ...report });
}
