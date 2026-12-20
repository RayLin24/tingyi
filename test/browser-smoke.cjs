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
    buffer: Buffer.from("1\n00:00:00,000 --> 00:00:02,400\n先学习第一句。\n\n2\n00:00:02,400 --> 00:00:09,000\n再看下一句。\n"),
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
  console.log("Playback timing, startup, pause, recovery, overrun, seek and final voice OK", info);
}

async function run() {
  const ctx = await chromium.launchPersistentContext("", {
    ...(process.env.TY_CHROME ? { executablePath: process.env.TY_CHROME } : { channel: "chromium" }),
    headless: true, locale: "zh-CN", viewport: { width: 1150, height: 730 },
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  const errors = [];
  const trackHits = [];
  const capture = async (locator, file) => {
    if (screenshots) await locator.screenshot({ path: path.join(screenshots, file + ".png"), animations: "disabled" });
  };
  async function checkBox(locator) {
    const bounds = await locator.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0, JSON.stringify(bounds));
    return bounds;
  }
  try {
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker", { timeout: 10000 });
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
    assert.ok(box.height < 555);
    await capture(page.locator("#movie_player"), "player");
    await capture(panel, "panel");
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
