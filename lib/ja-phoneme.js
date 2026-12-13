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
  };
  const YOUON = { ャ: "a", ュ: "ɯ", ョ: "o", ァ: "a", ィ: "i", ゥ: "ɯ", ェ: "e", ォ: "o" };

  function moraToPhone(reading) {
    const chars = [...String(reading || "")];
    let out = "";
    let geminate = false;
    for (let index = 0; index < chars.length; index += 1) {
      const ch = chars[index];
      if (ch === "ッ") {
        geminate = true;
        continue;
      }
      if (ch === "ー" || (ch === "ウ" && out.endsWith("o"))) {
        out += "ː";
        continue;
      }
      const small = YOUON[chars[index + 1]];
      let phone = "";
      if (small && MORA[ch]) {
        phone = `${MORA[ch].slice(0, -1)}${small}`;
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

  function phonemizeReadings(tokens) {
    const phones = (tokens || [])
      .map((token) => moraToPhone(token.reading || token.pronunciation || ""))
      .filter(Boolean);
    return phones.length ? `${phones.join("")}.` : "";
  }

  root.TingyiJaPhoneme = { moraToPhone, phonemizeReadings };
})(globalThis);
