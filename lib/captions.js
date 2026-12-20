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
    const token = `${name} = `;
    let from = 0;
    while (from < html.length) {
      const at = html.indexOf(token, from);
      if (at < 0) return null;
      const start = html.indexOf("{", at);
      if (start < 0) return null;
      const json = sliceJson(html, start);
      if (json) {
        try {
          return JSON.parse(json);
        } catch {
          /* YouTube sometimes embeds a lookalike. Keep scanning. */
        }
      }
      from = at + token.length;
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

  function timedTextUrl(baseUrl) {
    const url = new URL(baseUrl, "https://www.youtube.com");
    url.searchParams.set("fmt", "json3");
    return url.toString();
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
            words[words.length - 1].end = Math.min(words[words.length - 1].end, wordStart);
          }
          if (!word) return;
          words.push({ text: word, start: wordStart, end });
        });
        if (words.length) cue.words = words;
      }
      cues.push(cue);
    });
    // JSON3 rolling captions keep the previous line visible for a few more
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
    parseJson3,
    tracksFromPlayer,
  };
})(globalThis);
