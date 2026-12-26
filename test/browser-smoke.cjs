// Run with Node + Playwright. The normal run uses a local fixture under
// YouTube's origin, a synthetic silent audio track and no external services.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const ext = process.env.TY_EXTENSION_DIR ? path.resolve(process.env.TY_EXTENSION_DIR) : path.resolve(__dirname, "..");
const screenshots = process.env.TY_ARTIFACTS;
const onlineVoice = process.argv.includes("--voice");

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

const fixture = '<!doctype html><meta charset="utf-8"><title>听译播放器测试</title>' +
  '<style>body{margin:0;padding:28px;background:#eee}#movie_player{width:1040px;height:600px;background:#161918;position:relative;overflow:hidden}' +
  'video{width:100%;height:100%}.ytp-right-controls{height:44px;display:flex;position:absolute;bottom:6px;right:20px}' +
  '.ytp-settings-button{background:none;border:0;color:white}</style>' +
  '<div id="movie_player"><video class="html5-main-video" preload="auto"></video>' +
  '<div class="ytp-right-controls"><button class="ytp-settings-button">设置</button></div></div>';

const lines = {
  en: ["A neural network learns from examples.", "The inputs are split into tokens.", "Now update the weights.", "The final result is 12% faster."],
  "zh-CN": ["神经网络从示例中学习。", "把输入拆分成词元。", "现在更新权重。", "最终速度提升了 12%。"],
};

