(function (root) {
  const RATE = 16000;

  function attach(video) {
    if (video.__tingyiTap) return video.__tingyiTap;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ sampleRate: RATE });
    const source = ctx.createMediaElementSource(video);
    const duck = ctx.createGain();
    duck.gain.value = 1;
    const mute = ctx.createGain();
    mute.gain.value = 0;
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    processor.onaudioprocess = (event) => {
      if (!video.__tingyiTap?.recording) return;
      chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
    };
    source.connect(duck);
    duck.connect(ctx.destination);
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);
    video.volume = 1;
    video.__tingyiTap = {
      ctx,
      duck,
      chunks,
      recording: false,
      take() {
        const parts = chunks.splice(0, chunks.length);
        const length = parts.reduce((sum, part) => sum + part.length, 0);
        const merged = new Float32Array(length);
        let offset = 0;
        parts.forEach((part) => {
          merged.set(part, offset);
          offset += part.length;
        });
        return merged;
      },
    };
    return video.__tingyiTap;
  }

  function setDuck(video, level) {
    const tap = video?.__tingyiTap;
    if (!tap) return false;
    tap.duck.gain.value = Math.min(1, Math.max(0, Number(level) || 0));
    video.volume = 1;
    if (tap.ctx.state === "suspended") tap.ctx.resume();
    return true;
  }

  // Tiny-model mishear: "clear" comes back as "closed" after sky, water, or weather.
  // A door or a shop that is closed stays closed. This stays a local word fix.
  // A larger model and beam search are not used.
  function repairTranscript(text) {
    return String(text || "")
      .replace(
        /\b(sky|water|weather|day|morning|air|view|picture|glass)'s\s+closed\b/gi,
        (_match, subject) => `${subject} is clear`,
      )
      .replace(
        /\b(sky|water|weather|day|morning|air|view|picture|glass)\s+(is|was|were|looks|looked)\s+closed\b/gi,
        (_match, subject, verb) => `${subject} ${verb} clear`,
      );
  }

  function resample(samples, fromRate, toRate) {
    const input = samples || new Float32Array(0);
    const sourceRate = Number(fromRate) || toRate;
    const targetRate = Number(toRate) || sourceRate;
    if (!input.length || sourceRate === targetRate) return input;
    const length = Math.max(1, Math.floor(input.length * targetRate / sourceRate));
    const output = new Float32Array(length);
    const ratio = sourceRate / targetRate;
    for (let index = 0; index < length; index += 1) {
      const position = index * ratio;
      const left = Math.floor(position);
      const right = Math.min(input.length - 1, left + 1);
      const mix = position - left;
      output[index] = (input[left] * (1 - mix)) + (input[right] * mix);
    }
    return output;
  }

  function rms(samples) {
    if (!samples.length) return 0;
    let sum = 0;
    for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
    return Math.sqrt(sum / samples.length);
  }

  function start(options) {
    const video = options.video;
    let stopped = false;
    let timer = 0;
    let busy = false;
    let carried = new Float32Array(0);
    let flushNow = async () => {};

    function fail(message) {
      if (!stopped) options.onError?.(message);
    }

    async function transcribe(samples, startedAt, finalPass) {
      if ((stopped && !finalPass) || samples.length < RATE * 0.6 || rms(samples) < 0.008) return;
      busy = true;
      try {
        const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
        let binary = "";
        const step = 0x8000;
        for (let index = 0; index < bytes.length; index += step) {
          binary += String.fromCharCode(...bytes.subarray(index, index + step));
        }
        await chrome.runtime.sendMessage({ type: "asr-ping" }).catch(() => {});
        let response = null;
        let lastError = "本机听写失败";
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            response = await chrome.runtime.sendMessage({
              type: "asr-transcribe",
              audio: btoa(binary),
            });
            if (response) break;
            lastError = "听写页面没有回应";
          } catch (error) {
            lastError = error?.message || lastError;
            response = null;
          }
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        if (!response) {
          fail(lastError);
          return;
        }
        if (!response?.ok) {
          fail(response?.error || "本机听写失败");
          return;
        }
        const raw = String(response.text || "").replace(/\s+/g, " ").trim();
        const text = repairTranscript(raw);
        if (!text || /^(\[.*\]|\(.*\))$/.test(text)) return;
        const end = Number(video.currentTime) || startedAt + (samples.length / RATE);
        options.onFinal?.(text, startedAt, Math.max(end, startedAt + 0.4), raw);
      } catch (error) {
        fail(error?.message || "本机听写失败");
      } finally {
        busy = false;
      }
    }

    async function run() {
      if (!video) {
        fail("这个播放器读不到声音，没法识别");
        return;
      }
      let tap;
      try {
        tap = attach(video);
      } catch {
        fail("这个网站禁止读取视频声音，无字幕时配不了");
        return;
      }
      if (tap.ctx.state === "suspended") {
        try { await tap.ctx.resume(); } catch { /* the play gesture resumes it */ }
      }
      tap.recording = true;
      options.onMode?.("whisper");
      const nativeRate = tap.ctx.sampleRate || RATE;
      document.documentElement.dataset.tingyiAsrRate = String(nativeRate);
      const begun = video.currentTime || 0;
      let windowStart = begun;

      const flush = async (force) => {
        if (busy) return;
        if (stopped && !force) return;
        const fresh = tap.take();
        if (!fresh.length && !carried.length) {
          tap.emptyTicks = (tap.emptyTicks || 0) + 1;
          if (tap.emptyTicks === 8) options.onWaiting?.("播放器没有送来声音采样，听写还没开始");
          document.documentElement.dataset.tingyiAsrSamples = "0";
          return;
        }
        tap.emptyTicks = 0;
        document.documentElement.dataset.tingyiAsrSamples = String(fresh.length + carried.length);
        const merged = new Float32Array(carried.length + fresh.length);
        merged.set(carried, 0);
        merged.set(fresh, carried.length);
        const longEnough = merged.length >= nativeRate * 2.6;
        const ending = video.paused || video.ended;
        if (!force && !longEnough && !ending) {
          carried = merged;
          return;
        }
        if (merged.length < nativeRate * 0.45) {
          carried = merged;
          return;
        }
        const startedAt = windowStart;
        windowStart += merged.length / nativeRate;
        carried = new Float32Array(0);
        const samples = resample(merged, nativeRate, RATE);
        await transcribe(samples, startedAt, Boolean(force));
      };
      flushNow = flush;

      timer = setInterval(() => { flush(false); }, 400);
      video.addEventListener("pause", () => { flush(true); }, { once: false });
      if (video.paused) options.onWaiting?.("播放后开始听写");
    }

    run();
    return {
      stop() {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        if (video?.__tingyiTap) video.__tingyiTap.recording = false;
        flushNow(true);
      },
      get mode() { return "whisper"; },
    };
  }

  root.TingyiASR = {
    available: true,
    attach,
    setDuck,
    start,
    repairTranscript,
    resample,
  };
})(globalThis);
