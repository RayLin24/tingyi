(function () {
  const translators = new Map();
  const state = {
    settings: null,
    videoId: "",
    gen: 0,
    segments: [],
    cache: new Map(),
    sourceLang: "",
    skipTranslation: false,
    ctx: null,
    gain: null,
    source: null,
    playing: -1,
    finished: -1,
    starting: -1,
    playedRate: 1,
    bound: null,
    ducking: false,
    savedVolume: 1,
    ignoreVolume: false,
    useSystemVoice: false,
    systemSpeaking: false,
  };

  const button = document.createElement("button");
  button.type = "button";
  button.className = "ty-btn";
  button.title = "听译";
  button.setAttribute("aria-label", "听译");
  button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 10v4"/><path d="M8 7v10"/><path d="M12 4v16"/><path d="M16 8c1.4 1.2 2 2.5 2 4s-.6 2.8-2 4"/><path d="M19 5.5c2.2 2 3.2 4 3.2 6.5s-1 4.5-3.2 6.5"/></svg>';

  const panel = document.createElement("div");
  panel.className = "ty-panel";
  panel.hidden = true;
  panel.innerHTML = [
    '<p class="ty-kicker">YouTube · live dub</p>',
    '<h2 class="ty-title">听译</h2>',
    '<label class="ty-row"><span>配成</span><select data-lang></select></label>',
    '<label class="ty-row"><span>声音</span><select data-voice></select></label>',
    '<label class="ty-row"><span data-duck-label>原声 18%</span><input data-duck type="range" min="0" max="100" step="1"></label>',
    '<label class="ty-check"><input data-subs type="checkbox">双语字幕</label>',
    '<p class="ty-status" data-status></p>',
  ].join("");

  const sub = document.createElement("div");
  sub.className = "ty-sub";
  sub.hidden = true;
  sub.innerHTML = '<div class="ty-sub-main"></div><div class="ty-sub-source"></div>';

  const langSelect = panel.querySelector("[data-lang]");
  const voiceSelect = panel.querySelector("[data-voice]");
  const duckInput = panel.querySelector("[data-duck]");
  const duckLabel = panel.querySelector("[data-duck-label]");
  const subsInput = panel.querySelector("[data-subs]");
  const statusEl = panel.querySelector("[data-status]");
  const subMain = sub.querySelector(".ty-sub-main");
  const subSource = sub.querySelector(".ty-sub-source");

  let closeTimer = 0;
  let booting = false;
  let bootAgain = false;

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function setStatus(text) {
    statusEl.textContent = text || "";
  }

  function playerEl() {
    return document.querySelector("#movie_player, #shorts-player") || document.body;
  }

  function videoEl() {
    return document.querySelector("#movie_player video.html5-main-video, #shorts-player video.html5-main-video, video.html5-main-video");
  }

  function currentVideoId() {
    const url = new URL(location.href);
    if (url.pathname.startsWith("/shorts/")) return url.pathname.split("/").filter(Boolean)[1] || "";
    return url.searchParams.get("v") || "";
  }

  function fillLanguages() {
    langSelect.replaceChildren();
    TingyiLang.LANGUAGES.forEach((language) => {
      const option = document.createElement("option");
      option.value = language.code;
      option.textContent = language.label;
      langSelect.append(option);
    });
  }

  function fillVoices() {
    const language = TingyiLang.byCode(state.settings.targetLang);
    voiceSelect.replaceChildren();
    language.voices.forEach((voice) => {
      const option = document.createElement("option");
      option.value = voice.id;
      option.textContent = voice.label;
      voiceSelect.append(option);
    });
    voiceSelect.value = TingyiLang.voiceFor(state.settings);
  }

  function reflectSettings() {
    if (!state.settings) return;
    button.dataset.on = String(Boolean(state.settings.enabled));
    langSelect.value = state.settings.targetLang;
    fillVoices();
    duckInput.value = String(state.settings.duck);
    duckLabel.textContent = `原声 ${state.settings.duck}%`;
    subsInput.checked = Boolean(state.settings.subtitles);
  }

  function hideSub() {
    sub.hidden = true;
  }

  function showSub(segment) {
    if (!state.settings?.subtitles) {
      hideSub();
      return;
    }
    subMain.textContent = segment.translated || "…";
    subSource.textContent = state.skipTranslation ? "" : segment.text;
    sub.hidden = false;
  }

  function mountOverlay() {
    const player = playerEl();
    if (panel.parentElement !== player) player.append(panel);
    if (sub.parentElement !== player) player.append(sub);
  }

  function placePanel() {
    mountOverlay();
    const player = panel.parentElement.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    panel.style.right = `${Math.max(8, player.right - rect.right)}px`;
    panel.style.bottom = `${Math.max(48, player.bottom - rect.top + 8)}px`;
  }

  function openPanel() {
    clearTimeout(closeTimer);
    placePanel();
    panel.hidden = false;
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      panel.hidden = true;
    }, 320);
  }

  function ensureButton() {
    const controls = document.querySelector("#movie_player .ytp-right-controls, #shorts-player .ytp-right-controls");
    if (!controls) return;
    if (!controls.contains(button)) controls.prepend(button);
    mountOverlay();
  }

  function ensureContext() {
    if (!state.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      state.ctx = new Ctx();
      state.gain = state.ctx.createGain();
      state.gain.gain.value = 1;
      state.gain.connect(state.ctx.destination);
    }
    if (state.ctx.state === "suspended") state.ctx.resume();
  }

  function stopAudio() {
    if (state.source) {
      try { state.source.stop(); } catch { /* already ended */ }
      state.source = null;
    }
    if (state.systemSpeaking) {
      chrome.tts.stop();
      state.systemSpeaking = false;
    }
  }

  function beginDuck(video) {
    if (!video || video.muted) return;
    const ratio = Math.min(1, Math.max(0, Number(state.settings.duck) / 100));
    if (!state.ducking) {
      state.savedVolume = video.volume;
      state.ducking = true;
    }
    const target = state.savedVolume * ratio;
    if (Math.abs(video.volume - target) > 0.03) {
      state.ignoreVolume = true;
      video.volume = target;
    }
  }

  function unduck() {
    const video = state.bound;
    state.ducking = false;
    if (!video) return;
    const ratio = Math.max(0.01, Number(state.settings?.duck ?? 18) / 100);
    const expected = state.savedVolume * Math.min(1, ratio);
    if (Math.abs(video.volume - expected) < 0.08) {
      state.ignoreVolume = true;
      video.volume = state.savedVolume;
    }
  }

  function onVolume() {
    if (state.ignoreVolume) {
      state.ignoreVolume = false;
      return;
    }
    if (!state.ducking || !state.bound) return;
    const ratio = Math.max(0.01, Number(state.settings.duck) / 100);
    state.savedVolume = Math.min(1, state.bound.volume / ratio);
  }

  function bind(video) {
    if (state.bound === video) return;
    state.bound = video;
    video.addEventListener("play", tick);
    video.addEventListener("pause", () => {
      stopAudio();
      unduck();
    });
    video.addEventListener("seeking", () => {
      stopAudio();
      state.playing = -1;
      state.finished = -1;
    });
    video.addEventListener("seeked", tick);
    video.addEventListener("ratechange", () => {
      stopAudio();
      state.playing = -1;
      state.finished = -1;
      tick();
    });
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("emptied", stopAudio);
  }

  function isAd(video) {
    return Boolean(video?.closest(".ad-showing") || document.querySelector("#movie_player.ad-showing"));
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  async function decodeAudio(base64) {
    const bytes = base64ToBytes(base64);
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return state.ctx.decodeAudioData(copy);
  }

  function warmTranslator(sourceLang) {
    if (!("Translator" in globalThis)) return;
    const sourceLanguage = TingyiLang.translatorCode(sourceLang || "en");
    const targetLanguage = TingyiLang.translatorCode(state.settings.targetLang);
    if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) return;
    const key = `${sourceLanguage}>${targetLanguage}`;
    if (translators.has(key)) return;
    try {
      translators.set(key, Translator.create({ sourceLanguage, targetLanguage }).catch(() => null));
    } catch {
      translators.set(key, Promise.resolve(null));
    }
  }

  async function chromeTranslate(text, sourceLang) {
    if (!("Translator" in globalThis)) return null;
    const sourceLanguage = TingyiLang.translatorCode(sourceLang);
    const targetLanguage = TingyiLang.translatorCode(state.settings.targetLang);
    if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) return null;
    const key = `${sourceLanguage}>${targetLanguage}`;
    if (!translators.has(key)) warmTranslator(sourceLang);
    const translator = await Promise.race([
      translators.get(key),
      wait(2500).then(() => null),
    ]);
    if (!translator) return null;
    try {
      return await translator.translate(text);
    } catch {
      return null;
    }
  }

  async function gtxTranslate(text, sourceLang) {
    const source = TingyiLang.gtxCode(sourceLang || "auto");
    const target = TingyiLang.gtxCode(state.settings.targetLang);
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx"
      + `&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("翻译失败");
    const payload = await response.json();
    return (payload[0] || []).map((part) => part[0]).join("") || text;
  }

  async function translateLine(text) {
    if (state.skipTranslation) return text;
    try {
      const local = await chromeTranslate(text, state.sourceLang);
      if (local) return local;
      return await gtxTranslate(text, state.sourceLang);
    } catch {
      return text;
    }
  }

  async function edgeSpeak(text) {
    let lastError = "语音失败";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await chrome.runtime.sendMessage({
          type: "tts",
          text,
          voice: state.settings.voice,
        });
        if (response?.ok && response.audio) return response.audio;
        lastError = response?.error || lastError;
      } catch (error) {
        lastError = error?.message || lastError;
      }
      await wait(250);
    }
    throw new Error(lastError);
  }

  function speakSystem(text, segment, video) {
    const slot = Math.max(0.35, segment.end - segment.start);
    const remaining = Math.max(0.3, segment.end - video.currentTime);
    const estimate = Math.max(0.4, text.length / 4.6);
    const rate = Math.min(1.6, Math.max(0.85, estimate / remaining));
    const lang = state.settings.targetLang === "zh" ? "zh-CN" : state.settings.targetLang;
    chrome.tts.stop();
    chrome.tts.speak(text, { lang, rate });
    state.systemSpeaking = true;
    state.playing = state.segments.indexOf(segment);
    state.playedRate = video.playbackRate || 1;
    state.finished = -1;
    setTimeout(() => {
      if (state.playing === state.segments.indexOf(segment)) state.finished = state.playing;
    }, remaining * 1000);
  }

  function playBuffer(buffer, segment, video) {
    const slot = Math.max(0.3, segment.end - segment.start);
    const offsetVideo = Math.max(0, video.currentTime - segment.start);
    const natural = buffer.duration / slot;
    const fit = natural < 0.92 ? 1 : Math.min(natural, 1.45);
    const audioOffset = offsetVideo * fit;
    if (audioOffset >= buffer.duration - 0.04) {
      state.finished = state.segments.indexOf(segment);
      return;
    }
    const source = state.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = fit * (video.playbackRate || 1);
    source.connect(state.gain);
    const index = state.segments.indexOf(segment);
    source.onended = () => {
      if (state.source !== source) return;
      state.source = null;
      state.finished = index;
    };
    source.start(state.ctx.currentTime + 0.02, audioOffset);
    state.source = source;
    state.playing = index;
    state.playedRate = video.playbackRate || 1;
    state.finished = -1;
  }

  async function prepare(index, gen) {
    const segment = state.segments[index];
    const translated = await translateLine(segment.text);
    if (gen !== state.gen) return null;
    segment.translated = translated;
    if (state.useSystemVoice) return { translated, system: true };
    try {
      ensureContext();
      const audio = await edgeSpeak(translated);
      if (gen !== state.gen) return null;
      const buffer = await decodeAudio(audio);
      return { translated, buffer };
    } catch {
      state.useSystemVoice = true;
      setStatus("在线语音不可用，改用系统语音");
      return { translated, system: true };
    }
  }

  function prefetch(index, gen) {
    if (index < 0 || index >= state.segments.length || state.cache.has(index)) return;
    state.cache.set(index, prepare(index, gen));
  }

  async function startSegment(index, video, gen) {
    state.starting = index;
    try {
      const prepared = await state.cache.get(index);
      if (!prepared || gen !== state.gen || video.paused || isAd(video)) return;
      if (TingyiSegment.indexAt(state.segments, video.currentTime) !== index) return;
      stopAudio();
      if (prepared.buffer) {
        ensureContext();
        if (state.ctx.state === "suspended") return;
        playBuffer(prepared.buffer, state.segments[index], video);
      } else {
        speakSystem(prepared.translated, state.segments[index], video);
      }
      showSub(state.segments[index]);
    } finally {
      if (state.starting === index) state.starting = -1;
    }
  }

  function tick() {
    const video = videoEl();
    if (!video || !state.settings) return;
    bind(video);
    if (!state.settings.enabled || video.paused || isAd(video) || !state.segments.length) {
      stopAudio();
      if (!state.settings.enabled || isAd(video) || video.paused) unduck();
      if (!state.settings.enabled || isAd(video)) hideSub();
      return;
    }
    beginDuck(video);
    const index = TingyiSegment.indexAt(state.segments, video.currentTime);
    if (index < 0) {
      stopAudio();
      hideSub();
      state.playing = -1;
      state.finished = -1;
      return;
    }
    showSub(state.segments[index]);
    const gen = state.gen;
    prefetch(index, gen);
    prefetch(index + 1, gen);
    prefetch(index + 2, gen);
    if (state.finished === index) return;
    if (state.playing === index && (state.source || state.systemSpeaking) && state.playedRate === (video.playbackRate || 1)) return;
    if (state.starting === index) return;
    startSegment(index, video, gen);
  }

  function requestTracks() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener("message", onMessage);
        resolve(null);
      }, 1200);
      function onMessage(event) {
        if (event.source !== window || event.data?.source !== "tingyi" || event.data.type !== "tracks") return;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(event.data);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ source: "tingyi-cs", type: "ping" }, "*");
    });
  }

  async function loadTracks(videoId) {
    try {
      const response = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          context: {
            client: {
              clientName: "ANDROID",
              clientVersion: "20.10.38",
              androidSdkVersion: 30,
              hl: "en",
            },
          },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      if (response.ok) {
        const player = await response.json();
        const tracks = TingyiCaptions.tracksFromPlayer(player);
        if (tracks.length) return tracks;
      }
    } catch {
      /* The web player URL is often empty. Fall through to the page. */
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const message = await requestTracks();
      if (message?.videoId === videoId && message.tracks?.length) return message.tracks;
      await wait(350);
    }
    const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&bpctr=9999999999&has_verified=1`, {
      credentials: "include",
    });
    const html = await response.text();
    const player = TingyiCaptions.extractAssigned(html, "ytInitialPlayerResponse");
    return TingyiCaptions.tracksFromPlayer(player);
  }

  async function loadVideo(videoId) {
    stopAudio();
    unduck();
    hideSub();
    state.segments = [];
    state.cache = new Map();
    state.playing = -1;
    state.finished = -1;
    state.starting = -1;
    state.gen += 1;
    const gen = state.gen;
    state.useSystemVoice = false;
    setStatus("正在读字幕…");
    try {
      const tracks = await loadTracks(videoId);
      if (gen !== state.gen) return;
      const track = TingyiCaptions.chooseTrack(tracks, state.settings.targetLang);
      if (!track) {
        setStatus("这个视频没有字幕");
        return;
      }
      const response = await fetch(TingyiCaptions.timedTextUrl(track.baseUrl), { credentials: "include" });
      let raw = await response.text();
      if (raw.startsWith(")]}'")) raw = raw.slice(raw.indexOf("\n") + 1);
      const payload = JSON.parse(raw);
      if (gen !== state.gen) return;
      const cues = TingyiCaptions.parseJson3(payload);
      state.segments = TingyiSegment.segmentCues(cues);
      state.sourceLang = track.languageCode;
      state.skipTranslation = track.skipTranslation;
      if (!state.segments.length) {
        setStatus("字幕是空的");
        return;
      }
      warmTranslator(track.languageCode);
      setStatus(track.skipTranslation ? "用视频自带的目标语言字幕" : "");
      tick();
    } catch (error) {
      if (gen === state.gen) setStatus(`字幕读取失败：${error.message || "未知错误"}`);
    }
  }

  async function boot() {
    if (booting) {
      bootAgain = true;
      return;
    }
    booting = true;
    try {
      do {
        bootAgain = false;
        ensureButton();
        const videoId = currentVideoId();
        if (!videoId || !state.settings?.enabled) {
          if (!videoId) {
            stopAudio();
            unduck();
            state.videoId = "";
            state.segments = [];
          }
          continue;
        }
        if (videoId === state.videoId && state.segments.length) continue;
        state.videoId = videoId;
        await loadVideo(videoId);
      } while (bootAgain);
    } finally {
      booting = false;
    }
  }

  function injectHook() {
    if (document.documentElement.dataset.tingyiHook) return;
    document.documentElement.dataset.tingyiHook = "1";
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page/hook.js");
    script.onload = () => script.remove();
    (document.head || document.documentElement).append(script);
  }

  button.addEventListener("mouseenter", openPanel);
  button.addEventListener("mouseleave", scheduleClose);
  panel.addEventListener("mouseenter", openPanel);
  panel.addEventListener("mouseleave", scheduleClose);
  panel.addEventListener("mousedown", (event) => event.stopPropagation());
  panel.addEventListener("click", (event) => event.stopPropagation());

  button.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    ensureContext();
    warmTranslator("en");
    const enabled = !state.settings.enabled;
    state.settings = await TingyiSettings.save({ enabled });
    reflectSettings();
    if (enabled) {
      openPanel();
      state.videoId = "";
      boot();
    } else {
      panel.hidden = true;
      stopAudio();
      unduck();
      hideSub();
    }
  });

  langSelect.addEventListener("change", async () => {
    const language = TingyiLang.byCode(langSelect.value);
    state.settings = await TingyiSettings.save({
      targetLang: language.code,
      voice: language.voices[0].id,
    });
    reflectSettings();
  });

  voiceSelect.addEventListener("change", async () => {
    state.settings = await TingyiSettings.save({ voice: voiceSelect.value });
  });

  duckInput.addEventListener("input", () => {
    duckLabel.textContent = `原声 ${duckInput.value}%`;
    if (state.settings) state.settings.duck = Number(duckInput.value);
    if (state.ducking && state.bound) {
      state.ignoreVolume = true;
      state.bound.volume = state.savedVolume * (Number(duckInput.value) / 100);
    }
  });
  duckInput.addEventListener("change", async () => {
    state.settings = await TingyiSettings.save({ duck: Number(duckInput.value) });
  });

  subsInput.addEventListener("change", async () => {
    state.settings = await TingyiSettings.save({ subtitles: subsInput.checked });
    if (!subsInput.checked) hideSub();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[TingyiSettings.KEY]) return;
    const previous = state.settings;
    state.settings = { ...TingyiLang.DEFAULTS, ...changes[TingyiSettings.KEY].newValue };
    state.settings.voice = TingyiLang.voiceFor(state.settings);
    reflectSettings();
    if (!state.settings.enabled) {
      stopAudio();
      unduck();
      hideSub();
      return;
    }
    const langChanged = previous?.targetLang !== state.settings.targetLang;
    const voiceChanged = previous?.voice !== state.settings.voice;
    if (!langChanged && !voiceChanged) {
      if (previous?.enabled !== state.settings.enabled) boot();
      return;
    }
    state.cache = new Map();
    stopAudio();
    state.playing = -1;
    state.finished = -1;
    if (langChanged && state.videoId) loadVideo(state.videoId);
    else tick();
  });

  document.addEventListener("yt-navigate-finish", () => {
    state.videoId = "";
    setTimeout(boot, 400);
  });

  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      ensureButton();
    }, 250);
  });

  fillLanguages();
  injectHook();
  setInterval(tick, 80);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  TingyiSettings.load().then((settings) => {
    state.settings = settings;
    reflectSettings();
    ensureButton();
    if (settings.enabled) boot();
  });
})();