// Use the real extension player with a deterministic, delayed voice. This
// exercises browser media timestamps without needing an online voice or a
// downloadable model, and keeps test instrumentation out of the extension.
async function verifyPlayback(ctx, worker, errors) {
  await worker.evaluate(() => chrome.storage.local.set({ tingyi: { sourceLang: "zh-CN", dubbed: 80, original: 20 } }));
  const page = await ctx.newPage();
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(7500);
  await page.goto(worker.url().replace("background.js", "local/player.html"));
  await page.locator("button.ty-btn[data-on=false]").waitFor();
  await page.evaluate((sample) => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.clips = [];
    window.replies = [];
    window.Audio = class extends Audio {
      constructor(...args) { super(...args); window.clips.push(this); }
    };
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message?.type !== "tts") return send(message, ...args);
      return new Promise((resolve) => window.replies.push(() => resolve({ ok: true, audio: sample })));
    };
    document.querySelector("video").volume = 0.65;
  }, silence(5).toString("base64"));
  const media = page.locator("video");
  await page.locator("[data-video]").setInputFiles({ name: "test.wav", mimeType: "audio/wav", buffer: silence(24) });
  await page.locator("[data-subs]").setInputFiles({
    name: "zh.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:01,150 --> 00:00:02,400\n先学习第一句。\n\n2\n00:00:02,400 --> 00:00:09,000\n再看下一句。\n"),
  });
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await media.evaluate((v) => v.play());
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.replies.length === 2 && document.querySelector("video").paused);
  await page.waitForTimeout(300);
  assert.ok(await media.evaluate((v) => v.currentTime < 0.8 && v.volume === 0.65));
  await page.evaluate(() => window.replies.splice(0).forEach((send) => send()));
  await page.waitForFunction(() => window.clips[0]?.currentTime > 0.18 && document.querySelector("video").volume < .15);
  const info = await page.evaluate(() => {
    const clip = window.clips[0];
    document.querySelector("video").pause();
    return { rate: clip.playbackRate, pitch: clip.preservesPitch, gain: clip.volume };
  });
  assert.equal(info.rate, 1.45);
  assert.equal(info.pitch, true);
  assert.equal(info.gain, 0.8);
  await page.waitForFunction(() => window.clips[0].paused && document.querySelector("video").volume === 0.65);
  const paused = await page.evaluate(() => window.clips[0].currentTime);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.clips[0].currentTime), paused);
  await media.evaluate((v) => v.play());
  await page.waitForFunction((offset) => window.clips[0].currentTime > offset + 0.12, paused);
  await page.waitForFunction(() => document.querySelector("video").currentTime > 2.6);
  assert.ok(await page.evaluate(() => window.clips.length === 1 && !window.clips[0].paused));
  await page.waitForFunction(() => window.clips[0].ended && window.clips[1]?.currentTime > 0.1);
  await media.evaluate((v) => { v.currentTime = 13; });
  await page.waitForFunction(() => window.clips[1].paused && document.querySelector("video").volume === 0.65);
  await page.keyboard.press("Shift+d");
  await media.evaluate((v) => { v.pause(); v.currentTime = 0; });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.replies.length === 2);
  await page.evaluate(() => window.replies.splice(0).forEach((send) => send()));
  await page.waitForTimeout(500);
  assert.ok(await media.evaluate((v) => v.paused && v.volume === 0.65));
  assert.equal(await page.evaluate(() => window.clips.length), 2);
  await page.keyboard.press("Shift+d");
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.replies.length === 2);
  await media.evaluate((v) => { v.play().catch(() => {}); });
  await page.waitForFunction(() => document.querySelector("video").paused && document.querySelector(".ty-badge").textContent.includes("首句"));
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await page.evaluate(() => window.replies.splice(0).forEach((send) => send()));
  assert.equal(await page.evaluate(() => window.clips.length), 2);
  await media.evaluate((v) => { v.pause(); v.currentTime = 0; });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await media.evaluate((v) => v.play());
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.replies.length === 2 && document.querySelector("video").paused);
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await page.evaluate(() => window.replies.splice(0).forEach((send) => send()));
  assert.equal(await page.evaluate(() => window.clips.length), 2);
  await media.evaluate((v) => v.pause());
  // A missing translation must keep the source audible, never synthesize
  // the untranslated English and never leave the initial pause in place.
  await page.evaluate(() => {
    Object.defineProperty(window, "Translator", { value: undefined, configurable: true });
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...args) => message?.type === "translate-public"
      ? Promise.resolve({ ok: false, error: "在线翻译限流，已保留原声" }) : send(message, ...args);
  });
  await worker.evaluate(() => chrome.storage.local.set({ tingyi: { sourceLang: "en-US", dubbed: 100 } }));
  await page.locator("[data-subs]").setInputFiles({
    name: "en.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:12,000\nThis sentence should never be voiced.\n"),
  });
  await media.evaluate((v) => v.play());
  await page.keyboard.press("Shift+d");
  await page.locator(".ty-badge").filter({ hasText: "已保留原声" }).waitFor();
  assert.ok(await media.evaluate((v) => !v.paused && v.volume === 0.65));
  assert.deepEqual(await page.evaluate(() => [window.replies.length, window.clips.length]), [0, 2]);
  await page.keyboard.press("Shift+d");
  // A 6-second caption outlives the recording. Its voice contains a quiet
  // final sound after 4.3s, followed by 600ms of digital silence. The video
  // must end first, the quiet sound must finish, then padding may be skipped.
  const tail = silence(5);
  for (let i = 34000; i < 35200; i++) tail.writeInt16LE(i % 2 ? 80 : -80, 44 + i * 2);
  await worker.evaluate(() => chrome.storage.local.set({ tingyi: { sourceLang: "zh-CN", dubbed: 100 } }));
  await page.evaluate((sample) => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...args) => message?.type === "tts"
      ? Promise.resolve({ ok: true, audio: sample }) : send(message, ...args);
  }, tail.toString("base64"));
  await page.locator("[data-video]").setInputFiles({ name: "short.wav", mimeType: "audio/wav", buffer: silence(2.8) });
  await page.locator("[data-subs]").setInputFiles({
    name: "last.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:06,000\n最后一句也要读完。\n"),
  });
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await page.keyboard.press("Shift+d");
  await page.locator(".ty-sub-main").filter({ hasText: "最后一句" }).waitFor();
  await media.evaluate((v) => v.play());
  await page.waitForFunction(() => window.clips[2]?.currentTime > 0.12);
  await page.evaluate(() => {
    const clip = window.clips[2];
    const video = document.querySelector("video");
    video.onended = () => { window.voiceAtEnd = [clip.currentTime, clip.paused, video.volume]; };
    clip.addEventListener("seeking", () => { window.skippedPadding = true; });
  });
  await page.waitForFunction(() => window.clips[2].ended);
  const last = await page.evaluate(() => [window.voiceAtEnd, window.clips[2].playbackRate, window.skippedPadding]);
  assert.ok(last[0][0] > 3.2 && last[0][0] < 4.4, JSON.stringify(last));
  assert.deepEqual(last[0].slice(1), [false, 0.65]);
  assert.deepEqual(last.slice(1), [1.45, true]);
  await page.keyboard.press("Shift+d");
  // Consecutive short cues share one utterance, but the subtitle clock
  // and a seek into the middle must remain independent.
  await page.evaluate((sample) => {
    window.rapid = [];
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message?.type !== "tts") return send(message, ...args);
      window.rapid.push(message.text);
      return Promise.resolve({ ok: true, audio: sample });
    };
  }, silence(4).toString("base64"));
  await page.locator("[data-video]").setInputFiles({ name: "rapid.wav", mimeType: "audio/wav", buffer: silence(8) });
  await page.locator("[data-subs]").setInputFiles({
    name: "rapid.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from(["抬头。", "看左边。", "再转身。", "停下。"].map((line, i) =>
      (i + 1) + "\n00:00:0" + i + ",000 --> 00:00:0" + (i + 1) + ",000\n" + line + "\n").join("\n")),
  });
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.rapid.length > 0);
  assert.deepEqual(await page.evaluate(() => window.rapid), ["抬头，看左边，再转身，停下。"]);
  await media.evaluate((v) => v.play());
  await page.locator(".ty-sub-main").filter({ hasText: "看左边" }).waitFor();
  assert.ok(await page.evaluate(() => window.clips.length === 4 && !window.clips[3].paused));
  await media.evaluate((v) => { v.pause(); v.currentTime = 2.1; });
  await page.locator(".ty-sub-main").filter({ hasText: "再转身" }).waitFor();
  await page.waitForFunction(() => window.rapid.length === 2 && window.clips[3].paused);
  assert.equal(await page.evaluate(() => window.rapid[1]), "再转身，停下。");
  await media.evaluate((v) => v.play());
  await page.waitForFunction(() => window.clips[4]?.currentTime > 0.15);
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.clips[4].paused && document.querySelector("video").volume === 0.65);
  // Entering just before the end of a sentence shouldn't replay that
  // sentence and push the next utterance back by several seconds.
  await media.evaluate((v) => { v.pause(); v.currentTime = 3.7; });
  await page.locator("[data-subs]").setInputFiles({
    name: "tail.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:04,000\n这一句快说完了。\n\n2\n00:00:04,000 --> 00:00:07,000\n从这里开始配音。\n"),
  });
  await media.evaluate((v) => { v.currentTime = 3.7; });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await page.keyboard.press("Shift+d");
  await page.locator(".ty-sub-main").filter({ hasText: "快说完" }).waitFor();
  await page.waitForFunction(() => window.rapid.length >= 3);
  assert.deepEqual(await page.evaluate(() => window.rapid.slice(2)), ["从这里开始配音。"]);
  await media.evaluate((v) => v.play());
  await page.waitForFunction(() => window.clips[5]?.currentTime > 0.1);
  await page.keyboard.press("Shift+d");
  // Jump past the rolling cache and let the media wrap. The first line
  // must play on both laps with a single synthesis request.
  await page.locator("[data-video]").setInputFiles({ name: "loop.wav", mimeType: "audio/wav", buffer: silence(20) });
  await page.locator("[data-subs]").setInputFiles({
    name: "loop.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from(Array.from({ length: 10 }, (_, i) => {
      const at = (s) => "00:00:" + String(s).padStart(2, "0") + ",000";
      return (i + 1) + "\n" + at(i * 2) + " --> " + at(i * 2 + 2) + "\n片段" + "甲乙丙丁戊己庚辛壬癸"[i] + "。\n";
    }).join("\n")),
  });
  await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
  await media.evaluate((v) => { v.loop = true; v.currentTime = 0; });
  await page.keyboard.press("Shift+d");
  await page.locator(".ty-sub-main").filter({ hasText: "片段甲" }).waitFor();
  await media.evaluate((v) => v.play());
  await page.waitForFunction(() => window.clips.at(-1).currentTime > .1 && !window.clips.at(-1).paused);
  await media.evaluate((v) => { v.currentTime = 19.15; });
  await page.locator(".ty-sub-main").filter({ hasText: "片段癸" }).waitFor();
  await page.locator(".ty-sub-main").filter({ hasText: "片段甲" }).waitFor();
  await page.waitForFunction(() => document.querySelector("video").currentTime < 1 && !window.clips.at(-1).paused);
  assert.equal(await page.evaluate(() => window.rapid.filter((t) => t.includes("片段甲")).length), 1);
  await page.keyboard.press("Shift+d");
  // The remote voice stalls during startup. The system request should
  // arrive near the first cue, not at the end of its slot. Let the late
  // online result arrive and confirm it won't speak the line twice.
  await media.evaluate((v) => { v.pause(); v.loop = false; v.currentTime = 0; });
  await page.evaluate((audio) => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.slowFirst = [];
    window.futureCalls = { limited: 0, disconnected: 0 };
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message?.type === "tts") {
        if (message.text.includes("第一段")) return new Promise((resolve) => {
          window.finishFirst = () => resolve({ ok: true, audio });
        });
        if (message.text.includes("第三段")) {
          window.futureCalls.limited++;
          return Promise.resolve({ ok: false, error: "429 Too Many Requests" });
        }
        if (message.text.includes("第四段") && ++window.futureCalls.disconnected === 1) {
          return Promise.resolve({ ok: false, error: "连不上语音服务" });
        }
        if (message.text.includes("第五段")) return new Promise((resolve) => {
          window.finishFuture = () => resolve({ ok: true, audio });
        });
        return Promise.resolve({ ok: true, audio });
      }
      if (message?.type === "system-tts-speak") {
        window.slowFirst.push({ text: message.text, at: document.querySelector("video").currentTime });
        setTimeout(() => args[0]({ ok: true, ended: true }), 90);
        return;
      }
      return send(message, ...args);
    };
  }, silence(1.2).toString("base64"));
  await page.locator("[data-subs]").setInputFiles({
    name: "cold.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:03,000\n这是第一段。\n\n2\n00:00:03,000 --> 00:00:06,000\n这是第二段。\n"
      + "\n3\n00:00:06,000 --> 00:00:09,000\n这是第三段。\n\n4\n00:00:09,000 --> 00:00:12,000\n这是第四段。\n"
      + "\n5\n00:00:12,000 --> 00:00:15,000\n这是第五段。\n"),
  });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  const initial = await page.evaluate(() => window.clips.length);
  await media.evaluate((v) => v.play());
  await page.keyboard.press("Shift+d");
  await page.waitForFunction(() => window.slowFirst.length === 1, null, { timeout: 9500 });
  const first = await page.evaluate(() => { window.finishFirst(); return window.slowFirst[0]; });
  assert.equal(first.text, "这是第一段。");
  assert.ok(first.at > 0 && first.at < 1.4, JSON.stringify(first));
  await page.waitForFunction((n) => window.clips.length > n && document.querySelector("video").currentTime > 3.1, initial);
  assert.equal(await page.evaluate(() => window.clips.length), initial + 1);
  assert.equal(await page.evaluate(() => window.slowFirst.length), 1);
  assert.deepEqual(await page.evaluate(() => window.futureCalls), { limited: 1, disconnected: 2 });
  await media.evaluate((v) => { v.currentTime = 9.1; });
  await page.waitForFunction((n) => window.clips.length === n + 2 && !window.clips.at(-1).paused, initial);
  assert.equal(await page.evaluate(() => window.slowFirst.length), 1);
  await page.waitForFunction(() => window.slowFirst.length === 2);
  const later = await page.evaluate(() => { window.finishFuture(); return window.slowFirst[1]; });
  assert.equal(later.text, "这是第五段。");
  assert.ok(later.at >= 12 && later.at < 12.9, JSON.stringify(later));
  await page.waitForFunction(() => document.querySelector("video").currentTime > 13.2);
  assert.equal(await page.evaluate(() => window.clips.length), initial + 2);
  await page.keyboard.press("Shift+d");
  console.log("Playback timing, startup, pause, recovery, overrun, seek and final voice OK", info);
}

