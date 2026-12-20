(function (root) {
  const MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 10v4"/><path d="M8 7v10"/><path d="M12 4v16"/><path d="M16 8c1.4 1.2 2 2.5 2 4s-.6 2.8-2 4"/><path d="M19 5.5c2.2 2 3.2 4 3.2 6.5s-1 4.5-3.2 6.5"/></svg>';
  const SUB_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15h4M7 11h10"/></svg>';
  const MODES = [
    ["off", "Off"],
    ["translation", "Translation"],
    ["original", "Original"],
    ["bilingual", "Bilingual"],
  ];

  function caret() {
    return '<span class="ty-caret" aria-hidden="true"></span>';
  }

  function pct(value, min, max) {
    return `${((Number(value) - min) / (max - min)) * 100}%`;
  }

  function mount(container, options) {
    const variant = options.variant || "panel";
    container.classList.add("ty-card");
    container.innerHTML = [
      '<div class="ty-head">',
      `  <span class="ty-mark">${MARK}</span>`,
      '  <div class="ty-head-text"><strong>听译</strong><div class="ty-statusline" data-status-line><span data-status-text></span></div></div>',
      '  <i class="ty-dot" data-dot hidden></i>',
      "</div>",
      '<div class="ty-split">',
      '  <label class="ty-field"><span>Source language</span><button type="button" class="ty-select" data-source><b>Auto-detect</b>', caret(), "</button></label>",
      '  <label class="ty-field"><span>Dubbing language</span><button type="button" class="ty-select is-green" data-target><b></b>', caret(), "</button></label>",
      "</div>",
      '<div class="ty-rule"></div>',
      '<div class="ty-voice-head"><span>Voice</span><div class="ty-seg" role="group" aria-label="Voice">',
      '<button type="button" data-gender="male">Male</button>',
      '<button type="button" data-gender="female">Female</button>',
      "</div></div>",
      `<button type="button" class="ty-select" data-voice><b></b>${caret()}</button>`,
      '<div class="ty-rule"></div>',
      '<label class="ty-slider"><span>Original</span><input data-original type="range" min="0" max="100" step="1"><b data-original-label>20%</b></label>',
      '<label class="ty-slider is-dub"><span>Dubbed</span><input data-dubbed type="range" min="0" max="100" step="1"><b data-dubbed-label>100%</b></label>',
      '<div class="ty-rule"></div>',
      '<div class="ty-subhead">',
      `  <span class="ty-submark">${SUB_ICON}Subtitles</span>`,
      `  <button type="button" class="ty-select is-green is-pill" data-mode><b>Bilingual</b>${caret()}</button>`,
      "</div>",
      '<div class="ty-rule"></div>',
      '<div class="ty-split">',
      '  <label class="ty-mini"><span><em>Size</em><b data-size-label>18 px</b></span><input data-size type="range" min="12" max="40" step="1"></label>',
      '  <label class="ty-mini"><span><em>Position</em><b data-pos-label>12 %</b></span><input data-pos type="range" min="0" max="40" step="1"></label>',
      "</div>",
      '<div class="ty-pop" data-pop hidden></div>',
      '<div class="ty-sheet" data-sheet hidden></div>',
      options.catalog ? '<div class="ty-catalog" data-catalog></div>' : "",
    ].join("");

    const statusLine = container.querySelector("[data-status-line]");
    const statusText = container.querySelector("[data-status-text]");
    const dot = container.querySelector("[data-dot]");
    const sourceBtn = container.querySelector("[data-source] b");
    const targetBtn = container.querySelector("[data-target] b");
    const voiceBtn = container.querySelector("[data-voice] b");
    const original = container.querySelector("[data-original]");
    const dubbed = container.querySelector("[data-dubbed]");
    const originalLabel = container.querySelector("[data-original-label]");
    const dubbedLabel = container.querySelector("[data-dubbed-label]");
    const size = container.querySelector("[data-size]");
    const position = container.querySelector("[data-pos]");
    const sizeLabel = container.querySelector("[data-size-label]");
    const posLabel = container.querySelector("[data-pos-label]");
    const pop = container.querySelector("[data-pop]");
    const sheet = container.querySelector("[data-sheet]");
    const catalog = container.querySelector("[data-catalog]");
    let settings = { ...root.TingyiLang.DEFAULTS };
    let popKind = "";

    function paintRange(input, min, max) {
      input.style.setProperty("--pct", pct(input.value, min, max));
    }

    function closePop() {
      popKind = "";
      pop.hidden = true;
      pop.replaceChildren();
    }

    function closeSheet() {
      sheet.hidden = true;
      sheet.replaceChildren();
    }

    function update(next) {
      settings = next;
      if (!container.dataset.systemVoices) {
        container.dataset.systemVoices = "1";
        root.TingyiLang.attachSystemVoices?.().then((added) => {
          if (added?.length) update(settings);
        });
      }
      sourceBtn.textContent = root.TingyiLang.labelOf(settings.sourceLang);
      targetBtn.textContent = root.TingyiLang.labelOf(settings.targetLang);
      const voice = root.TingyiLang.findVoice(settings.voice);
      voiceBtn.textContent = voice ? root.TingyiLang.voiceLabel(voice) : settings.voice;
      container.querySelectorAll("[data-gender]").forEach((button) => {
        button.classList.toggle("is-on", button.dataset.gender === settings.gender);
      });
      const mode = MODES.find((item) => item[0] === settings.subtitleMode) || MODES[3];
      container.querySelector("[data-mode] b").textContent = mode[1];
      original.value = String(settings.original);
      dubbed.value = String(settings.dubbed);
      size.value = String(settings.subtitleSize);
      position.value = String(settings.subtitlePosition);
      originalLabel.textContent = `${settings.original}%`;
      dubbedLabel.textContent = `${settings.dubbed}%`;
      sizeLabel.textContent = `${settings.subtitleSize} px`;
      posLabel.textContent = `${settings.subtitlePosition} %`;
      paintRange(original, 0, 100);
      paintRange(dubbed, 0, 100);
      paintRange(size, 12, 40);
      paintRange(position, 0, 40);
      if (catalog) renderCatalog();
    }

    function setStatus(text, kind) {
      statusText.textContent = text || "";
      statusLine.classList.toggle("is-sync", kind === "sync");
      statusLine.classList.toggle("is-error", kind === "error");
      dot.hidden = kind !== "sync";
    }

    function choice(label, detail, on, onClick) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `ty-choice${on ? " is-on" : ""}`;
      const name = document.createElement("b");
      name.textContent = label;
      button.append(name);
      if (detail) {
        const small = document.createElement("small");
        small.textContent = detail;
        button.append(small);
      }
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        onClick();
      });
      return button;
    }

    function languagePop(kind) {
      closeSheet();
      if (popKind === kind) {
        closePop();
        return;
      }
      popKind = kind;
      pop.hidden = false;
      pop.replaceChildren();
      const search = document.createElement("input");
      search.type = "search";
      search.placeholder = "Search languages";
      search.addEventListener("keydown", (event) => event.stopPropagation());
      const list = document.createElement("div");
      const draw = () => {
        list.replaceChildren();
        const query = search.value.trim().toLowerCase();
        const matches = (language) => !query
          || `${language.label} ${language.native} ${language.english} ${language.code}`.toLowerCase().includes(query);
        if (kind === "source" && (!query || "auto-detect 自动检测".includes(query))) {
          list.append(choice("Auto-detect", "自动检测", settings.sourceLang === "auto", () => {
            options.onChange?.({ sourceLang: "auto" });
            closePop();
          }));
        }
        const popular = root.TingyiLang.popular().filter(matches);
        const popularCodes = new Set(popular.map((language) => language.code));
        const rest = root.TingyiLang.LANGUAGES.filter((language) => !popularCodes.has(language.code) && matches(language));
        const addGroup = (title, rows) => {
          if (!rows.length) return;
          const kicker = document.createElement("div");
          kicker.className = "ty-kicker";
          kicker.textContent = title;
          list.append(kicker);
          rows.forEach((language) => {
            const selected = kind === "source"
              ? settings.sourceLang === language.code
              : settings.targetLang === language.code;
            list.append(choice(language.label, language.english, selected, () => {
              if (kind === "source") options.onChange?.({ sourceLang: language.code });
              else {
                const voice = language.voices.find((item) => item.gender === settings.gender) || language.voices[0];
                options.onChange?.({ targetLang: language.code, voice: voice.id });
              }
              closePop();
            }));
          });
        };
        addGroup("POPULAR", popular);
        addGroup("ALL LANGUAGES", rest);
      };
      search.addEventListener("input", draw);
      pop.append(search, list);
      draw();
      search.focus();
    }

    function placePop(anchor) {
      const host = pop.offsetParent || container;
      const anchorBox = anchor.getBoundingClientRect();
      const hostBox = host.getBoundingClientRect();
      pop.style.top = `${Math.round(anchorBox.bottom - hostBox.top + 6)}px`;
      pop.style.left = "12px";
      pop.style.right = "12px";
    }

    function drawVoicePop() {
      if (popKind !== "voice") return;
      pop.replaceChildren();
      placePop(container.querySelector("[data-voice]"));
      const language = root.TingyiLang.byCode(settings.targetLang);
      const voices = language?.voices?.length ? language.voices : root.TingyiLang.voicesFor(settings);
      if (!voices.length) {
        const empty = document.createElement("p");
        empty.textContent = "这个语言暂时没有对应音色";
        pop.append(empty);
        return;
      }
      voices.forEach((voice) => {
        pop.append(choice(root.TingyiLang.voiceLabel(voice), voice.gender === "male" ? "Male" : "Female", voice.id === settings.voice, () => {
          options.onChange?.({ voice: voice.id, gender: voice.gender });
          closePop();
        }));
      });
    }

    function voicePop() {
      closeSheet();
      if (popKind === "voice") {
        closePop();
        return;
      }
      popKind = "voice";
      pop.hidden = false;
      drawVoicePop();
      // System voices arrive after chrome.tts.getVoices. Draw again when they do,
      // so the menu is not stuck with only the voices known at the click.
      root.TingyiLang.attachSystemVoices?.().then((added) => {
        if (added?.length) drawVoicePop();
      });
    }

    function modePop() {
      closeSheet();
      if (popKind === "mode") {
        closePop();
        return;
      }
      popKind = "mode";
      pop.hidden = false;
      pop.replaceChildren();
      MODES.forEach(([value, label]) => {
        pop.append(choice(label, "", settings.subtitleMode === value, () => {
          options.onChange?.({ subtitleMode: value });
          closePop();
        }));
      });
    }

    function renderCatalog() {
      if (!catalog) return;
      const expanded = catalog.dataset.open === "1";
      const groups = root.TingyiLang.groups();
      const popularBases = ["en", "es", "ar", "fr", "de", "zh", "ja", "pt"];
      const head = groups.filter((group) => popularBases.includes(group.base));
      const ordered = [
        ...popularBases.map((base) => head.find((group) => group.base === base)).filter(Boolean),
        ...(expanded ? groups.filter((group) => !popularBases.includes(group.base)) : []),
      ];
      catalog.replaceChildren();
      const title = document.createElement("div");
      title.className = "ty-kicker";
      const counts = root.TingyiLang.stats();
      title.textContent = `VOICES · ${counts.languages} languages · ${counts.voices} voices`;
      catalog.append(title);
      ordered.forEach((group) => {
        const heading = document.createElement("h2");
        heading.append(document.createTextNode(group.english));
        const count = document.createElement("b");
        count.textContent = `${group.voices.length} voices`;
        heading.append(count);
        const chips = document.createElement("div");
        chips.className = "ty-chips";
        group.voices.slice(0, expanded ? group.voices.length : 6).forEach((voice) => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `ty-chip${voice.id === settings.voice ? " is-on" : ""}`;
          chip.textContent = voice.region ? `${voice.name} ${voice.region}` : voice.name;
          chip.addEventListener("click", () => {
            options.onChange?.({
              targetLang: voice.locale,
              gender: voice.gender,
              voice: voice.id,
            });
          });
          chips.append(chip);
        });
        catalog.append(heading, chips);
      });
      if (!expanded && groups.length > head.length) {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "ty-more";
        more.textContent = `+ ${groups.length - head.length} more languages`;
        more.addEventListener("click", () => {
          catalog.dataset.open = "1";
          renderCatalog();
        });
        catalog.append(more);
      }
    }

    function floatSheet() {
      if (variant !== "panel") return;
      const host = container.parentElement || document.body;
      if (sheet.parentElement !== host) host.append(sheet);
      sheet.classList.add("ty-sheet-float");
    }

    function openMenu() {
      closePop();
      floatSheet();
      sheet.hidden = false;
      sheet.replaceChildren();
      const title = document.createElement("h3");
      title.textContent = "听译";
      const row = document.createElement("div");
      row.className = "ty-links";
      [["chapters", "章节速览"], ["notes", "学习笔记"], ["glossary", "术语"]].forEach(([kind, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => {
          if (kind === "notes") options.prepareSummary?.();
          open(kind);
        });
        row.append(button);
      });
      const hint = document.createElement("p");
      hint.textContent = "章节和笔记在这条设置卡外面。点章节会跳到对应时间，配音跟着走。";
      sheet.append(title, row, hint);
    }

    async function openStudy(kind) {
      closePop();
      floatSheet();
      const study = await options.loadStudy?.();
      sheet.hidden = false;
      sheet.classList.toggle("ty-sheet-expand", kind === "notes");
      if (kind === "notes") {
        sheet.style.position = "fixed";
        sheet.style.top = "12px";
        sheet.style.right = "16px";
        sheet.style.bottom = "auto";
        sheet.style.left = "auto";
        sheet.style.height = "auto";
        sheet.style.maxHeight = "none";
        sheet.style.overflow = "visible";
      } else {
        sheet.style.position = "";
        sheet.style.top = "";
        sheet.style.right = "";
        sheet.style.bottom = "";
        sheet.style.left = "";
        sheet.style.height = "";
        sheet.style.maxHeight = "";
        sheet.style.overflow = "";
      }
      sheet.replaceChildren();
      const back = document.createElement("button");
      back.type = "button";
      back.className = "ty-back";
      back.textContent = "返回";
      back.addEventListener("click", closeSheet);
      sheet.append(back);
      if (!study?.ok) {
        const title = document.createElement("h3");
        title.textContent = kind === "notes" ? "学习笔记" : "章节速览";
        const reason = document.createElement("p");
        reason.textContent = study?.reason || "还不能生成";
        sheet.append(title, reason);
        requestAnimationFrame(() => options.onPlace?.());
        return;
      }
      if (kind === "chapters") {
        const title = document.createElement("h3");
        title.textContent = "章节速览";
        const overview = document.createElement("p");
        overview.textContent = study.overview;
        sheet.append(title, overview);
        study.chapters.forEach((chapter) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "ty-chapter";
          const name = document.createElement("b");
          name.textContent = chapter.title;
          const time = document.createElement("small");
          time.textContent = root.TingyiNotes.clock(chapter.start);
          button.append(name, time);
          button.addEventListener("click", () => options.onSeek?.(chapter.start));
          sheet.append(button);
        });
        requestAnimationFrame(() => options.onPlace?.());
        return;
      }
      const title = document.createElement("h3");
      title.textContent = "学习笔记";
      const preview = document.createElement("div");
      preview.className = "ty-md";
      preview.lang = "zh-CN";
      preview.innerHTML = root.TingyiNotes.markdownToHtml(study.markdown);
      const bar = document.createElement("div");
      bar.className = "ty-row2";
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "ty-do";
      copy.textContent = "下载 Markdown";
      copy.addEventListener("click", () => options.copyText?.(study.markdown));
      const word = document.createElement("button");
      word.type = "button";
      word.className = "ty-do";
      word.textContent = "下载 Word";
      word.addEventListener("click", () => options.downloadWord?.(study));
      const pdf = document.createElement("button");
      pdf.type = "button";
      pdf.className = "ty-do";
      pdf.textContent = "导出 PDF";
      pdf.addEventListener("click", () => options.openPdf?.(study));
      bar.append(copy, word, pdf);
      sheet.append(title, bar, preview);
      requestAnimationFrame(() => options.onPlace?.());
    }

    function openGlossary() {
      closePop();
      floatSheet();
      sheet.hidden = false;
      sheet.replaceChildren();
      const back = document.createElement("button");
      back.type = "button";
      back.className = "ty-back";
      back.textContent = "返回";
      back.addEventListener("click", closeSheet);
      const title = document.createElement("h3");
      title.textContent = "术语表";
      const hint = document.createElement("p");
      hint.textContent = "同一词每次都译成你写的译法。只存在这台浏览器，不上传。";
      const row = document.createElement("div");
      row.className = "ty-row2";
      const source = document.createElement("input");
      source.type = "text";
      source.placeholder = "原文";
      const target = document.createElement("input");
      target.type = "text";
      target.placeholder = "译法";
      const add = document.createElement("button");
      add.type = "button";
      add.className = "ty-do";
      add.textContent = "添加";
      const list = document.createElement("ul");
      list.className = "ty-terms";
      function draw() {
        list.replaceChildren();
        (settings.glossary || []).forEach((term, index) => {
          const item = document.createElement("li");
          item.textContent = `${term.source} → ${term.target}`;
          const remove = document.createElement("button");
          remove.type = "button";
          remove.textContent = "×";
          remove.addEventListener("click", () => {
            const glossary = settings.glossary.filter((_, itemIndex) => itemIndex !== index);
            options.onChange?.({ glossary });
            settings = { ...settings, glossary };
            draw();
          });
          item.append(remove);
          list.append(item);
        });
      }
      add.addEventListener("click", () => {
        if (!source.value.trim() || !target.value.trim()) return;
        const glossary = [...(settings.glossary || []), { source: source.value.trim(), target: target.value.trim() }];
        options.onChange?.({ glossary });
        settings = { ...settings, glossary };
        source.value = "";
        target.value = "";
        draw();
      });
      row.append(source, target, add);
      sheet.append(back, title, hint, row, list);
      draw();
    }

    container.querySelector("[data-source]").addEventListener("click", (event) => {
      event.stopPropagation();
      languagePop("source");
    });
    container.querySelector("[data-target]").addEventListener("click", (event) => {
      event.stopPropagation();
      languagePop("target");
    });
    container.querySelector("[data-voice]").addEventListener("click", (event) => {
      event.stopPropagation();
      voicePop();
    });
    container.querySelector("[data-mode]").addEventListener("click", (event) => {
      event.stopPropagation();
      modePop();
    });
    container.querySelectorAll("[data-gender]").forEach((button) => {
      button.addEventListener("click", () => {
        const gender = button.dataset.gender;
        const voice = root.TingyiLang.voiceFor({ ...settings, gender });
        options.onChange?.({ gender, voice });
      });
    });

    function bindRange(input, min, max, label, field, format, live) {
      input.addEventListener("input", () => {
        label.textContent = format(input.value);
        paintRange(input, min, max);
        if (live) options.onPreview?.({ [field]: Number(input.value) });
      });
      input.addEventListener("change", () => {
        options.onChange?.({ [field]: Number(input.value) });
      });
    }
    bindRange(original, 0, 100, originalLabel, "original", (value) => `${value}%`, true);
    bindRange(dubbed, 0, 100, dubbedLabel, "dubbed", (value) => `${value}%`, true);
    bindRange(size, 12, 40, sizeLabel, "subtitleSize", (value) => `${value} px`, true);
    bindRange(position, 0, 40, posLabel, "subtitlePosition", (value) => `${value} %`, true);

    function open(kind) {
      if (kind === "menu") openMenu();
      else if (kind === "glossary") openGlossary();
      else openStudy(kind);
    }

    container.querySelectorAll("[data-open]").forEach((button) => {
      button.addEventListener("click", () => open(button.dataset.open));
    });

    container.addEventListener("mousedown", (event) => event.stopPropagation());
    container.addEventListener("click", (event) => event.stopPropagation());
    if (variant === "popup") container.hidden = false;

    return {
      update,
      setStatus,
      closePop,
      closeSheet,
      open,
      element: container,
    };
  }

  root.TingyiControls = { mount };
})(globalThis);
