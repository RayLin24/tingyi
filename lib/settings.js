(function (root) {
  const KEY = "tingyi";
  const MODES = new Set(["off", "translation", "original", "bilingual"]);

  function clamp(value, min, max, fallback) {
    if (value == null || value === "" || typeof value === "boolean") return fallback;
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  function isKnownLanguageCode(raw) {
    const clean = String(raw || "").trim().replaceAll("_", "-").toLowerCase();
    if (!clean || clean === "auto") return false;
    if (clean.startsWith("zh-hk") || clean.startsWith("yue") || clean.startsWith("zh-tw") || clean.startsWith("zh-hant")) return true;
    const base = clean.split("-")[0];
    if (base === "no" || base === "tl" || base === "iw" || base === "in") return true;
    return root.TingyiLang.LANGUAGES.some((language) => language.code.toLowerCase() === clean || language.base === base);
  }

  function normalizeGlossaryRows(rows, limit = 80) {
    if (!Array.isArray(rows)) return [];
    const seen = new Set();
    const out = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const source = String(row.source || "").trim().slice(0, 100);
      const target = String(row.target || "").trim().slice(0, 100);
      if (!source || !target) continue;
      const key = source.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ source, target });
      if (out.length >= limit) break;
    }
    return out;
  }

  function normalize(raw) {
    const defaults = root.TingyiLang.DEFAULTS;
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const settings = { ...defaults };
    if (source.sourceLang && isKnownLanguageCode(source.sourceLang)) {
      const migrated = root.TingyiLang.migrateCode(source.sourceLang);
      settings.sourceLang = root.TingyiLang.LANGUAGES.some((language) => language.code === migrated) ? migrated : "auto";
    } else {
      settings.sourceLang = "auto";
    }
    const targetCandidate = source.targetLang ? root.TingyiLang.migrateCode(source.targetLang) : defaults.targetLang;
    settings.targetLang = targetCandidate !== "auto" && root.TingyiLang.LANGUAGES.some((language) => language.code === targetCandidate)
      ? targetCandidate
      : defaults.targetLang;
    if (source.gender) {
      settings.gender = source.gender === "male" ? "male" : "female";
    } else {
      const existing = root.TingyiLang.findVoice(source.voice);
      settings.gender = existing?.gender === "male" ? "male" : (defaults.gender === "male" ? "male" : "female");
    }
    const originalRaw = source.original == null && source.duck != null ? source.duck : source.original;
    settings.original = clamp(originalRaw, 0, 100, defaults.original);
    settings.dubbed = clamp(source.dubbed, 0, 100, defaults.dubbed);
    settings.duck = settings.original;
    const modeCandidate = source.subtitleMode || (source.subtitles === false ? "off" : defaults.subtitleMode);
    settings.subtitleMode = MODES.has(modeCandidate) ? modeCandidate : defaults.subtitleMode;
    settings.subtitles = settings.subtitleMode !== "off";
    settings.subtitleSize = clamp(source.subtitleSize, 12, 40, defaults.subtitleSize);
    settings.subtitlePosition = clamp(source.subtitlePosition, 0, 40, defaults.subtitlePosition);
    settings.translationStyle = source.translationStyle === "literal" ? "literal" : "natural";
    settings.glossary = normalizeGlossaryRows(source.glossary, 80);
    settings.enabled = Boolean(source.enabled);
    settings.voice = root.TingyiLang.voiceFor({
      targetLang: settings.targetLang,
      gender: settings.gender,
      voice: typeof source.voice === "string" ? source.voice : defaults.voice,
    });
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
      const merged = { ...current, ...patchNow };
      if (typeof patchNow.voice === "string" && !patchNow.gender) {
        const targetCode = merged.targetLang ? root.TingyiLang.migrateCode(merged.targetLang) : current.targetLang;
        const lang = root.TingyiLang.byCode(targetCode);
        const picked = lang?.voices?.find((item) => item.id === patchNow.voice);
        if (picked?.gender === "male" || picked?.gender === "female") {
          merged.gender = picked.gender;
        }
      }
      const next = normalize(merged);
      await chrome.storage.local.set({ [KEY]: next });
      return next;
    });
    chain = run.then(() => {}, () => {});
    return run;
  }

  function cleanHost(hostname) {
    return String(hostname || "").trim().toLowerCase().replace(/\.+$/, "");
  }

  function knownDubHost(hostname) {
    const host = cleanHost(hostname);
    return host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "youtu.be"
      || host === "youtube-nocookie.com" || host === "www.youtube-nocookie.com"
      || host.endsWith(".udemy.com") || host === "udemy.com"
      || host.endsWith(".coursera.org") || host === "coursera.org"
      || host.endsWith(".bilibili.com") || host === "bilibili.com"
      || host === "x.com" || host === "twitter.com"
      || host.endsWith(".gumroad.com") || host === "gumroad.com";
  }

  function restrictedWebHost(url) {
    const host = cleanHost(url?.hostname);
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
    const host = cleanHost(url.hostname);
    if (internal || (url.protocol !== "http:" && url.protocol !== "https:") || !host || host.includes(":")) {
      return { blocked: true, internal, restricted: false, optional: false, needsRequest: false, pattern: "", known: false };
    }
    if (restrictedWebHost({ hostname: host, pathname: url.pathname })) {
      return { blocked: true, internal: false, restricted: true, optional: false, needsRequest: false, pattern: "", known: false };
    }
    const known = knownDubHost(host);
    const optional = !known;
    return {
      blocked: false,
      internal: false,
      restricted: false,
      optional,
      needsRequest: optional && !alreadyAllowed,
      pattern: `${url.protocol}//${host}/*`,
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
      const cleaned = raw.replace(/^\uFEFF/, "");
      if (cleaned.length > 500000) throw new Error("设置文件过大，请选择听译导出的设置文件");
      try {
        data = JSON.parse(cleaned);
      } catch {
        throw new Error("设置文件格式无效，请选择听译导出的设置文件");
      }
    }
    if (!data || typeof data !== "object" || Array.isArray(data) || data.app !== "tingyi"
      || !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
      throw new Error("这不是听译设置文件");
    }
    if (data.version !== undefined && data.version !== 1) {
      throw new Error("不支持的设置文件版本");
    }
    return normalize({ ...data.settings, enabled: false });
  }

  function splitGlossaryLine(line) {
    const patterns = [
      /^(.+?)\t+(.+)$/,
      /^(.+?)\s*(?:-->|->|→|=>|：)\s*(.+)$/,
      /^(.+?)\s*(?<![=<>!])=(?!=)\s*(.+)$/,
    ];
    for (const pattern of patterns) {
      const match = line.match(pattern);
      if (match) return [match[1], match[2]];
    }
    return null;
  }

  function parseGlossaryText(text, existing = [], limit = 80) {
    const max = Math.max(1, Number(limit) || 80);
    const list = normalizeGlossaryRows(existing, max);
    const existingIndex = new Map(list.map((row, idx) => [row.source.toLowerCase(), idx]));
    const addedRows = [];
    const addedIndex = new Map();
    let added = 0;
    let updated = 0;
    let skipped = 0;
    let overflow = 0;
    for (const rawLine of String(text || "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      const parts = splitGlossaryLine(line);
      if (!parts) {
        skipped += 1;
        continue;
      }
      const source = parts[0].trim().slice(0, 100);
      const target = parts[1].trim().slice(0, 100);
      if (!source || !target) {
        skipped += 1;
        continue;
      }
      const key = source.toLowerCase();
      if (existingIndex.has(key)) {
        list[existingIndex.get(key)] = { source, target };
        updated += 1;
      } else if (addedIndex.has(key)) {
        addedRows[addedIndex.get(key)] = { source, target };
      } else if (list.length + addedRows.length >= max) {
        overflow += 1;
      } else {
        addedIndex.set(key, addedRows.length);
        addedRows.push({ source, target });
        added += 1;
      }
    }
    return { glossary: [...addedRows, ...list].slice(0, max), added, updated, skipped, overflow };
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
