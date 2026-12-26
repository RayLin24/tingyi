const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ext = process.env.TY_EXTENSION_DIR ? path.resolve(process.env.TY_EXTENSION_DIR) : path.resolve(__dirname, "..");
const artifacts = process.env.TY_ARTIFACTS || "/tmp/tingyi-embed-e2e";
fs.mkdirSync(artifacts, { recursive: true });

function silence(seconds) {
  const rate = 8000;
  const bytes = rate * 2 * seconds;
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write("RIFF");
  buffer.writeUInt32LE(36 + bytes, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  [1, 1].forEach((v, i) => buffer.writeUInt16LE(v, 20 + 2 * i));
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(2 * rate, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(bytes, 40);
  return buffer;
}

const lines = {
  en: ["A neural network learns from examples.", "The inputs are split into tokens."],
  "zh-CN": ["神经网络从示例中学习。", "把输入拆分成词元。"],
};

function embedFixture(id) {
  return `<!doctype html><meta charset="utf-8"><title>embed ${id}</title>
  <style>
    html,body{margin:0;background:#000;height:100%}
    #movie_player{position:relative;width:720px;height:405px;background:#111;overflow:hidden}
    video{width:100%;height:100%;display:block}
    .ytp-chrome-bottom{position:absolute;left:0;right:0;bottom:0;height:48px;background:linear-gradient(transparent,#000c)}
    .ytp-watch-on-youtube-button,[data-tingyi-watch-on-youtube]{
      position:absolute;right:12px;bottom:10px;height:28px;padding:0 10px;border:0;border-radius:4px;
      background:#fff;color:#111;font:600 12px/28px sans-serif
    }
  </style>
  <div id="movie_player" class="html5-video-player ytp-embed" data-video-id="${id}">
    <video class="html5-main-video" preload="auto"></video>
    <div class="ytp-chrome-bottom"></div>
    <button type="button" class="ytp-watch-on-youtube-button" data-tingyi-watch-on-youtube aria-label="Watch on YouTube">Watch on YouTube</button>
  </div>`;
}

function watchFixture() {
  return `<!doctype html><meta charset="utf-8"><title>watch</title>
  <style>
    body{margin:0;padding:24px;background:#eee}
    #movie_player{width:720px;height:405px;background:#161918;position:relative;overflow:hidden}
    video{width:100%;height:100%}
    .ytp-right-controls{height:44px;display:flex;position:absolute;bottom:6px;right:20px}
    .ytp-settings-button{background:none;border:0;color:white}
  </style>
  <div id="movie_player">
    <video class="html5-main-video" preload="auto"></video>
    <div class="ytp-right-controls"><button class="ytp-settings-button">设置</button></div>
  </div>`;
}

function missingIdFixture() {
  return `<!doctype html><meta charset="utf-8"><title>embed missing</title>
  <style>body{margin:0;background:#000}#movie_player{position:relative;width:640px;height:360px;background:#111}
  video{width:100%;height:100%}</style>
  <div id="movie_player" class="html5-video-player ytp-embed">
    <video class="html5-main-video" preload="auto"></video>
  </div>`;
}

async function waitWorker(ctx) {
  let worker = ctx.serviceWorkers()[0];
  for (let i = 0; !worker && i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    worker = ctx.serviceWorkers()[0];
  }
  if (!worker) throw new Error("extension service worker did not start");
  return worker;
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

async function attachMedia(page) {
  await page.evaluate(async () => {
    const video = document.querySelector("video");
    video.src = URL.createObjectURL(await (await fetch("/tingyi.wav")).blob());
    await video.play().catch(() => {});
  });
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
}

async function disablePageTranslator(worker, page) {
  await page.evaluate(() => {
    Object.defineProperty(window, "Translator", { value: undefined, configurable: true });
  });
  await worker.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    for (const target of tabs) {
      if (!target?.id || target.url !== url) continue;
      await chrome.scripting.executeScript({
        target: { tabId: target.id, allFrames: true },
        func: () => {
          Object.defineProperty(globalThis, "Translator", { value: undefined, configurable: true });
        },
      });
    }
  }, page.url());
}

async function run() {
  const headless = process.env.TY_HEADLESS === "1";
  const ctx = await chromium.launchPersistentContext("", {
    ...(process.env.TY_CHROME ? { executablePath: process.env.TY_CHROME } : headless ? { channel: "chromium" } : {}),
    headless,
    locale: "zh-CN",
    viewport: { width: 900, height: 560 },
    bypassCSP: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--disable-extensions-except=" + ext, "--load-extension=" + ext, "--no-sandbox"],
  });
  const errors = [];
  try {
    const worker = await waitWorker(ctx);
    await worker.evaluate(() => chrome.storage.local.set({
      tingyi: { sourceLang: "en-US", targetLang: "zh-CN", dubbed: 0, original: 80 },
    }));
    let failTranslate = false;
    await ctx.route("https://translate.googleapis.com/**", (route) => {
      if (failTranslate) return route.abort("failed");
      const body = route.request().postData() || "";
      const text = new URLSearchParams(body).get("q") || "";
      const translated = text.includes("tokens") ? "把输入拆分成词元。" : "神经网络从示例中学习。";
      return route.fulfill({ json: [[[translated, text]]] });
    });

    await ctx.route("https://www.youtube.com/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/tingyi.wav") return route.fulfill({ contentType: "audio/wav", body: silence(12) });
      if (url.pathname.startsWith("/embed/")) {
        const id = url.pathname.split("/").filter(Boolean)[1] || "";
        const body = id ? embedFixture(id) : missingIdFixture();
        return route.fulfill({ contentType: "text/html;charset=utf-8", body });
      }
      if (url.pathname === "/watch") return route.fulfill({ contentType: "text/html;charset=utf-8", body: watchFixture() });
      if (url.pathname === "/youtubei/v1/player") {
        return route.fulfill({ json: {
          videoDetails: { videoId: "testingvid1" },
          captions: { playerCaptionsTracklistRenderer: {
            captionTracks: [{ languageCode: "en", baseUrl: "https://www.youtube.com/api/timedtext?lang=en" }],
            audioTracks: [{ defaultCaptionTrackIndex: 0 }],
          } },
        } });
      }
      if (url.pathname === "/api/timedtext") {
        const lang = url.searchParams.get("lang");
        return route.fulfill({ json: { events: (lines[lang] || lines.en).map((utf8, index) =>
          ({ tStartMs: index * 4000, dDurationMs: 3900, segs: [{ utf8 }] })) } });
      }
      return route.fulfill({ status: 204 });
    });

    const embed = await ctx.newPage();
    embed.on("pageerror", (err) => errors.push(err.message));
    await embed.goto("https://www.youtube.com/embed/testingvid1");
    await attachMedia(embed);
    await disablePageTranslator(worker, embed);
    await embed.locator('button.ty-btn[aria-label="听译"]').waitFor();
    assert.equal(await embed.locator('button.ty-btn[aria-label="听译"]').evaluate((node) => node.classList.contains("ty-btn-float")), true);

    const boxes = await embed.evaluate(() => {
      const button = document.querySelector('button.ty-btn[aria-label="听译"]').getBoundingClientRect();
      const watch = document.querySelector("[data-tingyi-watch-on-youtube]").getBoundingClientRect();
      const bar = document.querySelector(".ytp-chrome-bottom").getBoundingClientRect();
      return {
        button: { left: button.left, top: button.top, right: button.right, bottom: button.bottom },
        watch: { left: watch.left, top: watch.top, right: watch.right, bottom: watch.bottom },
        bar: { left: bar.left, top: bar.top, right: bar.right, bottom: bar.bottom },
      };
    });
    assert.equal(overlaps(boxes.button, boxes.watch), false, JSON.stringify(boxes));
    assert.equal(overlaps(boxes.button, boxes.bar), false, JSON.stringify(boxes));
    await embed.screenshot({ path: path.join(artifacts, "embed-button.png") });

    await embed.keyboard.press("Shift+d");
    await embed.locator(".ty-sub-main").filter({ hasText: lines["zh-CN"][0] }).waitFor({ timeout: 12000 });
    await embed.screenshot({ path: path.join(artifacts, "embed-captions.png") });

    const watch = await ctx.newPage();
    watch.on("pageerror", (err) => errors.push(err.message));
    await watch.goto("https://www.youtube.com/watch?v=testingvid1");
    await attachMedia(watch);
    await watch.locator('button.ty-btn[aria-label="听译"]').waitFor();
    assert.equal(await watch.locator('button.ty-btn[aria-label="听译"]').evaluate((node) => node.classList.contains("ty-btn-float")), false);
    await watch.screenshot({ path: path.join(artifacts, "watch-controls.png") });

    const missing = await ctx.newPage();
    missing.on("pageerror", (err) => errors.push(err.message));
    await missing.goto("https://www.youtube.com/embed/");
    await attachMedia(missing);
    await missing.locator('button.ty-btn[aria-label="听译"]').waitFor();
    await missing.keyboard.press("Shift+d");
    await missing.locator(".ty-badge").filter({ hasText: "无法识别这个页面的 YouTube 视频" }).waitFor();
    await missing.locator(".ty-badge button", { hasText: "重试" }).waitFor();
    await missing.screenshot({ path: path.join(artifacts, "missing-id.png") });

    const fail = await ctx.newPage();
    fail.on("pageerror", (err) => errors.push(err.message));
    await fail.goto("https://www.youtube.com/embed/testingvid1");
    await attachMedia(fail);
    await disablePageTranslator(worker, fail);
    failTranslate = true;
    await fail.keyboard.press("Shift+d");
    const badge = fail.locator(".ty-badge");
    await badge.filter({ hasText: "网络连接失败" }).waitFor({ timeout: 12000 });
    const badgeText = await badge.innerText();
    assert.match(badgeText, /网络连接失败/);
    assert.doesNotMatch(badgeText, /Failed to fetch|TypeError|NetworkError/i);
    await badge.locator("button", { hasText: "重试" }).waitFor();
    await fail.screenshot({ path: path.join(artifacts, "failed-fetch-zh.png") });
    failTranslate = false;
    await badge.locator("button", { hasText: "重试" }).click();
    await fail.locator(".ty-sub-main").filter({ hasText: "神经网络从示例中学习" }).waitFor({ timeout: 12000 });
    await fail.screenshot({ path: path.join(artifacts, "retry-success.png") });

    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ok: true, artifacts, boxes, errors }));
  } finally {
    await ctx.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
