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

  root.TingyiSettings = { KEY, load, save, normalize };
})(globalThis);
