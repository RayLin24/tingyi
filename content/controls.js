(function (root) {
  const paths = {
    mark: '<path d="M5 5.8v12.4M8.5 3.5v17M9 6a6 6 0 0 1 0 12M14 3.2a10 10 0 0 1 0 17.6" stroke-width="2.3"/>',
    folder: '<path d="M3 7V5.5A1.5 1.5 0 0 1 4.5 4H10l2 2h7a2 2 0 0 1 2 2v1M3 7v11a2 2 0 0 0 2 2h13.5a2 2 0 0 0 2-1.6L22 10H7.5L5 19"/>',
    x: '<path d="M6 6l12 12M6 18 18 6"/>',
    back: '<path d="m14 5-7 7 7 7"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    check: '<path d="m5 12 4 4L19 6" stroke-width="2.3"/>',
    wave: '<path d="M2 10v4m4-8v12m4-15v18m4-13v8m4-11v14m4-9v4" stroke-width="2"/>',
    mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v3m-3 0h6"/>',
    adjust: '<path d="M3 7h5m4 0h9M3 17h10m4 0h4"/><circle cx="10" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
    speaker: '<path d="M3 9h4l5-4v14l-5-4H3zm13-.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>',
    play: '<path d="m7 5 11 7-11 7z" fill="currentColor" stroke-width="1.4"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="3" stroke="none" fill="currentColor"/>',
    subs: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="M6.5 11h2m3 0h6m-11 4h6m3 0h2"/>',
    terms: '<path d="M12 6C8 4 5 4 2 4.8v14c3-1 6-1 10 1 4-2 7-2 10-1v-14C19 4 16 4 12 6Zm0 0v14"/>',
    translate: '<path d="M3 6h12M9 3v3m3 0q-1 8-9 11m3-8q1 4 6 6m0 6 5-12 5 12m-8-4h6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5"/>',
    pencil: '<path d="m16 4 4 4M4 20l4-1L21 6l-4-4L4 15z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  };

  function icon(name) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
  }

  const modes = [["off", "关"], ["original", "原文"], ["translation", "译文"], ["bilingual", "双语"]];
  const names = new Intl.DisplayNames(["zh-CN"], { type: "language" });
  function label(code) {
    if (code === "auto") return "自动识别";
    const fixed = { "zh-CN": "简体中文", "zh-TW": "繁体中文", "zh-HK": "粤语", "en-US": "英语（美国）", "en-GB": "英语（英国）" };
    if (fixed[code]) return fixed[code];
    try { return names.of(code) || root.TingyiLang.labelOf(code); }
    catch { return root.TingyiLang.labelOf(code); }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(text, className, action, glyph) {
    const node = el("button", className);
    node.type = "button";
    if (glyph) node.innerHTML = icon(glyph);
    if (text) node.append(document.createTextNode(text));
    node.addEventListener("click", action);
    return node;
  }

  function mount(container, options) {
    const popup = options.variant === "popup";
    container.classList.add("ty-card", popup ? "ty-popup" : "ty-overlay");
    const pick = (key, title) => '<button type="button" class="ty-select" data-' + key + ' aria-label="' + title + '" aria-expanded="false"><b></b>' + icon("down") + '</button>';
    const range = (key, name, min, max, glyph) => '<label class="ty-slider ty-' + key + '"><span>' + (glyph ? icon(glyph) : "") + name + '</span><input data-' + key + ' aria-label="' + name + '" type="range" min="' + min + '" max="' + max + '" step="1"><b data-' + key + '-label></b></label>';
    container.innerHTML = [
      '<div class="ty-main">',
      '<header class="ty-head"><span class="ty-mark">' + icon("mark") + '</span><strong>听译</strong>',
      '<span class="ty-status" data-status-line role="status"><i data-dot></i><span data-status-text>准备中</span></span>',
      popup ? '<button type="button" class="ty-link" data-local>' + icon("folder") + '本地视频</button>'
        : '<button type="button" class="ty-switch" data-dub aria-label="配音开关" aria-pressed="false"></button>' +
          '<button type="button" class="ty-icon" data-close aria-label="关闭面板">' + icon("x") + '</button>',
      '</header>',
      popup ? '<button type="button" class="ty-action" data-dub><span data-action-icon>' + icon("wave") + '</span><strong data-action-text>开始配音</strong><kbd>Shift + D</kbd></button>' : '',
      '<div class="ty-fine" data-fine role="status" hidden></div>',
      '<section class="ty-langs"><div><span>原视频语言</span>' + pick("source", "原视频语言") + '</div>' + icon("arrow") + '<div><span>配音语言</span>' + pick("target", "配音语言") + '</div></section>',
      '<section class="ty-voice">',
      popup ? '<div class="ty-row"><span class="ty-label">配音音色</span>' +
        '<div class="ty-seg" role="group" aria-label="选择声音"><button type="button" data-gender="female">女声</button><button type="button" data-gender="male">男声</button></div></div>' : '',
      '<div class="ty-row ty-voice-row">' + (popup ? '' : '<span class="ty-label">' + icon("mic") + '音色</span>') + pick("voice", "选择音色"),
      '<button type="button" class="ty-audition" data-preview aria-label="试听音色">' + icon("play") + '试听</button></div></section>',
      '<section class="ty-mix">' + range("original", "原声", 0, 100, "speaker") + range("dubbed", "配音", 0, 100, "wave") + '</section>',
      '<section class="ty-captions"><div class="ty-row"><span class="ty-label">' + icon("subs") + '字幕</span>',
      '<div class="ty-seg" role="group" aria-label="字幕模式">',
      ...modes.map(([value, text]) => '<button type="button" data-mode="' + value + '">' + text + '</button>'),
      '</div>',
      popup ? '' : '<button type="button" class="ty-icon ty-adjust" data-adjust aria-expanded="false" aria-label="字幕字号和位置" title="字幕字号和位置">' + icon("adjust") + '</button>',
      '</div><div class="ty-sliders" data-sliders>' + range("size", "字号", 12, 40) + range("pos", "位置", 0, 40) + '</div></section>',
      '<footer class="ty-foot"><button type="button" data-style aria-expanded="false" aria-haspopup="dialog" aria-label="翻译偏好">' + icon("translate") + '<span></span>' + icon("down") + '</button>',
      '<button type="button" data-open="glossary">' + icon("terms") + '术语表' + icon("right") + '</button></footer>',
      popup ? '<div class="ty-pref-io"><button type="button" data-export>导出设置</button><button type="button" data-import>导入设置</button><input data-import-file type="file" accept="application/json,.json" hidden></div>' : '',
      '</div><div class="ty-pop" data-pop role="dialog" aria-modal="true" hidden></div><div class="ty-sheet" data-sheet role="dialog" aria-modal="true" hidden></div>',
    ].join("");
    const $ = (selector) => container.querySelector(selector);
    const main = $(".ty-main");
    const pop = $("[data-pop]");
    const sheet = $("[data-sheet]");
    const statusNode = $("[data-status-line]");
    const audition = $("[data-preview]");
    const action = $("[data-dub]");
    const adjust = $("[data-adjust]");
    const ranges = [
      ["original", "original", "%"], ["dubbed", "dubbed", "%"],
      ["size", "subtitleSize", " px"], ["pos", "subtitlePosition", "%"],
    ];
    let settings = { ...root.TingyiLang.DEFAULTS };
    let lastTrigger = null;
    let lastSheetFocus = null;
    let activeSheetSync = null;
    let sheetVersion = 0;
    let previewId = 0;
    let previewButton = null;
    let previewTimer = 0;
    let previewSavedStatus = null;
    let previewRestoreTimer = 0;
    let audio = null;
    let playingSystem = false;
    let currentStatus = ["配音已关闭", "info"];

    function setStatus(text, kind = "info", fromPreviewFail = false) {
      if (!fromPreviewFail) {
        clearTimeout(previewRestoreTimer);
        previewRestoreTimer = 0;
        previewSavedStatus = null;
      }
      currentStatus = [text, kind];
      const status = $("[data-status-text]");
      const short = !popup && text && text.replace(/^配音已就绪 · 播放后继续$/, "就绪 · 等待播放")
        .replace(/^正在配音 · /, "配音中 · ").replace(/^广告结束后开始配音$/, "等待广告结束");
      status.textContent = short || text || "已就绪";
      status.title = text || "";
      statusNode.dataset.kind = kind;
      if (!sheet.hidden) {
        const mirror = sheet.querySelector("[data-sheet-status]");
        if (mirror && text) {
          mirror.textContent = text;
          mirror.dataset.kind = kind;
          mirror.hidden = false;
        }
      }
    }

    function setAction(enabled, customText) {
      if (!popup) action.setAttribute("aria-pressed", String(enabled));
      action.classList.toggle("is-on", enabled);
      if (!popup) {
        action.title = (enabled ? "停止配音" : "开始配音") + " (Shift+D)";
        return;
      }
      $("[data-action-text]").textContent = customText || (enabled ? "停止配音" : "开始配音");
      $("[data-action-icon]").innerHTML = icon(enabled ? "stop" : "wave");
    }

    function paint(key, value, unit) {
      const input = $("[data-" + key + "]");
      input.value = String(value);
      input.setAttribute("aria-valuetext", value + unit);
      input.style.setProperty("--pct", ((value - input.min) / (input.max - input.min)) * 100 + "%");
      $("[data-" + key + "-label]").textContent = value + unit;
    }

    function update(next) {
      if (settings.voice !== next.voice) stopPreview();
      settings = next;
      if (!popup) setAction(settings.enabled);
      const voice = root.TingyiLang.findVoice(settings.voice);
      const values = { source: label(settings.sourceLang), target: label(settings.targetLang), voice: voice ? root.TingyiLang.voiceLabel(voice) : settings.voice.replace(/^system:/, "") };
      Object.entries(values).forEach(([key, value]) => {
        const trigger = $("[data-" + key + "]");
        trigger.querySelector("b").textContent = value;
        trigger.title = value;
      });
      container.querySelectorAll("[data-gender], [data-mode]").forEach((node) => {
        const gender = node.dataset.gender;
        const on = gender ? gender === settings.gender : node.dataset.mode === settings.subtitleMode;
        node.setAttribute("aria-pressed", String(on));
        if (gender) node.disabled = !root.TingyiLang.byCode(settings.targetLang).voices.some((item) => item.gender === gender);
      });
      $("[data-style] span").textContent = settings.translationStyle === "literal" ? "原句翻译" : "自然配音";
      if (adjust) {
        adjust.disabled = settings.subtitleMode === "off";
        if (settings.subtitleMode === "off") adjust.setAttribute("aria-expanded", "false");
      }
      $("[data-sliders]").hidden = settings.subtitleMode === "off" || (!popup && adjust.getAttribute("aria-expanded") !== "true");
      for (const [key, field, unit] of ranges) paint(key, settings[field], unit);
      if (!sheet.hidden) activeSheetSync?.();
    }

    function focusablesIn(dialog) {
      return [...dialog.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )].filter((node) => !node.closest("[hidden]") && (node.offsetParent !== null || node === document.activeElement));
    }

    function trapTab(dialog, event) {
      if (event.key !== "Tab" || dialog.hidden) return;
      const items = focusablesIn(dialog);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    function closePop() {
      if (pop.hidden) return;
      stopPreview();
      pop.hidden = true;
      pop.replaceChildren();
      main.inert = false;
      lastTrigger?.setAttribute("aria-expanded", "false");
      if (lastTrigger?.isConnected) lastTrigger.focus({ preventScroll: true });
      lastTrigger = null;
    }

    function closeSheet() {
      if (sheet.hidden) return;
      sheetVersion++;
      activeSheetSync = null;
      sheet.hidden = true;
      sheet.replaceChildren();
      main.inert = false;
      const target = lastSheetFocus;
      lastSheetFocus = null;
      if (target?.isConnected && !(container.hidden && container.contains(target))) {
        target.focus({ preventScroll: true });
      } else {
        options.onSheetClosed?.();
      }
      options.onPlace?.();
    }

    function dismiss() {
      if (!pop.hidden) closePop();
      else if (!sheet.hidden) closeSheet();
      else return false;
      return true;
    }

    function heading(host, title, back) {
      const header = el("div", "ty-subhead");
      const goBack = button("", "ty-icon", back, "back");
      goBack.setAttribute("aria-label", "返回");
      header.append(goBack, el("strong", "", title));
      host.append(header);
      return header;
    }

    function openPop(trigger, title) {
      stopPreview();
      closeSheet();
      lastTrigger = trigger;
      trigger.setAttribute("aria-expanded", "true");
      main.inert = true;
      pop.setAttribute("aria-label", title);
      pop.hidden = false;
      pop.replaceChildren();
      return heading(pop, title, closePop);
    }

    function choice(text, detail, on, choose) {
      const node = button("", "ty-choice", () => { choose(); closePop(); });
      node.setAttribute("aria-pressed", String(on));
      const group = el("span", "");
      group.append(el("b", "", text));
      if (detail) group.append(el("small", "", detail));
      if (on) node.innerHTML = icon("check");
      node.prepend(group);
      return node;
    }

    function selectVoice(voice, locale) {
      options.onChange?.({ targetLang: locale, voice: voice.id, gender: voice.gender });
    }

    function picker(kind) {
      const titles = { source: "原视频语言", target: "配音语言", voice: "配音音色" };
      const head = openPop($("[data-" + kind + "]"), titles[kind]);
      const searchBar = el("div", "ty-search");
      searchBar.innerHTML = icon("search");
      const search = el("input", "");
      search.type = "search";
      search.placeholder = kind === "voice" ? "搜索全部音色或语言" : "搜索语言或地区";
      search.setAttribute("aria-label", search.placeholder);
      searchBar.append(search);
      const list = el("div", "ty-list");
      const languages = root.TingyiLang.LANGUAGES;
      const active = kind === "source" ? settings.sourceLang : settings.targetLang;
      const namesFor = (item) => [label(item.code), item.label, item.english, item.native, item.code].join(" ").toLowerCase();
      const itemFor = (item) => choice(label(item.code), item.native || item.english, active === item.code, () => {
        if (kind === "source") return options.onChange?.({ sourceLang: item.code });
        if (item.code === active) return;
        selectVoice(item.voices.find((v) => v.gender === settings.gender) || item.voices[0], item.code);
      });
      const count = el("small", "");
      head.append(count);
      function draw() {
        const q = search.value.trim().toLowerCase();
        if (previewButton && previewButton !== audition) stopPreview();
        list.replaceChildren();
        const fragment = document.createDocumentFragment();
        if (kind === "voice") {
          const current = root.TingyiLang.byCode(settings.targetLang);
          const locales = q ? [current, ...languages.filter((l) => l !== current)] : [current];
          for (const item of locales) {
            const voices = item.voices.filter((v) => !q
              || (namesFor(item) + " " + root.TingyiLang.voiceLabel(v).toLowerCase() + " " + v.id.toLowerCase()).includes(q));
            const group = (v) => v.system ? 2 : v.gender === settings.gender ? 0 : 1;
            voices.sort((a, b) => group(a) - group(b));
            if (voices.length) fragment.append(el("div", "ty-kicker", label(item.code)));
            for (const voice of voices) {
              const unavailable = Boolean(root.TingyiLang.voiceFailed?.(voice.id));
              const gender = unavailable ? "暂不可用" : voice.system ? "系统" : voice.gender === "female" ? "女声" : "男声";
              const baseName = voice.system ? voice.name : (voice.region ? `${voice.name} · ${voice.region}` : voice.name);
              const row = el("div", "ty-voice-item");
              const listen = button("", "ty-icon ty-listen", () => previewVoice(listen, voice.id, item.code), "play");
              listen.title = "试听" + voice.name;
              listen.setAttribute("aria-label", listen.title);
              if (unavailable) listen.disabled = true;
              const pickBtn = choice(baseName, gender, voice.id === settings.voice, () => {
                if (unavailable) return;
                selectVoice(voice, item.code);
              });
              if (unavailable) pickBtn.disabled = true;
              row.append(pickBtn, listen);
              fragment.append(row);
            }
          }
        } else {
          if (kind === "source" && (!q || "自动识别 自动检测 auto".includes(q))) {
            fragment.append(choice("自动识别", "根据视频字幕判断", active === "auto", () => options.onChange?.({ sourceLang: "auto" })));
          }
          const popular = ["zh-CN", "en-US", "ja-JP", "ko-KR", "zh-TW", "zh-HK", "en-GB", "fr-FR", "es-ES", "de-DE"];
          const matches = languages.filter((l) => !q || namesFor(l).includes(q));
          const groups = q ? [["搜索结果", matches]] : [
            ["常用语言", popular.map((code) => root.TingyiLang.byCode(code))],
            ["其他语言", matches.filter((item) => !popular.includes(item.code))],
          ];
          for (const [title, items] of groups) {
            if (items.length) fragment.append(el("div", "ty-kicker", title));
            items.forEach((item) => fragment.append(itemFor(item)));
          }
        }
        const hits = fragment.querySelectorAll(".ty-choice").length;
        count.textContent = hits + (kind === "voice" ? " 个音色" : " 项");
        if (!hits) fragment.append(el("p", "ty-empty", "没有匹配结果，试试其他关键词"));
        list.append(fragment);
        list.scrollTop = 0;
      }
      pop.append(searchBar, list);
      search.addEventListener("input", draw);
      search.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          list.querySelector("button:not(:disabled)")?.focus();
        }
        if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) {
          list.querySelector(".ty-choice:not(:disabled)")?.click();
        }
      });
      list.addEventListener("keydown", (event) => {
        if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        const target = event.target;
        if (event.key === "ArrowRight") {
          const listen = target.closest(".ty-voice-item")?.querySelector(".ty-listen:not(:disabled)");
          if (listen && target !== listen) {
            event.preventDefault();
            listen.focus();
          }
          return;
        }
        if (event.key === "ArrowLeft") {
          const pickBtn = target.closest(".ty-voice-item")?.querySelector(".ty-choice:not(:disabled)");
          if (pickBtn && target !== pickBtn) {
            event.preventDefault();
            pickBtn.focus();
          }
          return;
        }
        const choices = [...list.querySelectorAll(".ty-choice:not(:disabled)")];
        if (!choices.length) return;
        const current = target.closest(".ty-choice") || target.closest(".ty-voice-item")?.querySelector(".ty-choice:not(:disabled)");
        const idx = choices.indexOf(current);
        if (event.key === "ArrowDown") {
          event.preventDefault();
          const next = choices[Math.min(choices.length - 1, idx + 1)] || choices[0];
          next.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          if (idx <= 0) search.focus();
          else choices[idx - 1].focus();
        }
      });
      draw();
      if (kind === "voice") {
        root.TingyiLang.attachSystemVoices().then((added) => {
          if (Array.isArray(added) && added.length && list.isConnected) draw();
        });
      }
      search.focus({ preventScroll: true });
    }

    function showStyle() {
      openPop($("[data-style]"), "翻译偏好");
      const list = el("div", "ty-list ty-preferences");
      list.append(
        choice("自然配音", "英译简中时减少口头填充词，结合相邻字幕处理术语和常见习语。", settings.translationStyle === "natural", () => options.onChange?.({ translationStyle: "natural" })),
        choice("原句翻译", "按原句翻译，保留口语停顿和原词。仍会应用你的术语表。", settings.translationStyle === "literal", () => options.onChange?.({ translationStyle: "literal" })),
        el("p", "ty-note", "优先使用视频自带的目标语言字幕。需要翻译时先用浏览器翻译，不可用时将字幕文本发送给在线翻译。在线音色会将配音文本发送给语音服务。"),
      );
      pop.append(list);
      list.querySelector('[aria-pressed="true"]')?.focus();
    }

    let previewCtx = null;
    let previewSource = null;

    function stopPreview() {
      previewId++;
      clearTimeout(previewTimer);
      previewTimer = 0;
      if (audio) { audio.pause(); audio = null; }
      if (previewSource) {
        try { previewSource.onended = null; previewSource.stop(); } catch { /* already stopped */ }
        previewSource = null;
      }
      if (playingSystem) chrome.runtime.sendMessage({ type: "system-tts-stop" }).catch(() => {});
      playingSystem = false;
      if (previewButton) {
        previewButton.dataset.playing = "";
        previewButton.innerHTML = icon("play") + (previewButton === audition ? "试听" : "");
        previewButton.setAttribute("aria-label", previewButton.title || "试听音色");
        previewButton = null;
      }
    }

    async function playPreviewBuffer(base64, id) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error("no AudioContext");
      if (!previewCtx || previewCtx.state === "closed") previewCtx = new Ctx();
      if (previewCtx.state === "suspended") await previewCtx.resume();
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const decoded = await previewCtx.decodeAudioData(bytes.buffer.slice(0));
      if (id !== previewId) return;
      const source = previewCtx.createBufferSource();
      const gain = previewCtx.createGain();
      gain.gain.value = 0.85;
      source.buffer = decoded;
      source.connect(gain);
      gain.connect(previewCtx.destination);
      source.onended = () => {
        if (previewSource === source) previewSource = null;
        if (id === previewId) stopPreview();
      };
      previewSource = source;
      source.start();
    }

    async function previewVoice(control = audition, selected = settings.voice, locale = settings.targetLang) {
      if (previewButton === control) return stopPreview();
      stopPreview();
      previewButton = control;
      const id = ++previewId;
      const samples = {
        zh: "你好，欢迎使用听译。这是我的配音效果。",
        "zh-hant": "你好，歡迎使用聽譯。這是我的配音效果。",
        yue: "你好，歡迎使用聽譯。呢個係我嘅聲音。",
        en: "Hello! Here's how your video will sound.",
        ja: "こんにちは。私の声で、動画をお楽しみください。",
        ko: "안녕하세요. 이 목소리로 영상을 들어 보세요.",
        fr: "Bonjour, voici un aperçu de ma voix.", es: "Hola, así sonará mi voz.",
        de: "Hallo, so klingt meine Stimme.", ru: "Привет! Вот как звучит мой голос.",
      };
      const language = root.TingyiLang.byCode(locale);
      const text = samples[root.TingyiLang.family(language.code)] || language.native || language.label;
      control.dataset.playing = "loading";
      control.innerHTML = icon("stop") + (control === audition ? "加载" : "");
      control.setAttribute("aria-label", "停止试听");
      const fail = () => {
        if (id !== previewId) return;
        stopPreview();
        if (control !== audition) {
          const count = pop.querySelector(".ty-subhead small");
          if (count) {
            const saved = count.dataset.savedCount || count.textContent;
            count.dataset.savedCount = saved;
            count.textContent = "暂时无法试听";
            setTimeout(() => {
              if (count.textContent === "暂时无法试听") count.textContent = count.dataset.savedCount || saved;
            }, 3000);
          }
          return;
        }
        if (!previewSavedStatus) previewSavedStatus = [...currentStatus];
        clearTimeout(previewRestoreTimer);
        setStatus("音色暂时无法试听", "error", true);
        const failed = currentStatus;
        previewRestoreTimer = setTimeout(() => {
          previewRestoreTimer = 0;
          const restore = previewSavedStatus;
          previewSavedStatus = null;
          if (restore && failed === currentStatus) setStatus(...restore);
        }, 3000);
      };
      try {
        if (selected.startsWith("system:")) {
          playingSystem = true;
          const res = await chrome.runtime.sendMessage({ type: "system-tts-speak", lang: language.code, voiceName: selected.slice(7), text, rate: 1, volume: 0.85 });
          if (id !== previewId) return;
          if (!res?.ok) return fail();
          if (res.ended) {
            stopPreview();
            return;
          }
          previewTimer = setTimeout(() => { if (previewId === id) stopPreview(); }, 5200);
        } else {
          const res = await chrome.runtime.sendMessage({ type: "tts", voice: selected, text });
          if (id !== previewId) return;
          if (!res?.ok || !res.audio) return fail();
          const format = selected.startsWith("kokoro:") ? "wav" : "mpeg";
          try {
            audio = new Audio("data:audio/" + format + ";base64," + res.audio);
            audio.volume = 0.85;
            audio.onended = () => { if (id === previewId) stopPreview(); };
            audio.onerror = () => {
              if (id !== previewId) return;
              audio = null;
              playPreviewBuffer(res.audio, id).catch(fail);
            };
            await audio.play();
          } catch {
            if (audio) { audio.pause(); audio = null; }
            await playPreviewBuffer(res.audio, id);
          }
        }
        if (id !== previewId) return;
        control.dataset.playing = "playing";
        control.innerHTML = icon("stop") + (control === audition ? "停止" : "");
      } catch { fail(); }
    }
    function openSheet(title, back = closeSheet) {
      if (sheet.hidden && !lastSheetFocus && document.activeElement instanceof HTMLElement) {
        lastSheetFocus = document.activeElement;
      }
      closePop();
      stopPreview();
      sheetVersion++;
      activeSheetSync = null;
      if (!popup) {
        const host = container.parentElement || document.body;
        if (sheet.parentElement !== host) host.append(sheet);
        sheet.classList.add("ty-sheet-float");
        container.hidden = true;
      } else {
        main.inert = true;
      }
      sheet.setAttribute("aria-label", title);
      sheet.hidden = false;
      sheet.replaceChildren();
      const header = heading(sheet, title, back);
      if (!popup && back !== closeSheet) {
        const close = button("", "ty-icon", closeSheet, "x");
        close.setAttribute("aria-label", "关闭");
        header.append(close);
      }
      const statusMirror = el("div", "ty-sheet-status");
      statusMirror.dataset.sheetStatus = "";
      statusMirror.setAttribute("role", "status");
      statusMirror.hidden = true;
      const body = el("div", "ty-list");
      sheet.append(statusMirror, body);
      header.querySelector("button")?.focus({ preventScroll: true });
      requestAnimationFrame(() => options.onPlace?.());
      return body;
    }

    function openMenu() {
      const list = openSheet("视频工具");
      const items = [
        ["transcript", "逐句对照与校对", "subs"],
        ["chapters", "章节速览", "list"],
        ["notes", "学习笔记", "pencil"],
        ["glossary", "术语表", "terms"],
      ];
      if (!popup && options.onOpenSettings) {
        items.push(["settings", "声音与字幕设置", "adjust"]);
      }
      for (const [key, title, glyph] of items) {
        const row = button(title, "ty-menu-item", () => {
          if (key === "settings") {
            options.onOpenSettings?.();
            return;
          }
          if (key === "notes") options.prepareSummary?.();
          open(key);
        }, glyph);
        row.insertAdjacentHTML("beforeend", icon("right"));
        row.dataset.tool = key;
        list.append(row);
      }
      list.querySelector("button")?.focus({ preventScroll: true });
    }

    function openTranscript() {
      const list = openSheet("逐句对照与校对", openMenu);
      const version = sheetVersion;
      const { rows, index } = options.transcript?.() || {};
      if (!rows?.length) {
        list.append(el("p", "ty-empty", "开启配音后，可以在这里查看字幕、修订译文并跳转播放。"));
        return;
      }
      let at = Number.isInteger(index) ? Math.max(0, Math.min(rows.length - 1, index)) : 0;
      let revision = 0;
      const searchBar = el("div", "ty-search");
      searchBar.innerHTML = icon("search");
      const search = el("input", "");
      search.type = "search";
      search.placeholder = "搜索原文或已译字幕";
      search.setAttribute("aria-label", search.placeholder);
      searchBar.append(search);
      const matches = el("div", "ty-matches");
      matches.hidden = true;
      const editor = el("div", "ty-editor");
      const navigation = el("div", "ty-navigate");
      const counter = el("span", "");
      const prev = button("上一句", "ty-plain", () => draw(at - 1));
      const next = button("下一句", "ty-plain", () => draw(at + 1));
      navigation.append(prev, counter, next);
      const time = el("span", "ty-kicker");
      const source = el("p", "ty-original-text");
      const translation = el("textarea", "ty-correction");
      translation.placeholder = "输入这句的译文";
      translation.setAttribute("aria-label", "修订译文");
      translation.rows = 3;
      translation.maxLength = 420;
      const replay = button("重听", "ty-plain", () => options.onSeek?.(rows[at].start), "play");
      const restore = button("还原", "ty-plain", () => {
        options.correct?.(rows[at], null);
        if (!sheet.hidden) {
          draw(at);
          setStatus("已还原初始译文", "info");
        }
      });
      restore.title = "还原初始译文并重听";
      const apply = button("修改并重听", "ty-do", () => {
        const value = translation.value.replace(/\s+/g, " ").trim();
        if (!value) return;
        options.correct?.(rows[at], value);
        if (!sheet.hidden) {
          draw(at);
          setStatus("已更新本句译文", "info");
        }
      });
      const actions = el("div", "ty-row ty-apply");
      actions.append(replay, restore, apply);
      async function draw(pos, focusEditor = false) {
        if (!rows[pos]) return;
        const id = ++revision;
        at = pos;
        const row = rows[at];
        search.value = "";
        matches.hidden = true;
        editor.hidden = false;
        list.scrollTop = 0;
        counter.textContent = (at + 1) + " / " + rows.length;
        time.textContent = root.TingyiNotes.clock(row.start);
        source.textContent = row.original || row.text;
        translation.value = row.correction || row.translated || "";
        prev.disabled = !at;
        next.disabled = at >= rows.length - 1;
        restore.hidden = !row.correction;
        apply.disabled = true;
        translation.placeholder = "输入这句的译文";
        if (focusEditor) translation.focus({ preventScroll: true });
        if (!translation.value && options.readLine) {
          translation.placeholder = "正在翻译这句…";
          const value = await options.readLine(row).catch(() => "");
          if (id !== revision || version !== sheetVersion) return;
          source.textContent = row.original || row.text;
          translation.value = value;
          translation.placeholder = "尚无译文，可以直接输入";
        }
      }
      translation.addEventListener("input", () => {
        revision++;
        const norm = translation.value.replace(/\s+/g, " ").trim();
        const baseline = String(rows[at].correction || rows[at].translated || "").replace(/\s+/g, " ").trim();
        apply.disabled = !norm || norm === baseline;
      });
      search.addEventListener("input", () => {
        const q = search.value.toLowerCase().trim();
        editor.hidden = Boolean(q);
        matches.hidden = !q;
        matches.replaceChildren();
        if (!q) return;
        const results = [];
        rows.forEach((row, i) => {
          const lines = [row.original || row.text, row.correction || row.translated || row.text].filter(Boolean);
          const line = lines.find((item) => String(item).toLowerCase().includes(q));
          if (line) results.push({ line: String(line), i });
        });
        if (!results.length) {
          matches.append(el("p", "ty-empty", "没有找到匹配的字幕"));
          return;
        }
        matches.append(el("p", "ty-note", "找到 " + results.length + " 句" + (results.length > 50 ? "，显示前 50 句" : "")));
        for (const { line, i } of results.slice(0, 50)) {
          const hit = button("", "ty-choice ty-hit", () => draw(i, true));
          hit.append(el("small", "", root.TingyiNotes.clock(rows[i].start)), el("span", "", line));
          matches.append(hit);
        }
      });
      search.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" && !matches.hidden) {
          event.preventDefault();
          matches.querySelector("button:not(:disabled)")?.focus();
        }
        if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) {
          matches.querySelector("button:not(:disabled)")?.click();
        }
      });
      editor.append(navigation, time, source, translation, actions,
        el("p", "ty-note", "修改仅对本次配音生效。常用译法可加入术语表。"));
      if (options.exportSubs) {
        const exportRow = el("div", "ty-row ty-apply");
        exportRow.append(
          button("导出双语 SRT", "ty-plain", () => options.exportSubs("bilingual")),
          button("导出译文 SRT", "ty-plain", () => options.exportSubs("translation")),
        );
        editor.append(exportRow);
      }
      list.append(searchBar, matches, editor);
      draw(at);
      search.focus({ preventScroll: true });
    }

    async function openStudy(kind) {
      const list = openSheet(kind === "notes" ? "学习笔记" : "章节速览", openMenu);
      const version = sheetVersion;
      list.append(el("p", "ty-empty", "正在整理视频内容…"));
      let study;
      try { study = await options.loadStudy?.(); }
      catch (error) { study = { reason: root.TingyiErrors?.friendly(error, "暂时无法生成，请重试") || "暂时无法生成，请重试" }; }
      if (version !== sheetVersion) return;
      list.replaceChildren();
      if (!study?.ok) {
        list.append(el("p", "ty-empty", study?.reason || "请先为视频开启配音"));
      } else if (kind === "chapters") {
        list.append(el("p", "ty-note", study.overview));
        for (const chapter of study.chapters) {
          const row = button("", "ty-choice", () => options.onSeek?.(chapter.start));
          row.append(el("b", "", chapter.title), el("small", "", root.TingyiNotes.clock(chapter.start)));
          list.append(row);
        }
      } else {
        const bar = el("div", "ty-row ty-export");
        const pdfBtn = button("PDF", "ty-do", async () => {
          if (pdfBtn.disabled) return;
          pdfBtn.disabled = true;
          pdfBtn.setAttribute("aria-busy", "true");
          try {
            await options.openPdf?.(study);
          } finally {
            if (pdfBtn.isConnected) {
              pdfBtn.disabled = false;
              pdfBtn.removeAttribute("aria-busy");
            }
          }
        });
        bar.append(
          button("Markdown", "ty-do", () => options.copyText?.(study.markdown)),
          button("Word", "ty-do", () => options.downloadWord?.(study)),
          pdfBtn,
        );
        if (options.openNotes) {
          const readerBtn = button("新标签页", "ty-plain", () => options.openNotes?.(study));
          readerBtn.dataset.openNotes = "";
          bar.append(readerBtn);
        }
        const preview = el("div", "ty-md");
        preview.lang = settings.targetLang || "zh-CN";
        preview.innerHTML = root.TingyiNotes.markdownToHtml(study.markdown);
        list.append(bar, preview);
      }
      const firstAction = list.querySelector("button:not(:disabled)");
      if (firstAction) firstAction.focus({ preventScroll: true });
      else sheet.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
      options.onPlace?.();
    }

    function openGlossary() {
      const list = openSheet("术语表", popup ? closeSheet : openMenu);
      const form = el("form", "ty-form");
      form.noValidate = true;
      const source = el("input", "");
      const target = el("input", "");
      source.placeholder = "原文";
      target.placeholder = "固定译法";
      for (const input of [source, target]) {
        input.type = "text";
        input.required = true;
        input.maxLength = 100;
        input.setAttribute("aria-label", input.placeholder);
      }
      const add = el("button", "ty-do", "保存");
      add.type = "submit";
      form.append(source, target, add);

      const metaRow = el("div", "ty-row ty-glossary-meta");
      const hint = el("p", "ty-note");
      hint.setAttribute("role", "status");
      const bulkToggle = button("批量粘贴", "ty-link", () => {
        bulkBox.hidden = !bulkBox.hidden;
        bulkToggle.setAttribute("aria-expanded", String(!bulkBox.hidden));
        if (!bulkBox.hidden) bulkArea.focus();
      });
      bulkToggle.dataset.glossaryBulk = "";
      bulkToggle.setAttribute("aria-expanded", "false");
      metaRow.append(hint, bulkToggle);

      const bulkBox = el("div", "ty-bulk");
      bulkBox.hidden = true;
      const bulkArea = el("textarea", "ty-correction");
      bulkArea.rows = 4;
      bulkArea.placeholder = "每行一条，支持 = 或 -> 分隔，例如：\nGPU=显卡\nbackpropagation -> 反向传播";
      bulkArea.setAttribute("aria-label", "批量粘贴术语");
      const bulkActions = el("div", "ty-row ty-apply");
      const bulkCancel = button("收起", "ty-plain", () => {
        bulkBox.hidden = true;
        bulkToggle.setAttribute("aria-expanded", "false");
        bulkToggle.focus({ preventScroll: true });
      });
      const bulkApply = button("批量导入", "ty-do", () => {
        const result = root.TingyiSettings.parseGlossaryText(bulkArea.value, settings.glossary, 80);
        if (!result.added && !result.updated) {
          flashHint(result.overflow
            ? "已达到 80 条上限，请先移除不再使用的术语。"
            : "未识别到有效术语，请用「原文=译法」格式每行一条。");
          return;
        }
        filterInput.value = "";
        save(result.glossary);
        bulkArea.value = "";
        bulkBox.hidden = true;
        bulkToggle.setAttribute("aria-expanded", "false");
        bulkToggle.focus({ preventScroll: true });
        const parts = [];
        if (result.added) parts.push(`新增 ${result.added} 条`);
        if (result.updated) parts.push(`更新 ${result.updated} 条`);
        if (result.overflow) parts.push(`${result.overflow} 条超出上限未导入`);
        if (result.skipped) parts.push(`跳过 ${result.skipped} 行无效格式`);
        flashHint(`已${parts.join("，")}。`);
      });
      bulkActions.append(bulkCancel, bulkApply);
      bulkBox.append(bulkArea, bulkActions);

      const filterBar = el("div", "ty-search ty-glossary-search");
      filterBar.innerHTML = icon("search");
      const filterInput = el("input", "");
      filterInput.type = "search";
      filterInput.placeholder = "搜索已保存的术语";
      filterInput.setAttribute("aria-label", "搜索已保存的术语");
      filterBar.append(filterInput);
      filterBar.hidden = true;

      const terms = el("div", "ty-terms");
      let flashMessage = "";
      let flashTimer = 0;

      function flashHint(text) {
        clearTimeout(flashTimer);
        flashMessage = text;
        hint.textContent = text;
        flashTimer = setTimeout(() => {
          flashMessage = "";
          if (hint.isConnected) drawHint();
        }, 4000);
      }

      function drawHint() {
        if (flashMessage) {
          hint.textContent = flashMessage;
          return;
        }
        const glossary = settings.glossary || [];
        hint.textContent = glossary.length + " / 80 · 同名术语会更新译法。";
      }

      const save = (glossary) => {
        settings = { ...settings, glossary };
        options.onChange?.({ glossary });
        draw();
      };

      function draw() {
        terms.replaceChildren();
        const glossary = settings.glossary || [];
        if (!glossary.length && filterInput.value) filterInput.value = "";
        drawHint();
        const q = filterInput.value.trim().toLowerCase();
        filterBar.hidden = glossary.length <= 5 && !q;
        const visible = q
          ? glossary.filter((item) => item.source.toLowerCase().includes(q) || item.target.toLowerCase().includes(q))
          : glossary;
        visible.forEach((term, visibleIndex) => {
          const row = el("div", "ty-term");
          const edit = button(term.source + " → " + term.target, "ty-term-edit", () => {
            source.value = term.source;
            target.value = term.target;
            target.focus();
          });
          const remove = button("", "ty-icon", () => {
            save(settings.glossary.filter((item) => item.source.toLowerCase() !== term.source.toLowerCase()));
            flashHint(`已移除「${term.source}」。`);
            const edits = [...terms.querySelectorAll(".ty-term-edit")];
            const nextFocus = edits[Math.min(visibleIndex, edits.length - 1)] || source;
            nextFocus.focus({ preventScroll: true });
          }, "x");
          remove.setAttribute("aria-label", "移除 " + term.source);
          row.append(edit, remove);
          terms.append(row);
        });
        if (!glossary.length) {
          terms.append(el("p", "ty-empty", "例如把 GPU 译成“显卡”，后续翻译会沿用这个译法。"));
        } else if (!visible.length) {
          terms.append(el("p", "ty-empty", "没有找到匹配的术语"));
        }
      }

      filterInput.addEventListener("input", draw);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const row = { source: source.value.trim(), target: target.value.trim() };
        if (!row.source || !row.target) {
          flashHint("请输入原文和固定译法。");
          (!row.source ? source : target).focus();
          return;
        }
        const existed = settings.glossary.some((term) => term.source.toLowerCase() === row.source.toLowerCase());
        const glossary = settings.glossary.filter((term) => term.source.toLowerCase() !== row.source.toLowerCase());
        if (glossary.length >= 80) {
          flashHint("已达到 80 条上限，请先移除不再使用的术语。");
          return;
        }
        filterInput.value = "";
        save([row, ...glossary]);
        flashHint(existed ? `已更新「${row.source}」→「${row.target}」。` : `已保存「${row.source}」→「${row.target}」。`);
        source.value = "";
        target.value = "";
        source.focus();
      });
      activeSheetSync = () => { if (terms.isConnected) draw(); };
      list.append(form, metaRow, bulkBox, filterBar, terms);
      draw();
      source.focus({ preventScroll: true });
    }

    function open(kind) {
      if (kind === "menu") openMenu();
      else if (kind === "transcript") openTranscript();
      else if (kind === "glossary") openGlossary();
      else openStudy(kind);
    }

    for (const kind of ["source", "target", "voice"]) {
      $("[data-" + kind + "]").addEventListener("click", () => picker(kind));
    }
    for (const node of container.querySelectorAll("[data-gender]")) {
      node.addEventListener("click", () => {
        const gender = node.dataset.gender;
        const voice = root.TingyiLang.voiceFor({ ...settings, gender, voice: gender === settings.gender ? settings.voice : "" });
        options.onChange?.({ gender, voice });
      });
    }
    for (const node of container.querySelectorAll("[data-mode]")) {
      node.addEventListener("click", () => options.onChange?.({ subtitleMode: node.dataset.mode }));
    }
    for (const [key, field, unit] of ranges) {
      const input = $("[data-" + key + "]");
      input.addEventListener("input", () => {
        paint(key, input.value, unit);
        options.onPreview?.({ [field]: Number(input.value) });
      });
      input.addEventListener("change", () => options.onChange?.({ [field]: Number(input.value) }));
    }
    $("[data-style]").addEventListener("click", showStyle);
    $("[data-open]").addEventListener("click", openGlossary);
    $("[data-export]")?.addEventListener("click", () => options.onExport?.());
    $("[data-import]")?.addEventListener("click", () => $("[data-import-file]")?.click());
    $("[data-import-file]")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) options.onImport?.(file);
    });
    $("[data-close]")?.addEventListener("click", options.onClose);
    adjust?.addEventListener("click", () => {
      const expanded = adjust.getAttribute("aria-expanded") !== "true";
      adjust.setAttribute("aria-expanded", String(expanded));
      $("[data-sliders]").hidden = !expanded;
      options.onPlace?.();
    });
    if (!popup) action.addEventListener("click", () => options.onToggle?.());
    audition.addEventListener("click", () => previewVoice());
    const onDocKeyDown = (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && dismiss()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    if (popup) document.addEventListener("keydown", onDocKeyDown);
    for (const host of [container, sheet]) {
      for (const type of ["pointerdown", "mousedown", "click", "dblclick", "keydown", "keyup", "wheel"]) {
        host.addEventListener(type, (event) => {
          if (type === "keydown") {
            if (!pop.hidden) trapTab(pop, event);
            else if (!sheet.hidden) trapTab(sheet, event);
            if (popup && !event.isComposing && event.keyCode !== 229 && event.key === "Escape" && dismiss()) {
              event.preventDefault();
            }
          }
          if (!popup || type !== "keydown") event.stopPropagation();
        });
      }
    }
    if (popup) container.hidden = false;
    update(settings);
    return {
      update, setStatus, setAction, closePop, closeSheet, open, dismiss, stopPreview,
      element: container, sheet,
      destroy() {
        stopPreview();
        clearTimeout(previewRestoreTimer);
        previewRestoreTimer = 0;
        if (previewCtx) {
          try { previewCtx.close?.(); } catch { /* ignore */ }
          previewCtx = null;
        }
        if (popup) document.removeEventListener("keydown", onDocKeyDown);
        sheet.remove();
      },
    };
  }

  root.TingyiControls = { mount, icon, label };
})(globalThis);
