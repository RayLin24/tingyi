(function (root) {
  const LANGUAGES = [
    { code: "zh", label: "中文", gtx: "zh-CN", translator: "zh", voices: [
      { id: "zh-CN-XiaoxiaoNeural", label: "晓晓 · 女声" },
      { id: "zh-CN-YunxiNeural", label: "云希 · 男声" },
      { id: "zh-CN-XiaoyiNeural", label: "晓伊 · 女声" },
      { id: "zh-CN-YunjianNeural", label: "云健 · 男声" },
      { id: "zh-CN-YunyangNeural", label: "云扬 · 新闻" },
    ] },
    { code: "en", label: "English", gtx: "en", translator: "en", voices: [
      { id: "en-US-EmmaMultilingualNeural", label: "Emma" },
      { id: "en-US-AndrewMultilingualNeural", label: "Andrew" },
      { id: "en-GB-SoniaNeural", label: "Sonia · 英式" },
    ] },
    { code: "ja", label: "日本語", gtx: "ja", translator: "ja", voices: [
      { id: "ja-JP-NanamiNeural", label: "七海" },
      { id: "ja-JP-KeitaNeural", label: "圭太" },
    ] },
    { code: "ko", label: "한국어", gtx: "ko", translator: "ko", voices: [
      { id: "ko-KR-SunHiNeural", label: "선히" },
      { id: "ko-KR-InJoonNeural", label: "인준" },
    ] },
    { code: "es", label: "Español", gtx: "es", translator: "es", voices: [
      { id: "es-ES-ElviraNeural", label: "Elvira" },
      { id: "es-MX-DaliaNeural", label: "Dalia · 墨西哥" },
    ] },
    { code: "fr", label: "Français", gtx: "fr", translator: "fr", voices: [
      { id: "fr-FR-DeniseNeural", label: "Denise" },
      { id: "fr-FR-HenriNeural", label: "Henri" },
    ] },
    { code: "de", label: "Deutsch", gtx: "de", translator: "de", voices: [
      { id: "de-DE-KatjaNeural", label: "Katja" },
      { id: "de-DE-ConradNeural", label: "Conrad" },
    ] },
    { code: "pt", label: "Português", gtx: "pt", translator: "pt", voices: [
      { id: "pt-BR-FranciscaNeural", label: "Francisca" },
      { id: "pt-BR-AntonioNeural", label: "Antonio" },
    ] },
    { code: "ru", label: "Русский", gtx: "ru", translator: "ru", voices: [
      { id: "ru-RU-SvetlanaNeural", label: "Светлана" },
      { id: "ru-RU-DmitryNeural", label: "Дмитрий" },
    ] },
    { code: "vi", label: "Tiếng Việt", gtx: "vi", translator: "vi", voices: [
      { id: "vi-VN-HoaiMyNeural", label: "Hoài My" },
    ] },
    { code: "th", label: "ไทย", gtx: "th", translator: "th", voices: [
      { id: "th-TH-PremwadeeNeural", label: "Premwadee" },
    ] },
    { code: "ar", label: "العربية", gtx: "ar", translator: "ar", voices: [
      { id: "ar-SA-ZariyahNeural", label: "زارية" },
    ] },
    { code: "hi", label: "हिन्दी", gtx: "hi", translator: "hi", voices: [
      { id: "hi-IN-SwaraNeural", label: "Swara" },
    ] },
  ];

  const TRANSLATOR_LANGS = new Set(LANGUAGES.map((language) => language.translator));
  const DEFAULTS = {
    enabled: false,
    targetLang: "zh",
    voice: "zh-CN-XiaoxiaoNeural",
    duck: 18,
    subtitles: true,
  };

  function byCode(code) {
    return LANGUAGES.find((language) => language.code === code) || LANGUAGES[0];
  }

  function voiceFor(settings) {
    const language = byCode(settings.targetLang);
    return language.voices.some((voice) => voice.id === settings.voice)
      ? settings.voice
      : language.voices[0].id;
  }

  function gtxCode(code) {
    const norm = String(code || "").toLowerCase();
    if (!norm || norm === "auto") return "auto";
    if (norm.startsWith("zh-hant") || norm === "zh-tw" || norm === "zh-hk") return "zh-TW";
    if (norm.startsWith("zh")) return "zh-CN";
    const base = norm.split("-")[0];
    const known = LANGUAGES.find((language) => language.code === base);
    return known ? known.gtx : base;
  }

  function translatorCode(code) {
    const norm = String(code || "").toLowerCase();
    if (norm.startsWith("zh-hant") || norm === "zh-tw" || norm === "zh-hk") return "zh-Hant";
    if (norm.startsWith("zh")) return "zh";
    const base = norm.split("-")[0];
    return TRANSLATOR_LANGS.has(base) ? base : "";
  }

  root.TingyiLang = {
    LANGUAGES,
    DEFAULTS,
    TRANSLATOR_LANGS,
    byCode,
    voiceFor,
    gtxCode,
    translatorCode,
  };
})(globalThis);
