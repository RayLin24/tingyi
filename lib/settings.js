(function (root) {
  const KEY = "tingyi";

  async function load() {
    const stored = await chrome.storage.local.get(KEY);
    const settings = { ...root.TingyiLang.DEFAULTS, ...(stored[KEY] || {}) };
    settings.voice = root.TingyiLang.voiceFor(settings);
    return settings;
  }

  async function save(patch) {
    const current = await load();
    const next = { ...current, ...patch };
    next.voice = root.TingyiLang.voiceFor(next);
    await chrome.storage.local.set({ [KEY]: next });
    return next;
  }

  root.TingyiSettings = { KEY, load, save };
})(globalThis);
