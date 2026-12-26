const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ext = process.env.TY_EXTENSION_DIR ? path.resolve(process.env.TY_EXTENSION_DIR) : path.resolve(__dirname, "..");
const artifacts = process.env.TY_ARTIFACTS || "/tmp/tingyi-sprint-e2e";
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

async function waitWorker(ctx) {
  let worker = ctx.serviceWorkers()[0];
  for (let i = 0; !worker && i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    worker = ctx.serviceWorkers()[0];
  }
  if (!worker) throw new Error("extension service worker did not start");
  return worker;
}

async function run() {
  const headless = process.env.TY_HEADLESS === "1";
  const ctx = await chromium.launchPersistentContext("", {
    ...(process.env.TY_CHROME ? { executablePath: process.env.TY_CHROME } : headless ? { channel: "chromium" } : {}),
    headless,
    locale: "zh-CN",
    viewport: { width: 1150, height: 730 },
    acceptDownloads: true,
    bypassCSP: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--disable-extensions-except=" + ext, "--load-extension=" + ext, "--no-sandbox"],
  });
  const errors = [];
  try {
    const worker = await waitWorker(ctx);
    const popup = await ctx.newPage();
    popup.on("pageerror", (err) => errors.push(err.message));
    await popup.setViewportSize({ width: 378, height: 640 });
    await popup.goto(worker.url().replace("background.js", "popup/popup.html"));
    await popup.locator("[data-export]").waitFor();
    await popup.locator("[data-import]").waitFor();
    await popup.screenshot({ path: path.join(artifacts, "popup.png") });

    await worker.evaluate(() => chrome.storage.local.set({
      tingyi: {
        sourceLang: "en-US",
        targetLang: "zh-CN",
        glossary: [{ source: "GPU", target: "显卡" }],
        dubbed: 100,
      },
    }));
    await popup.reload();
    const downloadPromise = popup.waitForEvent("download");
    await popup.locator("[data-export]").click();
    const download = await downloadPromise;
    const exported = path.join(artifacts, "tingyi-settings.json");
    await download.saveAs(exported);
    const payload = JSON.parse(fs.readFileSync(exported, "utf8"));
    assert.equal(payload.app, "tingyi");
    assert.equal(payload.settings.glossary[0].target, "显卡");

    await worker.evaluate(() => chrome.storage.local.set({ tingyi: { glossary: [] } }));
    await popup.reload();
    await popup.locator("[data-import-file]").setInputFiles(exported);
    await popup.locator("[data-fine]").filter({ hasText: "已导入设置和术语表" }).waitFor();
    const restored = await worker.evaluate(() => chrome.storage.local.get("tingyi"));
    assert.equal(restored.tingyi.glossary[0].source, "GPU");

    await worker.evaluate(() => chrome.storage.local.set({
      tingyi: { sourceLang: "en-US", targetLang: "ja-JP", gender: "female", dubbed: 100 },
    }));
    await popup.setViewportSize({ width: 378, height: 600 });
    await popup.reload();
    await popup.locator("[data-voice]").click();
    await popup.locator(".ty-voice-item").first().waitFor();
    const voices = await popup.locator(".ty-voice-item").allTextContents();
    assert.ok(voices.some((text) => text.includes("七海")));
    assert.ok(voices.some((text) => text.includes("圭太")));
    assert.ok(!voices.some((text) => /葵|大智|真夕|直希|志织/.test(text)));
    await popup.screenshot({ path: path.join(artifacts, "japanese-voices.png") });
    await popup.keyboard.press("Escape");
    assert.equal(await popup.locator(".ty-popup .ty-action kbd").isVisible(), true);

    await worker.evaluate(() => chrome.storage.local.set({
      tingyi: { sourceLang: "en-US", targetLang: "zh-CN", gender: "female", voice: "zh-CN-XiaoxiaoNeural", dubbed: 100 },
    }));
    const page = await ctx.newPage();
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(worker.url().replace("background.js", "local/player.html"));
    assert.equal(await page.locator("video").getAttribute("controlslist"), "nofullscreen");
    await page.locator("[data-video]").setInputFiles({ name: "clip.wav", mimeType: "audio/wav", buffer: silence(8) });
    await page.locator("[data-subs]").setInputFiles({
      name: "en.srt", mimeType: "application/x-subrip",
      buffer: Buffer.from("1\n00:00:00,000 --> 00:00:06,000\nWe will start now.\n"),
    });
    // Loading an invalid subtitle file must preserve existing valid cues instead of wiping them into ASR.
    await page.locator("[data-subs]").setInputFiles({
      name: "broken.srt", mimeType: "application/x-subrip",
      buffer: Buffer.from("not a valid subtitle file"),
    });
    await page.locator("[data-local-hint]").filter({ hasText: "已保留当前字幕" }).waitFor();
    await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
    await page.evaluate((sample) => {
      window.failTranslate = true;
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message?.type === "translate-public") {
          if (window.failTranslate) return Promise.resolve({ ok: false, error: "在线翻译限流，已保留原声" });
          return Promise.resolve({ ok: true, text: "我们现在开始。" });
        }
        if (message?.type === "tts") return Promise.resolve({ ok: true, audio: sample });
        return send(message, ...args);
      };
      Object.defineProperty(window, "Translator", { value: undefined, configurable: true });
    }, silence(2).toString("base64"));
    await page.locator("video").evaluate((v) => v.play());
    await page.keyboard.press("Shift+d");
    const badge = page.locator(".ty-badge");
    await badge.filter({ hasText: "已保留原声" }).waitFor();
    await badge.locator("button", { hasText: "重试" }).waitFor();
    await page.screenshot({ path: path.join(artifacts, "retry-error.png") });
    await page.evaluate(() => { window.failTranslate = false; });
    await badge.locator("button", { hasText: "重试" }).click();
    await page.locator(".ty-sub-main").filter({ hasText: "我们现在开始" }).waitFor({ timeout: 8000 });
    await page.screenshot({ path: path.join(artifacts, "retry-success.png") });

    await page.locator("button.ty-btn[aria-label=听译]").hover();
    await page.locator(".ty-overlay").waitFor();
    await page.locator("[data-fullscreen]").waitFor();
    await page.screenshot({ path: path.join(artifacts, "local-player.png") });

    await worker.evaluate(() => chrome.storage.session.remove("tingyiNotes"));
    const emptyNotes = await ctx.newPage();
    emptyNotes.on("pageerror", (err) => errors.push(err.message));
    await emptyNotes.goto(worker.url().replace("background.js", "local/notes.html"));
    await emptyNotes.locator("#doc").filter({ hasText: "没有笔记内容。" }).waitFor();
    assert.equal(await emptyNotes.locator("[data-pdf]").isDisabled(), true);
    assert.equal(await emptyNotes.locator("[data-word]").isDisabled(), true);
    assert.equal(await emptyNotes.locator("[data-md]").isDisabled(), true);
    assert.equal(await emptyNotes.locator("[data-copy]").isDisabled(), true);
    assert.equal(await emptyNotes.locator("[data-print]").isDisabled(), true);
    await emptyNotes.locator("[data-note-status]").filter({ hasText: "当前没有可导出的笔记内容" }).waitFor();
    await emptyNotes.close();

    await worker.evaluate(() => chrome.storage.session.set({
      tingyiNotes: { title: "测试笔记", markdown: "# 测试笔记\n\n## 概要\n\n### 小节\n\n这是验证笔记内容。" },
    }));
    const notes = await ctx.newPage();
    notes.on("pageerror", (err) => errors.push(err.message));
    await notes.goto(worker.url().replace("background.js", "local/notes.html"));
    await notes.locator("#doc").filter({ hasText: "这是验证笔记内容。" }).waitFor();
    await notes.locator("#doc h3").filter({ hasText: "小节" }).waitFor();
    assert.equal(await notes.locator("[data-pdf]").isDisabled(), false);
    assert.equal(await notes.locator("[data-word]").isDisabled(), false);
    assert.equal(await notes.locator("[data-md]").isDisabled(), false);
    const [wordDl] = await Promise.all([notes.waitForEvent("download"), notes.locator("[data-word]").click()]);
    assert.match(wordDl.suggestedFilename(), /\.docx$/);
    const [mdDl] = await Promise.all([notes.waitForEvent("download"), notes.locator("[data-md]").click()]);
    assert.match(mdDl.suggestedFilename(), /\.md$/);
    const [pdfDl] = await Promise.all([notes.waitForEvent("download"), notes.locator("[data-pdf]").click()]);
    assert.match(pdfDl.suggestedFilename(), /\.pdf$/);
    await notes.screenshot({ path: path.join(artifacts, "notes-page.png") });

    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ok: true, artifacts, voices: voices.length, errors }));
  } finally {
    await ctx.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
