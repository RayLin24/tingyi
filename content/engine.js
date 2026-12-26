(function (root) {
  const STARTUP_LIMIT_MS = 4200;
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
      session: null,
      lastStatus: "",
      statusKind: "",
      hiddenTracks: new Map(),
      hiddenPlayer: null,
      statusTimer: 0,
      speechId: 0,
      speechTimer: 0,
      nextVoiceRetry: 0,
      sessionId: 0,
      videoEvents: null,
      sourceLang: "",
      skipTranslation: false,
      mode: "idle",
      claimedTop: false,
      ctx: null,
      gain: null,
      source: null,
      sourceFit: 0,
      clip: null,
      clipEnd: Infinity,
      firstSentence: false,
      startup: null,
      buffering: false,
      playing: -1,
      finished: -1,
      playedRate: 1,
      bound: null,
      ducking: false,
      savedVolume: 1,
      ignoreVolume: 0,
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
    toolsButton.title = "逐句校对、章节、笔记和术语";
    toolsButton.setAttribute("aria-label", "听译工具");
    toolsButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 7h11M8 12h11M8 17h11"/><path d="M4 7h.01M4 12h.01M4 17h.01"/></svg>';

    const panel = document.createElement("div");
    panel.className = "ty-panel";
    panel.hidden = true;

    const sub = document.createElement("div");
    sub.className = "ty-sub";
    sub.hidden = true;
    sub.innerHTML = '<div class="ty-sub-text"><div class="ty-sub-main"></div><div class="ty-sub-source"></div></div>';
    const subMain = sub.querySelector(".ty-sub-main");
    const subSource = sub.querySelector(".ty-sub-source");

    const badge = document.createElement("div");
    badge.className = "ty-badge";
    badge.hidden = true;

    let closeTimer = 0;
    let booting = false;
    let bootAgain = false;
    let savedSettings = null;
    const lifetime = new AbortController();
    const events = { signal: lifetime.signal };
    const ui = root.TingyiControls.mount(panel, {
      variant: "panel",
      onChange: (patch) => apply(patch),
      onPreview: (patch) => preview(patch),
      onToggle: () => toggle(),
      onClose: () => closePanel(),
      transcript: () => {
        const rows = state.mode === "captions" || state.mode === "asr" ? state.segments : [];
        const time = state.bound?.currentTime || 0;
        const current = root.TingyiSegment.indexAt(rows, time);
        return { rows, index: current >= 0 ? current : Math.min(rows.length - 1, root.TingyiSegment.nextIndex(rows, time)) };
      },
      exportSubs: (mode) => {
        const rawRows = state.mode === "captions" || state.mode === "asr" ? state.segments : [];
        const targetLang = state.settings?.targetLang;
        const rows = state.skipTranslation
          ? rawRows.map((seg) => ({
            ...seg,
            translated: seg.correction || seg.translated || root.TingyiDubbing.publishedText(seg.text, targetLang),
          }))
          : rawRows;
        const content = root.TingyiSubs.formatSrt(rows, mode);
        if (!content) {
          ui.setStatus("当前没有可导出的字幕", "error");
          return;
        }
        const untranslated = !state.skipTranslation && mode !== "original"
          && rows.some((seg) => !seg.correction && !seg.translated);
        const label = mode === "translation" ? "译文字幕" : "双语字幕";
        const filename = root.TingyiNotes.safeFilename(adapter.title?.() || document.title, label, "srt");
        downloadBlob(filename, new Blob([content], { type: "application/x-subrip;charset=utf-8" }));
        ui.setStatus(untranslated ? `已导出${label} (.srt，未播放句保留原文)` : `已导出${label} (.srt)`, "info");
      },
      readLine: async (row) => {
        const index = state.segments.indexOf(row);
        if (index < 0 || !state.settings.enabled) return "";
        const gen = state.gen;
        const result = await translateWindow(index);
        if (!result?.text || gen !== state.gen || row.correction) return row.correction || "";
        row.translated = result.text;
        return result.text;
      },
      correct: (row, value) => {
        const index = state.segments.indexOf(row);
        if (index < 0 || !state.settings.enabled) return;
        if (value) row.correction = value;
        else delete row.correction;
        row.translated = value || "";
        row.error = "";
        if (state.mode === "asr") {
          showSub(row);
          return;
        }
        discardEntry(state.cache.get(index));
        state.finished = -1;
        stopAudio();
        prefetch(index, state.gen);
        seekTo(row.start);
      },
      loadStudy: () => currentStudy(),
      prepareSummary,
      onPlace: () => placeOverlays(),
      onSeek: (time) => seekTo(time),
      copyText: async (text) => {
        const filename = root.TingyiNotes.safeFilename(adapter.title?.() || document.title, "听译笔记", "md");
        downloadBlob(filename, new Blob([text], { type: "text/markdown;charset=utf-8" }));
        const ok = await copyText(text);
        ui.setStatus(ok ? "已下载 Markdown" : "已下载 Markdown，复制失败", ok ? "info" : "error");
      },
      downloadWord: (study) => {
        const title = study.title || adapter.title?.() || "听译笔记";
        const filename = root.TingyiNotes.safeFilename(title, "听译笔记", "docx");
        const bytes = root.TingyiNotes.toDocx(study.markdown, title);
        downloadBlob(filename, new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }));
        ui.setStatus("已下载 Word", "info");
      },
      openPdf: async (study) => {
        try {
          const title = study.title || adapter.title?.() || "听译笔记";
          const filename = root.TingyiNotes.safeFilename(title, "听译笔记", "pdf");
          const bytes = await root.TingyiNotes.renderNotesPdf(study.markdown, title);
          downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
          ui.setStatus("已下载 PDF", "info");
        } catch (error) {
          ui.setStatus(root.TingyiErrors?.friendly(error, "PDF 导出失败") || "PDF 导出失败", "error");
        }
      },
      openNotes: async (study) => {
        try {
          const title = study.title || adapter.title?.() || "听译笔记";
          const res = await chrome.runtime.sendMessage({
            type: "open-notes",
            title,
            markdown: study.markdown || "",
          });
          if (!res?.ok) ui.setStatus(root.TingyiErrors?.friendly(res?.error, "无法打开笔记页面") || "无法打开笔记页面", "error");
          else ui.setStatus("已在新标签页打开笔记", "info");
        } catch (error) {
          ui.setStatus(root.TingyiErrors?.friendly(error, "无法打开笔记页面") || "无法打开笔记页面", "error");
        }
      },
      onOpenSettings: () => {
        ui.closeSheet();
        openPanel();
        panel.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
      },
      onSheetClosed: () => {
        if (toolsButton.isConnected && !toolsButton.hidden) toolsButton.focus({ preventScroll: true });
        else if (button.isConnected) button.focus({ preventScroll: true });
      },
    });

    function setStatus(text, kind = "info") {
      const message = kind === "error"
        ? (root.TingyiErrors?.friendly(text, "操作失败，请稍后重试") || text)
        : text;
      if (state.lastStatus === message && state.statusKind === kind) return;
      state.lastStatus = message;
      state.statusKind = kind;
      ui.setStatus(message, kind);
      paintBadge();
    }

    function mountEl() {
      const video = adapter.video?.();
      let mounted = adapter.mount?.(video) || video?.parentElement || document.body;
      const fs = document.fullscreenElement;
      if (fs && fs !== video && (!video || fs.contains(video)) && !fs.contains(mounted)) {
        mounted = fs;
      }
      if (mounted && mounted !== document.body && mounted !== document.documentElement) {
        const position = getComputedStyle(mounted).position;
        if (position === "static") mounted.style.position = "relative";
      }
      return mounted || document.body;
    }

    function containingBox(rootEl) {
      if (rootEl === document.body && getComputedStyle(rootEl).position === "static") {
        return {
          left: -scrollX,
          top: -scrollY,
          right: innerWidth - scrollX,
          bottom: innerHeight - scrollY,
          width: innerWidth,
          height: innerHeight,
        };
      }
      return rootEl.getBoundingClientRect();
    }

    function placeOverlays() {
      const rootEl = mountEl();
      if (panel.parentElement !== rootEl) rootEl.append(panel);
      if (sub.parentElement !== rootEl) rootEl.append(sub);
      if (badge.parentElement !== rootEl) rootEl.append(badge);
      const video = adapter.video?.();
      const videoBox = video?.getBoundingClientRect();
      const rootBox = containingBox(rootEl);
      const reel = video && adapter.reelInsets?.(video, videoBox);
      const host = adapter.controls?.();
      if (host) {
        button.hidden = false;
        toolsButton.hidden = false;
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
      } else if (video && videoBox && videoBox.width > 0 && videoBox.height > 0) {
        button.hidden = false;
        toolsButton.hidden = false;
        button.classList.add("ty-btn-float");
        toolsButton.classList.add("ty-btn-float");
        if (button.parentElement !== rootEl) rootEl.append(button);
        if (toolsButton.parentElement !== rootEl) rootEl.append(toolsButton);
        const placed = adapter.floatPosition?.(video, videoBox, rootBox);
        const x = placed ? placed.x : videoBox.right - rootBox.left - (reel ? reel.right + 36 : 44);
        const y = placed ? placed.y : (reel ? videoBox.top + reel.top : videoBox.bottom - 44) - rootBox.top;
        button.style.left = x + "px";
        toolsButton.style.left = (placed?.toolsX ?? (x - 42)) + "px";
        toolsButton.style.top = button.style.top = y + "px";
      } else {
        button.hidden = true;
        toolsButton.hidden = true;
      }
      const floating = ui.sheet;
      if (floating && !floating.hidden && floating.parentElement !== rootEl) rootEl.append(floating);
      if (!video) return;
      const size = state.settings?.subtitleSize ?? 18;
      const pos = state.settings?.subtitlePosition ?? 12;
      sub.style.left = `${videoBox.left - rootBox.left + (videoBox.width / 2)}px`;
      const inset = Math.max(reel?.bottom || 0, videoBox.height * pos / 100);
      sub.style.bottom = `${rootBox.bottom - videoBox.bottom + inset}px`;
      state.captionWidth = Math.max(120, Math.min(videoBox.width * 0.9, 760));
      sub.style.width = state.captionWidth + "px";
      sub.style.fontSize = `${size}px`;
      sub.style.transform = "translateX(-50%)";
      badge.style.left = `${videoBox.left - rootBox.left + 12}px`;
      badge.style.top = `${videoBox.top - rootBox.top + (reel ? reel.top + 50 : 12)}px`;
      const rect = button.getBoundingClientRect();
      const right = Math.max(0, rootBox.right - videoBox.right);
      const margin = Math.max(8, Math.min(14, videoBox.width * .02));
      const bar = rect.height && rect.top > videoBox.top ? rect.top : videoBox.bottom - 46;
      const top = reel ? Math.max(rect.bottom + 8, margin) : Math.max(videoBox.top, 0) + margin;
      const bottom = Math.min(reel ? videoBox.bottom - margin : bar - 8, innerHeight - margin);
      const room = Math.max(110, bottom - top);
      sub.style.visibility = "";
      for (const card of [panel, floating]) {
        if (!card || card.hidden) continue;
        const width = Math.min(card === panel ? 316 : 354, videoBox.width - margin * 2, innerWidth - margin * 2);
        card.classList.toggle("ty-narrow", width < 286);
        // Keep the panel on the right edge so most of the image is visible.
        card.style.width = Math.max(0, width) + "px";
        card.style.setProperty("--ty-room", room + "px");
        card.style.left = "auto";
        card.style.top = reel ? (top - rootBox.top) + "px" : "auto";
        card.style.bottom = reel ? "auto" : Math.max(4, rootBox.bottom - bottom) + "px";
        card.style.right = right + margin + "px";
        keepSubtitleClear(sub, card, videoBox, rootBox);
      }
    }

    function keepSubtitleClear(subtitle, card, videoBox, rootBox) {
      if (card.hidden || subtitle.hidden) return;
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
      if (space < 165) {
        subtitle.style.visibility = "hidden";
        return;
      }
      const center = useRight
        ? cardBox.right + pad + space / 2
        : videoBox.left + pad + space / 2;
      subtitle.style.left = `${center - rootBox.left}px`;
      state.captionWidth = Math.min(space, 760);
      subtitle.style.width = state.captionWidth + "px";
    }

    function openPanel() {
      clearTimeout(closeTimer);
      ui.closeSheet();
      panel.hidden = false;
      if (state.mode === "no-captions") paintBadge();
      placeOverlays();
    }

    function closePanel() {
      clearTimeout(closeTimer);
      ui.closePop();
      ui.stopPreview();
      panel.hidden = true;
      placeOverlays();
    }

    function scheduleClose() {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (!panel.matches(":hover") && !button.matches(":hover") && !panel.contains(document.activeElement)) closePanel();
      }, 500);
    }

    function reflect() {
      if (!state.settings) return;
      const dubbing = Boolean(state.settings.enabled);
      button.dataset.on = String(dubbing);
      button.title = dubbing ? "停止配音 (Shift+D)" : "开始配音 (Shift+D)";
      button.setAttribute("aria-pressed", String(dubbing));
      syncTickTimer();
      ui.update(state.settings);
      placeOverlays();
    }

    function paintBadge() {
      clearTimeout(state.statusTimer);
      const show = state.settings?.enabled && state.lastStatus;
      badge.hidden = !show;
      if (!show) return;
      badge.textContent = state.lastStatus;
      badge.dataset.kind = state.statusKind;
      badge.classList.toggle("ty-no-captions", state.mode === "no-captions");
      if (state.mode === "no-captions") {
        const note = document.createElement("div");
        note.textContent = "首次听写需下载语音识别模型";
        const buttons = document.createElement("div");
        const action = (label, handler) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = label;
          btn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!event.isTrusted || state.mode !== "no-captions" || !state.settings.enabled
              || state.videoKey !== adapter.videoKey?.()) return;
            handler();
          });
          buttons.append(btn);
        };
        action("重试字幕", () => {
          retryPlayback();
        });
        action("启用听写", () => {
          state.mode = "asr";
          setStatus("已启用本机听写，播放后开始");
          tick();
        });
        action("关闭配音", toggle);
        badge.append(note, buttons);
        state.statusTimer = setTimeout(() => {
          if (!badge.matches(":hover, :focus-within")) badge.hidden = true;
        }, 12000);
        return;
      }
      if (state.statusKind === "error") {
        badge.classList.add("ty-retryable");
        const retry = document.createElement("button");
        retry.type = "button";
        retry.textContent = "重试";
        retry.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!event.isTrusted || !state.settings.enabled) return;
          retryPlayback();
        });
        badge.append(retry);
        state.statusTimer = setTimeout(() => {
          if (!badge.matches(":hover, :focus-within")) badge.hidden = true;
        }, 12000);
        return;
      }
      badge.classList.remove("ty-retryable");
      state.statusTimer = setTimeout(() => { badge.hidden = true; }, 2800);
    }

    function retryPlayback() {
      const video = state.bound;
      if (state.mode === "asr") {
        restartAsr();
        setStatus("正在重新识别语音…", "info");
        tick();
        return;
      }
      if (!state.segments.length) {
        resetMedia();
        state.videoKey = "";
        boot();
        return;
      }
      const time = video?.currentTime || 0;
      const index = video ? root.TingyiSegment.indexAt(state.segments, time) : 0;
      const at = index >= 0
        ? index
        : Math.max(0, Math.min(state.segments.length - 1, root.TingyiSegment.nextIndex(state.segments, time)));
      if (state.finished >= at) state.finished = at - 1;
      const entry = state.cache.get(at);
      if (entry) {
        entry.retryAt = 0;
        discardEntry(entry);
      }
      setStatus("正在重试…", "info");
      prefetch(at, state.gen);
      tick();
    }

    function hideSub() {
      sub.hidden = true;
      state.subKey = null;
      state.pages = null;
    }

    function hideNativeCaptions(video, restore = false) {
      const node = video || state.bound;
      const hide = Boolean(!restore && state.settings?.enabled && state.settings.subtitleMode !== "off"
        && (state.mode === "captions" || state.mode === "asr") && !adapter.isAd?.(node));
      if (!hide) {
        for (const [track, mode] of state.hiddenTracks) {
          if (track.mode === "hidden") track.mode = mode;
        }
        state.hiddenTracks.clear();
        node?.classList.remove("ty-hide-cues");
        node?.closest("#movie_player, #shorts-player")?.classList.remove("ty-hide-native");
        state.hiddenPlayer?.classList.remove("ty-hide-native");
        state.hiddenPlayer = null;
        return;
      }
      if (!node) return;
      node.classList.add("ty-hide-cues");
      const player = node.closest("#movie_player, #shorts-player");
      if (state.hiddenPlayer && state.hiddenPlayer !== player) {
        state.hiddenPlayer.classList.remove("ty-hide-native");
      }
      state.hiddenPlayer = player || null;
      player?.classList.add("ty-hide-native");
      for (const track of node.textTracks || []) {
        if (track.mode !== "showing" || !["subtitles", "captions"].includes(track.kind)) continue;
        state.hiddenTracks.set(track, track.mode);
        track.mode = "hidden";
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

    function showSub(segment, partial, index = -1) {
      const mode = state.settings?.subtitleMode || "bilingual";
      if (mode === "off") {
        hideSub();
        return;
      }
      hideNativeCaptions();
      let translated = segment?.correction || segment?.translated
        || (state.skipTranslation && segment?.text ? root.TingyiDubbing.publishedText(segment.text, state.settings?.targetLang) : "")
        || "";
      let source = segment?.original || (state.skipTranslation && translated ? translated : segment?.text) || partial || "";
      let original = segment?.original ? { text: source } : segment;
      if (translated && source && source !== translated && mode !== "original" && state.mode === "captions"
        && root.TingyiLang.family(state.settings.targetLang) === "zh") {
        const size = state.settings.subtitleSize || 18;
        const width = state.captionWidth || 600;
        const duration = state.bound?.duration;
        const pageKey = [mode, source, translated, size, width, duration].join("\n");
        if (state.pages?.row !== segment || state.pages.key !== pageKey) {
          const content = { ...segment, text: source, translated, words: original?.words };
          const frames = root.TingyiSegment.subtitleFrames(content, width, size, duration, mode === "bilingual");
          state.pages = { row: segment, key: pageKey, frames };
        }
        const layout = state.pages;
        const pages = layout.frames;
        let n = Math.max(0, root.TingyiSegment.indexAt(pages, state.bound?.currentTime || 0));
        const entry = state.cache.get(index);
        if (pages.length > 1 && entry?.from === index && entry.to === index) {
          if (state.clip && state.playing === index) {
            if (layout.audio !== state.clip) {
              layout.audio = state.clip;
              layout.cuts = root.TingyiSegment.narrationPauses(pages, entry.ready?.buffer);
            }
            if (layout.cuts) n = layout.cuts.findLastIndex((t) => t <= state.clip.currentTime);
          } else if (layout.cuts && state.finished === index) n = pages.length - 1;
        }
        // The original words always follow the speaker. The translated
        // line can turn at a pause in the dubbed voice instead.
        translated = pages[Math.max(0, n)].translated;
        if (original?.words?.length || source.length * size * 0.43 > width - 26) {
          const sourcePage = original?.words?.length
            ? root.TingyiSegment.indexAt(pages, state.bound?.currentTime || 0) : n;
          original = pages[Math.max(0, sourcePage)];
          source = original.text;
        }
      }
      const active = root.TingyiSegment.wordAt(original, state.bound?.currentTime);
      const key = [mode, source, translated, active?.start, segment?.error].join("\n");
      if (!sub.hidden && state.subKey === key) return;
      state.subKey = key;
      delete sub.dataset.wordStart;
      delete sub.dataset.wordEnd;
      if (mode === "original" || (!translated && mode === "bilingual")) {
        fillSource(subMain, original, source);
        subSource.hidden = true;
      } else if (!translated) {
        hideSub();
        return;
      } else {
        subMain.textContent = translated;
        subSource.hidden = mode !== "bilingual" || !source || source === translated;
        if (subSource.hidden) subSource.textContent = "";
        else fillSource(subSource, original, source);
      }
      sub.hidden = false;
      placeOverlays();
    }

    function ensureContext() {
      if (state.ctx && state.ctx.state === "closed") {
        state.ctx = null;
        state.gain = null;
      }
      if (!state.ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        state.ctx = new Ctx();
        state.gain = state.ctx.createGain();
        state.gain.connect(state.ctx.destination);
      }
      state.gain.gain.value = Math.min(1, Math.max(0, Number(state.settings?.dubbed ?? 100) / 100));
      if (state.ctx.state === "suspended") state.ctx.resume().catch(() => {});
    }

    function releaseClip(audio) {
      if (!audio) return;
      audio.onended = null;
      audio.onplaying = null;
      audio.onerror = null;
      try { audio.pause(); } catch { /* ignore */ }
      if (!audio.ended) {
        try {
          audio.removeAttribute("src");
          audio.load();
        } catch { /* ignore */ }
      }
    }

    function stopSystemVoice() {
      state.speechId++;
      clearTimeout(state.speechTimer);
      state.speechTimer = 0;
      state.finishSpeech = null;
      state.systemSpeaking = false;
      if (state.webSpeech) {
        try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
        state.webSpeech = false;
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: "system-tts-stop" }, () => {
          void chrome.runtime.lastError;
        });
      } catch { /* ignore */ }
    }

    function stopAudio() {
      if (state.clip) {
        releaseClip(state.clip);
        state.clip = null;
      }
      state.clipEnd = Infinity;
      if (state.source) {
        state.source.onended = null;
        try { state.source.stop(); } catch { /* already ended */ }
        try { state.source.disconnect(); } catch { /* already disconnected */ }
        state.source = null;
      }
      state.sourceFit = 0;
      if (state.systemSpeaking) stopSystemVoice();
      state.playing = -1;
    }

    // A natural end fires "pause" before "ended". A short remaining syllable
    // may finish, but a manual pause, ad, seek or navigation always wins.
    function finishingLastLine(video) {
      const clip = state.clip;
      return video.ended && !video.seeking && !adapter.isAd?.(video) && clip && !clip.paused
        && state.playing === state.segments.length - 1
        && (state.clipEnd - clip.currentTime) / clip.playbackRate <= 1.2;
    }

    function originalRatio() {
      return Math.min(1, Math.max(0, Number(state.settings?.original ?? 20) / 100));
    }

    function beginDuck(video) {
      if (!video || video.muted || state.settings.dubbed === 0) return;
      const ratio = originalRatio();
      if (!state.ducking) {
        state.savedVolume = video.__tingyiTap ? 1 : video.volume;
        state.ducking = true;
      }
      const target = state.savedVolume * ratio;
      if (root.TingyiASR.setDuck(video, target)) return;
      if (Math.abs(video.volume - target) > 0.03) {
        state.ignoreVolume += 1;
        video.volume = target;
      }
    }

    function unduck() {
      if (!state.ducking) return;
      const video = state.bound;
      state.ducking = false;
      if (!video) return;
      if (root.TingyiASR.setDuck(video, state.savedVolume)) return;
      const expected = state.savedVolume * originalRatio();
      if (Math.abs(video.volume - expected) < 0.08 && Math.abs(video.volume - state.savedVolume) > 0.001) {
        state.ignoreVolume += 1;
        video.volume = state.savedVolume;
      }
    }

    function onVolume() {
      if (state.ignoreVolume > 0) {
        state.ignoreVolume -= 1;
        return;
      }
      if (!state.ducking || !state.bound || state.bound.__tingyiTap) return;
      if (state.bound.muted || state.bound.volume === 0) return;
      const ratio = originalRatio();
      state.savedVolume = ratio <= 0.01 ? Math.min(1, state.bound.volume) : Math.min(1, state.bound.volume / ratio);
    }

    const videoResize = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
        if (!lifetime.signal.aborted) placeOverlays();
      })
      : null;

    function bind(video) {
      if (state.bound === video) return;
      if (state.bound) {
        videoResize?.unobserve(state.bound);
        endStartup(false);
        state.videoEvents.abort();
        stopAudio();
        unduck();
        pauseAsr();
        hideNativeCaptions(state.bound, true);
      }
      state.bound = video;
      videoResize?.observe(video);
      state.videoEvents = new AbortController();
      const on = (name, fn) => video.addEventListener(name, fn, { signal: state.videoEvents.signal });
      state.buffering = false;
      const resume = () => {
        const held = state.startup;
        // YouTube can replay twice in quick succession while initializing.
        // Keep the original deadline, never fight a continuous play loop,
        // and let keyboard/pointer input or a seek take precedence.
        if (held?.guardUntil > performance.now() && held.restarts < 2 && !video.paused && !video.seeking
          && !video.ended && !adapter.isAd?.(video) && adapter.videoKey?.() === held.key
          && Math.abs(video.currentTime - held.time) < 0.65) {
          held.restarts++;
          held.time = video.currentTime;
          video.pause();
          if (video.paused) return;
        }
        if (!video.paused) endStartup(false);
        state.buffering = false;
        tick();
      };
      const suspend = () => {
        if (!finishingLastLine(video)) {
          if (state.clip) state.clip.pause();
          else stopAudio();
        }
        pauseAsr();
        unduck();
      };
      const ready = () => {
        state.buffering = false;
        if (!video.paused) tick();
      };
      on("playing", resume);
      on("play", resume);
      on("canplay", ready);
      on("canplaythrough", ready);
      on("pause", suspend);
      on("waiting", () => { state.buffering = true; suspend(); });
      on("seeking", () => {
        endStartup(false);
        stopAudio();
        unduck();
        hideSub();
        if (adapter.isAd?.(video)) return;
        enterAt(video);
        state.followQueue = [];
        if (state.mode === "asr") restartAsr();
      });
      on("seeked", tick);
      on("ratechange", () => {
        const vRate = Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1;
        if (state.clip) {
          const segment = state.segments[state.playing];
          const clipDuration = Number.isFinite(state.clip.duration) ? state.clip.duration : state.clipEnd;
          const remaining = Number.isFinite(clipDuration)
            ? Math.max(0, Math.min(state.clipEnd + 0.18, clipDuration) - state.clip.currentTime)
            : 0;
          if (segment && remaining > 0) state.clip.playbackRate = root.TingyiSegment.speechRate(
            segment, state.segments[state.playing + 1], video.currentTime,
            remaining, vRate, video.duration);
          state.playedRate = vRate;
        }
        if (state.source && Number.isFinite(state.sourceFit) && state.sourceFit > 0) {
          state.source.playbackRate.value = Math.max(0.5, Math.min(1.45, state.sourceFit * vRate));
          state.playedRate = vRate;
        }
      });
      on("volumechange", onVolume);
      const unavailable = () => {
        endStartup(false);
        stopAudio();
        pauseAsr();
        unduck();
        hideSub();
        if (state.settings?.enabled && state.mode === "captions" && !adapter.isAd?.(video)) {
          setStatus("等待视频恢复", "info");
        }
      };
      on("emptied", unavailable);
      on("error", unavailable);
      on("ended", () => {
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

    function warmTranslator(sourceLang, activate = false) {
      if (!globalThis.Translator || !state.settings) return null;
      const sourceLanguage = root.TingyiLang.translatorCode(sourceLang);
      const targetLanguage = root.TingyiLang.translatorCode(state.settings.targetLang);
      if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) return null;
      const key = sourceLanguage + ">" + targetLanguage;
      if (translators.has(key)) return translators.get(key);
      const pair = { sourceLanguage, targetLanguage };
      const task = (async () => {
        const availability = await Translator.availability(pair);
        if (availability !== "available" && (!activate || availability === "unavailable")) return null;
        if (availability !== "available") setStatus("正在准备浏览器翻译…", "info");
        return Translator.create(pair);
      })().catch(() => null);
      translators.set(key, task);
      task.then((translator) => {
        // A download denied outside a user gesture can succeed on the next click.
        if (!translator && translators.get(key) === task) translators.delete(key);
      });
      return task;
    }

    async function chromeTranslate(text, sourceLang) {
      const ready = warmTranslator(sourceLang);
      if (!ready) return null;
      const translator = await Promise.race([ready, wait(4500).then(() => null)]);
      if (!translator) return null;
      try {
        return await Promise.race([translator.translate(text), wait(3500).then(() => null)]);
      } catch {
        return null;
      }
    }

    async function gtxTranslate(text, sourceLang) {
      const response = await chrome.runtime.sendMessage({
        type: "translate-public",
        source: root.TingyiLang.gtxCode(sourceLang || "auto"),
        target: root.TingyiLang.gtxCode(state.settings.targetLang),
        text,
      });
      if (!response?.ok) throw new Error(root.TingyiErrors?.friendly(response?.error, "无法访问翻译服务") || "无法访问翻译服务");
      return response.text;
    }

    function activeGlossary() {
      return root.TingyiTranslate.mergeGlossary(state.settings?.glossary, state.autoGlossary);
    }

    function createSession(segments, source) {
      return root.TingyiDubbing.createSession({
        segments, source, target: state.settings.targetLang,
        title: adapter.title?.() || "",
        glossary: state.settings.glossary,
        style: state.settings.translationStyle,
        local: chromeTranslate,
        online: gtxTranslate,
      });
    }

    async function translateWindow(index) {
      const segment = state.segments[index];
      if (!segment) return null;
      if (segment.correction) return { text: segment.correction, provider: "user" };
      if (state.skipTranslation) {
        return { text: root.TingyiDubbing.publishedText(segment.text, state.settings.targetLang), provider: "original" };
      }
      if (!state.session) state.session = createSession(state.segments, state.sourceLang);
      return state.session.get(index);
    }

    async function translateStudyLines(lines, source) {
      const session = createSession(lines.map((text) => ({ text })), source);
      const translated = [];
      const gen = state.gen;
      try {
        for (const [index, line] of lines.entries()) {
          if (gen !== state.gen) throw new Error("视频或翻译设置已更改，请重新生成");
          const result = await session.get(index);
          translated.push(result?.text || line);
        }
        return translated;
      } finally {
        session.close();
      }
    }

    async function edgeSpeak(text, lead = 0, budgetMs = 15000) {
      text = root.TingyiDubbing.speechText(text, state.settings.targetLang);
      const voice = state.settings.voice;
      const response = await Promise.race([
        chrome.runtime.sendMessage({ type: "tts", text, voice }),
        wait(Math.min(budgetMs, 7000 + Math.max(0, lead) * 1000)).then(() => null),
      ]);
      if (response?.ok && response.audio) {
        root.TingyiLang.clearVoiceFailed?.(voice);
        return response.audio;
      }
      const error = response?.error || "语音暂不可用";
      if (root.TingyiLang.unsupportedVoiceError(error)) {
        const explicitVoiceRejection = /Unsupported voice/i.test(String(error || ""));
        root.TingyiLang.markVoiceFailed(voice);
        const next = root.TingyiLang.fallbackVoice(state.settings);
        if (next && next !== voice) {
          const nextVoice = root.TingyiLang.findVoice?.(next);
          const fallbackPatch = nextVoice?.gender ? { voice: next, gender: nextVoice.gender } : { voice: next };
          setStatus("这个音色暂时不可用，已改用可用音色", "info");
          state.settings = { ...state.settings, ...fallbackPatch };
          if (savedSettings) savedSettings = { ...savedSettings, ...fallbackPatch };
          reflect();
          root.TingyiSettings.save(fallbackPatch).catch(() => {});
          const retry = await chrome.runtime.sendMessage({
            type: "tts",
            text,
            voice: next,
            fallbackFrom: explicitVoiceRejection ? "" : voice,
          }).catch(() => null);
          if (retry?.ok && retry.audio) {
            root.TingyiLang.clearVoiceFailed?.(next);
            return retry.audio;
          }
          if (root.TingyiLang.unsupportedVoiceError(retry?.error)) {
            if (/Unsupported voice/i.test(String(retry?.error || ""))) {
              root.TingyiLang.markVoiceFailed(next);
            } else if (!explicitVoiceRejection) {
              // Both voices failed with bare 1007 on the same payload: likely text rejection, not dead voices.
              root.TingyiLang.clearVoiceFailed?.(voice);
            }
          }
        }
      }
      throw new Error(error);
    }

    function speakSystem(text, segment, video, index = -1) {
      const spoken = root.TingyiDubbing.speechText(String(text || "").trim(), state.settings.targetLang);
      if (!spoken || !video || video.paused || !state.settings.enabled || !state.settings.dubbed) return;
      const estimate = Math.max(0.4, spoken.length / (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(spoken) ? 4.8 : 13));
      const rate = segment ? root.TingyiSegment.speechRate(segment, state.segments[index + 1], video.currentTime, estimate, video.playbackRate, video.duration) : 1;
      const lang = root.TingyiLang.asrCode(state.settings.targetLang) || state.settings.targetLang;
      const volume = Math.min(1, Math.max(0, Number(state.settings.dubbed) / 100));
      const chosen = String(state.settings.voice || "");
      const voiceName = chosen.startsWith("system:") ? chosen.slice("system:".length) : "";
      const speechId = ++state.speechId;
      clearTimeout(state.speechTimer);
      state.speechTimer = 0;
      state.systemSpeaking = true;
      state.playing = index;
      state.playedRate = video.playbackRate || 1;
      const finish = (error) => {
        if (!state.systemSpeaking || state.speechId !== speechId) return;
        clearTimeout(state.speechTimer);
        state.speechTimer = 0;
        state.finishSpeech = null;
        state.systemSpeaking = false;
        state.webSpeech = false;
        state.playing = -1;
        state.finished = index;
        unduck();
        if (error) setStatus("系统语音不可用，已保留原声", "error");
      };
      state.finishSpeech = finish;
      beginDuck(video);
      setStatus(voiceName ? "正在使用系统音色" : "在线语音不可用，已切换系统音色", "info");
      // Older system voices omit the completion event. Bound their lifetime
      // without cancelling a newly started utterance after a seek.
      state.speechTimer = setTimeout(() => {
        if (!state.systemSpeaking || state.speechId !== speechId) return;
        if (state.webSpeech) {
          try { window.speechSynthesis?.cancel?.(); } catch { /* ignore */ }
        } else {
          try {
            chrome.runtime.sendMessage({ type: "system-tts-stop" }, () => {
              void chrome.runtime.lastError;
            });
          } catch { /* ignore */ }
        }
        finish(false);
      }, 2000 + 1800 * estimate / Math.max(0.5, rate));
      chrome.runtime.sendMessage({
        type: "system-tts-speak", text: spoken, lang, rate, volume, voiceName, speechId,
      }, (response) => {
        const error = chrome.runtime.lastError;
        if (speechId !== state.speechId || !state.systemSpeaking) return;
        if (!error && response?.ok) {
          if (response.ended) finish(false);
          return;
        }
        const synth = window.speechSynthesis;
        if (!synth?.speak) return finish(true);
        const utterance = new SpeechSynthesisUtterance(spoken);
        Object.assign(utterance, { lang, rate, volume });
        utterance.onend = () => finish(false);
        utterance.onerror = () => finish(true);
        try {
          state.webSpeech = true;
          synth.speak(utterance);
        } catch { finish(true); }
      });
    }

    function playingStatus(segment) {
      const provider = { chrome: "浏览器翻译", google: "在线翻译", original: "视频字幕", glossary: "术语表", user: "已校对" };
      setStatus("正在配音 · " + (provider[segment.provider] || "字幕翻译"), "sync");
    }

    function playCaption(prepared, segment, video, index) {
      const { buffer, encoded, end } = prepared;
      const offset = root.TingyiSegment.speechStart(buffer);
      const duration = Math.min(buffer.duration, end + 0.18) - offset;
      const vRate = Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1;
      const rate = root.TingyiSegment.speechRate(segment, state.segments[index + 1],
        video.currentTime, duration, vRate, video.duration);
      const finish = () => {
        state.playing = -1;
        state.finished = index;
        if (root.TingyiSegment.indexAt(state.segments, video.currentTime) < 0) unduck();
      };
      // A late network response isn't a seek into the sentence. Start at
      // the first syllable. Media playback keeps the voice pitch when sped up.
      const audio = new Audio(encoded);
      if (offset > 0) audio.currentTime = offset;
      audio.preservesPitch = true;
      audio.volume = state.settings.dubbed / 100;
      audio.playbackRate = rate;
      let started = false;
      let fellBack = false;
      const fallbackToWebAudio = () => {
        if (fellBack || started || state.clip !== audio) return;
        fellBack = true;
        releaseClip(audio);
        state.clip = null;
        if (video.paused || state.buffering) {
          state.playing = -1;
          return;
        }
        // Some hosts disallow data: media. The decoded Web Audio buffer
        // works there without changing the host page's security policy.
        ensureContext();
        const source = state.ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(state.gain);
        source.onended = () => {
          if (state.source !== source) return;
          try { source.disconnect(); } catch { /* already disconnected */ }
          state.source = null;
          state.sourceFit = 0;
          finish();
        };
        state.source = source;
        state.sourceFit = rate / vRate;
        const safeOffset = Math.max(0, Math.min(offset, Math.max(0, buffer.duration - 0.05)));
        const span = Math.max(0.05, Math.min(buffer.duration - safeOffset, end - safeOffset));
        try {
          beginDuck(video);
          source.start(0, safeOffset, span);
          playingStatus(segment);
        } catch {
          source.onended = null;
          try { source.disconnect(); } catch { /* already disconnected */ }
          state.source = null;
          state.sourceFit = 0;
          finish();
        }
      };
      audio.onended = () => {
        if (state.clip !== audio) return;
        releaseClip(audio);
        state.clip = null;
        finish();
      };
      audio.onerror = () => {
        if (state.clip !== audio) return;
        if (!started && buffer) {
          fallbackToWebAudio();
          return;
        }
        releaseClip(audio);
        state.clip = null;
        finish();
      };
      audio.onplaying = () => {
        if (state.clip !== audio) return;
        started = true;
        beginDuck(video);
        playingStatus(segment);
      };
      state.clip = audio;
      state.clipEnd = end;
      state.playing = index;
      state.playedRate = vRate;
      audio.play().catch(() => {
        fallbackToWebAudio();
      });
    }

    function discardEntry(entry) {
      if (!entry) return;
      for (let i = entry.from; i <= entry.to; i++) {
        if (state.cache.get(i) === entry) state.cache.delete(i);
      }
    }

    function enterAt(video) {
      state.finished = -1;
      const index = root.TingyiSegment.indexAt(state.segments, video.currentTime);
      if (index < 0) return;
      const row = state.segments[index];
      const elapsed = video.currentTime - row.start;
      const remaining = row.end - video.currentTime;
      // Do this only on explicit seeks and activation. A late network
      // response or a normal hand-off should never discard an entire line.
      const tail = elapsed > 0.75 && remaining < Math.max(0.6, (row.end - row.start) * 0.3)
        && state.segments[index + 1]?.start - row.end < 1.25;
      const entry = state.cache.get(index);
      if (entry && (entry.from < index || (tail && entry.to > index))) discardEntry(entry);
      if (!tail) return;
      state.finished = index;
      // Retain the translation on screen. Let the remaining original audio
      // play until the next cue, without requesting a voice for this tail.
      const gen = state.gen;
      translateWindow(index).then((result) => {
        if (gen === state.gen && result && !row.correction) {
          row.translated = result.text;
          row.provider = result.provider;
          row.error = result.error;
        }
      }).catch(() => {});
    }

    async function prepareVoice(segment, gen, entry) {
      const video = state.bound;
      const lead = () => (segment.start - (video?.currentTime || 0)) / (video?.playbackRate || 1);
      try {
        return await edgeSpeak(entry.spoken, lead());
      } catch (error) {
        // A connection may drop while preparing a later line, even though
        // the next request succeeds. Retry only once, with ample lead time.
        // Never delay opening playback, retry a rate limit, or add a second
        // request for an expired sentence after navigation or a seek.
        const current = () => video && video === state.bound && gen === state.gen
          && state.cache.get(entry.from) === entry && !video.seeking && !video.ended
          && state.finished < entry.from && state.settings.dubbed;
        if (!current() || lead() < 4 || state.startup?.index === entry.from
          || performance.now() < state.nextVoiceRetry || state.settings.voice.startsWith("kokoro:")
          || !/^(?:连不上语音服务|语音连接被关掉了|1006)$/.test(error?.message)) throw error;
        state.nextVoiceRetry = performance.now() + 12000;
        entry.systemAt = segment.start;
        await wait(350);
        if (!current() || lead() < 3) throw error;
        return edgeSpeak(entry.spoken, lead(), Math.min(4500, lead() * 1000 - 200));
      }
    }

    async function prepare(index, gen, entry) {
      const group = state.segments.slice(index, entry.to + 1);
      const results = await Promise.all(group.map((_, offset) => translateWindow(index + offset)));
      if (gen !== state.gen || state.cache.get(index) !== entry || results.some((item) => !item)) return null;
      if (group.length > 1 && results.some((item) => !item.text)) {
        // A missing translation should only silence its own slot.
        for (let i = index + 1; i <= entry.to; i++) state.cache.delete(i);
        entry.to = index;
        group.length = 1;
      }
      for (const [i, segment] of group.entries()) {
        const result = results[i];
        segment.translated = result.text;
        segment.provider = result.provider;
        segment.error = result.error;
      }
      const segment = group[0];
      if (!segment.translated) return { error: segment.error || "翻译失败，已保留原声" };
      if (!state.settings.dubbed) return { muted: true };
      entry.spoken = root.TingyiDubbing.joinSpeech(group, state.settings.targetLang);
      if (state.settings.voice.startsWith("system:")) return { system: true };
      // A connection may remain open for 15s. If a prefetched request
      // already had several seconds of lead time, don't let that timeout
      // consume the whole line. A completed clip always takes priority.
      const video = state.bound;
      if (video && !state.settings.voice.startsWith("kokoro:")
        && segment.start - video.currentTime >= 3 * video.playbackRate) {
        const slot = group.at(-1).end - segment.start;
        entry.systemAt = segment.start + Math.min(0.35 * video.playbackRate, slot * 0.18);
      }
      try {
        const audio = await prepareVoice(segment, gen, entry);
        if (gen !== state.gen || state.cache.get(index) !== entry) return null;
        ensureContext();
        const buffer = await decodeAudio(audio);
        const format = state.settings.voice.startsWith("kokoro:") ? "wav" : "mpeg";
        return { buffer, end: root.TingyiSegment.speechEnd(buffer), encoded: "data:audio/" + format + ";base64," + audio };
      } catch {
        return { system: true };
      }
    }

    function prefetch(index, gen) {
      const cached = state.cache.get(index);
      if (index < 0 || index >= state.segments.length || (cached && (!cached.retryAt || cached.retryAt > Date.now()))) return;
      discardEntry(cached);
      const end = state.settings.dubbed && state.settings.translationStyle === "natural"
        ? root.TingyiSegment.narrationEnd(state.segments, index) : index;
      const entry = { from: index, to: index, ready: null, retryAt: 0 };
      for (let i = index; i <= end && !state.cache.has(i); i++) {
        state.cache.set(i, entry);
        entry.to = i;
      }
      prepare(index, gen, entry).then((prepared) => {
        if (gen !== state.gen || state.cache.get(index) !== entry) return;
        if (!prepared) {
          discardEntry(entry);
          return;
        }
        entry.ready = prepared;
        if (prepared.error) entry.retryAt = Date.now() + 5000;
      }).catch(() => {
        if (gen !== state.gen || state.cache.get(index) !== entry) return;
        entry.ready = { error: "暂时无法配音，已保留原声" };
        entry.retryAt = Date.now() + 5000;
      });
    }

    function warmWindow(index) {
      // Shorts can seek straight from the final frame to the opening line.
      // Keep a bounded head of already prepared speech for that replay. A
      // different video, edit or voice still invalidates the entire cache.
      const loop = state.bound?.loop || adapter.looping?.();
      for (const key of state.cache.keys()) {
        const entry = state.cache.get(key);
        if (loop && entry.from < 2 && entry.ready && !entry.retryAt) continue;
        if (entry.to < index - 6 || entry.from > index + 8) discardEntry(entry);
      }
      // Cover the next utterance even if one rapid group spans four or
      // more rows. Never open more than two new speech requests per pass.
      let busy = 0, groups = 0;
      for (let i = index; (i < index + 4 || groups < 2) && i < state.segments.length;) {
        if (i > index + 1 && state.segments[i].start - state.bound.currentTime > 18) break;
        prefetch(i, state.gen);
        const entry = state.cache.get(i);
        if (!entry.ready && ++busy === 2) break;
        i = entry.to + 1;
        groups++;
      }
    }

    // Only the very first sentence may briefly hold a playing recording.
    // Never rewind, restart a user-paused video, or block later sentences.
    function endStartup(resume, expired = false) {
      const held = state.startup;
      if (!held) return;
      state.startup = null;
      clearTimeout(held.timer);
      const video = held.video;
      if (!resume || video !== state.bound || video !== adapter.video?.() || !video.paused
        || video.ended || video.seeking || adapter.isAd?.(video) || adapter.videoKey?.() !== held.key
        || Math.abs(video.currentTime - held.time) > 0.2) return;
      // A cold voice request can outlive the entire first line. After the
      // startup budget expires, allow a short grace period on the video
      // clock, then use the existing system fallback before the next cue.
      // Pausing, buffering and an intro before the first line cost no time.
      const first = expired && state.cache.get(held.index);
      if (first?.spoken && !first.ready && !state.settings.voice.startsWith("kokoro:")) {
        const at = Math.max(video.currentTime, state.segments[first.from].start);
        const remaining = state.segments[first.to].end - at;
        first.systemAt = at + Math.min(0.7 * video.playbackRate, 0.25 * remaining);
      }
      video.play().catch(() => {
        if (state.settings.enabled && state.bound === video) setStatus("点击播放器继续", "info");
      });
    }

    function holdStartup(index, video) {
      if (video.paused || video.seeking || video.ended || state.buffering || !state.settings.dubbed
        || !Number.isFinite(video.duration) || video.duration <= 0 || video.readyState < 2
        || adapter.isAd?.(video)) return false;
      const time = video.currentTime;
      video.pause();
      if (!video.paused) return false;
      state.startup = {
        video, time, index, key: state.videoKey,
        restarts: 0, guardUntil: adapter.id === "youtube" && index === -1 ? performance.now() + 1800 : 0,
        timer: setTimeout(() => endStartup(true, true), STARTUP_LIMIT_MS),
      };
      setStatus("正在准备首句 · 播放可跳过");
      return true;
    }

    function waitForFirst(index, video) {
      const ready = state.cache.get(index)?.ready;
      if (state.startup) {
        if (ready || state.startup.index !== index) endStartup(true);
        else setStatus(state.segments[index].translated ? "首句合成中 · 播放可跳过" : "首句翻译中 · 播放可跳过");
        return true;
      }
      // An activation on a paused recording arms this check for the first
      // real play. It must neither consume the wait nor resume by itself.
      if (!state.firstSentence || video.paused || video.seeking || state.buffering) return false;
      state.firstSentence = false;
      return !ready && holdStartup(index, video);
    }

    function startSegment(index, video) {
      if (state.source || state.clip || state.systemSpeaking || state.finished >= index || state.buffering) return;
      const entry = state.cache.get(index);
      const segment = state.segments[entry?.to ?? index];
      const prepared = entry?.ready;
      if (!prepared && entry?.systemAt != null && video.currentTime >= entry.systemAt) {
        delete entry.systemAt;
        speakSystem(entry.spoken, segment, video, entry.to);
        return;
      }
      if (!prepared || prepared.error || prepared.muted) {
        unduck();
        if (prepared?.error) setStatus(prepared.error, "error");
        else if (prepared?.muted) setStatus("仅显示字幕", "info");
        else setStatus(segment.translated ? "正在合成配音…" : "正在翻译字幕…", "info");
        return;
      }
      if (prepared.buffer) {
        ensureContext();
        if (state.ctx.state === "suspended") {
          setStatus("点击播放器以启用声音", "info");
          return;
        }
        playCaption(prepared, segment, video, entry.to);
      } else {
        speakSystem(entry.spoken, segment, video, entry.to);
      }
    }

    function pauseAsr() {
      if (!state.asr) return;
      state.sessionId++;
      state.followBusy = false;
      state.followQueue = [];
      state.asr.stop();
      state.asr = null;
    }

    function restartAsr() {
      pauseAsr();
      state.partial = "";
      state.followQueue = [];
    }

    function ensureAsr(video) {
      if (state.asr || state.mode !== "asr" || !state.settings?.enabled || state.buffering
        || video.paused || video.seeking || video.ended || adapter.isAd?.(video)) return;
      const lang = state.settings.sourceLang === "auto"
        ? (adapter.id === "youtube" && root.TingyiLang.family(state.settings.targetLang) === "zh" ? "en-US" : "")
        : root.TingyiLang.asrCode(state.settings.sourceLang);
      const sessionId = ++state.sessionId;
      const live = () => state.sessionId === sessionId && state.mode === "asr";
      state.asr = root.TingyiASR.start({
        video,
        lang,
        onMode: () => {
          if (!live()) return;
          state.sourceLang = lang;
          setStatus("正在识别视频里的语音。首次要下载模型，会比画面慢一些", "info");
        },
        onWaiting: (text) => {
          if (!live()) return;
          setStatus(text, "info");
        },
        onPartial: (text) => {
          if (!live()) return;
          state.partial = text;
          showSub({ text, translated: "" }, text);
        },
        onFinal: (text, start, end, raw, words) => {
          if (!live()) return;
          const segment = { start, end: Math.max(end, start + 0.4), text, raw: raw || text };
          if (Array.isArray(words) && words.length) segment.words = words;
          state.segments.push(segment);
          state.followQueue.push(segment);
          while (state.followQueue.length > 8) state.followQueue.shift();
          drainFollow();
        },
        onSilence: (text) => {
          if (!live()) return;
          setStatus(text, "error");
        },
        onError: (text) => {
          if (!live()) return;
          setStatus(text, "error");
        },
      });
    }

    async function drainFollow() {
      if (state.followBusy) return;
      state.followBusy = true;
      const sessionId = state.sessionId;
      try {
        while (state.followQueue.length && state.settings?.enabled && state.mode === "asr" && state.sessionId === sessionId) {
          const segment = state.followQueue.shift();
          const result = await translateWindow(state.segments.indexOf(segment));
          if (!result || state.sessionId !== sessionId || !state.settings.enabled) break;
          segment.translated = result.text;
          segment.error = result.error;
          showSub(segment);
          if (!result.text) {
            setStatus(result.error || "翻译失败，已保留原声", "error");
            unduck();
            continue;
          }
          if (state.settings.dubbed) await speakFollow(result.text, sessionId);
        }
      } finally {
        if (sessionId === state.sessionId) state.followBusy = false;
      }
    }

    async function speakFollow(text, sessionId) {
      const video = adapter.video?.();
      const active = () => state.sessionId === sessionId && state.settings.enabled && video
        && !video.paused && !adapter.isAd?.(video) && state.settings.dubbed;
      if (!active()) return;
      setStatus("正在合成配音…", "info");
      if (!state.settings.voice.startsWith("system:")) {
        try {
          ensureContext();
          const buffer = await decodeAudio(await edgeSpeak(text));
          if (!active()) return;
          ensureContext();
          if (state.ctx.state === "suspended") {
            setStatus("点击播放器以启用声音", "info");
            return;
          }
          const vRate = Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1;
          const fit = state.followQueue.length ? 1.3 : 1;
          const source = state.ctx.createBufferSource();
          source.buffer = buffer;
          source.playbackRate.value = Math.min(1.45, fit * vRate);
          source.connect(state.gain);
          beginDuck(video);
          state.source = source;
          state.sourceFit = fit;
          state.playedRate = vRate;
          setStatus("正在配音 · 本机听写", "sync");
          await new Promise((resolve) => {
            source.onended = () => {
              try { source.disconnect(); } catch { /* already disconnected */ }
              if (state.source === source) {
                state.source = null;
                state.sourceFit = 0;
                unduck();
              }
              resolve();
            };
            try {
              source.start();
            } catch {
              source.onended = null;
              try { source.disconnect(); } catch { /* already disconnected */ }
              if (state.source === source) {
                state.source = null;
                state.sourceFit = 0;
                unduck();
              }
              resolve();
            }
          });
          return;
        } catch { /* System speech still works without the online voice. */ }
      }
      if (!active()) return;
      speakSystem(text, null, video);
      while (active() && state.systemSpeaking) await wait(100);
    }

    function tick() {
      const video = adapter.video?.();
      if (!video || !state.settings) return;
      bind(video);
      if (window === window.top && video.clientWidth > 200 && !state.claimedTop) {
        state.claimedTop = true;
        chrome.runtime.sendMessage({ type: "ty-top-video" }).catch(() => {});
      }
      if (!state.settings.enabled) return;
      if (state.videoKey && state.videoKey !== adapter.videoKey?.()) {
        resetMedia();
        state.videoKey = "";
        boot();
        return;
      }
      const unavailable = video.error || video.readyState === 0;
      hideNativeCaptions(video, Boolean(unavailable));
      // Keep the original encoded audio and its pitch-preserving player.
      // Only skip padding after the final detected sound. Do not seek on
      // the video or cut a quiet pause in the middle of a sentence.
      const active = state.clip;
      if (active && !active.paused && !active.seeking && Number.isFinite(active.duration)
        && active.currentTime >= state.clipEnd && active.duration - active.currentTime > 0.08) {
        active.currentTime = active.duration;
      }
      if (unavailable || adapter.isAd?.(video) || video.ended || video.seeking) {
        endStartup(false);
        if (unavailable || !finishingLastLine(video)) stopAudio();
        pauseAsr();
        unduck();
        hideSub();
        return;
      }
      if (!video.paused && !state.buffering && state.clip?.paused && !state.clip.ended) {
        const clip = state.clip;
        clip.play().catch(() => {
          if (state.clip !== clip || video.paused || state.buffering) return;
          stopAudio();
          unduck();
        });
      }
      if (state.mode === "asr") {
        ensureAsr(video);
        return;
      }
      if (!state.segments.length) return;
      const index = root.TingyiSegment.indexAt(state.segments, video.currentTime);
      const next = index < 0 ? root.TingyiSegment.nextIndex(state.segments, video.currentTime)
        : Math.max(index, state.finished + 1);
      if (next < state.segments.length && state.segments[next].start - video.currentTime < 18) warmWindow(next);
      if (index < 0) {
        if (state.startup && next < state.segments.length) waitForFirst(next, video);
        if (!state.source && !state.clip && !state.systemSpeaking) unduck();
        hideSub();
        return;
      }
      showSub(state.segments[index], "", index);
      if (state.finished >= index) return;
      if (waitForFirst(index, video)) return;
      if (!video.paused) startSegment(index, video);
      else if (state.segments[index].translated) setStatus("配音已就绪 · 播放后继续", "info");
    }

    function invalidate(translation = true) {
      state.gen++;
      if (translation) {
        state.session?.close();
        state.session = null;
        state.autoGlossary = null;
        for (const segment of state.segments) {
          delete segment.translated;
          delete segment.error;
        }
      }
      state.cache.clear();
      state.finished = -1;
      state.followQueue = [];
      state.followBusy = false;
      state.partial = "";
      state.sessionId++;
    }

    function resetMedia() {
      if (state.loadAbort) {
        state.loadAbort.abort();
        state.loadAbort = null;
      }
      ui.closeSheet();
      endStartup(true);
      state.firstSentence = false;
      stopAudio();
      pauseAsr();
      unduck();
      hideSub();
      hideNativeCaptions(state.bound, true);
      state.segments = [];
      state.sourceLang = "";
      state.originalLang = "";
      state.skipTranslation = false;
      invalidate();
      state.mode = "idle";
      badge.hidden = true;
    }

    async function loadVideo(key) {
      resetMedia();
      const gen = state.gen;
      const video = adapter.video?.();
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      state.loadAbort = controller;
      setStatus("正在读字幕…", "info");
      // When enabled right at the start, caption discovery itself can use
      // up the whole opening line. Share one deadline with translation/TTS.
      if (video) bind(video);
      const heldEarly = video && video.currentTime < 1.5 && holdStartup(-1, video);
      let loaded = null;
      let captionError = "";
      try {
        loaded = video ? await adapter.loadCues(video, state.settings, controller?.signal) : null;
      } catch (error) {
        captionError = root.TingyiErrors?.friendly(error, "字幕读取失败") || "字幕读取失败";
      } finally {
        if (state.loadAbort === controller) state.loadAbort = null;
      }
      if (gen !== state.gen || key !== adapter.videoKey?.()) {
        endStartup(false);
        return;
      }
      const segments = loaded?.cues?.length ? root.TingyiSegment.segmentCues(loaded.cues) : [];
      if (segments.length) {
        state.segments = segments;
        state.originalLang = loaded.originalLang || "";
        const seen = state.segments;
        loaded.originalTask?.then((cues) => {
          if (!cues?.length || state.segments !== seen) return;
          root.TingyiSegment.alignOriginal(seen, cues);
          tick();
        }).catch(() => {});
        document.documentElement.dataset.tingyiSegments = String(state.segments.length);
        state.sourceLang = loaded.sourceLang || "";
        state.skipTranslation = Boolean(loaded.skipTranslation);
        state.mode = "captions";
        enterAt(video);
        state.firstSentence = !heldEarly && state.finished < 0;
        if (state.startup?.index === -1) {
          const current = root.TingyiSegment.indexAt(state.segments, video.currentTime);
          const next = current >= 0 ? current : root.TingyiSegment.nextIndex(state.segments, video.currentTime);
          // A one-second intro can still be shorter than a cold synthesis.
          // For a long intro the voice can be prepared during playback.
          const lead = (state.segments[next]?.start - video.currentTime) / (video.playbackRate || 1);
          if (state.finished >= 0 || !Number.isFinite(lead) || lead * 1000 > STARTUP_LIMIT_MS) endStartup(true);
          else state.startup.index = next;
        }
        if (!loaded.skipTranslation) warmTranslator(state.sourceLang || "en", navigator.userActivation?.isActive);
        setStatus(loaded.note || "正在准备配音…", "info");
        tick();
        return;
      }
      if (loaded?.cues?.length && !captionError) captionError = "字幕中没有可翻译的对白";
      endStartup(true);
      state.skipTranslation = false;
      if (!root.TingyiASR.available) {
        setStatus(captionError
          ? `字幕读取失败：${captionError}。这个浏览器也没有语音识别`
          : "这个视频没有字幕，而且浏览器不能识别语音", "error");
        return;
      }
      // A missing/temporarily rate-limited YouTube track is not permission
      // to download an ASR model. Keep the native player fully usable.
      if (adapter.id === "youtube") {
        state.mode = "no-captions";
        setStatus(captionError || "未读到字幕，已保留原声", captionError ? "error" : "info");
        return;
      }
      state.mode = "asr";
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
              resetMedia();
              state.videoKey = "";
              if (state.settings?.enabled) {
                const hint = adapter.missingKeyMessage?.();
                if (hint) setStatus(hint, "error");
              }
            }
            continue;
          }
          if (key === state.videoKey && (state.segments.length || state.mode === "asr" || state.mode === "no-captions")) continue;
          if (!adapter.video?.()) {
            if (state.videoKey) resetMedia();
            state.videoKey = "";
            continue;
          }
          if (adapter.isAd?.(adapter.video?.())) {
            if (state.videoKey) resetMedia();
            state.videoKey = "";
            setStatus("广告结束后开始配音");
            continue;
          }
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
        if (!root.TingyiASR.setDuck(state.bound, level) && Math.abs(state.bound.volume - level) > 0.001) {
          state.ignoreVolume += 1;
          state.bound.volume = level;
        }
      }
      if (patch.dubbed != null && state.gain) {
        state.gain.gain.value = Math.min(1, Math.max(0, Number(patch.dubbed) / 100));
        if (state.clip) state.clip.volume = state.gain.gain.value;
      }
      if (patch.subtitleSize != null || patch.subtitlePosition != null || patch.subtitleMode != null) {
        placeOverlays();
        if (patch.subtitleMode === "off") hideSub();
      }
    }

    function react(previous) {
      if (!state.settings.enabled) {
        resetMedia();
        state.videoKey = "";
        setStatus("配音已关闭");
        return;
      }
      const langChanged = previous?.targetLang !== state.settings.targetLang
        || previous?.sourceLang !== state.settings.sourceLang;
      if (!previous?.enabled || langChanged) {
        resetMedia();
        state.videoKey = "";
        boot();
        return;
      }
      const retranslate = previous.translationStyle !== state.settings.translationStyle
        || JSON.stringify(previous.glossary) !== JSON.stringify(state.settings.glossary);
      const mutedChanged = Boolean(previous.dubbed) !== Boolean(state.settings.dubbed);
      const voiceChanged = previous.voice !== state.settings.voice;
      if (retranslate || voiceChanged || mutedChanged) {
        endStartup(true);
        pauseAsr();
        if (retranslate || mutedChanged) {
          stopAudio();
          unduck();
        }
        if (state.mode !== "idle") invalidate(retranslate);
      }
      if (previous.original !== state.settings.original || previous.dubbed !== state.settings.dubbed) {
        preview({ original: state.settings.original, dubbed: state.settings.dubbed });
      }
      if (state.settings.subtitleMode === "off") hideSub();
      tick();
    }

    function acceptSettings(next) {
      const previous = savedSettings;
      // Activation belongs to the current tab. Changing a voice or a slider
      // in one window must never start playing or translating in another.
      const settings = { ...next, enabled: state.settings?.enabled || false };
      if (previous && signature(previous) === signature(settings)) return;
      state.settings = settings;
      savedSettings = settings;
      reflect();
      if (previous) react(previous);
      else {
        setStatus("配音已关闭");
        tick();
      }
    }

    async function apply(patch) {
      try {
        acceptSettings(await root.TingyiSettings.save(patch));
      } catch {
        setStatus("设置保存失败，请刷新页面", "error");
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
        const task = Summarizer.availability(options).then((availability) => {
          // A request for notes must not initiate a large model download.
          return availability === "available" ? Summarizer.create(options) : null;
        }).then((model) => {
          if (!model) {
            if (summaryModelPromise === task) summaryModelPromise = null;
            publishSummary({ state: "unavailable" });
            return null;
          }
          publishSummary({ state: "ready" });
          return model;
        }).catch((error) => {
          const message = error?.message || String(error);
          publishSummary({ state: "error", error: message });
          if (summaryModelPromise === task) summaryModelPromise = null;
          return null;
        });
        summaryModelPromise = task;
      } catch (error) {
        const message = error?.message || String(error);
        publishSummary({ state: "error", error: message });
        summaryModelPromise = null;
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
          let timeoutId = 0;
          const timeoutPromise = new Promise((resolve) => {
            timeoutId = setTimeout(() => {
              if (summaryStatus.state !== "summarized" && summaryStatus.state !== "ready") {
                publishSummary({ state: "timeout", availability: availability || "", error: "本机摘要模型 180 秒内没有下载完" });
              }
              resolve(null);
            }, 180000);
          });
          let ready = null;
          try {
            ready = await Promise.race([summaryModelPromise, timeoutPromise]);
          } finally {
            clearTimeout(timeoutId);
          }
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
        let summary = "";
        try {
          summary = await summarizeText(summarizer, text);
        } finally {
          summarizer.destroy?.();
        }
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
      const source = state.sourceLang || "auto";
      const sameLang = Boolean(state.sourceLang && !root.TingyiLang.isAuto(state.sourceLang) && root.TingyiLang.sameLanguage(state.sourceLang, target));
      if (!study?.ok || state.skipTranslation || sameLang) return;
      const pieces = [study.overview];
      study.chapters.forEach((chapter) => {
        pieces.push(chapter.title);
        chapter.bullets.forEach((bullet) => pieces.push(bullet));
      });
      const translated = await translateStudyLines(pieces, source);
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
      const targetFamily = root.TingyiLang.family(target);
      if (targetFamily !== "zh" && targetFamily !== "zh-hant") return;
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
          .filter((segment) => segment.start >= chapter.start - 0.05 && segment.end <= chapter.end + 0.05)
          .map((segment) => segment.source)
          .filter(Boolean);
        if (!source.length) continue;
        const translated = await translateStudyLines(source, state.sourceLang || "auto");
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

    async function chapterTranslatedLines(chapter, segments, sourceLang) {
      const rows = segments
        .filter((segment) => segment.start >= chapter.start - 0.05 && segment.end <= chapter.end + 0.05)
        .map((segment) => ({
          source: root.TingyiNotes.stripMarkers(segment.source),
          cached: root.TingyiNotes.stripMarkers(segment.translated || ""),
        }))
        .filter((item) => item.source || item.cached);
      if (!rows.length) return [];
      const missingIndices = [];
      const missingTexts = [];
      rows.forEach((item, index) => {
        if (!item.cached && item.source) {
          missingIndices.push(index);
          missingTexts.push(item.source);
        }
      });
      const fetched = missingTexts.length ? await translateStudyLines(missingTexts, sourceLang) : [];
      const translatedLines = rows.map((item) => item.cached || item.source);
      missingIndices.forEach((rowIndex, fetchIndex) => {
        if (fetched[fetchIndex]) translatedLines[rowIndex] = fetched[fetchIndex];
      });
      return translatedLines;
    }

    async function currentStudy() {
      // Chapter buttons have to appear before a full-video translation returns.
      // Lines already dubbed use that wording. The rest stay on the caption text.
      const meaningScores = new Map();
      try {
        const pairs = [];
        for (let index = 1; index < state.segments.length; index += 1) {
          const previous = state.segments[index - 1];
          const current = state.segments[index];
          if (current.start - previous.end >= 12) continue;
          pairs.push([previous.text, current.text]);
        }
        if (pairs.length && pairs.length <= 240) {
          const scored = await Promise.race([
            chrome.runtime.sendMessage({ type: "topics", pairs }),
            wait(3500).then(() => null),
          ]);
          (scored?.scores || []).forEach((score, index) => {
            const pair = pairs[index];
            if (pair && Number.isFinite(score)) meaningScores.set(`${pair[0]}\n${pair[1]}`, score);
          });
        }
      } catch { /* lexical grouping still runs */ }
      const segments = state.segments.map((segment) => ({
        start: segment.start,
        end: segment.end,
        text: segment.correction || segment.translated || segment.text,
        translated: segment.correction || segment.translated || "",
        source: segment.text,
      }));
      if (!state.autoGlossary && state.settings?.translationStyle === "natural" && state.settings?.targetLang === "zh-CN") {
        const excerpt = state.segments.map((segment) => segment.text).join(" ");
        state.autoGlossary = root.TingyiDubbing.topicTerms(excerpt, excerpt);
      }
      const study = root.TingyiNotes.buildStudy(segments, activeGlossary(), (left, right) => {
        const score = meaningScores.get(`${left}\n${right}`);
        return typeof score === "number" && score >= 0.08;
      });
      if (!study.ok) return study;
      const polishing = polishTranscript(segments.map((segment) => ({ text: segment.source })));
      const extra = summaryModelPromise
        ? await polishing
        : await Promise.race([polishing, wait(1200).then(() => "")]);
      const target = state.settings?.targetLang || "zh-CN";
      const studySource = state.sourceLang || "auto";
      const sameSource = Boolean(state.sourceLang && !root.TingyiLang.isAuto(state.sourceLang) && root.TingyiLang.sameLanguage(state.sourceLang, target));
      const canTranslate = !state.skipTranslation && !sameSource;
      if (!extra) {
        // Free path: translate every caption line in each chapter into the
        // target language, then condense. Field-only translation left English
        // titles and dropped oven/cooling details after a stiff rewrite.
        if (canTranslate) {
          for (const chapter of study.chapters) {
            const translatedLines = await chapterTranslatedLines(chapter, segments, studySource);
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
        const title = adapter.title?.() || document.title?.replace(/\s+[-|].*$/, "").trim() || "听译笔记";
        return { ...study, title, markdown: root.TingyiNotes.toMarkdown(study, title) };
      }
      if (extra) {
        let summary = extra.replace(/^#+\s*/gm, "").trim().slice(0, 1200);
        if (!root.TingyiLang.sameLanguage("en", target)) {
          const bodies = summary.split("\n").map((line) => line.replace(/^- /, "").trim()).filter(Boolean);
          const translated = await translateStudyLines(bodies, "en");
          summary = root.TingyiNotes.stripMarkers(root.TingyiNotes.withTranslatedSummary(summary, translated));
        }
        study.modelOverview = summary;
        study.method = "summarizer";
      }
      let rewritten = 0;
      if (canTranslate) {
        for (const chapter of study.chapters) {
          const translatedLines = await chapterTranslatedLines(chapter, segments, studySource);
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
      }
      if (rewritten) study.chapterMethod = "summarizer";
      if (canTranslate) await repairEnglishChapters(study, segments);
      if (study.method === "summarizer") {
        const modelOverview = study.modelOverview;
        root.TingyiNotes.fluentChapters(study);
        root.TingyiNotes.condenseStudy(study);
        study.method = "summarizer";
        study.overview = root.TingyiNotes.overviewFrom(study.chapters) || modelOverview || study.overview;
        study.excerpt = "";
      }
      const title = adapter.title?.() || document.title?.replace(/\s+[-|].*$/, "").trim() || "听译笔记";
      return { ...study, title, markdown: root.TingyiNotes.toMarkdown(study, title) };
    }

    function seekTo(time) {
      const video = adapter.video?.();
      if (!video) return;
      video.currentTime = time;
      if (video.paused) video.play().catch(() => {});
      ui.closeSheet();
    }

    function toggle() {
      if (!state.settings) return;
      const previous = savedSettings;
      const enabled = !state.settings.enabled;
      if (enabled) ensureContext();
      state.settings = { ...state.settings, enabled };
      savedSettings = state.settings;
      reflect();
      react(previous);
    }

    button.addEventListener("mouseenter", () => {
      if (ui.sheet && !ui.sheet.hidden) return;
      openPanel();
    });
    button.addEventListener("mouseleave", scheduleClose);
    panel.addEventListener("mouseenter", () => clearTimeout(closeTimer));
    panel.addEventListener("mouseleave", scheduleClose);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggle();
      closePanel();
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        if (ui.sheet && !ui.sheet.hidden) ui.closeSheet();
        openPanel();
        panel.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
      }
    });
    toolsButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closePanel();
      ui.open("menu");
      placeOverlays();
    });

    const allowPlay = () => { if (state.startup) state.startup.guardUntil = 0; };
    window.addEventListener("pointerdown", allowPlay, { ...events, capture: true });
    window.addEventListener("keydown", allowPlay, { ...events, capture: true });
    document.addEventListener("pointerdown", (event) => {
      if (panel.contains(event.target) || button.contains(event.target) || toolsButton.contains(event.target)
        || ui.sheet?.contains(event.target)) return;
      if (!panel.hidden) closePanel();
      ui.closeSheet();
    }, events);
    document.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && (!panel.hidden || !ui.sheet?.hidden)) {
        event.stopPropagation();
        if (!ui.dismiss?.()) closePanel();
        return;
      }
      if (event.key !== "D" && event.key !== "d") return;
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.composedPath?.()[0] || event.target;
      const tag = target?.tagName;
      const isTextInput = tag === "INPUT"
        && /^(?:text|search|url|tel|email|password|number|date|time|datetime-local|month|week)$/i.test(target.type || "text");
      if (isTextInput || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable || !adapter.video?.()) return;
      event.preventDefault();
      event.stopPropagation();
      toggle();
    }, { ...events, capture: true });

    function signature(settings) {
      if (!settings) return "";
      return JSON.stringify([
        settings.enabled, settings.sourceLang, settings.targetLang, settings.gender, settings.voice,
        settings.original, settings.dubbed, settings.subtitleMode, settings.subtitleSize,
        settings.subtitlePosition, settings.glossary, settings.translationStyle,
      ]);
    }

    function onSettings(changes, area) {
      if (area !== "local") return;
      if (changes.tingyiVoiceHealth) {
        root.TingyiLang.loadVoiceHealth(changes.tingyiVoiceHealth.newValue);
        if (state.settings) reflect();
      }
      if (!changes[root.TingyiSettings.KEY]) return;
      acceptSettings(root.TingyiSettings.normalize(changes[root.TingyiSettings.KEY].newValue));
    }
    chrome.storage.onChanged.addListener(onSettings);

    function onMessage(message, _sender, sendResponse) {
      if (message?.type === "ty-stop-frames" && window !== window.top) api.stop();
      if (message?.type === "system-tts-finished" && message.speechId === state.speechId && !state.webSpeech) {
        state.finishSpeech?.(message.outcome === "error");
      }
      if (!["tingyi-enable", "tingyi-disable", "tingyi-status"].includes(message?.type)) return;
      const hasVideo = Boolean(adapter.video?.() && adapter.videoKey?.());
      if (!state.settings || !hasVideo) return;
      if (message.type !== "tingyi-status" && state.settings.enabled !== (message.type === "tingyi-enable")) toggle();
      sendResponse({
        ok: true, enabled: state.settings.enabled, status: state.lastStatus, kind: state.statusKind,
        mode: state.mode, skipTranslation: state.skipTranslation, sourceLang: state.sourceLang,
      });
    }
    chrome.runtime.onMessage.addListener(onMessage);

    function isOwnNode(node) {
      if (!node) return false;
      const el = node.nodeType === 1 ? node : node.parentElement;
      if (!el) return false;
      return panel.contains(el) || sub.contains(el) || badge.contains(el)
        || button.contains(el) || toolsButton.contains(el) || Boolean(ui.sheet?.contains(el));
    }

    let queued = false;
    let placeTimer = 0;
    const observer = new MutationObserver((records) => {
      if (queued) return;
      if (records.every((record) => isOwnNode(record.target)
        || (record.type === "childList"
          && [...record.addedNodes, ...record.removedNodes].every(isOwnNode)))) return;
      queued = true;
      placeTimer = setTimeout(() => {
        queued = false;
        placeTimer = 0;
        if (!lifetime.signal.aborted) placeOverlays();
      }, 250);
    });

    let tickTimer = 0;
    function syncTickTimer() {
      if (state.settings?.enabled && !lifetime.signal.aborted) {
        if (!tickTimer) tickTimer = setInterval(tick, 80);
      } else if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = 0;
      }
    }

    const api = {
      openPanel,
      toggle,
      stop() {
        resetMedia();
        lifetime.abort();
        state.videoEvents?.abort();
        state.videoEvents = null;
        if (state.bound) {
          videoResize?.unobserve(state.bound);
          state.bound = null;
        }
        videoResize?.disconnect();
        clearInterval(bootTimer);
        clearInterval(tickTimer);
        tickTimer = 0;
        clearTimeout(closeTimer);
        clearTimeout(placeTimer);
        placeTimer = 0;
        queued = false;
        clearTimeout(state.statusTimer);
        chrome.runtime.onMessage.removeListener(onMessage);
        chrome.storage.onChanged.removeListener(onSettings);
        observer.disconnect();
        for (const task of translators.values()) {
          task.then((translator) => translator?.destroy?.()).catch(() => {});
        }
        translators.clear();
        if (summaryModelPromise) {
          summaryModelPromise.then((model) => model?.destroy?.()).catch(() => {});
          summaryModelPromise = null;
        }
        if (state.ctx) {
          try { state.ctx.close?.(); } catch { /* already closed */ }
          state.ctx = null;
          state.gain = null;
        }
        ui.destroy?.();
        button.remove();
        toolsButton.remove();
        panel.remove();
        sub.remove();
        badge.remove();
        root.__tingyiEngine = null;
      },
    };

    adapter.injectHooks?.();
    const bootTimer = setInterval(() => {
      if (!state.bound) tick();
      const key = adapter.videoKey?.() || "";
      if (state.settings?.enabled && key !== state.videoKey) boot();
    }, 400);
    window.addEventListener("resize", placeOverlays, events);
    document.addEventListener("fullscreenchange", placeOverlays, events);
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) {
        stopAudio();
        pauseAsr();
        unduck();
      } else {
        api.stop();
      }
    }, events);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    chrome.storage.local.get("tingyiVoiceHealth")
      .catch(() => ({}))
      .then((stored) => {
        root.TingyiLang.loadVoiceHealth(stored?.tingyiVoiceHealth);
        return root.TingyiSettings.load();
      })
      .then((settings) => {
        if (lifetime.signal.aborted) return;
        const voice = root.TingyiLang.voiceFor(settings);
        acceptSettings(voice === settings.voice ? settings : { ...settings, voice });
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
