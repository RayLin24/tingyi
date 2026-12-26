(function (root) {
  const NAMED_ENTITIES = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
  };

  function decodeEntities(text) {
    return String(text || "").replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(nbsp|amp|lt|gt|quot|apos));/gi, (match, hex, dec, named) => {
      if (hex) {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (dec) {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return NAMED_ENTITIES[String(named || "").toLowerCase()] ?? match;
    });
  }

  function cleanCue(text) {
    const stripped = String(text || "")
      .replace(/<\/?[a-zA-Z][^>]*>|<(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}>/g, "")
      .replace(/\{\\[^}]*\}/g, "");
    return decodeEntities(stripped)
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseTimestamp(value) {
    const match = String(value || "").trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/);
    if (!match) return null;
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const millis = Number(match[4].padEnd(3, "0").slice(0, 3));
    return (hours * 3600) + (minutes * 60) + seconds + (millis / 1000);
  }

  function parseAssTimestamp(value) {
    const match = String(value || "").trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const frac = match[4].length <= 2 ? Number(match[4].padEnd(2, "0")) / 100 : Number(match[4].slice(0, 3)) / 1000;
    return (hours * 3600) + (minutes * 60) + seconds + frac;
  }

  const TIMING_LINE_RE = /^(?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,3}\s*-->\s*(?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,3}/;

  function parseBlocks(text, timed) {
    const cues = [];
    const blocks = String(text || "").replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n[ \t]*\n+/);
    blocks.forEach((block) => {
      const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
      if (!lines.length || /^(?:NOTE|STYLE|REGION)(?:\s|$)/i.test(lines[0])) return;
      const timingIndex = lines.findIndex((line) => TIMING_LINE_RE.test(line));
      if (timingIndex < 0) return;
      const parts = lines[timingIndex].split("-->");
      const start = parseTimestamp(parts[0]);
      const end = parseTimestamp(parts[1]);
      if (start == null || end == null || end <= start) return;
      const raw = lines.slice(timingIndex + 1).join(" ");
      const body = cleanCue(raw);
      if (!body) return;
      const cue = { start, end, text: body };
      const words = wordsFromMarkup(raw, start, end);
      if (words) cue.words = words;
      cues.push(cue);
    });
    cues.sort((a, b) => a.start - b.start);
    if (!timed) return cues;
    return cues;
  }

  function wordsFromMarkup(raw, cueStart, cueEnd) {
    const parts = String(raw || "").split(/<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/);
    if (parts.length < 3) return null;
    const words = [];
    if (cleanCue(parts[0])) words.push({ text: cleanCue(parts[0]), start: cueStart, end: cueEnd });
    for (let index = 1; index < parts.length; index += 2) {
      const parsed = parseTimestamp(parts[index]);
      if (parsed == null) continue;
      const at = Math.min(cueEnd, Math.max(cueStart, parsed));
      if (words.length) {
        const prev = words[words.length - 1];
        prev.end = Math.max(prev.start, Math.min(prev.end, at));
      }
      const text = cleanCue(parts[index + 1] || "");
      if (!text) continue;
      words.push({ text, start: at, end: cueEnd });
    }
    if (!words.length) return null;
    words.forEach((word, index) => {
      const limit = words[index + 1]?.start ?? cueEnd;
      if (!(word.end > word.start)) {
        word.end = Math.max(word.start, Math.min(cueEnd, limit));
      } else {
        word.end = Math.max(word.start, Math.min(word.end, limit));
      }
    });
    return words;
  }

  function parseSrt(text) {
    return parseBlocks(text);
  }

  function parseVtt(text) {
    const body = String(text || "").replace(/^\uFEFF/, "").replace(/^WEBVTT[^\n]*\n+/i, "");
    return parseBlocks(body);
  }

  function parseAss(text) {
    const lines = String(text || "").replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n");
    let startIdx = 1;
    let endIdx = 2;
    let textIdx = 9;
    let inEvents = false;
    const cues = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(";")) continue;
      if (/^\[events\]$/i.test(line)) {
        inEvents = true;
        continue;
      }
      if (/^\[[^\]]+\]$/.test(line)) {
        inEvents = false;
        continue;
      }
      if (inEvents && /^Format\s*:/i.test(line)) {
        const cols = line.replace(/^Format\s*:/i, "").split(",").map((col) => col.trim().toLowerCase());
        const s = cols.indexOf("start");
        const e = cols.indexOf("end");
        const t = cols.indexOf("text");
        if (s >= 0) startIdx = s;
        if (e >= 0) endIdx = e;
        if (t >= 0) textIdx = t;
        continue;
      }
      if (!/^Dialogue\s*:/i.test(line)) continue;
      const payload = line.replace(/^Dialogue\s*:/i, "").trimStart();
      const fields = [];
      let cursor = 0;
      for (let i = 0; i < textIdx; i += 1) {
        const comma = payload.indexOf(",", cursor);
        if (comma < 0) break;
        fields.push(payload.slice(cursor, comma).trim());
        cursor = comma + 1;
      }
      if (fields.length < textIdx || fields.length < Math.max(startIdx, endIdx) + 1) continue;
      const rawText = payload.slice(cursor).replace(/\{[^}]*\\p[1-9]\d*[^}]*\}[\s\S]*?(?=\{[^}]*\\p0(?![0-9])|$)/gi, "");
      const start = parseAssTimestamp(fields[startIdx]);
      const end = parseAssTimestamp(fields[endIdx]);
      if (start == null || end == null || end <= start) continue;
      const cleaned = cleanCue(rawText.replace(/\\[Nnh]/g, " "));
      if (!cleaned) continue;
      cues.push({ start, end, text: cleaned });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseCaptionFile(text) {
    const body = String(text || "");
    const cleanBody = body.replace(/^\uFEFF/, "");
    const head = cleanBody.slice(0, 1600);
    if (/^WEBVTT/i.test(head.trimStart())) return parseVtt(body);
    if (/^(?:;[^\n]*\n|\s)*\[Script Info\]/i.test(head) || /(?:^|\n)Dialogue\s*:/i.test(cleanBody.slice(0, 16000))) {
      const ass = parseAss(body);
      if (ass.length) return ass;
    }
    const json = parseMaybeJson(body);
    if (json) return json;
    return parseSrt(body);
  }

  function parseMaybeJson(text) {
    const trimmed = text.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
    try {
      return parseCueJson(JSON.parse(trimmed));
    } catch {
      return null;
    }
  }

  function parseCueJson(payload) {
    const rows = payload?.body || payload?.data?.body || (Array.isArray(payload) ? payload : null);
    if (!Array.isArray(rows)) return null;
    return rows
      .filter((row) => row && typeof row === "object")
      .map((row) => ({
        start: Number(row.from ?? row.start ?? row.tStartMs / 1000),
        end: Number(row.to ?? row.end ?? ((row.tStartMs || 0) + (row.dDurationMs || 0)) / 1000),
        text: cleanCue(row.content || row.text || ""),
      }))
      .filter((cue) => cue.text && Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start);
  }

  function formatStamp(seconds, decimal) {
    const totalMs = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    const hours = Math.floor(totalMs / 3600000);
    const minutes = Math.floor((totalMs % 3600000) / 60000);
    const secs = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    const pad2 = (n) => String(n).padStart(2, "0");
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)}${decimal}${String(ms).padStart(3, "0")}`;
  }

  function formatRows(segments, mode = "bilingual", options = {}) {
    const kind = mode === "original" || mode === "translation" ? mode : "bilingual";
    const skipTranslation = Boolean(options?.skipTranslation);
    const rows = [];
    for (const seg of segments || []) {
      if (!seg || !Number.isFinite(seg.start) || !Number.isFinite(seg.end) || seg.end <= seg.start) continue;
      const translated = String(seg.correction || seg.translated || (skipTranslation ? seg.text : "") || "").replace(/\s+/g, " ").trim();
      const original = String(seg.original || seg.text || "").replace(/\s+/g, " ").trim();
      let body = "";
      if (kind === "original") body = original;
      else if (kind === "translation") body = translated || original;
      else body = translated && original && translated !== original ? `${translated}\n${original}` : (translated || original);
      if (!body) continue;
      rows.push({ start: seg.start, end: seg.end, body });
    }
    return rows;
  }

  function formatSrt(segments, mode = "bilingual", options = {}) {
    const rows = formatRows(segments, mode, options);
    return rows.map((row, index) => (
      `${index + 1}\n${formatStamp(row.start, ",")} --> ${formatStamp(row.end, ",")}\n${row.body}`
    )).join("\n\n") + (rows.length ? "\n" : "");
  }

  function formatVtt(segments, mode = "bilingual", options = {}) {
    const rows = formatRows(segments, mode, options);
    if (!rows.length) return "WEBVTT\n";
    return "WEBVTT\n\n" + rows.map((row) => (
      `${formatStamp(row.start, ".")} --> ${formatStamp(row.end, ".")}\n${row.body}`
    )).join("\n\n") + "\n";
  }

  function cuesFromTrackList(tracks, target, source) {
    const list = [...(tracks || [])].filter((track) => track && (track.kind === "subtitles" || track.kind === "captions" || !track.kind));
    const pack = list.map((track) => {
      const cues = [...(track.cues || [])]
        .filter((cue) => cue && typeof cue === "object")
        .map((cue) => ({
          start: Number(cue.startTime),
          end: Number(cue.endTime),
          text: cleanCue(cue.text),
        }))
        .filter((cue) => cue.text && Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start);
      return {
        languageCode: track.language || "",
        label: track.label || track.language || "",
        cues,
      };
    }).filter((track) => track.cues.length);
    return chooseCueTrack(pack, target, source);
  }

  function chooseCueTrack(tracks, target, source) {
    const same = root.TingyiLang?.sameLanguage || (() => false);
    if (!tracks.length) return null;
    const official = tracks.find((track) => same(track.languageCode, target));
    let chosen = official;
    if (!chosen && source && source !== "auto") {
      chosen = tracks.find((track) => same(track.languageCode, source));
    }
    if (!chosen) chosen = tracks[0];
    return {
      cues: chosen.cues,
      sourceLang: chosen.languageCode || "",
      label: chosen.label || chosen.languageCode || "",
      skipTranslation: Boolean(official),
    };
  }

  function decodeSubtitleBytes(input) {
    if (typeof input === "string") return input;
    if (!input) return "";
    const bytes = ArrayBuffer.isView(input)
      ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : (input instanceof ArrayBuffer ? new Uint8Array(input) : null);
    if (!bytes || !bytes.length) return "";
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder("utf-8").decode(bytes);
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes);
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder("utf-16be").decode(bytes);
    }
    const sampleLen = Math.min(bytes.length, 128);
    if (sampleLen >= 8) {
      let evenZero = 0;
      let oddZero = 0;
      for (let i = 0; i < sampleLen; i += 2) {
        if (bytes[i] === 0) evenZero += 1;
        if (i + 1 < sampleLen && bytes[i + 1] === 0) oddZero += 1;
      }
      const pairs = Math.floor(sampleLen / 2);
      if (oddZero / pairs > 0.3 && evenZero / pairs < 0.05) {
        try { return new TextDecoder("utf-16le").decode(bytes); } catch { /* fall through */ }
      }
      if (evenZero / pairs > 0.3 && oddZero / pairs < 0.05) {
        try { return new TextDecoder("utf-16be").decode(bytes); } catch { /* fall through */ }
      }
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch { /* try legacy encodings */ }
    const tryDecode = (label) => {
      try { return new TextDecoder(label, { fatal: true }).decode(bytes); }
      catch { return null; }
    };
    const gb = tryDecode("gb18030");
    const sjis = tryDecode("shift_jis");
    if (gb != null && sjis != null) {
      const sjisKana = (sjis.match(/[\u3040-\u30ff]/g) || []).length;
      const gbKana = (gb.match(/[\u3040-\u30ff]/g) || []).length;
      if (sjisKana > gbKana + 2) return sjis;
      return gb;
    }
    if (gb != null) return gb;
    if (sjis != null) return sjis;
    for (const label of ["big5", "windows-1252"]) {
      const text = tryDecode(label);
      if (text != null) return text;
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  root.TingyiSubs = {
    cleanCue,
    parseTimestamp,
    parseSrt,
    parseVtt,
    parseAss,
    parseCaptionFile,
    parseCueJson,
    decodeSubtitleBytes,
    formatSrt,
    formatVtt,
    cuesFromTrackList,
    chooseCueTrack,
  };
})(globalThis);
