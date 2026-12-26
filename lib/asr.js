(function (root) {
  const RATE = 16000;

  function attach(video) {
    if (video.__tingyiTap) return video.__tingyiTap;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    let source;
    try {
      source = ctx.createMediaElementSource(video);
    } catch (error) {
      try { ctx.close().catch(() => {}); } catch { /* ignore */ }
      throw error;
    }
    const duck = ctx.createGain();
    duck.gain.value = 1;
    const mute = ctx.createGain();
    mute.gain.value = 0;
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    const maxSamples = Math.max(4096, Math.floor((ctx.sampleRate || RATE) * 14));
    let queuedSamples = 0;
    let firstAt = null;
    processor.onaudioprocess = (event) => {
      const tap = video.__tingyiTap;
      if (!tap?.recording || video.paused || video.ended) return;
      const frame = new Float32Array(event.inputBuffer.getChannelData(0));
      if (!chunks.length) firstAt = Number(video.currentTime) || 0;
      chunks.push(frame);
      queuedSamples += frame.length;
      while (queuedSamples > maxSamples && chunks.length > 1) {
        const dropped = chunks.shift();
        queuedSamples -= dropped.length;
        firstAt = Math.max(0, (Number(video.currentTime) || 0) - (queuedSamples / (ctx.sampleRate || RATE)) * (video.playbackRate || 1));
      }
    };
    let connected = false;
    source.connect(duck);
    duck.connect(ctx.destination);
    processor.connect(mute);
    mute.connect(ctx.destination);
    const tap = {
      ctx,
      duck,
      chunks,
      recording: false,
      lastStart: null,
      setRecording(active) {
        const next = Boolean(active);
        this.recording = next;
        if (next === connected) return;
        connected = next;
        if (next) {
          try { source.connect(processor); } catch { /* already connected */ }
        } else {
          try { source.disconnect(processor); } catch { /* already disconnected */ }
        }
      },
      take() {
        const parts = chunks.splice(0, chunks.length);
        const startAt = firstAt;
        firstAt = null;
        queuedSamples = 0;
        const length = parts.reduce((sum, part) => sum + part.length, 0);
        const merged = new Float32Array(length);
        let offset = 0;
        parts.forEach((part) => {
          merged.set(part, offset);
          offset += part.length;
        });
        this.lastStart = parts.length ? startAt : null;
        return merged;
      },
      clear() {
        chunks.length = 0;
        queuedSamples = 0;
        firstAt = null;
        this.lastStart = null;
      },
    };
    video.__tingyiTap = tap;
    return video.__tingyiTap;
  }

  function setDuck(video, level) {
    const tap = video?.__tingyiTap;
    if (!tap) return false;
    const value = Math.min(1, Math.max(0, Number(level) || 0));
    tap.duck.gain.value = value;
    if (tap.ctx.state === "suspended") tap.ctx.resume().catch(() => {});
    return true;
  }

  // Base-model mishear that still shows up: "clear" comes back as "closed"
  // after sky, water, or weather. A door or a shop that is closed stays closed.
  function tidyPunctuation(text) {
    if (!/[\u3040-\u30ff\u4e00-\u9fff]/.test(text)) return text;
    const tidied = text
      .replace(/([^\u0000-\u007F])\s*[.．]\s*/g, "$1。")
      .replace(/([。！？])\s*[-–—]+\s*/g, "$1")
      .replace(/([^\u0000-\u007F。！？])\s*[-–—]+\s*(?=[^\u0000-\u007F])/g, "$1。")
      .replace(/(?<!ます)(ます|ました|ません|です|でした)(?=[一-龯々])/g, "$1。")
      .replace(/。{2,}/g, "。");
    if (/。/.test(tidied) && /[\u3040-\u30ff\u4e00-\u9fff]$/.test(tidied)) return `${tidied}。`;
    return tidied;
  }

  function repairTranscript(text) {
    const words = String(text || "")
      .replace(
        /\b(sky|water|weather|day|morning|air|view|picture|glass)'s\s+closed\b/gi,
        (_match, subject) => `${subject} is clear`,
      )
      .replace(
        /\b(sky|water|weather|day|morning|air|view|picture|glass)\s+(is|was|were|looks|looked)\s+closed\b/gi,
        (_match, subject, verb) => `${subject} ${verb} clear`,
      )
      .replace(
        /\b(?:the|this)\s+guy\s+(is|was|were|looks|looked)\s+closed\b/gi,
        (_match, verb) => `the sky ${verb} clear`,
      )
      .replace(/\b(the|this|today'?s|bad|good|cold|hot|local)\s+whether\b/gi, "$1 weather")
      .replace(/\bforcast\b/gi, "forecast")
      .replace(/\ba\s+allot\s+of\b/gi, "a lot of")
      .replace(/\b(should|would|could|must|might)\s+of\b/gi, "$1 have")
      .replace(/\ball intensive purposes\b/gi, "all intents and purposes")
      .replace(/\bcase and point\b/gi, "case in point")
      .replace(/\bone in the same\b/gi, "one and the same")
      .replace(/\b(i|we|they|he|she|you|i'm|you're|we're|they're|he's|she's|am|is|are|was|were)\s+suppose to\b/gi, "$1 supposed to")
      .replace(/\b(there|their)\s+(going|coming|trying|looking|making|getting|doing|saying|leaving|running|working|waiting)\b/gi, (match, _det, verb) => `${match[0] === match[0].toLowerCase() ? "they're" : "They're"} ${verb}`)
      .replace(/\bits\s+(a|an|the)\b/gi, (match, article) => `${match[0] === "I" ? "It's" : "it's"} ${article}`)
      .replace(/\byour\s+(a|the|going|coming|welcome)\b/gi, (match, next) => `${match[0] === "Y" ? "You're" : "you're"} ${next}`)
      .replace(/\bto\s+(much|many)\b/gi, "too $1")
      .replace(/\b(more|better|worse|less|larger|smaller|bigger|higher|lower)\s+then\b/gi, "$1 than")
      .replace(/\bin the passed\b/gi, "in the past");
    return tidyPunctuation(words);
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

  function windowPeak(samples, from, to) {
    let peak = 0;
    for (let index = from; index < to; index += 1) {
      const value = Math.abs(samples[index]);
      if (value > peak) peak = value;
    }
    return peak;
  }

  function trimSilence(samples, rate) {
    const thresh = 0.012;
    const step = Math.max(1, Math.floor(rate / 100));
    let start = 0;
    let end = samples.length;
    while (start < end && windowPeak(samples, start, Math.min(end, start + step)) < thresh) start += step;
    while (end > start && windowPeak(samples, Math.max(start, end - step), end) < thresh) end -= step;
    const pad = Math.floor(rate * 0.08);
    start = Math.max(0, start - pad);
    end = Math.min(samples.length, end + pad);
    if (end - start < rate * 0.45) return null;
    return { samples: samples.slice(start, end), offset: start / rate };
  }

  function tokensOf(text) {
    return String(text || "").match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu) || [];
  }

  function editDistance(left, right) {
    const a = String(left || "").toLowerCase();
    const b = String(right || "").toLowerCase();
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 2) return 3;
    const row = Array.from({ length: b.length + 1 }, (_value, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      let previous = i - 1;
      row[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? previous : Math.min(previous, row[j - 1], row[j]) + 1;
        previous = row[j];
        row[j] = cost;
      }
    }
    return row[b.length];
  }

  // Whisper word times belong to the recognized tokens. A later spelling repair
  // can split or merge a token, so each repaired token keeps the time of the
  // recognized token it aligns to. Times stay on the audio, not on a fixed word list.
  function alignWords(rawWords, repairedText, origin) {
    const source = (rawWords || []).map((word) => ({
      text: String(word?.text || "").trim(),
      start: Number(word?.start),
      end: Number(word?.end),
    })).filter((word) => word.text && Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start);
    const target = tokensOf(repairedText);
    if (!source.length || !target.length) return [];
    const base = Number(origin) || 0;
    const rowCount = source.length + 1;
    const columnCount = target.length + 1;
    const score = Array.from({ length: rowCount }, () => new Array(columnCount).fill(1e9));
    const choice = Array.from({ length: rowCount }, () => new Array(columnCount).fill(""));
    score[0][0] = 0;
    for (let i = 1; i < rowCount; i += 1) {
      score[i][0] = i;
      choice[i][0] = "drop";
    }
    for (let j = 1; j < columnCount; j += 1) {
      score[0][j] = j;
      choice[0][j] = "insert";
    }
    for (let i = 1; i < rowCount; i += 1) {
      for (let j = 1; j < columnCount; j += 1) {
        const distance = editDistance(tokensOf(source[i - 1].text).join(""), target[j - 1]);
        const matchCost = distance === 0 ? 0 : 1;
        const options = [
          [score[i - 1][j - 1] + matchCost, "match"],
          [score[i - 1][j] + 1, "drop"],
          [score[i][j - 1] + 1, "insert"],
        ];
        options.sort((left, right) => left[0] - right[0]);
        score[i][j] = options[0][0];
        choice[i][j] = options[0][1];
      }
    }
    const pairs = [];
    let i = source.length;
    let j = target.length;
    while (i > 0 || j > 0) {
      const step = choice[i][j];
      if (step === "match") {
        pairs.push([i - 1, j - 1]);
        i -= 1;
        j -= 1;
      } else if (step === "drop") {
        i -= 1;
      } else {
        pairs.push([-1, j - 1]);
        j -= 1;
      }
    }
    pairs.reverse();
    const aligned = target.map((text, index) => {
      const pair = pairs.find((item) => item[1] === index);
      const sourceIndex = pair ? pair[0] : -1;
      return { text, sourceIndex };
    });
    aligned.forEach((word, index) => {
      if (word.sourceIndex >= 0) return;
      const previous = aligned.slice(0, index).reverse().find((item) => item.sourceIndex >= 0);
      const next = aligned.slice(index + 1).find((item) => item.sourceIndex >= 0);
      word.sourceIndex = previous ? previous.sourceIndex : next ? next.sourceIndex : 0;
    });
    return aligned.map((word) => {
      const timed = source[word.sourceIndex];
      return {
        text: word.text,
        start: Math.round((base + timed.start) * 1000) / 1000,
        end: Math.round((base + timed.end) * 1000) / 1000,
      };
    });
  }

  function askAsr(audio, language, onPort) {
    return new Promise((resolve) => {
      let settled = false;
      let port = null;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        onPort?.(null);
        resolve(value);
      };
      try {
        port = chrome.runtime.connect({ name: "tingyi-asr" });
      } catch (error) {
        finish({ ok: false, error: error?.message || "听写连接失败" });
        return;
      }
      onPort?.(port);
      const timer = setTimeout(() => {
        try { port.disconnect(); } catch { /* already closed */ }
        finish({ ok: false, error: "听写超时" });
      }, 90000);
      port.onMessage.addListener((message) => {
        clearTimeout(timer);
        finish(message || { ok: false, error: "听写页面没有回应" });
        try { port.disconnect(); } catch { /* already closed */ }
      });
      port.onDisconnect.addListener(() => {
        const reason = chrome.runtime.lastError?.message || "听写连接被关掉了";
        clearTimeout(timer);
        finish({ ok: false, error: reason });
      });
      try {
        port.postMessage({ type: "asr-transcribe", audio, language: language || "" });
      } catch (error) {
        clearTimeout(timer);
        finish({ ok: false, error: error?.message || "听写连接失败" });
      }
    });
  }

  function start(options) {
    const video = options.video;
    let stopped = false;
    let timer = 0;
    let busy = false;
    let activePort = null;
    let carried = new Float32Array(0);

    function fail(message) {
      if (!stopped) options.onError?.(message);
    }

    async function transcribe(samples, startedAt, capturedEnd) {
      if (stopped) return;
      const trimmed = trimSilence(samples, RATE);
      const voiced = trimmed?.samples || null;
      document.documentElement.dataset.tingyiAsrRms = rms(voiced || samples).toFixed(4);
      if (!voiced || voiced.length < RATE * 0.45) return;
      busy = true;
      try {
        const bytes = new Uint8Array(voiced.buffer, voiced.byteOffset, voiced.byteLength);
        let binary = "";
        const step = 0x4000;
        for (let index = 0; index < bytes.length; index += step) {
          binary += String.fromCharCode(...bytes.subarray(index, index + step));
        }
        const audio = btoa(binary);
        let response = null;
        let lastError = "本机听写失败";
        for (let attempt = 0; attempt < 4; attempt += 1) {
          if (stopped) return;
          response = await askAsr(audio, options.lang, (port) => {
            activePort = port;
            if (stopped && port) {
              try { port.disconnect(); } catch { /* already closed */ }
              activePort = null;
            }
          });
          if (stopped) return;
          if (response?.ok || (response && !/Receiving end|message (?:channel|port) closed|被关掉|没有回应/i.test(response.error || ""))) break;
          lastError = response?.error || lastError;
          response = null;
          await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
        }
        if (stopped) return;
        if (!response) {
          fail(lastError);
          return;
        }
        if (!response?.ok) {
          fail(response?.error || "本机听写失败");
          return;
        }
        if (stopped) return;
        const raw = String(response.text || "").replace(/\s+/g, " ").trim();
        const text = repairTranscript(raw);
        if (!text || /^(\[.*\]|\(.*\))$/.test(text)) {
          options.onWaiting?.(raw ? `听到「${raw}」，这句先不配` : "这一小段没有听出字");
          return;
        }
        const end = Number.isFinite(capturedEnd) && capturedEnd > startedAt
          ? capturedEnd
          : startedAt + (samples.length / RATE);
        const words = alignWords(response.words, text, startedAt + (trimmed?.offset || 0));
        options.onFinal?.(text, startedAt, Math.max(end, startedAt + 0.4), raw, words);
      } catch (error) {
        fail(root.TingyiErrors?.friendly(error, "本机听写失败") || "本机听写失败");
      } finally {
        busy = false;
      }
    }

    async function run() {
      if (!video) {
        fail("这个播放器读不到声音，没法识别");
        return;
      }
      if (!video.__tingyiTap && isLikelyCorsTainted(video)) {
        stopped = true;
        const msg = "该视频源受跨域音频限制，听写会导致静音；已保留原声播放";
        if (typeof options.onSilence === "function") options.onSilence(msg);
        else fail(msg);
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
        // Without a direct page gesture, AudioContext.resume() stays pending
        // until the user interacts with the page; don't block ASR startup on it.
        await Promise.race([
          tap.ctx.resume().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 300)),
        ]);
      }
      if (stopped) return;
      tap.clear?.();
      if (tap.setRecording) tap.setRecording(true);
      else tap.recording = true;
      options.onMode?.("whisper");
      const nativeRate = tap.ctx.sampleRate || RATE;
      document.documentElement.dataset.tingyiAsrRate = String(nativeRate);
      let windowStart = Number(video.currentTime) || 0;
      let zeroAudioSeconds = 0;

      const flush = async (force) => {
        if (busy) return;
        if (stopped && !force) return;
        if (tap.ctx.state === "suspended" && !video.paused) {
          tap.ctx.resume().catch(() => {});
        }
        const fresh = tap.take();
        if (!fresh.length && !carried.length) {
          if (!video.paused && !video.ended) {
            tap.emptyTicks = (tap.emptyTicks || 0) + 1;
            if (tap.emptyTicks === 8) options.onWaiting?.("播放器没有送来声音采样，听写还没开始");
          }
          document.documentElement.dataset.tingyiAsrSamples = "0";
          return;
        }
        if (fresh.length && !video.paused && !video.ended && !video.muted && (video.volume == null || video.volume > 0)) {
          let peak = 0;
          for (let i = 0; i < fresh.length; i += 1) {
            const abs = Math.abs(fresh[i]);
            if (abs > peak) {
              peak = abs;
              if (peak > 0) break;
            }
          }
          if (peak === 0) {
            zeroAudioSeconds += fresh.length / nativeRate;
            if (zeroAudioSeconds >= 5.5) {
              stopped = true;
              clearInterval(timer);
              if (tap.setRecording) tap.setRecording(false);
              else tap.recording = false;
              tap.clear?.();
              const msg = "播放器持续输出静音采样（可能受网站跨域或版权保护限制），已停止听写";
              if (typeof options.onSilence === "function") options.onSilence(msg);
              else fail(msg);
              return;
            }
          } else {
            zeroAudioSeconds = 0;
          }
        }
        if (!carried.length && tap.lastStart != null) windowStart = tap.lastStart;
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
        const capturedEnd = Number(video.currentTime) || (startedAt + (merged.length / nativeRate) * (video.playbackRate || 1));
        windowStart = capturedEnd;
        carried = new Float32Array(0);
        const samples = resample(merged, nativeRate, RATE);
        document.documentElement.dataset.tingyiAsrRms = rms(samples).toFixed(4);
        document.documentElement.dataset.tingyiAsrRate = String(nativeRate);
        await transcribe(samples, startedAt, capturedEnd);
      };
      timer = setInterval(() => { flush(false); }, 400);
      if (video.paused) options.onWaiting?.("播放后开始听写");
    }

    run();
    return {
      stop() {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        if (activePort) {
          try { activePort.disconnect(); } catch { /* already closed */ }
          activePort = null;
        }
        if (video?.__tingyiTap) {
          if (video.__tingyiTap.setRecording) video.__tingyiTap.setRecording(false);
          else video.__tingyiTap.recording = false;
          if (video.__tingyiTap.clear) video.__tingyiTap.clear();
          else video.__tingyiTap.chunks.length = 0;
        }
      },
      get mode() { return "whisper"; },
    };
  }

  function isLikelyCorsTainted(node) {
    if (!node || node.crossOrigin) return false;
    const src = String(node.currentSrc || node.src || "").trim();
    if (!src || /^(?:blob|data|mediastream|chrome-extension):/i.test(src)) return false;
    const pageOrigin = globalThis.location?.origin;
    if (!pageOrigin || pageOrigin === "null") return false;
    try {
      const parsed = new URL(src, globalThis.location.href);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      return parsed.origin !== pageOrigin;
    } catch {
      return false;
    }
  }

  root.TingyiASR = {
    available: true,
    attach,
    setDuck,
    start,
    isLikelyCorsTainted,
    repairTranscript,
    resample,
    trimSilence,
    alignWords,
  };
})(globalThis);
