// Rebuild lib/catalog.js from Edge's free read-aloud voice list.
// Usage: node scripts/build-catalog.mjs [voices.json]
import vm from "node:vm";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const input = process.argv[2];

const LOCAL_NAMES = {
  "zh-CN-XiaoxiaoNeural": "晓晓",
  "zh-CN-XiaoyiNeural": "晓伊",
  "zh-CN-YunjianNeural": "云健",
  "zh-CN-YunxiNeural": "云希",
  "zh-CN-YunxiaNeural": "云夏",
  "zh-CN-YunyangNeural": "云扬",
  "zh-CN-liaoning-XiaobeiNeural": "晓北",
  "zh-CN-shaanxi-XiaoniNeural": "晓妮",
  "zh-HK-HiuGaaiNeural": "曉佳",
  "zh-HK-HiuMaanNeural": "曉曼",
  "zh-HK-WanLungNeural": "雲龍",
  "zh-TW-HsiaoChenNeural": "曉臻",
  "zh-TW-HsiaoYuNeural": "曉雨",
  "zh-TW-YunJheNeural": "雲哲",
  "ja-JP-NanamiNeural": "七海",
  "ja-JP-KeitaNeural": "圭太",
  "ko-KR-SunHiNeural": "선히",
  "ko-KR-InJoonNeural": "인준",
  "ko-KR-HyunsuMultilingualNeural": "현수",
};

const LABEL_OVERRIDE = {
  "zh-CN": ["简体中文", "Chinese (Simplified)", "简体中文"],
  "zh-TW": ["繁體中文", "Chinese (Traditional)", "繁體中文"],
  "zh-HK": ["粵語", "Cantonese", "粵語"],
  "zh-CN-liaoning": ["东北话", "Northeastern Mandarin", "东北话"],
  "zh-CN-shaanxi": ["陕西话", "Shaanxi Mandarin", "陕西话"],
  "en-US": ["English (US)", "English (United States)", "English (US)"],
  "en-GB": ["English (UK)", "English (United Kingdom)", "English (UK)"],
  "es-MX": ["Español (México)", "Spanish (Mexico)", "Español (México)"],
  "es-ES": ["Español (España)", "Spanish (Spain)", "Español (España)"],
  "pt-BR": ["Português (Brasil)", "Portuguese (Brazil)", "Português (Brasil)"],
  "pt-PT": ["Português (Portugal)", "Portuguese (Portugal)", "Português (Portugal)"],
  "fr-FR": ["Français (France)", "French (France)", "Français (France)"],
  "de-DE": ["Deutsch", "German", "Deutsch"],
  "ar-SA": ["العربية", "Arabic", "العربية"],
};

const POPULAR = [
  "en-US", "es-MX", "pt-BR", "fr-FR", "de-DE", "ru-RU", "ar-SA",
  "hi-IN", "ja-JP", "ko-KR", "zh-CN", "zh-TW", "zh-HK", "vi-VN",
  "id-ID", "tr-TR", "en-GB", "es-ES", "it-IT", "th-TH",
];

const TRANSLATOR_OK = new Set([
  "en", "es", "ja", "zh", "zh-Hant", "de", "fr", "pt", "ru", "ar", "hi", "it", "ko",
  "nl", "pl", "tr", "vi", "th", "id", "bn", "bg", "cs", "da", "fi", "el", "he", "hu",
  "ms", "no", "ro", "sk", "sv", "uk", "ca", "hr", "tl", "sw", "ta", "te", "fa", "af",
  "et", "sl", "lt", "lv", "sq", "sr", "bs", "az", "km", "lo", "ne", "si", "cy", "is",
  "mt", "gl", "ga", "ur", "mr", "gu", "kn", "ml",
]);

const REGION_SHORT = {
  "United States": "US",
  "United Kingdom": "UK",
  "United Arab Emirates": "UAE",
  "South Korea": "Korea",
  "Hong Kong SAR China": "Hong Kong",
  "Hong Kong": "Hong Kong",
  "Czechia": "Czechia",
  "Türkiye": "Turkey",
};

