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
      let translated = "";
      let failed = false;
      try {
        translated = await options.translateText(joined, source, target);
      } catch (error) {
        failed = true;
        options.onError?.(error);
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

  // The public endpoint returned 200 at 10000 characters and 400 at 11500.
  // The on-device model keeps a short pilcrow-separated list, then drops markers,
  // and it collapses newlines, so a longer request goes to the public endpoint.
  const CONTEXT_BUDGET = 8000;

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

  // The free endpoint rejects a request past about 10000 characters.
  // When earlier lines no longer fit, keep a short extract of them in front of
  // the newest lines so a long video is not only its last 8000 characters.
  function packContext(previous, currentText, budget) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const lines = (Array.isArray(previous) ? previous : String(previous || "").split("\n"))
      .map((line) => String(line || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const room = limit - String(currentText || "").length - 1;
    if (room < 1 || !lines.length) return [];
    const whole = fitContext(lines, currentText, limit);
    if (whole.length === lines.length) return whole;
    const reserve = Math.min(360, Math.floor(room / 5));
    if (reserve < 24) return whole;
    const tail = fitContext(lines, `${"x".repeat(reserve)}\n${currentText}`, limit);
    const dropped = lines.slice(0, lines.length - tail.length);
    let digest = dropped.map((line) => line.split(/\s+/).slice(0, 6).join(" ")).join("; ");
    if (digest.length > reserve) digest = digest.slice(0, reserve).replace(/;[^;]*$/, "");
    digest = digest.trim();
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
    CONTEXT_BUDGET,
  };
})(globalThis);
