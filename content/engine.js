(function (root) {
  const WAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 10v4"/><path d="M8 7v10"/><path d="M12 4v16"/><path d="M16 8c1.4 1.2 2 2.5 2 4s-.6 2.8-2 4"/><path d="M19 5.5c2.2 2 3.2 4 3.2 6.5s-1 4.5-3.2 6.5"/></svg>';

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.left = "-999px";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    }
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function start(adapter) {
    if (root.__tingyiEngine) return root.__tingyiEngine;
    const translators = new Map();
    const state = {
      settings: null,
      videoKey: "",
      gen: 0,
      segments: [],
      cache: new Map(),
      memory: new Map(),
      sentContext: new Set(),
      contextLog: [],
      sourceLang: "",
      skipTranslation: false,
      mode: "idle",
      claimedTop: false,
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
      asr: null,
      followQueue: [],
      followBusy: false,
      partial: "",
    };

    const button = document.createElement("button");
    button.type = "button";
    button.className = "ty-btn";
    button.title = "听译 (Shift+D)";
    button.setAttribute("aria-label", "听译");
    button.innerHTML = WAVE;

    const toolsButton = document.createElement("button");
    toolsButton.type = "button";
    toolsButton.className = "ty-btn ty-tools-btn";
    toolsButton.title = "章节、笔记、术语";
    toolsButton.setAttribute("aria-label", "章节、笔记、术语");
    toolsButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 7h11M8 12h11M8 17h11"/><path d="M4 7h.01M4 12h.01M4 17h.01"/></svg>';

    const panel = document.createElement("div");
    panel.className = "ty-panel";
    panel.hidden = true;

    const sub = document.createElement("div");
    sub.className = "ty-sub";
    sub.hidden = true;
    sub.innerHTML = '<div class="ty-sub-main"></div><div class="ty-sub-source"></div>';
    const subMain = sub.querySelector(".ty-sub-main");
    const subSource = sub.querySelector(".ty-sub-source");

    const badge = document.createElement("div");
    badge.className = "ty-badge";
    badge.hidden = true;

    let closeTimer = 0;
    let booting = false;
    let bootAgain = false;
    let writes = 0;
    const ui = root.TingyiControls.mount(panel, {
      variant: "panel",
      onChange: (patch) => apply(patch),
      onPreview: (patch) => preview(patch),
      loadStudy: () => currentStudy(),
      prepareSummary,
      onPlace: () => placeOverlays(),
      onSeek: (time) => seekTo(time),
      copyText: async (text) => {
        downloadBlob("tingyi-notes.md", new Blob([text], { type: "text/markdown;charset=utf-8" }));
        const ok = await copyText(text);
        ui.setStatus(ok ? "已下载 Markdown" : "已下载 Markdown，复制失败", ok ? "info" : "error");
      },
      downloadWord: (study) => {
        const bytes = root.TingyiNotes.toDocx(study.markdown, "听译笔记");
        downloadBlob("tingyi-notes.docx", new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }));
        ui.setStatus("已下载 Word", "info");
      },
      openPdf: async (study) => {
        try {
          const bytes = await root.TingyiNotes.renderNotesPdf(study.markdown, "听译笔记");
          downloadBlob("tingyi-notes.pdf", new Blob([bytes], { type: "application/pdf" }));
          ui.setStatus("已下载 PDF", "info");
        } catch (error) {
          ui.setStatus(error?.message || "PDF 导出失败", "error");
        }
      },
    });

    function setStatus(text, kind) {
      ui.setStatus(text, kind);
    }

    function mountEl() {
      const video = adapter.video?.();
      const mounted = adapter.mount?.(video) || video?.parentElement || document.body;
      if (mounted && mounted !== document.body && mounted !== document.documentElement) {
        const position = getComputedStyle(mounted).position;
        if (position === "static") mounted.style.position = "relative";
      }
      return mounted || document.body;
    }

    function placeOverlays() {
      const rootEl = mountEl();
      if (panel.parentElement !== rootEl) rootEl.append(panel);
      if (sub.parentElement !== rootEl) rootEl.append(sub);
      if (badge.parentElement !== rootEl) rootEl.append(badge);
      const host = adapter.controls?.();
      if (host) {
        button.classList.remove("ty-btn-float");
        toolsButton.classList.remove("ty-btn-float");
        button.style.left = "";
        button.style.top = "";
        toolsButton.style.left = "";
        toolsButton.style.top = "";
        if (adapter.placeButton) adapter.placeButton(host, button);
        else if (!host.contains(button)) {
          if (adapter.buttonPlacement === "prepend") host.prepend(button);
          else host.append(button);
        }
        const anchor = button.parentElement;
        if (anchor && button.isConnected && toolsButton.nextElementSibling !== button) {
          try { anchor.insertBefore(toolsButton, button); } catch { anchor.append(toolsButton); }
        }
      } else if (adapter.video?.()) {
        button.classList.add("ty-btn-float");
        toolsButton.classList.add("ty-btn-float");
        if (button.parentElement !== rootEl) rootEl.append(button);
        if (toolsButton.parentElement !== rootEl) rootEl.append(toolsButton);
        const video = adapter.video();
        const videoBox = video.getBoundingClientRect();
        const rootBox = rootEl.getBoundingClientRect();
        button.style.left = `${videoBox.right - rootBox.left - 44}px`;
        button.style.top = `${videoBox.bottom - rootBox.top - 44}px`;
        toolsButton.style.left = `${videoBox.right - rootBox.left - 86}px`;
        toolsButton.style.top = `${videoBox.bottom - rootBox.top - 44}px`;
      }
      const floating = rootEl.querySelector(":scope > .ty-sheet-float");
      if (floating && !floating.hidden && !floating.classList.contains("ty-sheet-expand")) {
        floating.style.right = panel.style.right || "12px";
        floating.style.bottom = panel.style.bottom && panel.style.bottom !== "auto" ? panel.style.bottom : "64px";
        floating.style.top = "auto";
        floating.style.left = "auto";
      }
      const video = adapter.video?.();
      if (!video) return;
      const videoBox = video.getBoundingClientRect();
      const rootBox = rootEl.getBoundingClientRect();
      const size = state.settings?.subtitleSize ?? 18;
      const pos = state.settings?.subtitlePosition ?? 12;
      sub.style.left = `${videoBox.left - rootBox.left + (videoBox.width / 2)}px`;
      sub.style.bottom = `${rootBox.bottom - videoBox.bottom + (videoBox.height * pos / 100)}px`;
      sub.style.width = `${Math.max(120, Math.min(videoBox.width * 0.9, 760))}px`;
      sub.style.fontSize = `${size}px`;
      sub.style.transform = "translateX(-50%)";
      badge.style.left = `${videoBox.left - rootBox.left + 12}px`;
      badge.style.top = `${videoBox.top - rootBox.top + 12}px`;
      const rect = button.getBoundingClientRect();
      const panelHeight = panel.offsetHeight || 520;
      const above = rect.top - rootBox.top;
      panel.style.right = `${Math.max(8, rootBox.right - rect.right)}px`;
      panel.style.left = "auto";
      const placed = panel.getBoundingClientRect();
      if (placed.left < 8) {
        const shift = 8 - placed.left;
        const right = Number.parseFloat(panel.style.right) || 8;
        panel.style.right = `${Math.max(8, right - shift)}px`;
      }
      if (above < panelHeight + 12) {
        panel.style.top = "8px";
        panel.style.bottom = "auto";
      } else {
        panel.style.top = "auto";
        panel.style.bottom = `${Math.max(8, rootBox.bottom - rect.top + 8)}px`;
      }
      keepSubtitleClear(sub, panel, videoBox, rootBox);
      if (floating) keepSubtitleClear(sub, floating, videoBox, rootBox);
    }

    function keepSubtitleClear(subtitle, card, videoBox, rootBox) {
      if (card.hidden) return;
      const cardBox = card.getBoundingClientRect();
      const subBox = subtitle.getBoundingClientRect();
      const overlaps = cardBox.left < subBox.right - 4 && cardBox.right > subBox.left + 4
        && cardBox.top < subBox.bottom && cardBox.bottom > subBox.top;
      if (!overlaps) return;
      const pad = 16;
      const leftSpace = cardBox.left - videoBox.left;
      const rightSpace = videoBox.right - cardBox.right;
      const useRight = rightSpace >= leftSpace;
      const space = Math.max(80, (useRight ? rightSpace : leftSpace) - pad * 2);
      const center = useRight
        ? cardBox.right + pad + space / 2
        : videoBox.left + pad + space / 2;
      subtitle.style.left = `${center - rootBox.left}px`;
      subtitle.style.width = `${Math.min(space, 760)}px`;
    }

    function openPanel() {
      clearTimeout(closeTimer);
      placeOverlays();
      panel.hidden = false;
    }

    function scheduleClose() {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (!panel.matches(":hover") && !button.matches(":hover")) panel.hidden = true;
      }, 320);
    }

    function reflect() {
      if (!state.settings) return;
      const dubbing = Boolean(state.settings.enabled);
      button.dataset.on = String(dubbing);
      button.title = dubbing ? "听译 配音开 (Shift+D)" : "听译 配音关 (Shift+D)";
      button.setAttribute("aria-pressed", String(dubbing));
      ui.update(state.settings);
      placeOverlays();
      paintBadge();
    }

    function paintBadge() {
      if (!state.settings?.enabled || state.mode === "idle") {
        badge.hidden = true;
        return;
      }
      const target = root.TingyiLang.labelOf(state.settings.targetLang);
      if (state.skipTranslation) badge.textContent = target;
      else {
        const source = state.sourceLang
          ? root.TingyiLang.englishName(state.sourceLang)
          : "Auto-detect";
        badge.textContent = `${source} to ${target}`;
      }
      badge.hidden = false;
    }

    function hideSub() {
      sub.hidden = true;
    }

    function hideNativeCaptions(video) {
      const mode = state.settings?.subtitleMode || "bilingual";
      const node = video || state.bound || adapter.video?.();
      if (!node) return;
      node.classList.toggle("ty-hide-cues", mode !== "off");
      const list = node.textTracks;
      if (!list || mode === "off") return;
      for (let index = 0; index < list.length; index += 1) {
        if (list[index].mode === "showing") list[index].mode = "hidden";
      }
    }

    function fillSource(node, segment, fallback) {
      const active = root.TingyiSegment.wordAt(segment, state.bound?.currentTime);
      const words = segment?.words;
      const covered = words?.length
        && words.map((word) => word.text).join("").replace(/\s+/g, "") === String(segment.text || fallback || "").replace(/\s+/g, "");
      if (!covered) {
        node.textContent = segment?.text || fallback || "…";
        delete sub.dataset.wordStart;
        delete sub.dataset.wordEnd;
        return;
      }
      if (active) {
        sub.dataset.wordStart = String(active.start);
        sub.dataset.wordEnd = String(active.end);
      } else {
        delete sub.dataset.wordStart;
        delete sub.dataset.wordEnd;
      }
      node.replaceChildren();
      words.forEach((word, index) => {
        if (index) node.append(" ");
        const current = active && word.start === active.start && word.end === active.end && word.text === active.text;
        if (!current) {
          node.append(word.text);
          return;
        }
        const mark = document.createElement("span");
        mark.className = "ty-word-now";
        mark.textContent = word.text;
        node.append(mark);
      });
    }

    function showSub(segment, partial) {
      const mode = state.settings?.subtitleMode || "bilingual";
      if (mode === "off") {
        hideSub();
        return;
      }
      hideNativeCaptions();
      const translated = segment?.translated || partial || "";
      const source = segment?.text || partial || "";
      if (mode === "original") {
        fillSource(subMain, segment, source);
        subSource.hidden = true;
      } else if (mode === "translation") {
        subMain.textContent = translated || "…";
        subSource.hidden = true;
      } else {
        subMain.textContent = translated || "…";
        subSource.hidden = state.skipTranslation || !source;
        if (state.skipTranslation || !source) subSource.textContent = "";
        else fillSource(subSource, segment, source);
      }
      placeOverlays();
      sub.hidden = false;
    }

    function ensureContext() {
      if (!state.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        state.ctx = new Ctx();
        state.gain = state.ctx.createGain();
        state.gain.connect(state.ctx.destination);
      }
      state.gain.gain.value = Math.min(1, Math.max(0, Number(state.settings?.dubbed ?? 100) / 100));
      if (state.ctx.state === "suspended") state.ctx.resume();
    }

    function stopSystemVoice() {
      state.systemSpeaking = false;
      try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
      try {
        chrome.runtime.sendMessage({ type: "system-tts-stop" }, () => {
          void chrome.runtime.lastError;
        });
      } catch { /* ignore */ }
    }

    function stopAudio() {
      if (state.source) {
        try { state.source.stop(); } catch { /* already ended */ }
        state.source = null;
      }
      if (state.systemSpeaking) stopSystemVoice();
    }

    function originalRatio() {
      return Math.min(1, Math.max(0, Number(state.settings?.original ?? 20) / 100));
    }

    function beginDuck(video) {
      if (!video || video.muted) return;
      const ratio = originalRatio();
      if (!state.ducking) {
        state.savedVolume = video.__tingyiTap ? 1 : video.volume;
        state.ducking = true;
      }
      const target = state.savedVolume * ratio;
      if (root.TingyiASR.setDuck(video, target)) return;
      if (Math.abs(video.volume - target) > 0.03) {
        state.ignoreVolume = true;
        video.volume = target;
      }
    }

    function unduck() {
      const video = state.bound;
      state.ducking = false;
      if (!video) return;
      if (root.TingyiASR.setDuck(video, state.savedVolume)) return;
      const expected = state.savedVolume * originalRatio();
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
      const ratio = Math.max(0.01, originalRatio());
      state.savedVolume = Math.min(1, state.bound.volume / ratio);
    }

    function bind(video) {
      if (state.bound === video) return;
      state.bound = video;
      video.addEventListener("play", tick);
      video.addEventListener("pause", () => {
        stopAudio();
        pauseAsr();
        unduck();
      });
      video.addEventListener("seeking", () => {
        stopAudio();
        state.playing = -1;
        state.finished = -1;
        state.followQueue = [];
        if (state.mode === "asr") restartAsr();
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
      video.addEventListener("ended", () => {
        if (state.settings?.enabled) adapter.onEnded?.(video);
      });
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
      const sourceLanguage = root.TingyiLang.translatorCode(sourceLang || "en");
      const targetLanguage = root.TingyiLang.translatorCode(state.settings.targetLang);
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
      const sourceLanguage = root.TingyiLang.translatorCode(sourceLang);
      const targetLanguage = root.TingyiLang.translatorCode(state.settings.targetLang);
      if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) return null;
      const key = `${sourceLanguage}>${targetLanguage}`;
      if (!translators.has(key)) warmTranslator(sourceLang);
      const translator = await Promise.race([
        translators.get(key),
        wait(2500).then(() => null),
      ]);
      if (!translator) return null;
      // A long context request on the on-device model can sit forever, and the
      // subtitle stays on "…" until it returns. Long text goes to the public endpoint.
      if (String(text || "").length > 700) return null;
      try {
        return await Promise.race([
          translator.translate(text),
          wait(4000).then(() => null),
        ]);
      } catch {
        return null;
      }
    }

    let lastTranslateStatus = 0;

    async function summarizeOmittedText(text) {
      const Summarizer = globalThis.Summarizer;
      if (!Summarizer || typeof Summarizer.availability !== "function") return "";
      const options = {
        type: "key-points",
        format: "plain-text",
        length: "short",
        expectedInputLanguages: ["en"],
        outputLanguage: "en",
      };
      const availability = await Summarizer.availability(options);
      if (availability !== "available") return "";
      const model = await Summarizer.create(options);
      try {
        const summary = await model.summarize(String(text || "").slice(0, 6000));
        return String(summary || "").trim();
      } finally {
        model.destroy?.();
      }
    }

    async function gtxTranslate(text, sourceLang) {
      const source = root.TingyiLang.gtxCode(sourceLang || "auto");
      const target = root.TingyiLang.gtxCode(state.settings.targetLang);
      const query = `client=gtx&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}&dt=t`;
      const endpoint = `https://translate.googleapis.com/translate_a/single?${query}`;
      // A long sentence list makes the GET URL exceed what the public endpoint accepts.
      // The same text in a form body is still the free endpoint.
      const attempt = () => fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `q=${encodeURIComponent(text)}`,
        signal: AbortSignal.timeout(8000),
      });
      let response = await attempt();
      if (response.status === 429) {
        await wait(1500);
        response = await attempt();
      }
      lastTranslateStatus = response.status;
      if (!response.ok) throw new Error("翻译失败");
      const payload = await response.json();
      const value = (payload[0] || []).map((part) => part[0]).join("");
      if (!value) throw new Error("翻译是空的");
      return value;
    }

    function lineCount(text) {
      return String(text || "").split("\n").length;
    }

    async function translateText(text, sourceLang) {
      const local = await chromeTranslate(text, sourceLang);
      const collapsed = lineCount(text) > 1 && lineCount(local) !== lineCount(text);
      const recheck = local && root.TingyiTranslate.needsPublicPlayerSense(text, local);
      if (local && !collapsed && !recheck) return local;
      try {
        return await gtxTranslate(text, sourceLang);
      } catch (error) {
        if (local && !collapsed) return local;
        throw error;
      }
    }

    function mergedGlossary() {
      return root.TingyiTranslate.mergeGlossary(state.settings?.glossary, state.autoGlossary);
    }

    async function ensureAutoGlossary() {
      const lines = (state.segments || []).map((segment) => segment.text);
      const signature = lines.join("\n");
      if (state.autoGlossarySignature === signature) return mergedGlossary();
      const have = new Set((state.settings?.glossary || []).map((row) => String(row?.source || "").toLowerCase()));
      const found = root.TingyiTranslate.recurringTerms(lines).filter((source) => !have.has(source.toLowerCase()));
      const auto = [];
      for (const source of found) {
        try {
          const target = String(await gtxTranslate(source, state.sourceLang || "en") || "").trim();
          if (target) auto.push({ source, target, auto: true });
        } catch {
          /* one term can fail without dropping the rest */
        }
      }
      state.autoGlossary = auto;
      state.autoGlossarySignature = signature;
      return mergedGlossary();
    }

    function activeGlossary() {
      return mergedGlossary();
    }

    function memKey(text) {
      const glossary = mergedGlossary().map((row) => `${row.source}=${row.target}`).join("|");
      return `${state.sourceLang}>${state.settings.targetLang}|${glossary}|${text}`;
    }

    async function translateWindow(index) {
      const segment = state.segments[index];
      if (!segment) return "";
      if (state.skipTranslation || root.TingyiLang.sameLanguage(state.sourceLang, state.settings.targetLang)) {
        return segment.text;
      }
      await ensureAutoGlossary();
      const key = memKey(segment.text);
      if (state.memory.has(key)) return state.memory.get(key);
      const indexes = [];
      for (let cursor = Math.max(0, index - 2); cursor < Math.min(state.segments.length, index + 3); cursor += 1) {
        if (!state.memory.has(memKey(state.segments[cursor].text))) indexes.push(cursor);
      }
      const contextEntries = [];
      if (indexes.length) {
        for (let cursor = 0; cursor < indexes[0]; cursor += 1) {
          const text = String(state.segments[cursor]?.text || "").trim();
          if (text) contextEntries.push({ index: cursor, text });
        }
      }
      let failed = false;
      const translated = await root.TingyiTranslate.translateLines(indexes.map((cursor) => state.segments[cursor].text), {
        source: state.sourceLang || "auto",
        target: state.settings.targetLang,
        glossary: activeGlossary(),
        cache: state.memory,
        batchSize: 5,
        contextEntries,
        lineIndexes: indexes,
        sentContext: state.sentContext,
        translateText: (text) => translateText(text, state.sourceLang),
        summarizeText: (text) => summarizeOmittedText(text),
        onError: () => { failed = true; },
        onContext: (info) => {
          noteContext(info);
          if (info.usedForCurrent) {
            document.documentElement.dataset.tingyiContext = JSON.stringify({
        summary: info.omittedSummary || "",
        sentCurrent: info.boundCurrent || "",
        chars: info.chars,
        httpStatus: lastTranslateStatus,
        name: info.name || "",
        nameSource: info.nameSource || "",
        summaryInRequest: Boolean(info.summaryInRequest),
        summaryError: info.summaryError || "",
            });
          }
        },
      });
      indexes.forEach((cursor, offset) => {
        state.memory.set(memKey(state.segments[cursor].text), translated[offset] || state.segments[cursor].text);
      });
      if (failed) setStatus("翻译失败，先按原文读", "error");
      try {
        const row = JSON.parse(document.documentElement.dataset.tingyiContext || "{}");
        if (row && row.chars) {
          row.translation = translated[indexes.indexOf(index)] || "";
          document.documentElement.dataset.tingyiContext = JSON.stringify(row);
        }
      } catch { /* the log is optional */ }
      return state.memory.get(key) || segment.text;
    }

    globalThis.tingyiProbeContext = async (previous, current) => {
      const log = [];
      const result = await root.TingyiTranslate.translateLines([current], {
        source: "en",
        target: state.settings?.targetLang || "zh-CN",
        contextBefore: (previous || []).join("\n"),
        summarizeText: (text) => summarizeOmittedText(text),
        translateText: (text) => gtxTranslate(text, "en"),
        readStatus: () => lastTranslateStatus,
        onContext: (info) => log.push({
          summary: info.omittedSummary || "",
          sentCurrent: info.boundCurrent || "",
          chars: info.chars,
          httpStatus: info.httpStatus || lastTranslateStatus,
          name: info.name || "",
          nameSource: info.nameSource || "",
          summaryInRequest: Boolean(info.summaryInRequest),
          summaryError: info.summaryError || "",
          omittedIndexes: info.omittedIndexes || [],
          packedIndexes: info.originalIndexes || [],
          omittedSlice: Boolean(info.omittedSlice),
          omittedProse: Boolean(info.omittedProse),
          omittedProseBase: Boolean(info.omittedProseBase),
          control: Boolean(info.control),
          usedForCurrent: Boolean(info.usedForCurrent),
          currentLineTranslation: info.currentLineTranslation || "",
          responseTail: info.responseTail || "",
          sentTail: info.sentTail || "",
          omittedResolve: Boolean(info.omittedResolve),
          omittedAttach: Boolean(info.omittedAttach),
          englishRewritten: Boolean(info.englishRewritten),
          resolveIndex: info.resolveIndex ?? null,
          resolveSource: info.resolveSource || "",
          resolveBefore: info.resolveBefore || "",
          reason: info.reason || "",
        }),
      });
      const packed = log.find((row) => !row.omittedSlice && !row.omittedProse && !row.omittedProseBase && !row.control && !row.omittedResolve && !row.omittedAttach && row.packedIndexes?.length) || {};
      const omittedRequest = log.find((row) => row.omittedSlice) || {};
      const proseRequest = log.find((row) => row.omittedProse) || {};
      const control = log.find((row) => row.control) || {};
      const resolveRequest = log.find((row) => row.omittedResolve) || {};
      const attachRequest = log.find((row) => row.omittedAttach) || {};
      const omittedIndexes = packed.omittedIndexes || [];
      const packedIndexes = packed.packedIndexes || [];
      const omittedText = omittedIndexes.map((index) => previous[index] || "").join("\n");
      const packedText = packedIndexes.map((index) => previous[index] || "").join("\n");
      const summary = packed.summary || "";
      const named = (text) => {
        const match = String(text || "").match(/\b(?:called|named|names)\s+(?:the\s+\w+\s+)?([A-Z][a-z]{2,})\b/);
        return match && !/^(This|That|The)$/.test(match[1]) ? match[1] : "";
      };
      const name = resolveRequest.name || named(omittedText) || "";
      const hasName = (text) => Boolean(name) && new RegExp(`\\b${name}\\b`).test(String(text || ""));
      const sentCurrent = resolveRequest.sentCurrent || current;
      let chromeTranslator = { availability: "missing", used: false, downloaded: false, alone: "", together: "" };
      if (typeof Translator !== "undefined" && Translator.availability) {
        try {
          const availability = await Promise.race([
            Translator.availability({ sourceLanguage: "en", targetLanguage: "zh" }),
            wait(8000).then(() => "timeout"),
          ]);
          chromeTranslator.availability = String(availability);
          if (availability === "available" || availability === "downloadable") {
            const translator = await Promise.race([
              Translator.create({
                sourceLanguage: "en",
                targetLanguage: "zh",
                monitor(download) {
                  download.addEventListener("downloadprogress", (event) => {
                    chromeTranslator.progress = event.loaded;
                  });
                },
              }),
              wait(120000).then(() => null),
            ]);
            if (!translator) {
              chromeTranslator.error = "下载或创建超过 120 秒没有完成";
            } else {
              chromeTranslator.downloaded = true;
              chromeTranslator.availabilityAfter = String(await Translator.availability({ sourceLanguage: "en", targetLanguage: "zh" }));
              const alone = String(current || "");
              const definingLine = omittedText.split("\n").find((line) => /\b(?:called|named|names)\s+/i.test(line)) || "";
              const together = `${definingLine.replace(/[.。]\s*$/, "")} ${alone}`.trim();
              chromeTranslator.alone = String(await translator.translate(alone) || "");
              chromeTranslator.together = String(await translator.translate(together) || "");
              chromeTranslator.used = true;
              translator.destroy?.();
            }
          }
        } catch (error) {
          chromeTranslator.error = String(error);
        }
      }
      const withoutOmitted = control.currentLineTranslation || "";
      const withOmitted = omittedRequest.currentLineTranslation || "";
      const omittedChangedTranslation = Boolean(withOmitted) && withOmitted !== withoutOmitted;
      const finalTranslation = result[0] || "";
      const report = {
        summary,
        sentCurrent,
        chars: packed.chars || 0,
        httpStatus: packed.httpStatus || lastTranslateStatus,
        translation: finalTranslation,
        name,
        nameSource: resolveRequest.nameSource || "",
        nameApplied: Boolean(name) && new RegExp(`\\b${name}\\b`).test(sentCurrent),
        summaryInRequest: Boolean(packed.summaryInRequest),
        summaryError: packed.summaryError || "",
        omittedIndexes,
        packedIndexes,
        nameInOmitted: hasName(omittedText),
        nameInSummary: hasName(summary),
        nameInPacked: hasName(packedText),
        nameFromIndex: resolveRequest.resolveIndex,
        nameFromText: resolveRequest.resolveSource || "",
        currentBefore: resolveRequest.resolveBefore || current,
        currentAfter: resolveRequest.sentCurrent || "",
        definingIndex: omittedIndexes.includes(40) ? 40 : null,
        definingInPackedRequest: packedIndexes.includes(40),
        definingInOmittedRequest: (omittedRequest.packedIndexes || []).includes(40),
        requests: log.map((row) => ({
          role: row.omittedAttach ? "omitted-attach" : row.omittedResolve ? "omitted-resolve" : row.omittedProse ? "omitted-prose" : row.omittedProseBase ? "omitted-prose-base" : row.omittedSlice ? "omitted-original" : row.control ? "without-omitted" : "packed-current",
          indexes: row.packedIndexes,
          omittedIndexes: row.omittedIndexes,
          chars: row.chars,
          httpStatus: row.httpStatus,
          usedForCurrent: row.usedForCurrent,
          currentLineTranslation: row.currentLineTranslation,
          sentTail: row.sentTail,
          responseTail: row.responseTail,
          reason: row.reason,
        })),
        withoutOmittedTranslation: withoutOmitted,
        withOmittedTranslation: withOmitted,
        omittedChangedTranslation,
        continuous: {
          form: proseRequest.reason || "",
          chars: proseRequest.chars || 0,
          httpStatus: proseRequest.httpStatus || 0,
          indexes: proseRequest.packedIndexes || [],
          fullTranslation: proseRequest.responseTail || "",
          currentSentenceTranslation: proseRequest.currentLineTranslation || "",
        },
        chromeTranslator,
        rewrittenEnglish: Boolean(attachRequest.englishRewritten),
        rewrittenText: attachRequest.sentCurrent || "",
        finalFrom: attachRequest.usedForCurrent && finalTranslation === attachRequest.currentLineTranslation
          ? "omitted-attach-request"
          : resolveRequest.usedForCurrent && finalTranslation === resolveRequest.currentLineTranslation
            ? "omitted-resolve-request"
            : "packed-current-request",
        omittedOriginalParticipated: false,
        reason: "",
      };
      const attachedChinese = attachRequest.currentLineTranslation || "";
      const nameOnlyChinese = resolveRequest.currentLineTranslation || "";
      const keepsPoint = /要点|重点/.test(finalTranslation);
      const moreThanName = Boolean(attachedChinese) && attachedChinese !== nameOnlyChinese && finalTranslation === attachedChinese;
      report.omittedOriginalParticipated = Boolean(
        report.finalFrom === "omitted-attach-request"
        && keepsPoint
        && moreThanName
      );
      report.reason = report.omittedOriginalParticipated
        ? `先把省略原文序号 ${attachRequest.resolveIndex} 的那句话接到当前句，英文改写成「${attachRequest.sentCurrent}」，再免费翻译。最终中文是「${finalTranslation}」。不是只把开头换成名字。`
        : "最终译文没有同时保留当前句的意思并带上省略原文那句话的内容，不能标成省略原文已经参与。同一行、连续文本或换行拼接即使让译文和单独发送不一样，也不算参与。";
      document.documentElement.dataset.tingyiContext = JSON.stringify(report);
      return report;
    };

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

    function speakPageSynthesis(text, rate, volume, lang) {
      const synth = window.speechSynthesis;
      if (!synth?.speak) return false;
      try { synth.cancel(); } catch { /* ignore */ }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang || "zh-CN";
      utter.rate = rate;
      utter.volume = volume;
      state.systemSpeaking = true;
      utter.onend = () => { if (state.systemSpeaking) state.systemSpeaking = false; };
      utter.onerror = () => { state.systemSpeaking = false; };
      synth.speak(utter);
      document.documentElement.dataset.tingyiSystemVoice = JSON.stringify({
        via: "speechSynthesis",
        speaking: Boolean(synth.speaking || synth.pending),
        text: String(text || "").slice(0, 80),
      });
      return true;
    }

    function speakSystem(text, segment, video) {
      const spoken = String(text || "").trim();
      if (!spoken) return;
      const remaining = segment?.words?.length
        ? Math.max(0.3, root.TingyiSegment.speechSpan(segment.words) - root.TingyiSegment.speechElapsed(segment.words, video.currentTime))
        : Math.max(0.3, segment ? segment.end - video.currentTime : spoken.length / 8);
      const estimate = Math.max(0.4, spoken.length / 4.6);
      const rate = Math.min(1.6, Math.max(0.85, estimate / remaining));
      const lang = root.TingyiLang.asrCode(state.settings.targetLang) || state.settings.targetLang;
      const volume = Math.min(1, Math.max(0, Number(state.settings.dubbed) / 100));
      const chosen = String(state.settings?.voice || "");
      const voiceName = chosen.startsWith("system:") ? chosen.slice("system:".length) : "";
      stopSystemVoice();
      state.systemSpeaking = true;
      if (segment) {
        const index = state.segments.indexOf(segment);
        state.playing = index;
        state.playedRate = video.playbackRate || 1;
        state.finished = -1;
        setTimeout(() => {
          if (state.playing === index) state.finished = index;
        }, remaining * 1000);
      }
      // Never touch chrome.tts from a content script. Ask the service worker,
      // then fall back to the page speechSynthesis when chrome.tts is missing.
      chrome.runtime.sendMessage({
        type: "system-tts-speak",
        text: spoken,
        lang,
        rate,
        volume,
        voiceName,
      }, (response) => {
        const err = chrome.runtime.lastError;
        if (err || !response?.ok) {
          const ok = speakPageSynthesis(spoken, rate, volume, lang);
          if (!ok) {
            state.systemSpeaking = false;
            setStatus("系统语音也不可用", "error");
          } else {
            setStatus("在线语音不可用，改用系统语音", "error");
          }
          document.documentElement.dataset.tingyiSystemVoice = JSON.stringify({
            via: ok ? "speechSynthesis" : "none",
            error: err?.message || response?.error || "",
            text: spoken.slice(0, 80),
          });
          return;
        }
        document.documentElement.dataset.tingyiSystemVoice = JSON.stringify({
          via: response.via || "chrome.tts",
          started: Boolean(response.started || response.ok),
          text: spoken.slice(0, 80),
        });
        setStatus("在线语音不可用，改用系统语音", "error");
      });
    }

    function playBuffer(buffer, segment, video) {
      const clock = root.TingyiSegment.playbackClock(segment, video.currentTime, buffer.duration);
      const fit = clock.fit;
      const audioOffset = clock.offset;
      segment.playback = { source: clock.source, fit, offset: audioOffset, at: video.currentTime };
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
      tracePlayback(source, buffer, segment.translated || segment.text, segment.text, segment.raw || segment.text);
      source.start(state.ctx.currentTime + 0.02, audioOffset);
      state.source = source;
      state.playing = index;
      state.playedRate = video.playbackRate || 1;
      state.finished = -1;
      notePlaying(buffer);
    }

    function notePlaying(buffer) {
      let peak = 0;
      const data = buffer?.getChannelData?.(0);
      if (data?.length) {
        const step = Math.max(1, Math.floor(data.length / 3000));
        for (let index = 0; index < data.length; index += step) peak = Math.max(peak, Math.abs(data[index]));
      }
      const dur = Number(buffer?.duration) || 0;
      const running = state.ctx?.state || "";
      setStatus(`Dubbing in sync · ${dur.toFixed(2)}s · peak ${peak.toFixed(2)} · ${running}`, "sync");
    }

    function noteContext(info) {
      const row = {
        chars: Number(info?.chars) || String(info?.sent || "").length,
        verbatim: Boolean(info?.verbatim),
        earliestIndex: Number.isInteger(info?.earliestIndex) ? info.earliestIndex : null,
        originalIndexes: Array.isArray(info?.originalIndexes) ? info.originalIndexes : [],
        omittedIndexes: Array.isArray(info?.omittedIndexes) ? info.omittedIndexes : [],
        carriesCurrent: Boolean(info?.carriesCurrent),
        usedForCurrent: Boolean(info?.usedForCurrent),
        ok: Boolean(info?.ok),
        returned: Boolean(info?.returned),
        error: String(info?.error || ""),
        reason: String(info?.reason || ""),
        preview: String(info?.preview || "").slice(0, 180),
      };
      state.contextLog.push(row);
      if (state.contextLog.length > 80) state.contextLog.splice(0, state.contextLog.length - 80);
      state.lastContext = row;
      let node = document.querySelector(".ty-context-trace");
      if (!node) {
        node = document.createElement("pre");
        node.className = "ty-context-trace";
        document.body.append(node);
      }
      node.textContent = JSON.stringify(state.contextLog);
    }

    function publishDub(trace) {
      state.lastDub = trace;
      let node = document.querySelector(".ty-dub-trace");
      if (!node) {
        node = document.createElement("pre");
        node.className = "ty-dub-trace";
        document.body.append(node);
      }
      node.textContent = JSON.stringify(trace);
      setStatus(`Dubbing graph · ${trace.bufferDuration.toFixed(2)}s · buffer ${trace.bufferPeak.toFixed(2)} · graph ${trace.graphPeak.toFixed(2)} · ${trace.graphFrames} frames · ${trace.context}`, "sync");
    }

    function tracePlayback(source, buffer, dubbed, recognized, raw) {
      const analyser = state.ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const bins = new Float32Array(analyser.fftSize);
      const frames = [];
      let graphPeak = 0;
      let closed = false;
      const data = buffer?.getChannelData?.(0);
      let bufferPeak = 0;
      if (data?.length) {
        const step = Math.max(1, Math.floor(data.length / 4000));
        for (let index = 0; index < data.length; index += step) bufferPeak = Math.max(bufferPeak, Math.abs(data[index]));
      }
      const publish = () => publishDub({
        recognized: String(recognized || ""),
        raw: String(raw || recognized || ""),
        dubbed: String(dubbed || ""),
        bufferDuration: Number(buffer?.duration) || 0,
        bufferPeak: Number(bufferPeak.toFixed(4)),
        graphPeak: Number(graphPeak.toFixed(4)),
        graphFrames: frames.length,
        graphSamples: frames.slice(0, 24),
        context: state.ctx?.state || "",
      });
      const finish = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        try { source.disconnect(analyser); } catch { /* already stopped */ }
        publish();
      };
      publish();
      const timer = setInterval(() => {
        if (state.ctx?.state !== "running") return;
        analyser.getFloatTimeDomainData(bins);
        let peak = 0;
        for (let index = 0; index < bins.length; index += 8) peak = Math.max(peak, Math.abs(bins[index]));
        graphPeak = Math.max(graphPeak, peak);
        frames.push(Number(peak.toFixed(4)));
        if (frames.length === 4 || frames.length === 10 || frames.length >= 20) publish();
        if (frames.length >= 20) finish();
      }, 100);
      source.addEventListener("ended", finish);
    }

    async function prepare(index, gen) {
      const segment = state.segments[index];
      const translated = await translateWindow(index);
      if (gen !== state.gen) return null;
      segment.translated = translated;
      if (String(state.settings?.voice || "").startsWith("system:")) {
        state.useSystemVoice = true;
        return { translated, system: true };
      }
      try {
        ensureContext();
        const audio = await edgeSpeak(translated);
        if (gen !== state.gen) return null;
        state.useSystemVoice = false;
        const buffer = await decodeAudio(audio);
        return { translated, buffer };
      } catch {
        setStatus("在线语音不可用，改用系统语音", "error");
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
        if (!prepared || gen !== state.gen || video.paused || adapter.isAd?.(video)) return;
        if (root.TingyiSegment.indexAt(state.segments, video.currentTime) !== index) return;
        stopAudio();
        if (prepared.buffer) {
          ensureContext();
          if (state.ctx.state === "suspended") return;
          playBuffer(prepared.buffer, state.segments[index], video);
        } else {
          speakSystem(prepared.translated, state.segments[index], video);
          setStatus("在线语音不可用，改用系统语音", "error");
        }
        showSub(state.segments[index]);
      } finally {
        if (state.starting === index) state.starting = -1;
      }
    }

    function pauseAsr() {
      state.asr?.stop();
      state.asr = null;
    }

    function restartAsr() {
      pauseAsr();
      state.partial = "";
      state.followQueue = [];
    }

    function ensureAsr(video) {
      if (state.asr || state.mode !== "asr" || !state.settings?.enabled) return;
      const lang = state.settings.sourceLang === "auto"
        ? (navigator.language || "en-US")
        : root.TingyiLang.asrCode(state.settings.sourceLang);
      state.asr = root.TingyiASR.start({
        video,
        lang,
        onMode: () => {
          state.sourceLang = lang;
          setStatus("正在用本机 Whisper 听写。首次要下载模型，会比画面慢一些", "info");
        },
        onWaiting: (text) => setStatus(text, "info"),
        onPartial: (text) => {
          state.partial = text;
          showSub({ text, translated: "" }, text);
        },
        onFinal: (text, start, end, raw, words) => {
          const segment = { start, end: Math.max(end, start + 0.4), text, raw: raw || text };
          if (Array.isArray(words) && words.length) segment.words = words;
          state.segments.push(segment);
          state.followQueue.push(segment);
          drainFollow();
        },
        onSilence: (text) => setStatus(text, "error"),
        onError: (text) => setStatus(text, "error"),
      });
    }

    async function drainFollow() {
      if (state.followBusy) return;
      state.followBusy = true;
      try {
        while (state.followQueue.length && state.settings?.enabled && state.mode === "asr") {
          const segment = state.followQueue.shift();
          const translated = await translateWindow(state.segments.indexOf(segment));
          segment.translated = translated;
          showSub(segment);
          await speakFollow(translated, segment.text, segment.raw);
        }
      } finally {
        state.followBusy = false;
      }
    }

    function speakFollow(text, recognized, raw) {
      const video = adapter.video?.();
      return new Promise((resolve) => {
        const finish = () => resolve();
        const spoken = String(text || "").trim();
        if (!spoken) return finish();
        if (String(state.settings?.voice || "").startsWith("system:")) {
          if (video) speakSystem(spoken, null, video);
          setTimeout(finish, Math.min(8000, Math.max(600, spoken.length * 80)));
          return;
        }
        setStatus("正在合成配音…", "info");
        if (video) beginDuck(video);
        ensureContext();
        edgeSpeak(spoken).then(async (audio) => {
          const buffer = await decodeAudio(audio);
          if (!state.settings?.enabled) return finish();
          if (state.ctx.state === "suspended") {
            try { await state.ctx.resume(); } catch { /* gesture resumes it */ }
          }
          const backlog = state.followQueue.length > 0;
          const fit = backlog ? 1.45 : 1;
          const source = state.ctx.createBufferSource();
          source.buffer = buffer;
          source.playbackRate.value = fit * ((adapter.video?.()?.playbackRate) || 1);
          source.connect(state.gain);
          source.onended = () => {
            if (state.source === source) state.source = null;
            finish();
          };
          stopAudio();
          if (video) beginDuck(video);
          state.useSystemVoice = false;
          tracePlayback(source, buffer, spoken, recognized || spoken, raw || recognized || spoken);
          source.start();
          state.source = source;
          notePlaying(buffer);
        }).catch(() => {
          setStatus("在线语音不可用，改用系统语音", "error");
          if (video) {
            beginDuck(video);
            speakSystem(spoken, null, video);
          }
          setTimeout(finish, Math.min(8000, Math.max(600, spoken.length * 80)));
        });
      });
    }

    function tick() {
      const video = adapter.video?.();
      if (!video || !state.settings) return;
      bind(video);
      hideNativeCaptions(video);
      placeOverlays();
      if (window === window.top && video.clientWidth > 200 && !state.claimedTop) {
        state.claimedTop = true;
        chrome.runtime.sendMessage({ type: "ty-top-video" }).catch(() => {});
      }
      if (!state.settings.enabled || adapter.isAd?.(video)) {
        stopAudio();
        pauseAsr();
        unduck();
        hideSub();
        return;
      }
      if (video.paused && !video.ended) {
        stopAudio();
        pauseAsr();
        unduck();
        return;
      }
      if (video.ended) return;
      if (state.mode === "asr") ensureAsr(video);
      beginDuck(video);
      if (state.mode === "asr") return;
      if (!state.segments.length) return;
      const index = root.TingyiSegment.indexAt(state.segments, video.currentTime);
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

    function resetMedia() {
      stopAudio();
      pauseAsr();
      unduck();
      hideSub();
      state.segments = [];
      state.cache = new Map();
      state.memory = new Map();
      state.sentContext = new Set();
      state.contextLog = [];
      state.playing = -1;
      state.finished = -1;
      state.starting = -1;
      state.followQueue = [];
      state.followBusy = false;
      state.partial = "";
      state.mode = "idle";
      state.gen += 1;
      state.useSystemVoice = false;
      state.lastDub = null;
      const trace = document.querySelector(".ty-dub-trace");
      if (trace) trace.textContent = "";
      const contextTrace = document.querySelector(".ty-context-trace");
      if (contextTrace) contextTrace.textContent = "";
    }

    async function loadVideo(key) {
      resetMedia();
      const gen = state.gen;
      const video = adapter.video?.();
      setStatus("正在读字幕…", "info");
      let loaded = null;
      let captionError = "";
      try {
        loaded = video ? await adapter.loadCues(video, state.settings) : null;
      } catch (error) {
        captionError = error?.message || "未知错误";
      }
      if (gen !== state.gen) return;
      if (loaded?.cues?.length) {
        state.segments = root.TingyiSegment.segmentCues(loaded.cues);
        document.documentElement.dataset.tingyiSegments = String(state.segments.length);
        state.sourceLang = loaded.sourceLang || "";
        state.skipTranslation = Boolean(loaded.skipTranslation);
        state.mode = "captions";
        if (!state.segments.length) {
          setStatus("字幕是空的", "error");
          return;
        }
        warmTranslator(state.sourceLang || "en");
        const note = loaded.note || (loaded.skipTranslation ? "用视频自带的目标语言字幕" : "");
        setStatus(note, note ? "info" : "info");
        paintBadge();
        tick();
        return;
      }
      state.mode = "asr";
      state.skipTranslation = false;
      paintBadge();
      if (!root.TingyiASR.available) {
        setStatus(captionError
          ? `字幕读取失败：${captionError}。这个浏览器也没有语音识别`
          : "这个视频没有字幕，而且浏览器不能识别语音", "error");
        return;
      }
      setStatus(captionError
        ? `字幕读取失败（${captionError}），改试语音识别`
        : "这个视频没有字幕，正在识别语音…", captionError ? "error" : "info");
      if (video) ensureAsr(video);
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
          placeOverlays();
          const key = adapter.videoKey?.() || "";
          if (!key || !state.settings?.enabled) {
            if (!key) {
              stopAudio();
              pauseAsr();
              unduck();
              state.videoKey = "";
              state.segments = [];
              state.mode = "idle";
              hideSub();
              badge.hidden = true;
            }
            continue;
          }
          if (key === state.videoKey && (state.segments.length || state.mode === "asr")) continue;
          state.videoKey = key;
          await loadVideo(key);
        } while (bootAgain);
      } finally {
        booting = false;
      }
    }

    function preview(patch) {
      if (!state.settings) return;
      state.settings = { ...state.settings, ...patch };
      if (patch.original != null && state.ducking && state.bound) {
        const level = state.savedVolume * (Number(patch.original) / 100);
        if (!root.TingyiASR.setDuck(state.bound, level)) {
          state.ignoreVolume = true;
          state.bound.volume = level;
        }
      }
      if (patch.dubbed != null && state.gain) {
        state.gain.gain.value = Math.min(1, Math.max(0, Number(patch.dubbed) / 100));
      }
      if (patch.subtitleSize != null || patch.subtitlePosition != null || patch.subtitleMode != null) {
        placeOverlays();
        if (patch.subtitleMode === "off") hideSub();
      }
    }

    function react(previous) {
      if (!state.settings.enabled) {
        stopAudio();
        pauseAsr();
        unduck();
        hideSub();
        badge.hidden = true;
        state.mode = state.segments.length ? "captions" : "idle";
        return;
      }
      const langChanged = previous?.targetLang !== state.settings.targetLang
        || previous?.sourceLang !== state.settings.sourceLang;
      const voiceChanged = previous?.voice !== state.settings.voice;
      const glossaryChanged = JSON.stringify(previous?.glossary || []) !== JSON.stringify(state.settings.glossary || []);
      if (!previous?.enabled) {
        state.videoKey = "";
        boot();
        return;
      }
      if (langChanged || glossaryChanged) {
        state.cache = new Map();
        state.memory = new Map();
        stopAudio();
        state.playing = -1;
        state.finished = -1;
        if (state.mode === "asr" && previous?.sourceLang !== state.settings.sourceLang) restartAsr();
        if (langChanged && state.mode !== "asr") {
          state.videoKey = "";
          boot();
        } else tick();
        return;
      }
      if (voiceChanged) {
        state.cache = new Map();
        stopAudio();
        state.playing = -1;
        state.finished = -1;
        state.useSystemVoice = false;
        tick();
      }
    }

    let applyGen = 0;
    async function apply(patch) {
      const previous = state.settings;
      const gen = ++applyGen;
      state.settings = { ...state.settings, ...patch };
      writes += 1;
      try {
        const saved = await root.TingyiSettings.save(patch);
        if (gen !== applyGen) return;
        state.settings = saved;
        reflect();
        react(previous);
      } finally {
        setTimeout(() => { writes -= 1; }, 150);
      }
    }

    let summaryModelPromise = null;
    let summaryStatus = { state: "idle" };

    function publishSummary(status) {
      summaryStatus = status;
      document.documentElement.dataset.tingyiSummary = JSON.stringify(status);
    }

    function prepareSummary() {
      if (summaryModelPromise || typeof Summarizer === "undefined") return;
      const options = {
        type: "key-points",
        format: "markdown",
        length: "medium",
        expectedInputLanguages: ["en"],
        outputLanguage: "en",
      };
      publishSummary({ state: "creating" });
      try {
        summaryModelPromise = Summarizer.create(options).then((model) => {
          publishSummary({ state: "ready" });
          return model;
        }).catch((error) => {
          const message = error?.message || String(error);
          publishSummary({ state: "error", error: message });
          return null;
        });
      } catch (error) {
        const message = error?.message || String(error);
        publishSummary({ state: "error", error: message });
        summaryModelPromise = Promise.resolve(null);
      }
    }

    async function polishTranscript(segments) {
      const Summarizer = globalThis.Summarizer;
      if (!Summarizer || typeof Summarizer.availability !== "function") return "";
      const options = {
        type: "key-points",
        format: "markdown",
        length: "medium",
        expectedInputLanguages: ["en"],
        outputLanguage: "en",
      };
      try {
        const availability = await Promise.race([
          Summarizer.availability(options),
          wait(800).then(() => ""),
        ]);
        if (!summaryModelPromise) publishSummary({ state: "checked", availability: availability || "" });
        if (summaryModelPromise) {
          const ready = await Promise.race([
            summaryModelPromise,
            wait(180000).then(() => {
              if (summaryStatus.state === "summarized" || summaryStatus.state === "ready") return null;
              publishSummary({ state: "timeout", availability: availability || "", error: "本机摘要模型 180 秒内没有下载完" });
              return null;
            }),
          ]);
          if (!ready?.summarize) {
            if (summaryStatus.state !== "error" && summaryStatus.state !== "timeout") {
              publishSummary({
                state: "unavailable",
                availability: availability || "",
                error: summaryStatus.error || "本机摘要模型没有就绪",
              });
            }
            return "";
          }
          const text = segments.map((segment) => segment.text).join("\n").slice(0, 6000);
          const summary = await summarizeText(ready, text);
          if (typeof summary === "string" && summary.trim()) {
            publishSummary({ state: "summarized", availability: availability || "", chars: summary.trim().length, preview: summary.trim().slice(0, 240) });
            return root.TingyiNotes.stripMarkers(summary);
          }
          publishSummary({ state: "empty", availability: availability || "", error: "本机摘要模型返回了空文本" });
          return "";
        }
        if (availability !== "available") return "";
        const summarizer = await Summarizer.create(options);
        const text = segments.map((segment) => segment.text).join("\n").slice(0, 6000);
        const summary = await summarizeText(summarizer, text);
        summarizer.destroy?.();
        if (typeof summary !== "string") return "";
        return root.TingyiNotes.stripMarkers(summary);
      } catch (error) {
        const message = error?.message || String(error);
        if (summaryStatus.state !== "summarized") publishSummary({ state: "error", error: message });
        return "";
      }
    }

    async function summarizeText(model, text) {
      try {
        return await model.summarize(text);
      } catch (error) {
        if (!/cancel/i.test(error?.message || "")) throw error;
        await wait(500);
        return model.summarize(text);
      }
    }

    async function translateStudyFields(study) {
      const target = state.settings?.targetLang || "zh-CN";
      const source = state.sourceLang || "en";
      if (!study?.ok || state.skipTranslation || root.TingyiLang.sameLanguage(source, target)) return;
      const pieces = [study.overview];
      study.chapters.forEach((chapter) => {
        pieces.push(chapter.title);
        chapter.bullets.forEach((bullet) => pieces.push(bullet));
      });
      const translated = await root.TingyiTranslate.translateLines(pieces, {
        source,
        target,
        glossary: activeGlossary(),
        translateText: (text) => translateText(text, source),
      });
      let cursor = 0;
      const take = (fallback) => root.TingyiNotes.stripMarkers(translated[cursor++] || fallback);
      study.overview = take(study.overview);
      study.chapters.forEach((chapter) => {
        chapter.title = take(chapter.title);
        chapter.bullets = chapter.bullets.map((bullet) => take(bullet));
      });
    }

    async function repairEnglishChapters(study, segments) {
      const target = state.settings?.targetLang || "zh-CN";
      for (const chapter of study.chapters) {
        const blob = `${chapter.title}\n${(chapter.bullets || []).join("\n")}`;
        const hasChinese = /[\u4e00-\u9fff]/.test(blob);
        const hasEnglish = /[A-Za-z]{6,}/.test(blob);
        if (hasChinese && !hasEnglish) continue;
        if (hasChinese && hasEnglish) {
          chapter.bullets = (chapter.bullets || []).filter((bullet) => /[\u4e00-\u9fff]/.test(bullet) || !/[A-Za-z]{6,}/.test(bullet));
          if (/[A-Za-z]{6,}/.test(chapter.title) && !/[\u4e00-\u9fff]/.test(chapter.title) && chapter.bullets[0]) {
            chapter.title = chapter.bullets[0];
          }
          continue;
        }
        const source = segments
          .filter((segment) => segment.start >= chapter.start - 0.05 && segment.start < chapter.end + 0.05)
          .map((segment) => segment.source)
          .filter(Boolean);
        if (!source.length) continue;
        const translated = await root.TingyiTranslate.translateLines(source, {
          source: state.sourceLang || "en",
          target,
          glossary: activeGlossary(),
          translateText: (text) => translateText(text, state.sourceLang || "en"),
        });
        const mini = {
          ok: true,
          chapters: [{
            start: chapter.start,
            end: chapter.end,
            title: translated[0] || chapter.title,
            bullets: translated.slice(1),
          }],
        };
        root.TingyiNotes.condenseStudy(mini);
        chapter.title = mini.chapters[0].title;
        chapter.bullets = mini.chapters[0].bullets;
        chapter.source = "restate";
      }
    }

    async function currentStudy() {
      // Chapter buttons have to appear before a full-video translation returns.
      // Lines already dubbed use that wording. The rest stay on the caption text.
      const meaningScores = new Map();
      try {
        const pairs = [];
        for (let index = 1; index < state.segments.length; index += 1) {
          pairs.push([state.segments[index - 1].text, state.segments[index].text]);
        }
        if (pairs.length) {
          const scored = await chrome.runtime.sendMessage({ type: "topics", pairs });
          (scored?.scores || []).forEach((score, index) => {
            const pair = pairs[index];
            if (pair) meaningScores.set(`${pair[0]}\n${pair[1]}`, score);
          });
        }
      } catch { /* lexical grouping still runs */ }
      const segments = state.segments.map((segment) => ({
        start: segment.start,
        end: segment.end,
        text: segment.translated || segment.text,
        source: segment.text,
      }));
      await ensureAutoGlossary();
      const study = root.TingyiNotes.buildStudy(segments, activeGlossary(), (left, right) => {
        const score = meaningScores.get(`${left}\n${right}`);
        return typeof score === "number" && score >= 0.08;
      });
      if (!study.ok) return study;
      const polishing = polishTranscript(segments.map((segment) => ({ text: segment.source })));
      const extra = summaryModelPromise
        ? await polishing
        : await Promise.race([polishing, wait(1200).then(() => "")]);
      if (!extra) {
        // Free path: translate every caption line in each chapter into the
        // target language, then condense. Field-only translation left English
        // titles and dropped oven/cooling details after a stiff rewrite.
        const target = state.settings?.targetLang || "zh-CN";
        const canTranslate = !state.skipTranslation && !root.TingyiLang.sameLanguage(state.sourceLang || "en", target);
        if (canTranslate) {
          for (const chapter of study.chapters) {
            const sourceLines = segments
              .filter((segment) => segment.start >= chapter.start - 0.05 && segment.start < chapter.end + 0.05)
              .map((segment) => root.TingyiNotes.stripMarkers(segment.source))
              .filter(Boolean);
            if (!sourceLines.length) continue;
            const translatedLines = await root.TingyiTranslate.translateLines(sourceLines, {
              source: state.sourceLang || "en",
              target,
              glossary: activeGlossary(),
              translateText: (text) => translateText(text, state.sourceLang || "en"),
            });
            const referent = root.TingyiNotes.referentOf(translatedLines);
            const bullets = translatedLines
              .map((line) => root.TingyiNotes.resolvePronoun(line, referent))
              .filter(Boolean);
            if (!bullets.length) continue;
            chapter.title = bullets[0];
            chapter.bullets = bullets;
            chapter.source = "translation";
          }
          await repairEnglishChapters(study, segments);
          root.TingyiNotes.fluentChapters(study);
          root.TingyiNotes.condenseStudy(study);
        } else {
          await translateStudyFields(study);
          root.TingyiNotes.condenseStudy(study);
        }
        const title = document.title?.replace(/\s+[-|].*$/, "").trim() || "听译笔记";
        return { ...study, markdown: root.TingyiNotes.toMarkdown(study, title) };
      }
      if (extra) {
        const target = state.settings?.targetLang || "zh-CN";
        let summary = extra.replace(/^#+\s*/gm, "").trim().slice(0, 1200);
        if (!root.TingyiLang.sameLanguage("en", target)) {
          const bodies = summary.split("\n").map((line) => line.replace(/^- /, "").trim()).filter(Boolean);
          const translated = await root.TingyiTranslate.translateLines(bodies, {
            source: "en",
            target,
            glossary: activeGlossary(),
            translateText: (text) => translateText(text, "en"),
          });
          summary = root.TingyiNotes.stripMarkers(root.TingyiNotes.withTranslatedSummary(summary, translated));
        }
        study.modelOverview = summary;
        study.method = "summarizer";
      }
      const target = state.settings?.targetLang || "zh-CN";
      let rewritten = 0;
      for (const chapter of study.chapters) {
        const sourceLines = segments
          .filter((segment) => segment.start >= chapter.start - 0.05 && segment.start < chapter.end + 0.05)
          .map((segment) => root.TingyiNotes.stripMarkers(segment.source))
          .filter(Boolean);
        if (!sourceLines.length) continue;
        const translatedLines = await root.TingyiTranslate.translateLines(sourceLines, {
          source: state.sourceLang || "en",
          target,
          glossary: activeGlossary(),
          translateText: (text) => translateText(text, state.sourceLang || "en"),
        });
        const referent = root.TingyiNotes.referentOf(translatedLines);
        const bullets = translatedLines
          .map((line) => root.TingyiNotes.resolvePronoun(line, referent))
          .filter(Boolean);
        if (!bullets.length) continue;
        chapter.title = bullets[0];
        chapter.bullets = bullets;
        chapter.source = "translation";
        rewritten += 1;
      }
      if (rewritten) study.chapterMethod = "summarizer";
      await repairEnglishChapters(study, segments);
      if (study.method === "summarizer") {
        study.overview = root.TingyiNotes.overviewFrom(study.chapters);
        study.excerpt = "";
        root.TingyiNotes.fluentChapters(study);
      }
      const title = document.title?.replace(/\s+[-|].*$/, "").trim() || "听译笔记";
      return { ...study, markdown: root.TingyiNotes.toMarkdown(study, title) };
    }

    function seekTo(time) {
      const video = adapter.video?.();
      if (!video) return;
      video.currentTime = time;
      if (video.paused) video.play().catch(() => {});
      openPanel();
    }

    function toggle() {
      if (!state.settings) return;
      ensureContext();
      warmTranslator(state.sourceLang || "en");
      const enabled = !state.settings.enabled;
      apply({ enabled }).then(() => {
        if (enabled) openPanel();
        else panel.hidden = true;
      });
    }

    button.addEventListener("mouseenter", openPanel);
    button.addEventListener("mouseleave", scheduleClose);
    panel.addEventListener("mouseenter", openPanel);
    panel.addEventListener("mouseleave", scheduleClose);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggle();
    });
    toolsButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      panel.hidden = true;
      ui.open("menu");
      placeOverlays();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "D" && event.key !== "d") return;
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || event.target?.isContentEditable) return;
      event.preventDefault();
      event.stopPropagation();
      toggle();
    }, true);

    function signature(settings) {
      if (!settings) return "";
      return JSON.stringify([
        settings.enabled, settings.sourceLang, settings.targetLang, settings.gender, settings.voice,
        settings.original, settings.dubbed, settings.subtitleMode, settings.subtitleSize,
        settings.subtitlePosition, settings.glossary,
      ]);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[root.TingyiSettings.KEY]) return;
      const incoming = root.TingyiSettings.normalize(changes[root.TingyiSettings.KEY].newValue);
      if (writes > 0 || signature(incoming) === signature(state.settings)) {
        state.settings = incoming;
        reflect();
        return;
      }
      const previous = state.settings;
      state.settings = incoming;
      reflect();
      react(previous);
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "ty-stop-frames" && window !== window.top) api.stop();
      if (message?.type === "tingyi-enable") {
        if (!state.settings?.enabled) toggle();
        else openPanel();
      }
    });

    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        placeOverlays();
      }, 250);
    });

    const api = {
      openPanel,
      toggle,
      stop() {
        stopAudio();
        pauseAsr();
        unduck();
        observer.disconnect();
        button.remove();
        panel.remove();
        sub.remove();
        badge.remove();
        root.__tingyiEngine = null;
      },
    };

    adapter.injectHooks?.();
    setInterval(() => {
      const key = adapter.videoKey?.() || "";
      if (state.settings?.enabled && key && key !== state.videoKey) boot();
    }, 400);
    setInterval(tick, 80);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    root.TingyiSettings.load().then((settings) => {
      state.settings = settings;
      reflect();
      placeOverlays();
      if (settings.enabled) boot();
    });
    root.__tingyiEngine = api;
    return api;
  }

  async function maybeStart(adapter) {
    if (root.__tingyiEngine) return root.__tingyiEngine;
    if (window !== window.top) {
      await wait(700);
      try {
        const answer = await chrome.runtime.sendMessage({ type: "ty-may-iframe" });
        if (answer && answer.ok === false) return null;
      } catch {
        /* A frame with no background reply still tries. */
      }
    }
    return start(adapter);
  }

  root.TingyiEngine = { start, maybeStart };
})(globalThis);