function givenName(shortName) {
  if (LOCAL_NAMES[shortName]) return LOCAL_NAMES[shortName];
  const tail = shortName.split("-").pop() || shortName;
  return tail
    .replace(/MultilingualNeural$/i, "")
    .replace(/Neural$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2");
}

function baseOf(locale) {
  return locale.split("-")[0];
}

function translatorOf(locale) {
  if (locale.startsWith("zh-HK")) return "";
  if (locale.startsWith("zh-TW")) return "zh-Hant";
  if (locale.startsWith("zh")) return "zh";
  const base = baseOf(locale);
  const mapped = base === "nb" ? "no" : base === "fil" ? "tl" : base;
  return TRANSLATOR_OK.has(mapped) ? mapped : "";
}

function gtxOf(locale) {
  if (locale.startsWith("zh-HK")) return "yue";
  if (locale.startsWith("zh-TW")) return "zh-TW";
  if (locale.startsWith("zh")) return "zh-CN";
  if (locale === "pt-PT") return "pt-PT";
  if (locale.startsWith("pt")) return "pt";
  if (locale.startsWith("nb") || locale.startsWith("no")) return "no";
  if (locale.startsWith("fil")) return "tl";
  return baseOf(locale);
}

function asrOf(locale) {
  if (locale === "zh-CN-liaoning" || locale === "zh-CN-shaanxi") return "zh-CN";
  if (/^[a-z]{2,3}-[A-Z]{2}$/.test(locale)) return locale;
  if (locale.startsWith("zh-HK")) return "zh-HK";
  if (locale.startsWith("zh-TW")) return "zh-TW";
  return locale;
}

function display(locale, single) {
  const parts = locale.split("-");
  const region = parts.find((part) => /^[A-Z]{2}$/.test(part));
  const script = parts.find((part) => /^[A-Z][a-z]{3}$/.test(part));
  let englishRegion = "";
  if (locale === "zh-CN-liaoning") englishRegion = "Liaoning";
  else if (locale === "zh-CN-shaanxi") englishRegion = "Shaanxi";
  else if (region) {
    try {
      englishRegion = new Intl.DisplayNames(["en"], { type: "region" }).of(region) || region;
    } catch { englishRegion = region; }
  }
  const override = LABEL_OVERRIDE[locale];
  if (override) {
    return { native: override[0], english: override[1], label: override[2], englishRegion };
  }
  const base = baseOf(locale);
  let nativeLang = base;
  let englishLang = base;
  let nativeRegion = "";
  let nativeScript = "";
  let englishScript = "";
  try {
    nativeLang = new Intl.DisplayNames([locale, base], { type: "language" }).of(base) || base;
  } catch { /* keep code */ }
  try {
    englishLang = new Intl.DisplayNames(["en"], { type: "language" }).of(base) || base;
  } catch { /* keep code */ }
  if (region && !single) {
    try {
      nativeRegion = new Intl.DisplayNames([locale, base], { type: "region" }).of(region) || region;
    } catch { nativeRegion = region; }
  }
  if (script && !single) {
    try {
      nativeScript = new Intl.DisplayNames([locale, base], { type: "script" }).of(script) || script;
    } catch { nativeScript = script; }
    try {
      englishScript = new Intl.DisplayNames(["en"], { type: "script" }).of(script) || script;
    } catch { englishScript = script; }
  }
  const cap = (text) => text.replace(/^\p{Ll}/u, (char) => char.toUpperCase());
  const nativeMeta = [nativeScript, nativeRegion].filter(Boolean).join(", ");
  const englishMeta = !single ? [englishScript, englishRegion].filter(Boolean).join(", ") : "";
  const native = cap(nativeMeta ? `${nativeLang} (${nativeMeta})` : nativeLang);
  return {
    native,
    english: englishMeta ? `${englishLang} (${englishMeta})` : englishLang,
    label: native,
    englishRegion: single ? "" : englishRegion,
  };
}

const BLOCKED_VOICES = new Set([
  "ja-JP-AoiNeural",
  "ja-JP-DaichiNeural",
  "ja-JP-MayuNeural",
  "ja-JP-NaokiNeural",
  "ja-JP-ShioriNeural",
]);

async function loadVoices() {
  if (input) return JSON.parse(readFileSync(input, "utf8"));
  const drmPath = join(root, "lib/drm.js");
  vm.runInThisContext(readFileSync(drmPath, "utf8"), { filename: drmPath });
  const drm = globalThis.TingyiDRM;
  const url = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list"
    + `?trustedclienttoken=${drm.TOKEN}&Sec-MS-GEC=${drm.token()}&Sec-MS-GEC-Version=${drm.VERSION}`;
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`voice list ${response.status}`);
  return response.json();
}

