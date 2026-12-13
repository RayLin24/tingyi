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

    const sentIndexes = options.sentContext instanceof Set ? options.sentContext : null;
    let carried = contextEntriesOf(options);
    const lineIndexes = Array.isArray(options.lineIndexes) ? options.lineIndexes : null;
    for (const group of groups) {
      const protectedLines = protectLines(group.map((index) => lines[index]), options.glossary);
      const currentText = protectedLines.texts.join("\n");
      const plans = planContextRequests(carried, currentText, options.contextBudget, sentIndexes);
      const budget = Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET;
      for (const plan of plans) {
        if (plan.carriesCurrent) continue;
        try {
          await options.translateText(plan.text, source, target);
          plan.indexes.forEach((index) => sentIndexes?.add(index));
          options.onContext?.({
            sent: plan.text,
            chars: plan.chars,
            verbatim: plan.verbatim,
            earliestIndex: plan.earliestIndex,
            carriesCurrent: false,
            reason: plan.reason || "",
            budget,
            carriedLines: carried.length,
            packedLines: plan.indexes.length,
            returned: true,
            ok: true,
            preview: plan.text.slice(0, 180),
          });
        } catch (error) {
          options.onContext?.({
            sent: plan.text,
            chars: plan.chars,
            verbatim: plan.verbatim,
            earliestIndex: plan.earliestIndex,
            carriesCurrent: false,
            reason: plan.reason || "",
            budget,
            carriedLines: carried.length,
            packedLines: plan.indexes.length,
            returned: false,
            ok: false,
            error: error?.message || String(error),
            preview: plan.text.slice(0, 180),
          });
        }
      }
      const currentPlan = plans.find((plan) => plan.carriesCurrent) || {
        text: currentText,
        chars: currentText.length,
        verbatim: true,
        earliestIndex: null,
        indexes: [],
        contextLineCount: 0,
        reason: "",
      };
      const contextInfo = {
        sent: currentPlan.text,
        chars: currentPlan.chars,
        verbatim: currentPlan.verbatim,
        earliestIndex: currentPlan.earliestIndex,
        carriesCurrent: true,
        reason: currentPlan.reason || "",
        budget,
        carriedLines: carried.length,
        packedLines: currentPlan.contextLineCount || 0,
        returned: false,
        ok: false,
        preview: currentPlan.text.slice(0, 180),
      };
      let translated = "";
      let failed = false;
      try {
        translated = await options.translateText(currentPlan.text, source, target);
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
      const contextCount = currentPlan.contextLineCount || 0;
      const droppedContext = Boolean(contextCount && parts && parts.length === group.length + contextCount);
      const aligned = parts && (parts.length === group.length || droppedContext);
      const partOffset = droppedContext ? contextCount : 0;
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
      carried = carried.concat(group.map((index) => ({
        index: lineIndexes ? lineIndexes[index] : index,
        text: String(lines[index] || "").replace(/\s+/g, " ").trim(),
      })).filter((entry) => entry.text));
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

  function contextEntriesOf(options) {
    if (Array.isArray(options?.contextEntries)) {
      return options.contextEntries.map((entry, index) => ({
        index: Number.isInteger(entry?.index) ? entry.index : index,
        text: String(entry?.text ?? "").replace(/\s+/g, " ").trim(),
      })).filter((entry) => entry.text);
    }
    return String(options?.contextBefore || "").split("\n").map((line, index) => ({
      index,
      text: String(line || "").replace(/\s+/g, " ").trim(),
    })).filter((entry) => entry.text);
  }

  function asEntries(previous) {
    if (Array.isArray(previous) && previous.some((entry) => entry && typeof entry === "object" && "text" in entry)) {
      return previous.map((entry, index) => ({
        index: Number.isInteger(entry.index) ? entry.index : index,
        text: String(entry.text || "").replace(/\s+/g, " ").trim(),
      })).filter((entry) => entry.text);
    }
    const lines = Array.isArray(previous) ? previous : String(previous || "").split("\n");
    return lines.map((line, index) => ({
      index,
      text: String(line || "").replace(/\s+/g, " ").trim(),
    })).filter((entry) => entry.text);
  }

  function joinText(entries) {
    return entries.map((entry) => entry.text).join("\n");
  }

  function takeWhole(entries, maxChars, fromEnd) {
    const source = fromEnd ? [...entries].reverse() : entries;
    const kept = [];
    let used = 0;
    for (const entry of source) {
      const cost = entry.text.length + (kept.length ? 1 : 0);
      if (used + cost > maxChars) break;
      kept.push(entry);
      used += cost;
    }
    return fromEnd ? kept.reverse() : kept;
  }

  // Lines that do not fit beside the current sentences go out as their own
  // requests. Each request stays under the free limit and keeps whole sentences.
  function packVerbatim(entries, limit) {
    const requests = [];
    let batch = [];
    let used = 0;
    function flush() {
      if (!batch.length) return;
      const text = joinText(batch);
      requests.push({
        text,
        chars: text.length,
        verbatim: true,
        earliestIndex: batch[0].index,
        carriesCurrent: false,
        reason: "",
        indexes: batch.map((entry) => entry.index),
        contextLineCount: batch.length,
      });
      batch = [];
      used = 0;
    }
    entries.forEach((entry) => {
      if (entry.text.length > limit) {
        flush();
        const clipped = entry.text.slice(0, limit);
        requests.push({
          text: clipped,
          chars: clipped.length,
          verbatim: false,
          earliestIndex: entry.index,
          carriesCurrent: false,
          reason: `原句 ${entry.index} 有 ${entry.text.length} 字，超过免费单次 ${limit} 字，这一句不能整句原文送出`,
          indexes: [entry.index],
          contextLineCount: 1,
        });
        return;
      }
      if (batch.length && used + 1 + entry.text.length > limit) flush();
      const separator = batch.length ? 1 : 0;
      batch.push(entry);
      used += separator + entry.text.length;
    });
    flush();
    return requests;
  }

  // The public endpoint returned 200 at 12200 characters and 400 at 12300.
  // One request still cannot hold a long video. Split the earlier sentences
  // into more requests of the original lines. The request that translates the
  // current lines keeps the opening sentences and the latest sentences whole.
  // Nothing is shortened into a digest.
  function planContextRequests(previous, currentText, budget, sentIndexes) {
    const limit = Number(budget) > 0 ? Number(budget) : CONTEXT_BUDGET;
    const entries = asEntries(previous);
    const current = String(currentText || "");
    const requests = [];
    if (!entries.length) {
      requests.push({
        text: current,
        chars: current.length,
        verbatim: current.length <= limit,
        earliestIndex: null,
        carriesCurrent: true,
        reason: current.length <= limit ? "" : `当前这几句有 ${current.length} 字，超过免费单次 ${limit} 字`,
        indexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const together = `${joinText(entries)}\n${current}`;
    if (current.length <= limit && together.length <= limit) {
      requests.push({
        text: together,
        chars: together.length,
        verbatim: true,
        earliestIndex: entries[0].index,
        carriesCurrent: true,
        reason: "",
        indexes: entries.map((entry) => entry.index),
        contextLineCount: entries.length,
      });
      return requests;
    }
    const room = limit - current.length - 1;
    if (room < 1) {
      requests.push(...packVerbatim(entries, limit));
      requests.push({
        text: current,
        chars: current.length,
        verbatim: false,
        earliestIndex: null,
        carriesCurrent: true,
        reason: `当前这几句有 ${current.length} 字，占满免费单次 ${limit} 字，前文改走单独的原文请求`,
        indexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const openingCap = Math.min(Math.floor(limit / 2), room);
    let opening = takeWhole(entries, openingCap, false);
    if (!opening.length && entries[0].text.length <= room) opening = [entries[0]];
    const openingText = joinText(opening);
    const recentRoom = room - (opening.length ? openingText.length + 1 : 0);
    const afterOpening = entries.slice(opening.length);
    const recent = recentRoom > 0 ? takeWhole(afterOpening, recentRoom, true) : [];
    const middle = afterOpening.slice(0, afterOpening.length - recent.length);
    const pendingMiddle = sentIndexes
      ? middle.filter((entry) => !sentIndexes.has(entry.index))
      : middle;
    requests.push(...packVerbatim(pendingMiddle, limit));
    const contextEntries = opening.concat(recent);
    const contextText = joinText(contextEntries);
    const finalText = contextText ? `${contextText}\n${current}` : current;
    requests.push({
      text: finalText,
      chars: finalText.length,
      verbatim: true,
      earliestIndex: contextEntries.length ? contextEntries[0].index : null,
      carriesCurrent: true,
      reason: "",
      indexes: contextEntries.map((entry) => entry.index),
      contextLineCount: contextEntries.length,
    });
    return requests;
  }

  function packContext(previous, currentText, budget) {
    const plans = planContextRequests(previous, currentText, budget);
    const current = [...plans].reverse().find((plan) => plan.carriesCurrent);
    if (!current || !current.contextLineCount) return [];
    return current.text.split("\n").slice(0, current.contextLineCount);
  }

  root.TingyiTranslate = {
    protectLines,
    restore,
    translateLines,
    needsPublicPlayerSense,
    fitContext,
    packContext,
    planContextRequests,
    CONTEXT_BUDGET,
  };
})(globalThis);
