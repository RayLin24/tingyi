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
  // A door or a shop that is closed stays closed.
  function repairTranscript(text) {
    return String(text || "").replace(
      /\b(sky|water|weather|day|morning|air|view|picture|glass)\s+(is|was|were)\s+closed\b/gi,
      (_match, subject, verb) => `${subject} ${verb} clear`,
    );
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

    function fail(message) {
      if (!stopped) options.onError?.(message);
    }

    async function transcribe(samples, startedAt) {
      if (stopped || samples.length < RATE * 0.6 || rms(samples) < 0.008) return;
      busy = true;
      try {
        const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
        let binary = "";
        const step = 0x8000;
        for (let index = 0; index < bytes.length; index += step) {
          binary += String.fromCharCode(...bytes.subarray(index, index + step));
        }
        const response = await chrome.runtime.sendMessage({
          type: "asr-transcribe",
          audio: btoa(binary),
        });
        if (!response?.ok) {
          fail(response?.error || "本机听写失败");
          return;
        }
        const text = repairTranscript(String(response.text || "").replace(/\s+/g, " ").trim());
        if (!text || /^(\[.*\]|\(.*\))$/.test(text)) return;
        const end = Number(video.currentTime) || startedAt + (samples.length / RATE);
        options.onFinal?.(text, startedAt, Math.max(end, startedAt + 0.4));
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
      const begun = video.currentTime || 0;
      let windowStart = begun;

      const flush = async (force) => {
        if (stopped || busy) return;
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
        const longEnough = merged.length >= RATE * 5.5;
        const ending = video.paused || video.ended;
        if (!force && !longEnough && !ending) {
          carried = merged;
          return;
        }
        if (merged.length < RATE * 0.5) {
          carried = merged;
          return;
        }
        const startedAt = windowStart;
        windowStart += merged.length / RATE;
        carried = new Float32Array(0);
        await transcribe(merged, startedAt);
      };

      timer = setInterval(() => { flush(false); }, 400);
      video.addEventListener("pause", () => { flush(true); }, { once: false });
      if (video.paused) options.onWaiting?.("播放后开始听写");
    }

    run();
    return {
      stop() {
        stopped = true;
        clearInterval(timer);
        if (video?.__tingyiTap) video.__tingyiTap.recording = false;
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
  };
})(globalThis);