async function verifyShorts(ctx, worker, errors) {
  await worker.evaluate(() => chrome.storage.local.set({ tingyi: {
    dubbed: 0, targetLang: "zh-CN", subtitleMode: "bilingual",
  } }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  await page.route("**/shorts/*", (route) => route.fulfill({ contentType: "text/html", body: `
    <style>
      body { margin:0 }
      ytd-reel-video-renderer { position:relative; display:block; width:468px; height:810px; margin:auto }
      #shorts-player, video { width:100%; height:100%; background:#191b1b }
      yt-reel-metapanel-view-model { position:absolute; bottom:16px; height:122px; width:100%; display:block }
    </style>
    <div id="movie_player" hidden><video class="html5-main-video"></video><div class="ytp-right-controls"></div></div>
    <ytd-reel-video-renderer>
      <div id="shorts-player"><video class="html5-main-video"></video></div>
      <yt-reel-metapanel-view-model>Channel and video title</yt-reel-metapanel-view-model>
    </ytd-reel-video-renderer>` }));
  try {
    await page.setViewportSize({ width: 1180, height: 860 });
    await page.goto("https://www.youtube.com/shorts/test-reel");
    await page.locator("#shorts-player video").evaluate(async (v) => {
      v.src = URL.createObjectURL(await (await fetch("/tingyi.wav")).blob());
      await v.play();
    });
    const button = page.locator("ytd-reel-video-renderer .ty-btn[aria-label=听译]");
    await button.waitFor();
    await page.keyboard.press("Shift+d");
    await page.locator(".ty-sub-main").filter({ hasText: lines["zh-CN"][0] }).waitFor();
    const layout = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const v = box("#shorts-player"), button = box(".ty-btn[aria-label=听译]");
      return [
        document.querySelector("#movie_player video").classList.contains("ty-hide-cues"),
        document.querySelector("#shorts-player video").classList.contains("ty-hide-cues"),
        button.left - v.left > 145 && v.right - button.right > 145,
        box(".ty-sub").bottom < box("yt-reel-metapanel-view-model").top,
      ];
    });
    assert.deepEqual(layout, [false, true, true, true]);
    await button.hover();
    const panel = page.locator(".ty-overlay");
    await panel.waitFor();
    assert.ok((await panel.boundingBox()).y > (await button.boundingBox()).y + 36);
    await panel.locator("[data-close]").click();
    await page.locator("ytd-reel-video-renderer").evaluate((el) => {
      el.style.width = "270px";
      el.style.height = "480px";
      window.dispatchEvent(new Event("resize"));
    });
    await button.hover();
    await panel.waitFor();
    assert.ok((await button.boundingBox()).y >= 64);
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok((await panel.locator(".ty-captions .ty-label").boundingBox()).height < 24);
    await page.keyboard.press("Shift+d");
  } finally {
    await page.close();
  }
}

