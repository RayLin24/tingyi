(function (root) {
  const MORA = {
    ア: "a", イ: "i", ウ: "ɯ", エ: "e", オ: "o",
    カ: "ka", キ: "ki", ク: "kɯ", ケ: "ke", コ: "ko",
    サ: "sa", シ: "ɕi", ス: "sɯ", セ: "se", ソ: "so",
    タ: "ta", チ: "ʨi", ツ: "ʦɯ", テ: "te", ト: "to",
    ナ: "na", ニ: "ni", ヌ: "nɯ", ネ: "ne", ノ: "no",
    ハ: "ha", ヒ: "çi", フ: "ɸɯ", ヘ: "he", ホ: "ho",
    マ: "ma", ミ: "mi", ム: "mɯ", メ: "me", モ: "mo",
    ヤ: "ja", ユ: "jɯ", ヨ: "jo",
    ラ: "ra", リ: "ri", ル: "rɯ", レ: "re", ロ: "ro",
    ワ: "wa", ヲ: "o", ン: "ɴ",
    ガ: "ga", ギ: "gi", グ: "gɯ", ゲ: "ge", ゴ: "go",
    ザ: "za", ジ: "ʥi", ズ: "zɯ", ゼ: "ze", ゾ: "zo",
    ダ: "da", ヂ: "ʥi", ヅ: "zɯ", デ: "de", ド: "do",
    バ: "ba", ビ: "bi", ブ: "bɯ", ベ: "be", ボ: "bo",
    パ: "pa", ピ: "pi", プ: "pɯ", ペ: "pe", ポ: "po",
    ヴ: "vɯ",
  };
  const YOUON = { ャ: "a", ュ: "ɯ", ョ: "o", ァ: "a", ィ: "i", ゥ: "ɯ", ェ: "e", ォ: "o" };
  const PALATAL_BASE = new Set(["キ", "ギ", "ニ", "ミ", "リ", "ビ", "ピ"]);
  const PALATAL_SMALL = new Set(["ャ", "ュ", "ョ"]);

  const PUNCT = {
    "、": ",",
    "，": ",",
    ",": ",",
    "。": ".",
    "．": ".",
    ".": ".",
    "！": "!",
    "!": "!",
    "？": "?",
    "?": "?",
  };

  function toKatakana(text) {
    return String(text || "").replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  }

  function moraToPhone(reading) {
    const chars = [...toKatakana(reading)];
    let out = "";
    let geminate = false;
    for (let index = 0; index < chars.length; index += 1) {
      const ch = chars[index];
      if (PUNCT[ch]) {
        geminate = false;
        const mark = PUNCT[ch];
        if (out && !/[,.!?]$/.test(out)) out += mark;
        continue;
      }
      if (ch === "ッ") {
        geminate = true;
        continue;
      }
      if (ch === "ー" || (ch === "ウ" && out.endsWith("o") && !YOUON[chars[index + 1]])) {
        out += "ː";
        continue;
      }
      const next = chars[index + 1];
      const small = YOUON[next];
      let phone = "";
      if (small && MORA[ch]) {
        if (ch === "ウ") {
          phone = `w${small}`;
        } else if (PALATAL_BASE.has(ch) && PALATAL_SMALL.has(next)) {
          phone = `${MORA[ch].slice(0, -1)}j${small}`;
        } else {
          phone = `${MORA[ch].slice(0, -1)}${small}`;
        }
        index += 1;
      } else if (MORA[ch]) {
        phone = MORA[ch];
      } else {
        continue;
      }
      if (geminate) {
        phone = phone[0] + phone;
        geminate = false;
      }
      out += phone;
    }
    return out;
  }

  function tokenReading(token) {
    if (!token || typeof token !== "object") return "";
    if (token.pronunciation && token.pronunciation !== "*") return token.pronunciation;
    if (token.reading && token.reading !== "*") return token.reading;
    return token.surface_form || "";
  }

  function phonemizeReadings(tokens) {
    const combined = (tokens || []).map(tokenReading).filter(Boolean).join("");
    const out = moraToPhone(combined).replace(/,+$/, "");
    if (!out || !/[^,.!?]/.test(out)) return "";
    return /[.!?]$/.test(out) ? out : `${out}.`;
  }

  root.TingyiJaPhoneme = { moraToPhone, phonemizeReadings };
})(globalThis);