function regionName(locale) {
  const info = display(locale, false);
  return REGION_SHORT[info.englishRegion] || info.englishRegion || "";
}

const voices = await loadVoices();
const byLocale = new Map();
voices.forEach((voice) => {
  if (!voice.ShortName || !voice.Locale || BLOCKED_VOICES.has(voice.ShortName)) return;
  if (!byLocale.has(voice.Locale)) byLocale.set(voice.Locale, []);
  byLocale.get(voice.Locale).push(voice);
});

const primary = new Map();
for (const locale of byLocale.keys()) {
  const base = baseOf(locale);
  const popular = POPULAR.find((code) => baseOf(code) === base && byLocale.has(code));
  if (popular) {
    primary.set(base, popular);
    continue;
  }
  const current = primary.get(base);
  if (!current || byLocale.get(locale).length > byLocale.get(current).length) primary.set(base, locale);
}

const languages = [];
for (const [locale, list] of byLocale) {
  const base = baseOf(locale);
  const single = [...byLocale.keys()].filter((item) => baseOf(item) === base).length === 1;
  const names = display(locale, single);
  const isPrimary = primary.get(base) === locale;
  const mappedVoices = list.map((voice) => ({
    id: voice.ShortName,
    name: givenName(voice.ShortName),
    gender: String(voice.Gender || "").toLowerCase() === "male" ? "male" : "female",
    region: isPrimary ? "" : regionName(locale),
  }));
  const nameCounts = new Map();
  mappedVoices.forEach((voice) => nameCounts.set(voice.name, (nameCounts.get(voice.name) || 0) + 1));
  mappedVoices.forEach((voice) => {
    if ((nameCounts.get(voice.name) || 0) > 1 && /MultilingualNeural$/i.test(voice.id)) {
      voice.name = `${voice.name} (Multilingual)`;
    }
  });
  mappedVoices.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"));
  languages.push({
    code: locale,
    base,
    baseEnglish: names.english.split(" (")[0],
    native: names.native,
    english: names.english,
    label: names.label,
    gtx: gtxOf(locale),
    translator: translatorOf(locale),
    asr: asrOf(locale),
    popular: POPULAR.indexOf(locale) + 1,
    voices: mappedVoices,
  });
}
languages.sort((a, b) => a.english.localeCompare(b.english, "en") || a.code.localeCompare(b.code, "en"));

const voiceCount = languages.reduce((sum, language) => sum + language.voices.length, 0);
const languageCount = new Set(languages.map((language) => language.base)).size;
const body = [
  "(function (root) {",
  "  root.TingyiCatalog = {",
  `    voiceCount: ${voiceCount},`,
  `    languageCount: ${languageCount},`,
  `    localeCount: ${languages.length},`,
  `    languages: ${JSON.stringify(languages)},`,
  "  };",
  "})(globalThis);",
  "",
].join("\n");
writeFileSync(join(root, "lib/catalog.js"), body);
console.log(`catalog ${languageCount} languages, ${languages.length} locales, ${voiceCount} voices`);