async function verifyStartupControls(ctx, worker, errors) {
  await worker.evaluate(() => chrome.storage.local.set({ tingyi: { dubbed: 100, targetLang: "zh-CN" } }));
  for (const action of ["autoplay", "keyboard", "pointer"]) {
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", (e) => errors.push(e.message));
    let release;
    const loading = new Promise((resolve) => { release = resolve; });
    await page.route("**/youtubei/v1/player?*", async (route) => {
      await loading;
      await route.fallback();
    });
    try {
      await page.goto("https://www.youtube.com/watch?v=hold-" + action);
      await page.locator("button.ty-btn[data-on=false]").waitFor();
      const v = page.locator("video");
      await v.evaluate(async (video) => {
        video.src = URL.createObjectURL(await (await fetch("/tingyi.wav")).blob());
        await video.play();
        window.pauses = 0;
        video.addEventListener("pause", () => window.pauses++);
        document.addEventListener("keydown", (e) => { if (e.key === "k") video.play().catch(() => {}); });
        video.addEventListener("pointerdown", () => video.play().catch(() => {}));
      });
      await page.keyboard.press("Shift+d");
      await page.waitForFunction(() => window.pauses === 1 && document.querySelector("video").paused);
      if (action === "autoplay") {
        await v.evaluate((video) => { video.play().catch(() => {}); });
        await page.waitForFunction(() => window.pauses === 2 && document.querySelector("video").paused);
        await v.evaluate((video) => { video.play().catch(() => {}); });
        await page.waitForFunction(() => window.pauses === 3 && document.querySelector("video").paused);
        // Do not trap the user or fight the player forever.
        await v.evaluate((video) => { video.play().catch(() => {}); });
      } else if (action === "keyboard") {
        await page.keyboard.press("k");
      } else {
        await v.click({ position: { x: 160, y: 140 } });
      }
      await page.waitForFunction(() => !document.querySelector("video").paused);
      await page.waitForTimeout(180);
      assert.ok(await v.evaluate((video) => !video.paused), action);
      assert.equal(await page.evaluate(() => window.pauses), action === "autoplay" ? 3 : 1);
      await page.keyboard.press("Shift+d");
      await page.locator("button.ty-btn[data-on=false]").waitFor();
    } finally {
      release();
      await page.close();
    }
  }
}

