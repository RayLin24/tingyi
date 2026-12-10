(function (root) {
  function recognitionCtor() {
    return globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function preferLocal(Ctor, lang) {
    if (typeof Ctor.available !== "function") return false;
    try {
      let status = await Promise.race([
        Ctor.available({ langs: [lang], processLocally: true }),
        wait(4000).then(() => "timeout"),
      ]);
      if (status === "downloadable" && typeof Ctor.install === "function") {
        status = await Promise.race([
          Ctor.install({ langs: [lang], processLocally: true }),
          wait(8000).then(() => "timeout"),
        ]);
      }
      return status === "available" || status === true;
    } catch {
      return false;
    }
  }

  function start(options) {
    const Ctor = recognitionCtor();
    const video = options.video;
    let stopped = false;
    let recognition = null;
    let track = null;
    let mode = "browser";
    let utteranceStart = null;
    let heard = false;
    let watchdog = 0;

    function fail(message) {
      if (!stopped) options.onError?.(message);
    }

    async function run() {
      if (!Ctor) {
        fail("这个浏览器没有语音识别，没法给无字幕视频配音");
        return;
      }
      if (!video || typeof video.captureStream !== "function") {
        fail("这个播放器读不到声音，没法识别");
        return;
      }
      let stream;
      try {
        stream = video.captureStream();
      } catch {
        fail("这个网站禁止读取视频声音，无字幕时配不了");
        return;
      }
      track = stream.getAudioTracks()[0];
      if (!track) {
        fail("这个视频没有音轨，没法识别");
        return;
      }
      const lang = options.lang || navigator.language || "en-US";
      const local = await preferLocal(Ctor, lang);
      if (stopped) return;
      mode = local ? "local" : "browser";
      options.onMode?.(mode);

      recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = lang;
      if (local) {
        try { recognition.processLocally = true; } catch { mode = "browser"; }
      }

      recognition.onresult = (event) => {
        if (stopped) return;
        heard = true;
        let partial = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const text = event.results[index][0]?.transcript?.trim() || "";
          if (!text) continue;
          if (event.results[index].isFinal) {
            const end = Number(video.currentTime) || 0;
            const start = utteranceStart == null ? Math.max(0, end - Math.min(6, text.length / 8)) : utteranceStart;
            utteranceStart = end;
            options.onFinal?.(text, start, Math.max(end, start + 0.4));
          } else {
            if (utteranceStart == null) utteranceStart = Number(video.currentTime) || 0;
            partial += text;
          }
        }
        if (partial) options.onPartial?.(partial);
      };

      recognition.onerror = (event) => {
        const code = event?.error || "unknown";
        if (code === "aborted" || code === "no-speech") return;
        if (local && (code === "language-not-supported" || code === "network" || code === "service-not-allowed")) {
          try {
            recognition.onend = null;
            recognition.abort();
          } catch { /* already stopped */ }
          mode = "browser";
          options.onMode?.("browser");
          recognition = new Ctor();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = lang;
          bindRestart(recognition);
          tryStart(recognition);
          return;
        }
        const messages = {
          "not-allowed": "浏览器没有允许语音识别。点一下声波再试。",
          "language-not-supported": "这个源语言暂时不能识别，换一个源语言。",
          "audio-capture": "读不到视频声音。有的网站禁止提取声音。",
          network: "语音识别连不上浏览器的语音服务。",
          "service-not-allowed": "浏览器关闭了语音识别。",
        };
        fail(messages[code] || `语音识别失败：${code}`);
      };

      let restarts = 0;
      function bindRestart(instance) {
        instance.onresult = recognition.onresult;
        instance.onerror = recognition.onerror;
        instance.onend = () => {
          if (stopped || video.paused) return;
          restarts += 1;
          if (restarts > 6) {
            fail("语音识别中断了");
            return;
          }
          tryStart(instance);
        };
      }
      bindRestart(recognition);

      function tryStart(instance) {
        try {
          instance.start(track);
        } catch (error) {
          if (String(error?.name || error?.message || "").includes("InvalidState")) return;
          fail("这个浏览器不能直接识别视频里的声音");
        }
      }

      const begin = () => {
        if (stopped) return;
        tryStart(recognition);
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (!stopped && !heard && !video.paused) {
            options.onSilence?.("播放了一段还是没有识别到语音。播放器可能禁止读取声音。");
          }
        }, 8000);
      };

      if (video.paused) {
        options.onWaiting?.("播放后开始识别语音");
        video.addEventListener("play", begin, { once: true });
      } else {
        begin();
      }
    }

    run();

    return {
      stop() {
        stopped = true;
        clearTimeout(watchdog);
        try { recognition?.abort(); } catch { /* already ended */ }
        try { track?.stop(); } catch { /* already ended */ }
      },
      get mode() { return mode; },
    };
  }

  root.TingyiASR = {
    available: Boolean(recognitionCtor()),
    start,
  };
})(globalThis);
