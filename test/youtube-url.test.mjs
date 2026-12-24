import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

await import("../lib/youtube-url.js");

const {
  videoIdFromHref, isEmbedPage, looksLikeVideoPage, missingVideoMessage, embedFloatPosition, isYoutubeHost,
} = globalThis.TingyiYoutubeUrl;

test("extracts YouTube IDs from watch, embed, shorts, live, youtu.be and nocookie URLs", () => {
  const id = "dQw4w9wgGcQ";
  const cases = [
    [`https://www.youtube.com/watch?v=${id}`, id],
    [`https://www.youtube.com/watch?v=${id}&t=12s`, id],
    [`https://m.youtube.com/watch?v=${id}`, id],
    [`https://www.youtube.com/embed/${id}`, id],
    [`https://www.youtube.com/embed/${id}/`, id],
    [`https://www.youtube.com/embed/${id}?autoplay=1`, id],
    [`https://www.youtube-nocookie.com/embed/${id}`, id],
    [`https://www.youtube.com/shorts/${id}`, id],
    [`https://www.youtube.com/shorts/${id}/`, id],
    [`https://www.youtube.com/live/${id}?feature=share`, id],
    [`https://youtu.be/${id}`, id],
    [`https://youtu.be/${id}?t=8`, id],
    [`https://www.youtube.com/v/${id}`, id],
    ["https://www.youtube.com/watch", ""],
    ["https://www.youtube.com/embed/", ""],
    ["https://www.youtube.com/", ""],
  ];
  for (const [href, expected] of cases) assert.equal(videoIdFromHref(href), expected, href);
});

test("embed detection covers iframe, /embed and nocookie; watch pages stay distinct", () => {
  assert.equal(isEmbedPage("https://www.youtube.com/embed/dQw4w9wgGcQ"), true);
  assert.equal(isEmbedPage("https://www.youtube-nocookie.com/embed/dQw4w9wgGcQ"), true);
  assert.equal(isEmbedPage("https://www.youtube.com/watch?v=dQw4w9wgGcQ"), false);
  assert.equal(isEmbedPage("https://www.youtube.com/watch?v=dQw4w9wgGcQ", true), true);
  assert.equal(isYoutubeHost("www.youtube-nocookie.com"), true);
  assert.equal(looksLikeVideoPage("https://www.youtube.com/embed/"), true);
  assert.equal(missingVideoMessage("https://www.youtube.com/embed/"), "无法识别这个页面的 YouTube 视频，请打开完整观看页后重试");
  assert.equal(missingVideoMessage("https://www.youtube.com/"), "");
});

test("embed floating button is lifted clear of Watch on YouTube and the control bar", () => {
  const videoBox = { left: 0, top: 0, right: 640, bottom: 360, width: 640, height: 360 };
  const watch = { left: 500, top: 318, right: 628, bottom: 350 };
  const bar = { left: 0, top: 312, right: 640, bottom: 360 };
  const placed = embedFloatPosition(videoBox, { obstacles: [watch, bar] });
  const button = { left: placed.left, top: placed.top, right: placed.left + 36, bottom: placed.top + 36 };
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  assert.equal(overlaps(button, watch), false);
  assert.equal(overlaps(button, bar), false);
  assert.ok(button.bottom <= watch.top - 4);
  assert.ok(placed.toolsLeft < placed.left);
});

test("youtube.js reads embed IDs and reports a Chinese hint when the ID is missing", async () => {
  await import("../lib/catalog.js");
  await import("../lib/languages.js");
  await import("../lib/subs.js");
  await import("../lib/captions.js");
  const script = readFileSync(new URL("../content/sites/youtube.js", import.meta.url), "utf8");
  const location = {
    href: "https://www.youtube.com/embed/dQw4w9wgGcQ?rel=0",
    get pathname() { return new URL(this.href).pathname; },
  };
  let adapter;
  const document = {
    documentElement: { dataset: {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, append() {}, remove() {}, set src(_) {} }),
    head: { append() {} },
  };
  runInNewContext(script, {
    URL, location, document, window: { TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl },
    TingyiYoutubeUrl: globalThis.TingyiYoutubeUrl,
    TingyiEngine: { maybeStart(value) { adapter = value; } },
    TingyiCaptions: globalThis.TingyiCaptions,
    TingyiLang: globalThis.TingyiLang,
    TingyiSubs: globalThis.TingyiSubs,
  });
  assert.equal(adapter.videoKey(), "dQw4w9wgGcQ");
  location.href = "https://www.youtube.com/shorts/dQw4w9wgGcQ/";
  assert.equal(adapter.videoKey(), "dQw4w9wgGcQ");
  location.href = "https://youtu.be/dQw4w9wgGcQ";
  assert.equal(adapter.videoKey(), "dQw4w9wgGcQ");
  location.href = "https://www.youtube-nocookie.com/embed/dQw4w9wgGcQ/";
  assert.equal(adapter.videoKey(), "dQw4w9wgGcQ");
  location.href = "https://www.youtube.com/embed/";
  assert.equal(adapter.videoKey(), "");
  assert.match(adapter.missingKeyMessage(), /无法识别这个页面的 YouTube 视频/);
});
