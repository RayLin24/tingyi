// Optional live QA. Use a dedicated, signed-out TY_TRANSLATOR_PROFILE with the
// Chrome en→zh pair already available. No media or ASR models are downloaded
// by this probe. The video plays through the normal YouTube player.
// node test/youtube-playback.cjs VIDEO_ID [--from=SECONDS] [--text] [--cold] [--online] [--shorts]
// --online uses a temporary profile without Chrome translation and sends
// captions to the extension's usual public fallback. Use only public videos.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const id = process.argv[2];
const from = Number(process.argv.find((v) => v.startsWith("--from="))?.slice(7) || 0);
const online = process.argv.includes("--online");
const profile = online ? "" : process.env.TY_TRANSLATOR_PROFILE;
const directory = process.env.TY_ARTIFACTS;
const text = process.argv.includes("--text");
const cold = process.argv.includes("--cold");
if (!/^[\w-]{11}$/.test(id || "") || !(from >= 0 && Number.isFinite(from)) || (!online && !profile) || !directory) {
  throw Error("Set TY_TRANSLATOR_PROFILE and TY_ARTIFACTS, then supply one YouTube video ID");
}
fs.mkdirSync(directory, { recursive: true });
const file = path.join(directory, id + "-" + from);

async function observe({ id, reportText, online }) {
  const tab = (await chrome.tabs.query({})).find((row) => row.url?.includes("watch?v=" + id)
    || row.url?.includes("/shorts/" + id));
  if (!tab) throw Error("YouTube tab not found");
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, args: [reportText, online],
    func: (reportText, online) => {
      const lib = globalThis.TingyiSegment;
      const dubbing = globalThis.TingyiDubbing;
      if (!lib || !dubbing) return false;
      // Limit this override to our isolated content-script world.
      if (online) Object.defineProperty(globalThis, "Translator", { configurable: true, value: undefined });
      const data = { clips: [], rows: [], system: [], requests: [], events: [], asr: false };
      // Safety guard for a missing caption track. Never start recognition.
      globalThis.TingyiASR.start = () => { data.asr = true; return { stop() {} }; };
      const start = performance.now();
      const player = location.pathname.startsWith("/shorts/") ? "#shorts-player" : "#movie_player";
      const video = document.querySelector(player + " video.html5-main-video");
      const now = () => +video.currentTime.toFixed(3);
      let cycle = 0;
      let previousTime = 0;
      video.addEventListener("timeupdate", () => { if (!video.seeking) previousTime = video.currentTime; });
      video.addEventListener("seeking", () => {
        if (location.pathname.startsWith("/shorts/") && previousTime > video.duration - 1 && video.currentTime < 1) cycle++;
      });
      const mark = (type) => data.events.push({
        type, wall: +((performance.now() - start) / 1000).toFixed(3), at: now(), ready: video.readyState,
      });
      mark("observe");
      for (const name of ["playing", "waiting", "pause", "ended", "seeking", "seeked"]) {
        video.addEventListener(name, () => mark(name));
      }
      const segment = lib.segmentCues;
      lib.segmentCues = (...args) => {
        mark("segments");
        return (data.rows = segment(...args));
      };
      const spans = new WeakMap();
      const join = dubbing.joinSpeech;
      if (join) dubbing.joinSpeech = (group, target) => {
        spans.set(group.at(-1), group[0]);
        mark("synthesize " + data.rows.indexOf(group[0]));
        return join(group, target);
      };
      const speechRate = lib.speechRate;
      let to, from, onset = null;
      // In the normal media path speechStart, speechRate and new Audio run
      // synchronously. Measure the decoded samples independently of the
      // extension's trim decision. No soundtrack or voice files are stored.
      const speechStart = lib.speechStart;
      if (speechStart) lib.speechStart = (buffer) => {
        const limit = Math.min(buffer.length, buffer.sampleRate);
        let first = limit;
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const data = buffer.getChannelData(c);
          for (let i = 0; i < first; i++) {
            if (Math.abs(data[i]) > 0.005) { first = i; break; }
          }
        }
        onset = first < limit ? first / buffer.sampleRate : null;
        return speechStart(buffer);
      };
      lib.speechRate = (last, ...args) => {
        from = data.rows.indexOf(spans.get(last) || last);
        to = data.rows.indexOf(last);
        return speechRate(last, ...args);
      };
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.onMessage.addListener((message) => {
        if (message?.type !== "system-tts-finished") return;
        const request = data.system.find((item) => item.id === message.speechId);
        // Only an explicit end proves completion. Keep these separate
        // from decoded online audio, which can also be measured for onset.
        if (request) Object.assign(request, { stopped: now(), outcome: message.outcome });
      });
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message?.type === "system-tts-speak") data.system.push({ id: message.speechId, at: now(), cycle, from, to });
        const reply = send(message, ...args);
        if (message?.type === "tts" && reply?.then) {
          const request = { at: now(), chars: message.text.length };
          data.requests.push(request);
          const started = performance.now();
          const finish = (result) => {
            request.ms = Math.round(performance.now() - started);
            const error = String(result?.error || "");
            request.state = result?.ok ? "ok" : /429|limit|quota|throttl/i.test(error) ? "limited"
              : /超时|timeout/i.test(error) ? "timeout" : /连接|连不上|1006|network/i.test(error) ? "network" : "unavailable";
          };
          reply.then(finish, () => finish(null));
        }
        return reply;
      };
      window.Audio = class extends Audio {
        constructor(...args) {
          super(...args);
          const clip = { from, to };
          const head = onset;
          onset = null;
          this.addEventListener("playing", () => {
            if (clip.started !== undefined) return;
            mark("clip " + clip.from);
            clip.cycle = cycle;
            clip.started = now();
            clip.rate = +this.playbackRate.toFixed(3);
            clip.pitch = this.preservesPitch;
            clip.length = +this.duration.toFixed(3);
            clip.delay = +(clip.started - data.rows[clip.from].start).toFixed(3);
            if (head != null) {
              clip.firstSignal = +head.toFixed(3);
              clip.position = +this.currentTime.toFixed(3);
              const until = Math.max(0, head - this.currentTime) / this.playbackRate;
              clip.signalDelay = +(clip.delay + until * video.playbackRate).toFixed(3);
            }
            data.clips.push(clip);
          });
          this.addEventListener("ended", () => { clip.ended = now(); });
          this.addEventListener("pause", () => { clip.paused = now(); });
        }
      };
      globalThis.readPlaybackProbe = () => ({
        ...data, rows: data.rows.map(({ start, end, text, translated, provider, error }) => ({
          start: +start.toFixed(3), end: +end.toFixed(3), provider, chars: translated?.length || 0,
          ...(reportText ? { text, translated, error } : {}),
        })),
      });
      return true;
    },
  });
  if (!result?.result) throw Error("Extension content script missing");
  return tab.id;
}