async function run() {
  const headless = process.env.TY_HEADLESS === "1";
  const ctx = await chromium.launchPersistentContext("", {
    ...(process.env.TY_CHROME ? { executablePath: process.env.TY_CHROME } : headless ? { channel: "chromium" } : {}),
    headless, locale: "zh-CN", viewport: { width: 1150, height: 730 },
    bypassCSP: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--disable-extensions-except=" + ext, "--load-extension=" + ext, "--no-sandbox"],
  });
  const errors = [];
  const trackHits = [];
  const capture = async (locator, file) => {
    if (!screenshots) return;
    const dest = path.join(screenshots, file + ".png");
    try {
      await locator.screenshot({ path: dest, animations: "disabled", timeout: 4000 });
    } catch (error) {
      console.error("screenshot skipped", file, error.message.split("\n")[0]);
    }
  };
  async function checkBox(locator) {
    const bounds = await locator.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0, JSON.stringify(bounds));
    return bounds;
  }
  try {
    let worker = ctx.serviceWorkers()[0];
    for (let i = 0; !worker && i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      worker = ctx.serviceWorkers()[0];
    }
    if (!worker) worker = await ctx.waitForEvent("serviceworker", { timeout: 10000 });
    const popupUrl = worker.url().replace("background.js", "popup/popup.html");
    await worker.evaluate((dubbed) => chrome.storage.local.set({ tingyi: { dubbed } }), onlineVoice ? 100 : 0);
    await ctx.route("https://www.youtube.com/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/watch") return route.fulfill({ contentType: "text/html;charset=utf-8", body: fixture });
      if (url.pathname === "/tingyi.wav") return route.fulfill({ contentType: "audio/wav", body: silence(40) });
      if (url.pathname === "/youtubei/v1/player") return route.fulfill({ json: {
        captions: { playerCaptionsTracklistRenderer: {
          captionTracks: Object.keys(lines).map((languageCode) => ({
            languageCode, baseUrl: "https://www.youtube.com/api/timedtext?lang=" + languageCode,
          })),
          audioTracks: [{ defaultCaptionTrackIndex: 0 }],
        } },
      } });
      if (url.pathname === "/api/timedtext") {
        const lang = url.searchParams.get("lang");
        trackHits.push(lang);
        return route.fulfill({ json: { events: lines[lang].map((utf8, index) =>
          ({ tStartMs: index * 8000, dDurationMs: 7900, segs: [{ utf8 }] })) } });
      }
      return route.fulfill({ status: 204 });
    });
    const page = ctx.pages()[0];
    const other = await ctx.newPage();
    const popup = await ctx.newPage();
    for (const p of [page, popup, other]) {
      p.setDefaultTimeout(6500);
      p.on("pageerror", (e) => errors.push(e.message));
    }
    await page.goto("https://www.youtube.com/watch?v=testing");
    await other.goto("https://www.youtube.com/watch?v=other");
    await page.evaluate(async () => {
      const video = document.querySelector("video");
      // A mock HTTP 200 doesn't implement byte ranges. Blob media is seekable.
      video.src = URL.createObjectURL(await (await fetch("/tingyi.wav")).blob());
    });
    await page.waitForFunction(() => document.querySelector("video").seekable.length > 0);
    await page.bringToFront();
    await page.locator(".ty-btn[aria-label=听译]").waitFor();
    await popup.setViewportSize({ width: 378, height: 600 });
    await popup.goto(popupUrl);
    await popup.locator("[data-dub]:enabled").waitFor();
    const button = await checkBox(popup.locator("[data-dub]"));
    const height = await popup.evaluate(() => document.body.scrollHeight);
    assert.ok(height <= 590 && button.y < 95);
    assert.equal(await popup.locator("[data-action-text]").textContent(), "开始配音");
    await capture(popup.locator("#app"), "popup");
    await popup.locator("[data-source]").click();
    assert.equal(await popup.locator("[data-pop]").getAttribute("role"), "dialog");
    assert.equal(await popup.locator("[data-pop]").getAttribute("aria-modal"), "true");
    await popup.locator("[type=search]").fill("自动识别");
    assert.ok(await popup.locator(".ty-choice").filter({ hasText: "自动识别" }).count() === 1);
    await popup.keyboard.press("Escape");
    await popup.locator("[data-target]").click();
    await popup.locator("[type=search]").fill("日语");
    assert.ok(await popup.locator(".ty-choice").count() > 0);
    await popup.keyboard.press("Escape");
    await popup.locator("[data-voice]").click();
    await popup.locator("[type=search]").fill("云扬");
    await popup.locator(".ty-choice").first().click();
    await popup.locator('[data-gender="male"][aria-pressed="true"]').waitFor();
    await popup.locator('[data-gender="female"]').click();
    await popup.locator('[data-gender="female"][aria-pressed="true"]').waitFor();
    await popup.locator("[data-voice]").click();
    await popup.locator(".ty-choice").filter({ hasText: "晓晓" }).click();
    await popup.locator("[data-mode=off]").click();
    await popup.locator("[data-sliders]").waitFor({ state: "hidden" });
    await popup.locator("[data-mode=bilingual]").click();
    await popup.locator("[data-sliders]").waitFor();
    await popup.locator("[data-open=glossary]").click();
    await popup.getByPlaceholder("原文").fill("API");
    await popup.getByPlaceholder("固定译法").fill("接口");
    await popup.locator(".ty-form button").click();
    await popup.locator(".ty-term-edit").click();
    await popup.getByPlaceholder("固定译法").fill("应用接口");
    await popup.locator(".ty-form button").click();
    assert.equal(await popup.locator(".ty-term").count(), 1);
    await capture(popup.locator("#app"), "glossary");
    await popup.locator(".ty-sheet .ty-icon[aria-label=返回]").click();
    await popup.locator("[data-style]").click();
    await popup.locator(".ty-choice").filter({ hasText: "原句翻译" }).click();
    await popup.locator("[data-style]").filter({ hasText: "原句翻译" }).waitFor();
    if (onlineVoice) {
      await popup.locator("[data-preview]").click();
      await popup.locator('[data-preview][data-playing="playing"]').waitFor({ timeout: 12000 });
      await popup.locator("[data-preview]").click();
    }
    await page.evaluate(() => {
      const video = document.querySelector("video");
      video.volume = .72;
      const track = video.addTextTrack("subtitles", "English", "en");
      track.mode = "showing";
      document.querySelector("#movie_player").classList.add("ad-showing");
    });
    await popup.locator("[data-dub]").click().catch((e) => { if (!popup.isClosed()) throw e; });
    await page.locator('button.ty-btn[data-on="true"]').waitFor();
    await page.locator(".ty-badge").filter({ hasText: "广告结束" }).waitFor();
    assert.deepEqual(trackHits, []);
    await page.locator("#movie_player").evaluate((player) => player.classList.remove("ad-showing"));
    await page.locator(".ty-sub-main").filter({ hasText: lines["zh-CN"][0] }).waitFor();
    await page.locator(".ty-sub-source").filter({ hasText: lines.en[0] }).waitFor();
    assert.equal(await page.locator(".ty-sub-source").textContent(), lines.en[0]);
    assert.equal(await page.locator("video").evaluate((v) => v.textTracks[0].mode), "hidden");
    assert.equal(await other.locator("button.ty-btn[aria-label=听译]").getAttribute("data-on"), "false");
    assert.deepEqual(trackHits.sort(), ["en", "zh-CN"]);
    await page.locator("button.ty-btn[aria-label=听译]").hover();
    const panel = page.locator(".ty-overlay");
    await panel.waitFor();
    const box = await checkBox(panel);
    assert.ok(box.height <= 330 && box.width <= 316);
    assert.equal(await panel.locator("[data-dub]").getAttribute("aria-pressed"), "true");
    assert.equal(await panel.locator("[data-sliders]").isVisible(), false);
    await capture(page.locator("#movie_player"), "player");
    await capture(panel, "panel");
    await panel.locator("[data-adjust]").click();
    await panel.locator("[data-sliders]").waitFor();
    assert.equal(await panel.locator("[data-adjust]").getAttribute("aria-expanded"), "true");
    const size = panel.locator("[data-size]");
    const initial = Number(await size.inputValue());
    await size.press("ArrowRight");
    await page.waitForFunction((value) => document.querySelector(".ty-sub").style.fontSize === value + "px", initial + 1);
    await size.press("ArrowLeft");
    await panel.locator("[data-adjust]").click();
    await panel.locator("[data-sliders]").waitFor({ state: "hidden" });
    await panel.locator("[data-voice]").click();
    assert.ok(await panel.locator(".ty-voice-item").count() >= 6);
    if (onlineVoice) {
      await panel.locator(".ty-listen[aria-label=试听云希]").click();
      await panel.locator('.ty-listen[data-playing="playing"]').waitFor({ timeout: 12000 });
      await panel.locator('.ty-listen[data-playing="playing"]').click();
      const local = panel.locator(".ty-voice-item").filter({ hasText: "系统" }).first();
      if (await local.count()) {
        await local.locator(".ty-listen").click();
        await local.locator('[data-playing="playing"]').waitFor();
        await local.locator(".ty-listen").click();
      }
    }
    await panel.locator(".ty-pop .ty-list").evaluate((list) => { list.scrollTop = 0; });
    await capture(panel, "voices");
    await page.keyboard.press("Escape");
    assert.equal(await panel.locator("[data-voice] b").textContent(), "晓晓");
    await panel.locator("[data-close]").click();
    await page.locator(".ty-tools-btn").click();
    await page.locator("[data-tool=transcript]").click();
    await page.getByPlaceholder("搜索原文或已译字幕").fill("weights");
    await page.locator(".ty-hit").click();
    assert.equal(await page.locator(".ty-correction").inputValue(), lines["zh-CN"][2]);
    await page.locator(".ty-navigate button").first().click();
    await page.locator(".ty-navigate button").first().click();
    await page.locator(".ty-correction").fill("神经网络通过样本学习。");
    await capture(page.locator(".ty-sheet-float"), "correction");
    await page.locator(".ty-apply .ty-do").click();
    await page.locator(".ty-sub-main").filter({ hasText: "神经网络通过样本学习。" }).waitFor();
    if (onlineVoice) {
      await page.waitForFunction(() => document.querySelector("video").volume < 0.2, null, { timeout: 10000 });
      await page.locator("video").evaluate((v) => v.pause());
      await page.waitForFunction(() => document.querySelector("video").volume === 0.72);
      await page.locator("video").evaluate((v) => { v.playbackRate = 1.25; return v.play(); });
      await page.waitForFunction(() => document.querySelector("video").volume < 0.2);
    }
    await page.locator("video").evaluate((v) => { v.pause(); v.currentTime = 9; });
    await page.locator(".ty-sub-main").filter({ hasText: "词元" }).waitFor();
    await page.locator(".ty-tools-btn").click();
    await page.locator("[data-tool=transcript]").click();
    await page.getByPlaceholder("搜索原文或已译字幕").fill("通过样本");
    await page.locator(".ty-hit").click();
    await page.locator(".ty-apply button").filter({ hasText: "还原" }).click();
    await page.locator(".ty-sub-main").filter({ hasText: lines["zh-CN"][0] }).waitFor();
    await page.locator("video").evaluate((v) => v.pause());
    await page.locator("#movie_player").evaluate((node) => { node.style.width = "360px"; node.style.height = "215px"; });
    await page.locator("button.ty-btn[aria-label=听译]").hover();
    await panel.waitFor();
    const compact = await checkBox(panel);
    assert.ok(compact.width <= 344 && compact.height <= 170, JSON.stringify(compact));
    await panel.locator("[data-style]").click();
    await panel.locator(".ty-preferences").waitFor();
    await page.keyboard.press("Escape");
    await panel.locator("[data-close]").click();
    await page.keyboard.press("Shift+d");
    await page.locator('button.ty-btn[data-on="false"]').waitFor();
    const state = await page.locator("video").evaluate((v) => ({ volume: v.volume, mode: v.textTracks[0].mode }));
    assert.equal(state.mode, "showing");
    assert.ok(Math.abs(state.volume - 0.72) < 0.001, JSON.stringify(state));
    // Empty HTTP 200 captions must not auto-start a model download. Keep
    // the video playing and allow a subsequent successful caption request.
    await other.bringToFront();
    await other.route("**/api/timedtext?*", (route) => route.fulfill({ status: 200, body: "" }));
    await other.locator("video").evaluate(async (v) => {
      v.src = URL.createObjectURL(await (await fetch("/tingyi.wav")).blob());
      v.volume = 0.55;
      await v.play();
    });
    await other.keyboard.press("Shift+d");
    const missing = other.locator(".ty-no-captions");
    await missing.filter({ hasText: "首次听写需下载" }).waitFor();
    await capture(missing, "no-captions");
    assert.ok(await other.locator("video").evaluate((v) => !v.paused && v.volume === .55));
    assert.ok(!await other.locator(".ty-hide-native").count());
    await other.unroute("**/api/timedtext?*");
    await missing.getByText("重试字幕").click();
    await other.locator(".ty-sub-main").waitFor();
    await other.keyboard.press("Shift+d");
    await verifyShorts(ctx, worker, errors);
    await verifyStartupControls(ctx, worker, errors);
    await verifyPlayback(ctx, worker, errors);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ height, button, box, compact, audio: onlineVoice, state, errors }));
  } catch (e) {
    for (const [index, p] of ctx.pages().entries()) {
      if (!p.isClosed()) {
        console.log(index, p.url(), (await p.locator("body").innerText().catch(() => "")).slice(0, 350),
          await p.evaluate(() => { const v = document.querySelector("video"); return v && [v.currentTime, v.duration, v.seeking, v.paused, v.volume]; }));
        await capture(p, "smoke-failure-" + index).catch(() => {});
      }
    }
    console.error(errors);
    throw e;
  } finally {
    await ctx.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
