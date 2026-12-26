(function (root) {
  const KEY = "tingyi";
  const MODES = new Set(["off", "translation", "original", "bilingual"]);

  function clamp(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function normalize(raw) {
    const defaults = root.TingyiLang.DEFAULTS;
    const source = raw && typeof raw === "object" ? raw : {};
    const settings = { ...defaults, ...source };
    settings.sourceLang = source.sourceLang ? root.TingyiLang.migrateCode(source.sourceLang) : "auto";
    if (settings.sourceLang !== "auto" && !root.TingyiLang.LANGUAGES.some((language) => language.code === settings.sourceLang)) {
      settings.sourceLang = "auto";
    }
    settings.targetLang = root.TingyiLang.migrateCode(source.targetLang || defaults.targetLang);
    if (!source.gender) {
      const existing = root.TingyiLang.findVoice(source.voice);
      settings.gender = existing?.gender || defaults.gender;
    }
    settings.gender = settings.gender === "male" ? "male" : "female";
    if (source.original == null && source.duck != null) settings.original = Number(source.duck);
    settings.original = clamp(settings.original, 0, 100, defaults.original);
    settings.dubbed = clamp(settings.dubbed, 0, 100, defaults.dubbed);
    settings.duck = settings.original;
    if (!source.subtitleMode) settings.subtitleMode = source.subtitles === false ? "off" : defaults.subtitleMode;
    if (!MODES.has(settings.subtitleMode)) settings.subtitleMode = defaults.subtitleMode;
    settings.subtitles = settings.subtitleMode !== "off";
    settings.subtitleSize = clamp(settings.subtitleSize, 12, 40, defaults.subtitleSize);
    settings.subtitlePosition = clamp(settings.subtitlePosition, 0, 40, defaults.subtitlePosition);
    settings.translationStyle = source.translationStyle === "literal" ? "literal" : "natural";
    settings.glossary = Array.isArray(source.glossary)
      ? source.glossary
        .filter((row) => row && String(row.source || "").trim() && String(row.target || "").trim())
        .slice(0, 80)
        .map((row) => ({ source: String(row.source).trim(), target: String(row.target).trim() }))
      : [];
    settings.enabled = Boolean(settings.enabled);
    settings.voice = root.TingyiLang.voiceFor(settings);
    return settings;
  }

  async function load() {
    const stored = await chrome.storage.local.get(KEY);
    return normalize(stored[KEY] || {});
  }

  // Sliders and the popup can save different fields before the first read
  // returns. Queue the patches so a later write cannot drop an earlier one.
  let chain = Promise.resolve();
  let queued = null;

  function save(patch) {
    queued = { ...(queued || {}), ...(patch || {}) };
    const run = chain.then(async () => {
      let patchNow = queued;
      queued = null;
      if (!patchNow) return load();
      const current = await load();
      if (queued) {
        patchNow = { ...patchNow, ...queued };
        queued = null;
      }
      const next = normalize({ ...current, ...patchNow });
      await chrome.storage.local.set({ [KEY]: next });
      return next;
    });
    chain = run.then(() => {}, () => {});
    return run;
  }

  function knownDubHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "youtu.be"
      || host === "youtube-nocookie.com" || host === "www.youtube-nocookie.com"
      || host.endsWith(".udemy.com") || host === "udemy.com"
      || host.endsWith(".coursera.org") || host === "coursera.org"
      || host.endsWith(".bilibili.com") || host === "bilibili.com"
      || host === "x.com" || host === "twitter.com"
      || host.endsWith(".gumroad.com") || host === "gumroad.com";
  }

  function restrictedWebHost(url) {
    const host = String(url?.hostname || "").toLowerCase();
    const path = String(url?.pathname || "").toLowerCase();
    if (host === "chromewebstore.google.com") return true;
    if (host === "chrome.google.com" && path.startsWith("/webstore")) return true;
    if (host === "microsoftedge.microsoft.com" && path.startsWith("/addons")) return true;
    return false;
  }

  // The popup asks for an optional origin only on the click, and only when
  // this returns needsRequest. Known video sites are already in the manifest.
  // A page the user has to sign into is still that site's own login. This
  // check does not send a password or open an account.
  function siteAccessPlan(href, alreadyAllowed) {
    let url;
    try { url = new URL(String(href || "")); } catch {
      return { blocked: true, internal: false, restricted: false, optional: false, needsRequest: false, pattern: "", known: false };
    }
    const internal = url.protocol === "chrome-extension:" || url.protocol === "chrome:" || url.protocol === "edge:" || url.protocol === "about:";
    if (internal || (url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || url.hostname.includes(":")) {
      return { blocked: true, internal, restricted: false, optional: false, needsRequest: false, pattern: "", known: false };
    }
    if (restrictedWebHost(url)) {
      return { blocked: true, internal: false, restricted: true, optional: false, needsRequest: false, pattern: "", known: false };
    }
    const known = knownDubHost(url.hostname);
    const optional = !known;
    return {
      blocked: false,
      internal: false,
      restricted: false,
      optional,
      needsRequest: optional && !alreadyAllowed,
      pattern: `${url.protocol}//${url.hostname}/*`,
      known,
    };
  }

  function exportPayload(settings) {
    const clean = normalize(settings || {});
    return {
      app: "tingyi",
      version: 1,
      settings: {
        sourceLang: clean.sourceLang,
        targetLang: clean.targetLang,
        gender: clean.gender,
        voice: clean.voice,
        original: clean.original,
        dubbed: clean.dubbed,
        subtitleMode: clean.subtitleMode,
        subtitleSize: clean.subtitleSize,
        subtitlePosition: clean.subtitlePosition,
        translationStyle: clean.translationStyle,
        glossary: clean.glossary,
      },
    };
  }

  function importPayload(raw) {
    let data = raw;
    if (typeof raw === "string") {
      if (raw.length > 500000) throw new Error("设置文件过大，请选择听译导出的设置文件");
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Error("设置文件格式无效，请选择听译导出的设置文件");
      }
    }
    if (!data || typeof data !== "object" || Array.isArray(data) || data.app !== "tingyi"
      || !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
      throw new Error("这不是听译设置文件");
    }
    return normalize({ ...data.settings, enabled: false });
  }

  function parseGlossaryText(text, existing = [], limit = 80) {
    const max = Math.max(1, Number(limit) || 80);
    const list = (Array.isArray(existing) ? existing : [])
      .filter((row) => row && String(row.source || "").trim() && String(row.target || "").trim())
      .map((row) => ({ source: String(row.source).trim().slice(0, 100), target: String(row.target).trim().slice(0, 100) }));
    const indexByKey = new Map(list.map((row, idx) => [row.source.toLowerCase(), idx]));
    let added = 0;
    let updated = 0;
    let skipped = 0;
    let overflow = 0;
    for (const rawLine of String(text || "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      const match = line.match(/^(.+?)(?:\t|\s*(?:->|→|=>|=|：)\s*)(.+)$/);
      if (!match) {
        skipped += 1;
        continue;
      }
      const source = match[1].trim().slice(0, 100);
      const target = match[2].trim().slice(0, 100);
      if (!source || !target) {
        skipped += 1;
        continue;
      }
      const key = source.toLowerCase();
      if (indexByKey.has(key)) {
        const idx = indexByKey.get(key);
        list[idx] = { source, target };
        updated += 1;
      } else if (list.length >= max) {
        overflow += 1;
      } else {
        list.unshift({ source, target });
        // Re-index after unshift so subsequent duplicates update the right slot.
        indexByKey.clear();
        list.forEach((row, idx) => indexByKey.set(row.source.toLowerCase(), idx));
        added += 1;
      }
    }
    return { glossary: list.slice(0, max), added, updated, skipped, overflow };
  }

  root.TingyiSettings = {
    KEY,
    load,
    save,
    normalize,
    knownDubHost,
    siteAccessPlan,
    exportPayload,
    importPayload,
    parseGlossaryText,
  };
})(globalThis);
