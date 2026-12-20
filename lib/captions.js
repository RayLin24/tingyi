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

  function chooseTrack(tracks, target, source) {
    const list = (tracks || []).filter((track) => track && track.baseUrl);
    const manual = list.filter((track) => track.kind !== "asr");
    const pool = manual.length ? manual : list;
    if (!pool.length) return null;
    const official = pool.find((track) => matchesTarget(track.languageCode, target));
    let chosen = official;
    if (!chosen && source && source !== "auto") {
      chosen = pool.find((track) => matchesTarget(track.languageCode, source)) || null;
    }
    if (!chosen) chosen = pool[0];
    return {
      baseUrl: chosen.baseUrl,
      languageCode: chosen.languageCode || "",
      kind: chosen.kind || "",
      name: chosen.name || chosen.languageCode || "",
      skipTranslation: Boolean(official),
    };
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
    return cues;
  }

  function tracksFromPlayer(player) {
    const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    return tracks.map((track) => ({
      baseUrl: track.baseUrl,
      languageCode: track.languageCode,
      kind: track.kind || "",
      name: track.name?.simpleText
        || track.name?.runs?.map((run) => run.text).join("")
        || track.languageCode,
    }));
  }

  root.TingyiCaptions = {
    extractAssigned,
    chooseTrack,
    timedTextUrl,
    parseJson3,
    tracksFromPlayer,
  };
})(globalThis);
