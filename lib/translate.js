(function (root) {
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function protectLines(lines, glossary) {
    const pairs = (glossary || [])
      .filter((row) => row && String(row.source || "").trim().length >= 2 && String(row.target || "").trim())
      .map((row) => ({ source: String(row.source).trim(), target: String(row.target).trim() }))
      .sort((a, b) => b.source.length - a.source.length);
    let serial = 0;
    const maps = [];
    const texts = lines.map((line) => {
      let out = String(line || "");
      const local = [];
      pairs.forEach((pair) => {
        const pattern = new RegExp(escapeRegExp(pair.source), "gi");
        const token = `{{${serial}}}`;
        const next = out.replace(pattern, token);
        if (next === out) return;
        serial += 1;
        out = next;
        local.push({ token, target: pair.target });
      });
      maps.push(local);
      return out;
    });
    return { texts, maps };
  }

  function restore(text, local) {
    return (local || []).reduce((acc, row) => acc.split(row.token).join(row.target), String(text || ""));
  }

  // The on-device model turns an unknown name plus "player" into 球员 or 玩家.
  // A public translation of that one line is asked only in this shape. A line
  // that already says 播放器, or a lowercase sport or game collocation such as
  // "basketball player", is left as the on-device model wrote it.
  function needsPublicPlayerSense(source, translated) {
    const text = String(source || "");
    if (!text || /[\r\n]/.test(text)) return false;
    if (!/\b[A-Z][A-Za-z0-9]+\s+players?\b/.test(text)) return false;
    return /球员|玩家/.test(String(translated || ""));
  }

  async function translateLines(lines, options) {
    const source = options.source || "auto";
    const target = options.target;
    const cache = options.cache || new Map();
    const batchSize = options.batchSize || 5;
    const results = new Array(lines.length);
    const pending = [];
    lines.forEach((line, index) => {
      const key = `${source}>${target}|${line}`;
      if (cache.has(key)) results[index] = cache.get(key);
      else pending.push(index);
    });

    const groups = [];
    for (let index = 0; index < pending.length; index += batchSize) {
      groups.push(pending.slice(index, index + batchSize));
    }

    let carried = String(options.contextBefore || "")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    for (const group of groups) {
      const protectedLines = protectLines(group.map((index) => lines[index]), options.glossary);
      const contextLines = packContext(carried, protectedLines.texts.join("\n"), options.contextBudget);
      const joined = contextLines.length
        ? `${contextLines.join("\n")}\n${protectedLines.texts.join("\n")}`
        : protectedLines.texts.join("\n");
      const contextInfo = {
        sent: joined,
        budget: Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET,
        carriedLines: carried.length,
        packedLines: contextLines.length,
        returned: false,
        ok: false,
      };
      options.onContext?.(contextInfo);
      let translated = "";
      let failed = false;
      try {
        translated = await options.translateText(joined, source, target);
        options.onContext?.({
          ...contextInfo,
          returned: true,
          ok: Boolean(translated),
          resultChars: String(translated || "").length,
          preview: String(translated || "").slice(0, 180),
        });
      } catch (error) {
        failed = true;
        options.onError?.(error);
        options.onContext?.({
          ...contextInfo,
          returned: false,
          ok: false,
          error: error?.message || String(error),
        });
      }
      const parts = failed ? null : String(translated || "").split(/\n/);
      const droppedContext = Boolean(contextLines.length && parts && parts.length === group.length + contextLines.length);
      const aligned = parts && (parts.length === group.length || droppedContext);
      const partOffset = droppedContext ? contextLines.length : 0;
      if (!aligned) {
        for (let offset = 0; offset < group.length; offset += 1) {
          const index = group[offset];
          const one = protectLines([lines[index]], options.glossary);
          try {
            const raw = await options.translateText(one.texts[0], source, target);
            const value = restore(raw, one.maps[0]) || lines[index];
            results[index] = value;
            cache.set(`${source}>${target}|${lines[index]}`, value);
          } catch (error) {
            results[index] = lines[index];
            options.onError?.(error);
          }
        }
        continue;
      }
      group.forEach((index, offset) => {
        const value = restore(parts[partOffset + offset], protectedLines.maps[offset]) || lines[index];
        results[index] = value;
        cache.set(`${source}>${target}|${lines[index]}`, value);
      });
      for (const index of group) {
        if (!needsPublicPlayerSense(lines[index], results[index])) continue;
        const one = protectLines([lines[index]], options.glossary);
        try {
          const raw = await options.translateText(one.texts[0], source, target);
          const value = restore(raw, one.maps[0]) || results[index];
          results[index] = value;
          cache.set(`${source}>${target}|${lines[index]}`, value);
        } catch (error) {
          options.onError?.(error);
        }
      }
      carried = carried.concat(group.map((index) => String(lines[index] || "").replace(/\s+/g, " ").trim()).filter(Boolean));
    }
    return results;
  }

  // The public endpoint returned 200 at 12200 characters and 400 at 12300.
  // The on-device model keeps a short pilcrow-separated list, then drops markers,
  // and it collapses newlines, so a longer request goes to the public endpoint.
  // Stay under the failure. 12000 leaves a margin below the 12300 rejection.
  const CONTEXT_BUDGET = 12000;

  function fitContext(previous, currentText, budget) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const lines = (Array.isArray(previous) ? previous : String(previous || "").split("\n"))
      .map((line) => String(line || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const room = limit - String(currentText || "").length - 1;
    if (room < 1) return [];
    const kept = [];
    let used = 0;
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const cost = lines[index].length + (kept.length ? 1 : 0);
      if (used + cost > room) break;
      kept.unshift(lines[index]);
      used += cost;
    }
    return kept;
  }

  const STOP_WORDS = new Set("a an the of to and or in on for with from by at as is are was were be been this that these those it its we you they i our your their not but if so than then just very really also about into over".split(/\s+/));

  function contentWords(line) {
    return String(line || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
  }

  function repeatedTerms(lines) {
    const counts = new Map();
    lines.forEach((line) => {
      const seen = new Set();
      contentWords(line).forEach((word) => {
        if (seen.has(word)) return;
        seen.add(word);
        counts.set(word, (counts.get(word) || 0) + 1);
      });
    });
    const total = Math.max(1, lines.length);
    return [...counts.entries()]
      .filter(([, count]) => count >= 3 && count <= Math.max(3, total * 0.35))
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, 8)
      .map(([word]) => word);
  }

  function snippet(line, words) {
    const parts = String(line || "").split(/\s+/).filter(Boolean);
    if (parts.length > words) return parts.slice(0, words).join(" ");
    if (!parts.length) return "";
    if (parts.length === 1 && parts[0].length > 24) return parts[0].slice(0, 24);
    return parts.join(" ");
  }

  // Sample the lines that no longer fit: the first, the middle, the last,
  // then any repeated terms. A long video otherwise keeps only its newest
  // lines, and a prefix-only digest drops the middle.
  function videoDigest(lines, reserve) {
    const source = (lines || []).map((line) => String(line || "").replace(/\s+/g, " ").trim()).filter(Boolean);
    const room = Number(reserve) || 0;
    if (!source.length || room < 12) return "";
    const picks = [
      0,
      Math.floor((source.length - 1) / 2),
      source.length - 1,
    ];
    for (let slot = 0; slot < Math.min(source.length, 8); slot += 1) {
      const index = Math.round((slot * (source.length - 1)) / Math.max(1, 7));
      if (!picks.includes(index)) picks.push(index);
    }
    for (let words = 6; words >= 3; words -= 1) {
      const parts = [];
      picks.forEach((index) => {
        const text = snippet(source[index], words);
        if (!text || parts.includes(text)) return;
        const next = parts.length ? `${parts.join("; ")}; ${text}` : text;
        if (next.length <= room) parts.push(text);
      });
      if (!parts.length) continue;
      let digest = parts.join("; ");
      const terms = repeatedTerms(source).filter((term) => !digest.toLowerCase().includes(term));
      if (terms.length) {
        const withTerms = `${digest}; Terms: ${terms.join(", ")}`;
        if (withTerms.length <= room) digest = withTerms;
      }
      if (digest.length <= room) return digest;
    }
    return snippet(source[0], 3).slice(0, room);
  }

  // The free endpoint returned 200 at 12200 characters and 400 at 12300.
  // One request cannot carry a long video verbatim. Latest lines stay whole.
  // Lines that do not fit are replaced by videoDigest, which still names the
  // beginning, the middle, and repeated terms.
  function packContext(previous, currentText, budget) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const lines = (Array.isArray(previous) ? previous : String(previous || "").split("\n"))
      .map((line) => String(line || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const room = limit - String(currentText || "").length - 1;
    if (room < 1 || !lines.length) return [];
    const whole = fitContext(lines, currentText, limit);
    if (whole.length === lines.length) return whole;
    const reserve = Math.min(900, Math.floor(room / 5));
    if (reserve < 24) return whole;
    const tail = fitContext(lines, `${"x".repeat(reserve)}\n${currentText}`, limit);
    const dropped = lines.slice(0, lines.length - tail.length);
    const digest = videoDigest(dropped, reserve);
    if (!digest) return tail;
    return [digest, ...tail];
  }

  root.TingyiTranslate = {
    protectLines,
    restore,
    translateLines,
    needsPublicPlayerSense,
    fitContext,
    packContext,
    videoDigest,
    repeatedTerms,
    CONTEXT_BUDGET,
  };
})(globalThis);
