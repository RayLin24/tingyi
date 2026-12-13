(function (root) {
  function cleanCue(text) {
    return String(text || "")
      .replace(/<[^>]+>/g, "")
      .replace(/\{[^}]+\}/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, "\"")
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

  function parseBlocks(text, timed) {
    const cues = [];
    const blocks = String(text || "").replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n{2,}/);
    blocks.forEach((block) => {
      const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
      const timingIndex = lines.findIndex((line) => line.includes("-->"));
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
    if (!timed) return cues;
    return cues;
  }

  function wordsFromMarkup(raw, cueStart, cueEnd) {
    const parts = String(raw || "").split(/<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/);
    if (parts.length < 3) return null;
    const words = [];
    if (cleanCue(parts[0])) words.push({ text: cleanCue(parts[0]), start: cueStart, end: cueEnd });
    for (let index = 1; index < parts.length; index += 2) {
      const at = parseTimestamp(parts[index]);
      if (at == null) continue;
      if (words.length) words[words.length - 1].end = Math.min(words[words.length - 1].end, at);
      const text = cleanCue(parts[index + 1] || "");
      if (!text) continue;
      words.push({ text, start: at, end: cueEnd });
    }
    if (!words.length) return null;
    words.forEach((word) => {
      if (!(word.end > word.start)) word.end = Math.max(word.start, cueEnd);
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

  function parseCaptionFile(text) {
    const body = String(text || "");
    if (/WEBVTT/i.test(body.slice(0, 80))) return parseVtt(body);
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
    return rows.map((row) => ({
      start: Number(row.from ?? row.start ?? row.tStartMs / 1000),
      end: Number(row.to ?? row.end ?? ((row.tStartMs || 0) + (row.dDurationMs || 0)) / 1000),
      text: cleanCue(row.content || row.text || ""),
    })).filter((cue) => cue.text && Number.isFinite(cue.start) && cue.end > cue.start);
  }

  function cuesFromTrackList(tracks, target, source) {
    const list = [...(tracks || [])].filter((track) => track && (track.kind === "subtitles" || track.kind === "captions" || !track.kind));
    const pack = list.map((track) => {
      const cues = [...(track.cues || [])].map((cue) => ({
        start: cue.startTime,
        end: cue.endTime,
        text: cleanCue(cue.text),
      })).filter((cue) => cue.text && cue.end > cue.start);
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

  root.TingyiSubs = {
    cleanCue,
    parseTimestamp,
    parseSrt,
    parseVtt,
    parseCaptionFile,
    parseCueJson,
    cuesFromTrackList,
    chooseCueTrack,
  };
})(globalThis);
