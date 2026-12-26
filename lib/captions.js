(function (root) {
  function sliceJson(text, start) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === "\"") inString = false;
        continue;
      }
      if (char === "\"") inString = true;
      else if (char === "{") depth += 1;
      else if (char === "}") {
        depth -= 1;
        if (depth === 0) return text.slice(start, index + 1);
      }
    }
    return null;
  }

  function extractAssigned(html, name) {
    const source = String(html || "");
    const escaped = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!escaped) return null;
    const regex = new RegExp(`${escaped}\\s*=\\s*(?=\\{)`, "g");
    let match;
    while ((match = regex.exec(source))) {
      const start = match.index + match[0].length;
      const json = sliceJson(source, start);
      if (json) {
        try {
          return JSON.parse(json);
        } catch {
          /* YouTube sometimes embeds a lookalike. Keep scanning. */
        }
      }
      regex.lastIndex = start + 1;
    }
    return null;
  }

  function normalize(code) {
    return String(code || "").toLowerCase().replaceAll("_", "-");
  }

  function family(code) {
    const track = normalize(code);
    if (!track) return "";
    if (track.startsWith("zh-hk") || track.startsWith("yue")) return "yue";
    if (track.startsWith("zh-tw") || track.startsWith("zh-hant") || track.includes("hant")) return "zh-hant";
    if (track === "zh" || track.startsWith("zh-")) return "zh";
    return track.split("-")[0];
  }

  function matchesTarget(code, target) {
    const left = family(code);
    const right = family(target);
    return Boolean(left && right && left === right);
  }

  function spokenLanguage(list, target, source) {
    if (source && source !== "auto") return source;
    // Language identification on very short or musical recordings can be
    // wrong. A creator's default source track beats a conflicting ASR guess.
    // YouTube may now expose one ASR track per dubbed audio language.
    // In that case list order is arbitrary. Use the selected audio's
    // default caption, then prefer English for the Chinese preset if
    // the player omitted the audio mapping.
    const autoTracks = list.filter((t) => t.kind === "asr");
    return list.find((t) => t.isDefault && t.kind !== "asr" && !matchesTarget(t.languageCode, target))?.languageCode
      || autoTracks.find((t) => t.isDefault)?.languageCode
      || (autoTracks.length > 1 && matchesTarget(target, "zh") ? autoTracks.find((t) => matchesTarget(t.languageCode, "en"))?.languageCode : "")
      || autoTracks[0]?.languageCode
      || (matchesTarget(target, "zh") ? list.find((t) => matchesTarget(t.languageCode, "en"))?.languageCode : "")
      || list.find((t) => t.isDefault)?.languageCode || "";
  }

  function rankTracks(tracks, target, source) {
    const list = (tracks || []).filter((track) => track?.baseUrl && !track.isAutoTranslated);
    const spoken = spokenLanguage(list, target, source);
    const score = (track) => {
      const manual = track.kind !== "asr";
      const exact = normalize(track.languageCode) === normalize(target);
      const targetTrack = matchesTarget(track.languageCode, target);
      return (manual && targetTrack ? 100 + (exact ? 4 : 0) : 0)
        + (matchesTarget(track.languageCode, spoken) ? 30 : 0)
        + (manual ? 10 : 0) + (track.isDefault ? 2 : 0);
    };
    return list.sort((a, b) => score(b) - score(a)).map((track) => ({
      ...track,
      languageCode: track.languageCode || "",
      kind: track.kind || "",
      name: track.name || track.languageCode || "",
      skipTranslation: matchesTarget(track.languageCode, target),
    }));
  }

  function chooseTrack(tracks, target, source) {
    return rankTracks(tracks, target, source)[0] || null;
  }

  const AUTH_PARAMS = [
    "pot", "potc", "c", "cver", "cbr", "cbrver", "cbrand", "cmodel",
    "cos", "cosver", "cplatform", "xorb", "xobt", "xovt",
  ];

  function timedTextUrl(baseUrl, origin = "https://www.youtube.com") {
    const url = new URL(baseUrl, origin || "https://www.youtube.com");
    url.searchParams.set("fmt", "json3");
    return url.toString();
  }

  function extractTimedTextMeta(rawUrl, origin = "https://www.youtube.com") {
    if (!rawUrl) return null;
    let url;
    try {
      url = new URL(String(rawUrl), origin || "https://www.youtube.com");
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || !/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(url.hostname)
      || !/^\/(?:api\/)?timedtext\/?$/.test(url.pathname)) {
      return null;
    }
    const authParams = {};
    for (const key of AUTH_PARAMS) {
      const value = url.searchParams.get(key);
      if (value) authParams[key] = value;
    }
    return {
      url: url.toString(),
      videoId: url.searchParams.get("v") || "",
      lang: url.searchParams.get("lang") || "",
      kind: url.searchParams.get("kind") || "",
      tlang: url.searchParams.get("tlang") || "",
      fmt: url.searchParams.get("fmt") || "",
      pot: authParams.pot || "",
      authParams: Object.keys(authParams).length ? authParams : null,
    };
  }

  function applyAuthParams(baseUrl, authParams, origin) {
    const url = new URL(timedTextUrl(baseUrl, origin));
    if (!authParams?.pot || url.searchParams.has("pot")) return url.toString();
    const existingClient = url.searchParams.get("c");
    if (existingClient && authParams.c && existingClient !== authParams.c) return url.toString();
    for (const key of AUTH_PARAMS) {
      const value = authParams[key];
      if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
    }
    return url.toString();
  }

  function trimOverlaps(cues) {
    // Rolling captions keep the previous line visible for a few more
    // seconds. Its last word isn't spoken over the following line.
    for (let index = 0; index + 1 < cues.length; index += 1) {
      const cue = cues[index];
      const next = cues[index + 1];
      const cut = next.words?.[0]?.start ?? next.start;
      if (cut <= (cue.words?.at(-1)?.start ?? cue.start) || cue.end <= cut) continue;
      cue.end = cut;
      if (cue.words?.length) cue.words.at(-1).end = Math.min(cut, cue.words.at(-1).end);
    }
    return cues;
  }

  function decodeXmlEntities(text) {
    return String(text || "").replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/g, (match, hex, dec, named) => {
      if (hex) {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (dec) {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      const table = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
      return table[named] ?? match;
    });
  }

  function attrValue(attrs, name) {
    const match = new RegExp(`(?:^|\\s)${name}=(["'])([^"']*)\\1`).exec(attrs || "");
    return match ? match[2] : "";
  }

  function parseJson3(payload) {
    const cues = [];
    (payload?.events || []).forEach((event) => {
      if (!event.segs) return;
      const text = event.segs.map((seg) => seg.utf8 || "").join("").replace(/\n/g, " ").trim();
      if (!text) return;
      const start = (event.tStartMs || 0) / 1000;
      const duration = Math.max((event.dDurationMs || 0) / 1000, 0.05);
      const end = start + duration;
      const cue = { start, end, text };
      if (event.segs.some((seg) => Number.isFinite(seg.tOffsetMs))) {
        const words = [];
        event.segs.forEach((seg) => {
          const wordStart = start + (Number(seg.tOffsetMs) || 0) / 1000;
          const word = String(seg.utf8 || "").replace(/\n/g, " ").trim();
          if (words.length && Number.isFinite(seg.tOffsetMs)) {
            const prev = words[words.length - 1];
            prev.end = Math.max(prev.start, Math.min(prev.end, wordStart));
          }
          if (!word) return;
          words.push({ text: word, start: wordStart, end: Math.max(end, wordStart) });
        });
        if (words.length) cue.words = words;
      }
      cues.push(cue);
    });
    return trimOverlaps(cues);
  }

  function parseXml(raw) {
    const source = String(raw || "");
    if (!source.includes("<")) return [];
    const cues = [];
    const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let match;
    while ((match = pRegex.exec(source))) {
      const attrs = match[1];
      const body = match[2];
      const tAttr = attrValue(attrs, "t");
      if (!tAttr) continue;
      const startMs = Number(tAttr);
      if (!Number.isFinite(startMs)) continue;
      const start = startMs / 1000;
      const durMs = Number(attrValue(attrs, "d")) || 0;
      const end = start + Math.max(durMs / 1000, 0.05);
      const segs = [];
      const sRegex = /<s\b([^>]*)>([\s\S]*?)<\/s>/gi;
      let segMatch;
      let cursor = 0;
      while ((segMatch = sRegex.exec(body))) {
        if (segMatch.index > cursor) {
          const bare = decodeXmlEntities(body.slice(cursor, segMatch.index).replace(/<[^>]+>/g, ""));
          if (bare) segs.push({ text: bare, offsetMs: NaN });
        }
        const offsetAttr = attrValue(segMatch[1], "t");
        const piece = decodeXmlEntities(segMatch[2].replace(/<[^>]+>/g, ""));
        segs.push({ text: piece, offsetMs: offsetAttr !== "" ? Number(offsetAttr) : NaN });
        cursor = segMatch.index + segMatch[0].length;
      }
      if (segs.length && cursor < body.length) {
        const trailing = decodeXmlEntities(body.slice(cursor).replace(/<[^>]+>/g, ""));
        if (trailing) segs.push({ text: trailing, offsetMs: NaN });
      }
      const fullText = (segs.length
        ? segs.map((seg) => seg.text).join("")
        : decodeXmlEntities(body.replace(/<[^>]+>/g, ""))).replace(/\n/g, " ").trim();
      if (!fullText) continue;
      const cue = { start, end, text: fullText };
      if (segs.length && segs.some((seg) => Number.isFinite(seg.offsetMs))) {
        const words = [];
        segs.forEach((seg) => {
          const wordStart = start + (Number.isFinite(seg.offsetMs) ? seg.offsetMs : 0) / 1000;
          const word = seg.text.replace(/\n/g, " ").trim();
          if (words.length && Number.isFinite(seg.offsetMs)) {
            const prev = words[words.length - 1];
            prev.end = Math.max(prev.start, Math.min(prev.end, wordStart));
          }
          if (!word) return;
          words.push({ text: word, start: wordStart, end: Math.max(end, wordStart) });
        });
        if (words.length) cue.words = words;
      }
      cues.push(cue);
    }
    if (cues.length) return trimOverlaps(cues);
    const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    while ((match = textRegex.exec(source))) {
      const attrs = match[1];
      const startAttr = attrValue(attrs, "start");
      if (startAttr === "") continue;
      const start = Number(startAttr);
      if (!Number.isFinite(start)) continue;
      const dur = Number(attrValue(attrs, "dur")) || 0;
      const end = start + Math.max(dur, 0.05);
      const text = decodeXmlEntities(match[2].replace(/<[^>]+>/g, "")).replace(/\n/g, " ").trim();
      if (!text) continue;
      cues.push({ start, end, text });
    }
    return trimOverlaps(cues);
  }

  function parseTimedText(raw) {
    const cleaned = String(raw || "").replace(/^\uFEFF/, "").replace(/^\)\]\}'[^\n]*\n/, "").trim();
    if (!cleaned) return [];
    if (cleaned.startsWith("{")) {
      try {
        return parseJson3(JSON.parse(cleaned));
      } catch {
        return [];
      }
    }
    if (/^WEBVTT/i.test(cleaned)) {
      return root.TingyiSubs?.parseVtt?.(cleaned) || [];
    }
    if (cleaned.startsWith("<")) {
      return parseXml(cleaned);
    }
    return [];
  }

  function tracksFromPlayer(player) {
    const renderer = player?.captions?.playerCaptionsTracklistRenderer;
    const tracks = renderer?.captionTracks || [];
    const audio = renderer?.audioTracks || [];
    const defaultIndex = (audio[renderer?.defaultAudioTrackIndex] || audio[0])?.defaultCaptionTrackIndex;
    return tracks.map((track, index) => ({
      baseUrl: track.baseUrl,
      languageCode: track.languageCode,
      isDefault: index === defaultIndex,
      isAutoTranslated: Boolean(track.isAutoTranslated),
      kind: track.kind || "",
      vssId: track.vssId || "",
      name: track.name?.simpleText
        || track.name?.runs?.map((run) => run.text).join("")
        || track.languageCode,
    }));
  }

  root.TingyiCaptions = {
    extractAssigned,
    spokenLanguage,
    chooseTrack,
    rankTracks,
    timedTextUrl,
    extractTimedTextMeta,
    applyAuthParams,
    parseJson3,
    parseXml,
    parseTimedText,
    tracksFromPlayer,
  };
})(globalThis);