async function snapshot(tabId) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId }, func: () => globalThis.readPlaybackProbe?.(),
  });
  return result.result;
}

function status() {
  const player = document.querySelector(location.pathname.startsWith("/shorts/") ? "#shorts-player" : "#movie_player");
  const video = player?.querySelector("video.html5-main-video");
  const error = player?.querySelector(".ytp-error-content, .ytp-error");
  const node = document.querySelector(".ty-sub-text");
  return {
    at: window.playbackEnd?.at ?? +video?.currentTime?.toFixed(3),
    ended: !!window.playbackEnd || video?.ended,
    volume: window.playbackEnd?.volume ?? video?.volume,
    ready: video?.readyState, paused: video?.paused,
    ad: !!player?.classList.contains("ad-showing"),
    failure: error?.innerText?.trim().split("\n")[0] || "",
    h: node?.getBoundingClientRect().height || 0,
    visible: !!node?.getBoundingClientRect().height && getComputedStyle(node).visibility === "visible",
  };
}

async function run(ctx) {
  const client = await ctx.browser().newBrowserCDPSession();
  const extension = await client.send("Extensions.loadUnpacked", { path: path.resolve(process.env.TY_EXTENSION_DIR || ".") });
  const ours = (w) => w.url().startsWith("chrome-extension://" + extension.id + "/");
  const worker = ctx.serviceWorkers().find(ours) || await ctx.waitForEvent("serviceworker", { predicate: ours, timeout: 12000 });
  const page = ctx.pages()[0];
  page.setDefaultTimeout(20000);
  const url = process.argv.includes("--shorts") ? "https://www.youtube.com/shorts/" + id
    : "https://www.youtube.com/watch?v=" + id + (from ? "&t=" + Math.floor(from) + "s" : "");
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  const current = () => {
    const u = new URL(page.url());
    return u.searchParams.get("v") === id || u.pathname === "/shorts/" + id;
  };
  const video = page.locator("video.html5-main-video:visible").first();
  const button = page.locator('button.ty-btn[aria-label="听译"]').first();
  await button.waitFor({ state: "attached" });
  const skip = page.locator(".ytp-ad-skip-button, .ytp-skip-ad-button").first();
  const skipIfOffered = async () => {
    if (await skip.isVisible()) await skip.click({ timeout: 1200 }).catch(() => {});
  };
  const opened = Date.now();
  while (true) {
    const s = await page.evaluate(status);
    if (s.failure || Date.now() - opened > 90000) {
      await page.screenshot({ path: file + "-unavailable.png" });
      throw Error(s.failure || "Video never ready, ad=" + s.ad + ", readyState=" + s.ready);
    }
    if (!s.ad && s.ready >= 1) break;
    if (s.ad) await skipIfOffered();
    await page.waitForTimeout(350);
  }
  const media = await video.evaluate((v, { time, id }) => {
    v.pause();
    if (!location.pathname.startsWith("/shorts/")) v.loop = false;
    v.currentTime = time;
    v.addEventListener("ended", () => {
      if (!v.closest(".ad-showing") && (new URL(location.href).searchParams.get("v") === id
        || location.pathname === "/shorts/" + id)) {
        window.playbackEnd = { at: +v.currentTime.toFixed(3), volume: v.volume };
      }
    });
    return { title: document.title, duration: v.duration, initialVolume: v.volume,
      shorts: location.pathname.startsWith("/shorts/") };
  }, { time: from, id });
  await page.waitForFunction(() => {
    const selector = location.pathname.startsWith("/shorts/") ? "#shorts-player" : "#movie_player";
    const video = document.querySelector(selector + " video.html5-main-video");
    return video && !video.seeking;
  });
  const installed = !online && await page.evaluate(async () => globalThis.Translator &&
    (await Translator.availability({ sourceLanguage: "en", targetLanguage: "zh" })) === "available");
  if (!online && !installed) throw Error("Requires an already installed Chrome English→Chinese pair");
  if (!Number.isFinite(media.duration) || media.duration <= from) throw Error("Recording unavailable");
  if (await button.getAttribute("data-on") === "true") throw Error("Use a fresh, disabled test session");
  const tabId = await worker.evaluate(observe, { id, reportText: text, online });
  const read = () => worker.evaluate(snapshot, tabId);
  const autoplay = page.locator('.ytp-autonav-toggle-button[aria-checked="true"]').first();
  if (await autoplay.isVisible()) await autoplay.click({ timeout: 1500 }).catch(() => {});
  const play = () => video.evaluate((v) => { v.play().catch(() => {}); });
  if (cold) await play();
  await page.keyboard.press("Shift+d");
  if (!cold) {
    await page.waitForTimeout(2750);
    // Ads and navigation can resume the player on their own. Don't
    // inadvertently press Play during the extension's first-line hold.
    if (!(await read())?.events.some((item) => item.type === "playing")) await play();
  }
  const started = Date.now();
  let last, stats, shot = false, wrapped = false, maxHeight = 0, furthest = from, checked = -Infinity;
  const timeout = (media.duration - from + 65) * 1000;
  while (Date.now() - started < timeout) {
    await page.waitForTimeout(300);
    last = await page.evaluate(status);
    if (!current()) {
      if (!last.ended) last.failure = "Playback left the requested video before its ended event";
      break;
    }
    if (last.ad) { await skipIfOffered(); continue; }
    if (media.shorts && furthest > media.duration - 1 && last.at < 1 && media.duration > 3) {
      // Shorts often seek back to zero instead of dispatching ended.
      // Check the first line of the replay separately from the first pass.
      wrapped = true;
      break;
    }
    furthest = Math.max(furthest, last.at || 0);
    maxHeight = Math.max(maxHeight, last.h);
    if (last.ended || last.failure) break;
    if (last.visible && !shot && furthest > from + 4) {
      await page.screenshot({ path: file + ".png" });
      shot = true;
    }
    if (Date.now() - checked > 9000) {
      stats = await read();
      if (!stats) throw Error("Content script was unloaded");
      if (stats?.asr) break;
      if (process.argv.includes("--verbose")) console.log(id, last.at, "paused", last.paused, "clips", stats.clips.length);
      checked = Date.now();
    }
  }
  await page.waitForTimeout(wrapped ? 2600 : 1900);
  if (wrapped) {
    stats = await read();
    await page.keyboard.press("Shift+d");
    await page.waitForTimeout(350);
  }
  if (current() || last?.ended) {
    if (!wrapped) stats = await read() || stats;
    last = await page.evaluate(status);
  }
  if (last?.ended) furthest = last.at;
  if (!stats?.rows.length) throw Error(stats?.asr ? "No captions, ASR blocked" : "No timed rows captured");
  const covered = new Set();
  const { rows } = stats;
  const clips = stats.clips.filter((clip) => !clip.cycle);
  const replay = stats.clips.find((clip) => clip.cycle);
  for (const clip of clips) {
    if (clip.ended === undefined) continue;
    for (let i = clip.from; i <= clip.to; i++) covered.add(i);
  }
  const offsets = clips.filter((c) => c.ended !== undefined).map((c) => c.delay).sort((a, b) => a - b);
  const middle = Math.floor(offsets.length / 2);
  const spoken = new Set(covered);
  const systemComplete = stats.system.filter((c) => !c.cycle && c.outcome === "end");
  for (const c of systemComplete) {
    for (let i = c.from; i <= c.to; i++) spoken.add(i);
  }
  const summary = {
    ...media, id, from, cold, online, furthest, done: !!last?.ended, wrapped, failure: last?.failure,
    replayFirst: replay && { from: replay.from, delay: replay.delay, signalDelay: replay.signalDelay },
    finalVolume: last?.volume, maxHeight, total: rows.length,
    translated: rows.filter((row) => row.chars).length, covered: covered.size,
    missing: rows.map((_, i) => i).filter((i) => !covered.has(i)),
    systemComplete: systemComplete.length, spoken: spoken.size,
    unconfirmed: rows.map((_, i) => i).filter((i) => !spoken.has(i)),
    started: clips.length, complete: clips.filter((c) => c.ended !== undefined).length,
    system: stats.system.length, maxRate: Math.max(0, ...clips.map((c) => c.rate)),
    pitch: clips.every((c) => c.pitch),
    overlaps: clips.filter((c, i) => i && c.started < clips[i - 1].ended - 0.08).length,
    p50: !offsets.length ? null : offsets.length % 2 ? offsets[middle] : (offsets[middle - 1] + offsets[middle]) / 2,
    p90: offsets[Math.ceil(offsets.length * .9) - 1] ?? null,
  };
  fs.writeFileSync(file + ".json", JSON.stringify({ summary, stats }, null, 2));
  console.log(JSON.stringify(summary));
  if ((!summary.done && !wrapped) || !summary.spoken || summary.overlaps || (!from && summary.unconfirmed.length)
    || (wrapped && rows[0].start < 1.5 && from === 0 && replay?.from !== 0)) process.exitCode = 2;
}

(async () => {
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chrome", headless: true, locale: "zh-CN", viewport: { width: 1520, height: 928 },
    ignoreDefaultArgs: ["--disable-component-update", "--disable-background-networking", "--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
  });
  try { await run(ctx); } finally { await ctx.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
