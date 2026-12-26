(function (root) {
  const LANGUAGES = root.TingyiCatalog.languages;
  const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));
  const japanese = BY_CODE.get("ja-JP");
  if (japanese) {
    [
      ["kokoro:jf_alpha", "こころ", "female"],
      ["kokoro:jf_gongitsune", "ごんぎつね", "female"],
      ["kokoro:jf_nezumi", "ねずみ", "female"],
      ["kokoro:jf_tebukuro", "てぶくろ", "female"],
      ["kokoro:jm_kumo", "くも", "male"],
    ].forEach(([id, name, gender]) => {
      if (japanese.voices.some((voice) => voice.id === id)) return;
      japanese.voices.push({ id, name, gender, region: "本机" });
    });
  }
  const LEGACY = {
    zh: "zh-CN",
    en: "en-US",
    ja: "ja-JP",
    ko: "ko-KR",
    es: "es-ES",
    fr: "fr-FR",
    de: "de-DE",
    pt: "pt-BR",
    ru: "ru-RU",
    vi: "vi-VN",
    th: "th-TH",
    ar: "ar-SA",
    hi: "hi-IN",
  };
  const DEFAULTS = {
    enabled: false,
    sourceLang: "auto",
    targetLang: "zh-CN",
    gender: "female",
    voice: "zh-CN-XiaoxiaoNeural",
    original: 20,
    dubbed: 100,
    duck: 20,
    subtitles: true,
    subtitleMode: "bilingual",
    subtitleSize: 18,
    subtitlePosition: 12,
    translationStyle: "natural",
    glossary: [],
  };

  const BASE_ALIAS = {
    no: "nb",
    tl: "fil",
    iw: "he",
    in: "id",
  };
  const UNKNOWN_LANG = new Set(["und", "mul", "zxx", "mis", "auto"]);

  function isAuto(code) {
    const raw = String(code || "").trim().toLowerCase();
    return !raw || raw === "auto";
  }

  function migrateCode(code) {
    const raw = String(code || "").trim().replaceAll("_", "-");
    if (isAuto(raw)) return "auto";
    if (BY_CODE.has(raw)) return raw;
    const lower = raw.toLowerCase();
    const exact = LANGUAGES.find((language) => language.code.toLowerCase() === lower);
    if (exact) return exact.code;
    if (lower.startsWith("zh-hk") || lower.startsWith("yue")) return BY_CODE.has("zh-HK") ? "zh-HK" : "zh-CN";
    if (lower.startsWith("zh-tw") || lower.startsWith("zh-hant") || lower.includes("hant")) return BY_CODE.has("zh-TW") ? "zh-TW" : "zh-CN";
    if (LEGACY[lower]) return LEGACY[lower];
    const base = lower.split("-")[0];
    const aliased = BASE_ALIAS[base] || base;
    if (LEGACY[aliased]) return LEGACY[aliased];
    const hit = LANGUAGES.find((language) => language.base === aliased);
    return hit ? hit.code : "zh-CN";
  }

  function byCode(code) {
    if (isAuto(code)) return BY_CODE.get("zh-CN");
    return BY_CODE.get(migrateCode(code)) || BY_CODE.get("zh-CN");
  }

  function findVoice(id) {
    for (const language of LANGUAGES) {
      const voice = language.voices.find((item) => item.id === id);
      if (voice) return { ...voice, code: language.code, base: language.base };
    }
    return null;
  }

  function voicesFor(settings) {
    const language = byCode(settings.targetLang);
    const gender = settings.gender === "male" ? "male" : "female";
    const matched = language.voices.filter((voice) => voice.gender === gender || voice.system);
    return matched.length ? matched : language.voices;
  }

  function attachSystemVoices() {
    const local = globalThis.chrome?.tts?.getVoices
      ? new Promise((resolve) => globalThis.chrome.tts.getVoices(resolve)).catch(() => [])
      : Promise.resolve([]);
    const remote = globalThis.chrome?.runtime?.sendMessage
      ? globalThis.chrome.runtime.sendMessage({ type: "system-voices" }).catch(() => [])
      : Promise.resolve([]);
    return Promise.all([local, remote]).then(([pageVoices, extensionVoices]) => {
      const added = [];
      const voices = [
        ...(Array.isArray(pageVoices) ? pageVoices : []),
        ...(Array.isArray(extensionVoices) ? extensionVoices : []),
      ];
      voices.forEach((voice) => {
        if (!voice || typeof voice !== "object") return;
        const lang = String(voice.lang || "").trim().replaceAll("_", "-");
        if (voice.remote || !/^(?:ja(?:-|$)|zh(?:-(?:CN|Hans)(?:-CN)?)?$)/i.test(lang)) return;
        const language = BY_CODE.get(/^ja\b/i.test(lang) ? "ja-JP" : "zh-CN");
        if (!language) return;
        const name = voice.voiceName || voice.name || lang;
        const id = `system:${name}`;
        if (language.voices.some((item) => item.id === id)) return;
        const entry = {
          id,
          name: name.replace(/^Microsoft (.+?) - Chinese \(Simplified, PRC\)$/i, "微软 $1"),
          gender: voice.gender === "male" ? "male" : "female",
          region: "系统",
          system: true,
        };
        language.voices.push(entry);
        added.push(entry.name);
      });
      return added;
    }).catch(() => []);
  }

  const VOICE_HEALTH_TTL_MS = 24 * 60 * 60 * 1000;
  const failedVoices = new Map();

  function unsupportedVoiceError(error) {
    return /(?:^|\b)1007\b|Unsupported voice/i.test(String(error || ""));
  }

  function markVoiceFailed(id, now = Date.now()) {
    if (id) failedVoices.set(String(id), Number.isFinite(now) ? now : Date.now());
  }

  function clearVoiceFailed(id) {
    if (id) failedVoices.delete(String(id));
  }

  function voiceFailed(id, now = Date.now()) {
    const key = String(id || "");
    if (!key || !failedVoices.has(key)) return false;
    const at = failedVoices.get(key);
    if (Number.isFinite(at) && now - at >= VOICE_HEALTH_TTL_MS) {
      failedVoices.delete(key);
      return false;
    }
    return true;
  }

  function loadVoiceHealth(raw, now = Date.now()) {
    failedVoices.clear();
    const failedAt = raw?.failedAt && typeof raw.failedAt === "object" ? raw.failedAt : null;
    if (failedAt) {
      for (const [id, ts] of Object.entries(failedAt)) {
        const at = Number(ts);
        if (id && Number.isFinite(at) && now - at < VOICE_HEALTH_TTL_MS) {
          failedVoices.set(String(id), at);
        }
      }
    }
    (Array.isArray(raw?.failed) ? raw.failed : []).forEach((id) => {
      const key = String(id || "");
      if (!key || failedVoices.has(key)) return;
      if (failedAt && Object.prototype.hasOwnProperty.call(failedAt, key)) return;
      failedVoices.set(key, now);
    });
  }

  function failedVoiceList(now = Date.now()) {
    const active = [];
    for (const key of [...failedVoices.keys()]) {
      if (voiceFailed(key, now)) active.push(key);
    }
    return active;
  }

  function fallbackVoice(settings) {
    const preferred = voicesFor(settings);
    const healthyPreferred = preferred.filter((voice) => !voiceFailed(voice.id));
    const onlinePreferred = healthyPreferred.filter((voice) => !String(voice.id).startsWith("kokoro:") && !voice.system);
    if (onlinePreferred[0]) return onlinePreferred[0].id;
    if (healthyPreferred[0]) return healthyPreferred[0].id;
    const allVoices = byCode(settings.targetLang)?.voices || [];
    const healthyAny = allVoices.filter((voice) => !voiceFailed(voice.id));
    const onlineAny = healthyAny.filter((voice) => !String(voice.id).startsWith("kokoro:") && !voice.system);
    return (onlineAny[0] || healthyAny[0] || preferred[0] || allVoices[0] || {}).id || settings.voice;
  }

  function voiceFor(settings) {
    // The synchronous storage migration runs before the asynchronous OS
    // voice list arrives. Preserve an explicit selection across restarts.
    if (/^system:.+/.test(settings.voice) && ["zh-CN", "ja-JP"].includes(settings.targetLang)) return settings.voice;
    const pool = voicesFor(settings);
    if (pool.some((voice) => voice.id === settings.voice) && !voiceFailed(settings.voice)) return settings.voice;
    return fallbackVoice(settings);
  }

  function languageByRaw(code) {
    const raw = String(code || "").trim().replaceAll("_", "-");
    if (BY_CODE.has(raw)) return BY_CODE.get(raw);
    const lower = raw.toLowerCase();
    return LANGUAGES.find((language) => language.code.toLowerCase() === lower) || null;
  }

  function gtxCode(code) {
    const raw = String(code || "").trim().replaceAll("_", "-");
    const norm = raw.toLowerCase();
    if (isAuto(norm)) return "auto";
    const exact = languageByRaw(raw);
    if (exact) return exact.gtx;
    if (norm.startsWith("zh-hk") || norm.startsWith("yue")) return "yue";
    if (norm.startsWith("zh-hant") || norm.includes("hant") || norm === "zh-tw" || norm.startsWith("zh-tw")) return "zh-TW";
    if (norm.startsWith("zh")) return "zh-CN";
    if (norm === "pt-pt" || norm.startsWith("pt-pt")) return "pt-PT";
    if (norm.startsWith("pt")) return "pt";
    if (norm.startsWith("nb") || norm.startsWith("no")) return "no";
    if (norm.startsWith("fil")) return "tl";
    const base = norm.split("-")[0];
    const aliased = BASE_ALIAS[base] || base;
    const migrated = BY_CODE.get(migrateCode(raw));
    if (migrated && LEGACY[aliased]) return migrated.gtx;
    const sample = LANGUAGES.find((language) => language.base === aliased);
    if (sample) return sample.gtx;
    if (!/^[a-z]{2,3}$/.test(base) || UNKNOWN_LANG.has(base)) return "auto";
    return base;
  }

  function translatorCode(code) {
    const raw = String(code || "").trim().replaceAll("_", "-");
    const norm = raw.toLowerCase();
    if (isAuto(norm)) return "";
    if (norm.startsWith("zh-hk") || norm.startsWith("yue")) return "";
    if (norm.startsWith("zh-hant") || norm.includes("hant") || norm === "zh-tw" || norm.startsWith("zh-tw")) return "zh-Hant";
    if (norm.startsWith("zh")) return "zh";
    const exact = languageByRaw(raw);
    if (exact) return exact.translator;
    const base = norm.split("-")[0];
    const aliased = BASE_ALIAS[base] || base;
    const sample = LANGUAGES.find((language) => language.base === aliased);
    return sample ? sample.translator : "";
  }

  function asrCode(code) {
    if (isAuto(code)) return "";
    return byCode(code).asr || byCode(code).code;
  }

  function family(code) {
    const norm = String(code || "").trim().toLowerCase().replaceAll("_", "-");
    if (isAuto(norm)) return "";
    if (norm.startsWith("zh-hk") || norm.startsWith("yue")) return "yue";
    if (norm.startsWith("zh-tw") || norm.startsWith("zh-hant") || norm.includes("hant")) return "zh-hant";
    if (norm === "zh" || norm.startsWith("zh")) return "zh";
    const base = norm.split("-")[0];
    return BASE_ALIAS[base] || base;
  }

  function sameLanguage(left, right) {
    const a = family(left);
    const b = family(right);
    return Boolean(a && b && a === b);
  }

  function voiceLabel(voice) {
    if (!voice) return "";
    const base = voice.region ? `${voice.name} · ${voice.region}` : voice.name;
    return voiceFailed(voice.id) ? `${base} · 暂不可用` : base;
  }

  function popular() {
    return LANGUAGES.filter((language) => language.popular > 0).sort((a, b) => a.popular - b.popular);
  }

  function groups() {
    const map = new Map();
    LANGUAGES.forEach((language) => {
      if (!map.has(language.base)) {
        map.set(language.base, { base: language.base, english: language.baseEnglish, voices: [] });
      }
      const group = map.get(language.base);
      language.voices.forEach((voice) => {
        group.voices.push({ ...voice, locale: language.code, localeLabel: language.label });
      });
    });
    return [...map.values()].sort((a, b) => a.english.localeCompare(b.english));
  }

  function stats() {
    return {
      languages: root.TingyiCatalog.languageCount,
      locales: root.TingyiCatalog.localeCount,
      voices: root.TingyiCatalog.voiceCount,
    };
  }

  function englishName(code) {
    if (isAuto(code)) return "Auto-detect";
    const exact = languageByRaw(code);
    if (exact) return exact.baseEnglish || exact.english;
    return byCode(code).baseEnglish;
  }

  function labelOf(code) {
    if (isAuto(code)) return "Auto-detect";
    const exact = languageByRaw(code);
    return (exact || byCode(code)).label;
  }

  root.TingyiLang = {
    LANGUAGES,
    DEFAULTS,
    byCode,
    migrateCode,
    findVoice,
    voicesFor,
    voiceFor,
    VOICE_HEALTH_TTL_MS,
    unsupportedVoiceError,
    markVoiceFailed,
    clearVoiceFailed,
    voiceFailed,
    loadVoiceHealth,
    failedVoiceList,
    fallbackVoice,
    attachSystemVoices,
    gtxCode,
    translatorCode,
    asrCode,
    family,
    sameLanguage,
    voiceLabel,
    popular,
    groups,
    stats,
    englishName,
    labelOf,
  };
})(globalThis);
