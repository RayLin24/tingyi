(function (root) {
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const TERM_SKIP = new Set("the this that these those and but for with from they there when what where which while after before about into over then than here lecture sentence detail video caption today again".split(" "));
  const ORDINARY = new Set([
    ...TERM_SKIP,
    ..."a an of to in on at by is are was were be been being it its as or if so not no yes do does did done have has had can could would should will just only also very much many some such more most like make made time times line lines point said says look looks come came going want need used using each both same other another first second next last part parts good well long short high low back down still even really people person thing things example number system model train trains fast hello appears once large small there their your you we he she them our my because through during without within under above between something anything everything nothing already always never often every around across against schedule schedules scheduled detail details class change changes changed problem problems question questions answer answers way ways day days year years week weeks life hand hands place places case cases group groups fact facts work works working start started keep kept leave left call called try tried help helps new old big little great early late important possible able different".split(/\s+/),
  ]);

  function isOrdinary(word) {
    const key = String(word || "").toLowerCase();
    if (!key || ORDINARY.has(key)) return true;
    const stems = [];
    if (key.length > 4 && key.endsWith("ies")) stems.push(`${key.slice(0, -3)}y`);
    if (key.length > 4 && key.endsWith("es")) stems.push(key.slice(0, -2));
    if (key.length > 4 && key.endsWith("s")) stems.push(key.slice(0, -1));
    if (key.length > 4 && key.endsWith("ed")) stems.push(key.slice(0, -2));
    if (key.length > 5 && key.endsWith("ing")) stems.push(key.slice(0, -3), `${key.slice(0, -3)}e`);
    return stems.some((stem) => ORDINARY.has(stem));
  }

  function recurringTerms(lines) {
    const counts = new Map();
    const forms = new Map();
    const introduced = new Set();
    function add(form) {
      const key = form.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!forms.has(key)) forms.set(key, form);
    }
    (lines || []).forEach((line) => {
      const text = String(line || "");
      const seen = new Set();
      const covered = [];
      for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]{2,}(?:\s+[A-Z][A-Za-z0-9]{2,})+\b/g)) {
        const parts = match[0].split(/\s+/);
        let offset = 0;
        while (parts.length && TERM_SKIP.has(parts[0].toLowerCase())) {
          offset += parts[0].length + 1;
          parts.shift();
        }
        if (parts.length < 2) continue;
        const phrase = parts.join(" ");
        const key = phrase.toLowerCase();
        const start = match.index + offset;
        covered.push([start, start + phrase.length]);
        if (seen.has(key)) continue;
        seen.add(key);
        add(phrase);
      }
      for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]{2,}\b/g)) {
        if (covered.some(([from, to]) => match.index >= from && match.index < to)) continue;
        const word = match[0];
        const key = word.toLowerCase();
        if (TERM_SKIP.has(key) || isOrdinary(key) || seen.has(key)) continue;
        const atStart = match.index === 0 || /[.!?。！？]\s*$/.test(text.slice(0, match.index));
        if (atStart && !/^[A-Z0-9]{2,}$/.test(word)) continue;
        seen.add(key);
        add(word);
      }
      for (const match of text.matchAll(/\b[a-z][a-z0-9]{3,}\b/g)) {
        const word = match[0];
        if (isOrdinary(word) || seen.has(word)) continue;
        seen.add(word);
        add(word);
      }
      const named = introducedName(text);
      if (named && !isOrdinary(named)) {
        introduced.add(named.toLowerCase());
        if (!seen.has(named.toLowerCase())) add(named);
      }
    });
    const surfaces = new Map();
    (lines || []).forEach((line) => {
      for (const match of String(line || "").matchAll(/\b[A-Za-z][A-Za-z0-9]{3,}\b/g)) {
        const word = match[0].toLowerCase();
        const stem = word.replace(/(?:ing|ed|es|s)$/, "");
        if (!surfaces.has(stem)) surfaces.set(stem, new Set());
        surfaces.get(stem).add(word);
      }
    });
    return [...counts.entries()].filter(([key, count]) => {
      if (introduced.has(key)) return true;
      if (count < 2) return false;
      const stem = key.replace(/(?:ing|ed|es|s)$/, "");
      if ((surfaces.get(stem)?.size || 0) > 1 && commonShape(key)) return false;
      const form = forms.get(key) || "";
      if (form === key) {
        if (commonShape(key) || regularPlural(key) || neverNominal(lines, key)) return false;
        if (onlyTheSubject(lines, key) && !technicalPlural(key) && (key.length >= 5 || vowelGroups(key) < 2 || plainOpenHead(key))) return false;
      }
      return true;
    }).map(([key]) => forms.get(key));
  }

  function commonShape(word) {
    const key = String(word || "").toLowerCase();
    return /(?:tion|sion|ness|ment|ency|ancy|ance|ence|ity|ous|ful|less|able|ible|ing|ed|ly)$/.test(key);
  }

  function pluralStem(word) {
    const key = String(word || "").toLowerCase();
    if (!key.endsWith("s") || key.endsWith("ss")) return "";
    if (key.endsWith("ies") && key.length > 4) return `${key.slice(0, -3)}y`;
    if (key.endsWith("es") && key.length > 4) return key.slice(0, -2);
    return key.slice(0, -1);
  }

  function vowelGroups(word) {
    return (String(word || "").toLowerCase().match(/[aeiouy]+/g) || []).length;
  }

  let ordinaryPairs;
  function familiarShape(word) {
    if (!ordinaryPairs) {
      ordinaryPairs = new Set();
      ORDINARY.forEach((item) => {
        const text = `^${item}$`;
        for (let index = 0; index < text.length - 1; index += 1) ordinaryPairs.add(text.slice(index, index + 2));
      });
    }
    const text = `^${String(word || "").toLowerCase()}$`;
    for (let index = 0; index < text.length - 1; index += 1) {
      if (!ordinaryPairs.has(text.slice(index, index + 2))) return false;
    }
    return text.length > 2;
  }

  function plainOpenHead(word) {
    const key = String(word || "").toLowerCase();
    if (!familiarShape(key) || /[ou]/.test(key)) return false;
    return /[aeiouy]$/.test(key);
  }

  function regularPlural(word) {
    const stem = pluralStem(word);
    if (stem.length < 4) return false;
    if (stem.length < 5) return true;
    if (isOrdinary(stem) || isOrdinary(word)) return true;
    return /(?:ent|ant|ist|ian|man)$/.test(stem);
  }

  function technicalPlural(word) {
    return pluralStem(word).length >= 4 && !regularPlural(word);
  }

  function onlyTheSubject(lines, word) {
    const all = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
    const subject = new RegExp(`(?:^|[.!?]\\s+)the\\s+${escapeRegExp(word)}\\b`, "gi");
    let seen = 0;
    let heads = 0;
    (lines || []).forEach((line) => {
      seen += (String(line).match(all) || []).length;
      heads += (String(line).match(subject) || []).length;
    });
    return seen > 0 && heads === seen;
  }

  function neverNominal(lines, word) {
    const afterDet = new RegExp(`\\b(?:the|a|an|this|these|those|that)\\s+${escapeRegExp(word)}\\b`, "i");
    return !(lines || []).some((line) => afterDet.test(String(line)));
  }

  function mergeGlossary(manual, auto) {
    const rows = [];
    const seen = new Set();
    (manual || []).concat(auto || []).forEach((row) => {
      const source = String(row?.source || "").trim();
      const target = String(row?.target || "").trim();
      const key = source.toLowerCase();
      if (!source || !target || seen.has(key)) return;
      seen.add(key);
      rows.push(row);
    });
    return rows;
  }

  const IDIOMS = [
    [/\b(eat|eats|ate|eating)\s+(your|their|our|his|her)\s+lunch\b/gi, (_match, verb, who) => {
      const forms = { eat: "take", eats: "takes", ate: "took", eating: "taking" };
      return `${forms[verb.toLowerCase()] || "take"} ${who.toLowerCase()} business`;
    }],
    [/\bcosts an arm and a leg\b/gi, "is very expensive"],
    [/\bcost an arm and a leg\b/gi, "was very expensive"],
    [/\b(throw|throws|threw|thrown|throwing)\s+(him|her|them|me|us|you)\s+under the bus\b/gi, (_match, verb, who) => {
      const forms = { throw: "blame", throws: "blames", threw: "blamed", thrown: "blamed", throwing: "blaming" };
      return `${forms[verb.toLowerCase()] || "blame"} ${who.toLowerCase()} to protect themselves`;
    }],
    [/\b(kick|kicks|kicked|kicking)\s+the can down the road\b/gi, (_match, verb) => ({ kick: "delay the problem", kicks: "delays the problem", kicked: "delayed the problem", kicking: "delaying the problem" }[verb.toLowerCase()] || "delay the problem")],
    [/\btwist\s+(my|your|his|her|our|their)\s+arm\b/gi, (_match, who) => {
      const object = { my: "me", your: "you", his: "him", her: "her", our: "us", their: "them" };
      return `pressure ${object[who.toLowerCase()] || who}`;
    }],
    [/\bwater under the bridge\b/gi, "already in the past"],
    [/\bbeat(?:ing)? a dead horse\b/gi, (match) => (/beating/i.test(match) ? "arguing about a settled matter" : "keep arguing about a settled matter")],
    [/\blet sleeping dogs lie\b/gi, "leave the old problem alone"],
    [/\bcount your chickens(?: before they hatch)?\b/gi, "assume success before it happens"],
    [/\bare sitting on the fence\b/gi, "have not decided"],
    [/\bis sitting on the fence\b/gi, "has not decided"],
    [/\b(?:was|were) sitting on the fence\b/gi, "had not decided"],
    [/\bsat on the fence\b/gi, "had not decided"],
    [/\bsits on the fence\b/gi, "has not decided"],
    [/\bsit on the fence\b/gi, "not decide"],
    [/\bpull(?:ing)?\s+(my|your|his|her|our|their)\s+leg\b/gi, (_match, who) => {
      const object = { my: "me", your: "you", his: "him", her: "her", our: "us", their: "them" };
      const teasing = /^pulling/i.test(_match) ? "teasing" : "tease";
      return `${teasing} ${object[who.toLowerCase()] || who}`;
    }],
    [/(?<!n't\s)(?<!not\s)\bbreak a leg\b/gi, "good luck"],
    [/\b(hit|hits|hitting)\s+the sack\b/gi, (_match, verb) => ({ hit: "go to sleep", hits: "goes to sleep", hitting: "going to sleep" }[verb.toLowerCase()] || "go to sleep")],
    [/\bhold your horses\b/gi, "wait a moment"],
    [/\b(miss|missed|missing)\s+the boat\b/gi, (_match, verb) => `${verb.toLowerCase()} the chance`],
    [/\bbark(ing|ed)? up the wrong tree\b/gi, (_match, ending) => {
      const form = String(ending || "").toLowerCase();
      if (form === "ing") return "looking in the wrong place";
      if (form === "ed") return "looked in the wrong place";
      return "look in the wrong place";
    }],
    [/\bcry(?:ing)? over spilled milk\b/gi, (match) => (/crying/i.test(match) ? "worrying about what already happened" : "worry about what already happened")],
    [/\bthe elephant in the room\b/gi, "the obvious problem nobody mentions"],
    [/\bthe ball is in your court\b/gi, "it is your turn to decide"],
    [/\bunder the weather\b/gi, "feeling ill"],
  ];

  function rewritePigs(text) {
    if (!/\bwhen pigs fly\b/i.test(text)) return text;
    const rest = String(text).replace(/\bwhen pigs fly\b/gi, " ").replace(/\s+/g, " ").replace(/\s+([.!?])/g, "$1").trim();
    if (!rest) return "that will never happen";
    if (/\b(will happen|happens)\s*$/i.test(rest)) return rest.replace(/\b(will happen|happens)\s*$/i, "will never happen").replace(/^(that|this|it)\s+will never happen$/i, "that will never happen");
    if (/\bwill\b/i.test(rest)) return rest.replace(/\bwill\b/i, "will never");
    return `${rest} will never happen`.replace(/\s+/g, " ").trim();
  }

  function applyIdioms(text) {
    let next = rewritePigs(String(text || ""));
    const changes = [];
    if (next !== String(text || "")) changes.push({ from: String(text || ""), to: next });
    IDIOMS.forEach(([pattern, replacement]) => {
      next = next.replace(pattern, (...args) => {
        const value = typeof replacement === "function" ? replacement(...args) : replacement;
        if (value !== args[0]) changes.push({ from: args[0], to: value });
        return value;
      });
    });
    return { text: next, changes };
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
    const idiomChanges = [];
    const spoken = lines.map((line) => {
      const idiom = applyIdioms(line);
      if (idiom.changes.length) idiomChanges.push({ source: line, text: idiom.text, changes: idiom.changes });
      return idiom.text;
    });
    if (idiomChanges.length) options.onIdiom?.(idiomChanges);
    lines = spoken;
    lines.forEach((line, index) => {
      const key = `${source}>${target}|${line}`;
      if (cache.has(key)) results[index] = cache.get(key);
      else pending.push(index);
    });

    const groups = [];
    for (let index = 0; index < pending.length; index += batchSize) {
      groups.push(pending.slice(index, index + batchSize));
    }

    let carried = contextEntriesOf(options);
    const lineIndexes = Array.isArray(options.lineIndexes) ? options.lineIndexes : null;
    for (const group of groups) {
      const protectedLines = protectLines(group.map((index) => lines[index]), options.glossary);
      const currentText = protectedLines.texts.join("\n");
      let plans = planContextRequests(carried, currentText, options.contextBudget);
      plans = await Promise.all(plans.map((plan) => attachOmittedSummary(plan, carried, options)));
      const budget = Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET;
      const outcomes = [];
      for (const plan of plans) {
        try {
          const translated = await options.translateText(plan.text, source, target);
          const httpStatus = typeof options.readStatus === "function" ? options.readStatus() : 0;
          outcomes.push({ plan, translated: String(translated || ""), ok: true, error: "", httpStatus });
        } catch (error) {
          const httpStatus = typeof options.readStatus === "function" ? options.readStatus() : 0;
          outcomes.push({ plan, translated: "", ok: false, error: error?.message || String(error), httpStatus });
          if (plan.carriesCurrent && !plan.omittedSlice && !plan.control) options.onError?.(error);
        }
      }
      const candidates = outcomes.map((outcome) => {
        if (!outcome.ok || !outcome.plan.carriesCurrent) return { ...outcome, parts: null };
        const parts = outcome.translated.split(/\n/);
        const contextCount = outcome.plan.contextLineCount || 0;
        const aligned = contextCount
          ? parts.length === group.length + contextCount
          : parts.length === group.length;
        return {
          ...outcome,
          parts: aligned ? parts.slice(parts.length - group.length) : null,
        };
      }).filter((outcome) => outcome.parts);
      const usedPlans = new Set();
      if (!candidates.length) {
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
      } else {
        group.forEach((index, offset) => {
          const chosen = pickContextCandidate(candidates, lines[index]);
          usedPlans.add(chosen.plan);
          const value = restore(chosen.parts[offset], protectedLines.maps[offset]) || lines[index];
          results[index] = value;
          cache.set(`${source}>${target}|${lines[index]}`, value);
        });
      }
      const proseWith = outcomes.find((outcome) => outcome.plan.omittedProse && outcome.ok);
      const proseBase = outcomes.find((outcome) => outcome.plan.omittedProseBase && outcome.ok);
      if (proseWith && proseBase) {
        const full = proseWith.translated.trim();
        const ending = full.match(/([^。！？]{2,16}[。！？])$/);
        proseWith.currentLineTranslation = ending ? ending[1] : "";
      }
      outcomes.forEach((outcome) => {
        const used = usedPlans.has(outcome.plan);
        const parts = String(outcome.translated || "").split(/\n/);
        const contextCount = outcome.plan.contextLineCount || 0;
        const currentLineTranslation = outcome.currentLineTranslation
          || (outcome.ok && outcome.plan.carriesCurrent && parts.length >= contextCount + 1
            ? parts[parts.length - 1]
            : "");
        options.onContext?.({
          sent: outcome.plan.text,
          chars: outcome.plan.chars,
          verbatim: outcome.plan.verbatim,
          earliestIndex: outcome.plan.earliestIndex,
          originalIndexes: outcome.plan.originalIndexes || outcome.plan.indexes || [],
          omittedIndexes: outcome.plan.omittedIndexes || [],
          omittedSummary: outcome.plan.omittedSummary || "",
          boundCurrent: outcome.plan.boundCurrent || "",
          name: outcome.plan.name || "",
          nameSource: outcome.plan.nameSource || "",
          summaryInRequest: Boolean(outcome.plan.summaryInRequest),
          summaryError: outcome.plan.summaryError || "",
          carriesCurrent: outcome.plan.carriesCurrent,
          omittedSlice: Boolean(outcome.plan.omittedSlice),
          omittedProse: Boolean(outcome.plan.omittedProse),
          omittedProseBase: Boolean(outcome.plan.omittedProseBase),
          control: Boolean(outcome.plan.control),
          usedForCurrent: used,
          currentLineTranslation,
          responseTail: String(outcome.translated || "").slice(-240),
          sentTail: String(outcome.plan.text || "").slice(-180),
          omittedResolve: Boolean(outcome.plan.omittedResolve),
          omittedAttach: Boolean(outcome.plan.omittedAttach),
          englishRewritten: Boolean(outcome.plan.englishRewritten),
          resolveIndex: outcome.plan.resolveIndex ?? null,
          resolveSource: outcome.plan.resolveSource || "",
          resolveBefore: outcome.plan.resolveBefore || "",
          httpStatus: outcome.httpStatus || 0,
          reason: outcome.plan.reason || "",
          budget,
          carriedLines: carried.length,
          packedLines: outcome.plan.contextLineCount || 0,
          returned: outcome.ok,
          ok: outcome.ok,
          error: outcome.error,
          preview: outcome.plan.text.slice(0, 180),
        });
      });
      if (!candidates.length) {
        carried = carried.concat(group.map((index) => ({
          index: lineIndexes ? lineIndexes[index] : index,
          text: String(lines[index] || "").replace(/\s+/g, " ").trim(),
        })).filter((entry) => entry.text));
        continue;
      }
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

  const CONTEXT_STOP = new Set("a an the of to and or in on for with from by at as is are was were be been this that these those it its we you they i our your their not but if so than then just very sentence about".split(/\s+/));

  function contentWords(text) {
    return String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4 && !CONTEXT_STOP.has(word));
  }

  // The free endpoint only sees text inside the same request. Every slice of
  // earlier original lines is therefore sent together with the current lines.
  // A slice that shares words with the current line supplies that line's translation.
  function currentLineOf(candidate) {
    const parts = candidate?.parts;
    return parts && parts.length ? parts[parts.length - 1] : "";
  }

  function pickContextCandidate(candidates, sourceLine) {
    const attachedPick = candidates.find((item) => item.plan.omittedAttach);
    if (attachedPick) return attachedPick;
    const resolvedPick = candidates.find((item) => item.plan.omittedResolve);
    if (resolvedPick) return resolvedPick;
    const omitted = candidates.filter((item) => item.plan.omittedSlice);
    const baseline = candidates.find((item) => item.plan.control)
      || candidates.find((item) => !item.plan.omittedSlice);
    const changed = baseline
      ? omitted.find((item) => currentLineOf(item) && currentLineOf(item) !== currentLineOf(baseline))
      : null;
    if (changed) return changed;
    const pool = candidates.filter((item) => !item.plan.omittedSlice && !item.plan.control);
    const ranked = pool.length ? pool : candidates.filter((item) => !item.plan.control);
    if (!ranked.length) return baseline || candidates[candidates.length - 1];
    const words = contentWords(sourceLine);
    let best = ranked[ranked.length - 1];
    let bestScore = -1;
    ranked.forEach((candidate, order) => {
      const lines = String(candidate.plan.text || "").split("\n");
      const count = candidate.plan.contextLineCount || 0;
      const bag = lines.slice(0, count).join("\n").toLowerCase();
      let overlap = 0;
      words.forEach((word) => {
        if (bag.includes(word)) overlap += 1;
      });
      const recency = ranked.length > 1 ? order / (ranked.length - 1) : 1;
      const score = overlap + (recency * 0.2);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    });
    return best;
  }

  function sliceWithCurrent(entries, room) {
    const slices = [];
    const unpaired = [];
    let batch = [];
    let used = 0;
    function flush() {
      if (batch.length) slices.push(batch);
      batch = [];
      used = 0;
    }
    entries.forEach((entry) => {
      if (entry.text.length > room) {
        flush();
        unpaired.push(entry);
        return;
      }
      if (batch.length && used + 1 + entry.text.length > room) flush();
      const separator = batch.length ? 1 : 0;
      batch.push(entry);
      used += separator + entry.text.length;
    });
    flush();
    return { slices, unpaired };
  }

  function currentRequest(slice, current) {
    const contextText = joinText(slice);
    const text = contextText ? `${contextText}\n${current}` : current;
    return {
      text,
      chars: text.length,
      verbatim: true,
      earliestIndex: slice.length ? slice[0].index : null,
      carriesCurrent: true,
      reason: "",
      indexes: slice.map((entry) => entry.index),
      originalIndexes: slice.map((entry) => entry.index),
      contextLineCount: slice.length,
    };
  }

  // The public endpoint returned 200 at 12200 characters and 400 at 12300.
  // One request still cannot hold a long video. Earlier original lines are
  // split into slices, and each slice is sent with the current lines so the
  // middle is part of a current-line translation, not a discarded side request.
  function planContextRequests(previous, currentText, budget) {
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
        originalIndexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const together = `${joinText(entries)}\n${current}`;
    if (current.length <= limit && together.length <= limit) {
      requests.push(currentRequest(entries, current));
      return requests;
    }
    const room = limit - current.length - 1;
    if (room < 1) {
      requests.push(...packVerbatim(entries, limit).map((plan) => ({
        ...plan,
        originalIndexes: plan.indexes,
        reason: plan.reason || "当前这几句占满免费单次预算，这段原文无法和当前句放在同一次请求",
      })));
      requests.push({
        text: current,
        chars: current.length,
        verbatim: false,
        earliestIndex: null,
        carriesCurrent: true,
        reason: `当前这几句有 ${current.length} 字，占满免费单次 ${limit} 字，前文进不了这一次翻译`,
        indexes: [],
        originalIndexes: [],
        contextLineCount: 0,
      });
      return requests;
    }
    const span = spanForCurrent(entries, current, room);
    const omitted = entries.filter((entry) => !span.some((item) => item.index === entry.index));
    if (span.length) {
      const request = currentRequest(span, current);
      request.omittedIndexes = omitted.map((entry) => entry.index);
      request.reason = omitted.length
        ? `免费接口一次只能装下 ${limit} 字。当前句这一次同时带了序号 ${span.map((entry) => entry.index).join(",")} 的原文。另外 ${omitted.length} 句放不下，改由另一次请求和当前句一起送。`
        : "";
      requests.push(request);
    }
    if (omitted.length) {
      const { slices } = sliceWithCurrent(omitted, room);
      slices.forEach((slice) => {
        const request = currentRequest(slice, current);
        request.omittedSlice = true;
        request.reason = `序号 ${slice[0].index} 到 ${slice[slice.length - 1].index} 的原文另一次免费请求，末尾是当前句。`;
        requests.push(request);
        const defining = slice.find((entry) => /\b(?:called|named|names)\s+/i.test(entry.text)) || slice[slice.length - 1];
        const rest = slice.filter((entry) => entry !== defining);
        const prose = [...rest, { text: defining.text.replace(/[.。]\s*$/, "") }]
          .map((entry) => entry.text.replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" ");
        const continuous = `${prose} ${current}`.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
        if (!continuous.includes("\n") && continuous.length <= limit && continuous.length > current.length) {
          requests.push({
            text: continuous,
            chars: continuous.length,
            verbatim: true,
            earliestIndex: slice[0].index,
            carriesCurrent: false,
            omittedProse: true,
            reason: "省略原文和当前句放进同一段连续文本，中间不用换行。定义句末尾的句号去掉，让当前句接在同一段里。",
            indexes: slice.map((entry) => entry.index),
            originalIndexes: slice.map((entry) => entry.index),
            contextLineCount: 0,
          });
          requests.push({
            text: prose,
            chars: prose.length,
            verbatim: true,
            earliestIndex: slice[0].index,
            carriesCurrent: false,
            omittedProseBase: true,
            reason: "同一段连续文本去掉当前句，用来把整段译文里的当前句拆出来。",
            indexes: slice.map((entry) => entry.index),
            originalIndexes: slice.map((entry) => entry.index),
            contextLineCount: 0,
          });
        }
      });
      const pointed = attachReferredContent(current, omitted);
      const byIt = pointed.attached ? pointed : attachItContent(current, entries);
      const attached = byIt.attached ? byIt : attachNamedHead(current, entries);
      if (attached.attached) {
        requests.push({
          text: attached.text,
          chars: attached.text.length,
          verbatim: true,
          earliestIndex: attached.index,
          carriesCurrent: true,
          omittedAttach: true,
          englishRewritten: true,
          name: attached.name,
          nameSource: "omitted-original",
          boundCurrent: attached.text,
          resolveIndex: attached.index,
          resolveSource: attached.sourceText,
          resolveBefore: current,
          reason: `把省略原文序号 ${attached.index} 里被指的那句话接到当前句，保留后半句，再送去免费翻译。`,
          indexes: [attached.index],
          originalIndexes: [attached.index],
          contextLineCount: 0,
        });
      }
      const resolved = resolveFromOmitted(current, omitted);
      if (resolved.name) {
        requests.push({
          text: resolved.text,
          chars: resolved.text.length,
          verbatim: true,
          earliestIndex: resolved.index,
          carriesCurrent: true,
          omittedResolve: true,
          name: resolved.name,
          nameSource: "omitted-original",
          boundCurrent: resolved.text,
          resolveIndex: resolved.index,
          resolveSource: resolved.sourceText,
          resolveBefore: current,
          reason: `从省略原文序号 ${resolved.index} 解析当前句开头的 that/this，再单独送去免费翻译。`,
          indexes: [resolved.index],
          originalIndexes: [resolved.index],
          contextLineCount: 0,
        });
      }
      requests.push({
        text: current,
        chars: current.length,
        verbatim: true,
        earliestIndex: null,
        carriesCurrent: true,
        control: true,
        reason: "对照：当前句单独发送，不带被省略的前文原文。",
        indexes: [],
        originalIndexes: [],
        contextLineCount: 0,
      });
    }
    return requests;
  }

  function definedName(summary) {
    const source = String(summary || "");
    const skip = /^(this|that|the|lines|http|sentence|lecture|lecturer|hidden|pigment|river|market|stone|road|afternoon|light|town|old|detail|details)$/i;
    const caps = source.match(/\b[A-Z]{5,}\b/g) || [];
    return caps.find((item) => !skip.test(item)) || "";
  }

  function introducedName(text) {
    const source = String(text || "");
    const named = source.match(/\b(?:called|named|names)\s+(?:the\s+\w+\s+)?([A-Z][a-z]{2,})\b/);
    if (named && !/^(This|That|The|Lecture|Lecturer|Hidden|Pigment)$/.test(named[1])) return named[1];
    return definedName(source);
  }

  const UTTERANCE_ANAPHOR = new Set([
    "remark", "comment", "statement", "mention", "reference", "sentence", "phrase", "term",
    "name", "word", "note", "line", "quote", "saying", "claim", "observation",
    "description", "label", "title", "expression", "utterance",
  ]);

  function namedHead(text) {
    const match = String(text || "").match(/\b(?:called|named|names)\s+the\s+([A-Za-z]+)\s+[A-Z][a-z]{2,}\b/);
    return match ? match[1] : "";
  }

  function wordCount(text, word) {
    const pattern = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
    return (String(text || "").match(pattern) || []).length;
  }

  function referredClause(text) {
    const source = String(text || "").replace(/\s+/g, " ").trim();
    const parts = source.split(/(?<=[.。])\s+/).filter(Boolean);
    const hit = parts.find((part) => introducedName(part)) || source;
    return hit.replace(/[.。]\s*$/, "").replace(/^[A-Z]/, (letter) => letter.toLowerCase());
  }

  function attachReferredContent(current, entries) {
    const before = String(current || "");
    const pointed = resolveFromOmitted(before, entries);
    const opening = before.match(/^(?:that|this)\s+([A-Za-z]+)\b(.*)$/i);
    if (!pointed.name || !opening) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const clause = referredClause(pointed.sourceText);
    const words = clause.split(/\s+/).filter(Boolean);
    if (words.length < 4) {
      return { text: before, attached: false, rewritten: false, index: pointed.index, sourceText: pointed.sourceText, name: "" };
    }
    const noun = opening[1].toLowerCase();
    const rest = opening[2] || "";
    const text = `The ${noun} that ${clause}${rest.startsWith(" ") ? rest : ` ${rest}`}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: pointed.index,
      sourceText: pointed.sourceText,
      name: pointed.name,
    };
  }

  function attachItContent(current, entries) {
    const before = String(current || "");
    const opening = before.match(/^it\s+(?!(?:is|are|was|were|be)\b)(\S.*)$/i);
    const verb = (before.match(/^it\s+([A-Za-z]+)\b/i) || [])[1] || "";
    if (!opening || !verb) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const list = entries || [];
    const sentence = list.find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!sentence) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(sentence.text);
    const clause = referredClause(sentence.text);
    const verbStem = verb.toLowerCase().replace(/s$/, "");
    const confirmed = list.some((entry) => {
      const acted = new RegExp(`\\b(?:the\\s+)?${escapeRegExp(head)}\\s+([A-Za-z]+)\\b`, "gi");
      for (const match of String(entry?.text || "").matchAll(acted)) {
        const left = match[1].toLowerCase().replace(/s$/, "");
        if (left.length >= 3 && left === verbStem) return true;
      }
      return false;
    });
    if (!confirmed || !head || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: sentence.index ?? null, sourceText: sentence.text, name: "" };
    }
    const text = `The ${head} that ${clause} ${opening[1]}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: sentence.index ?? null,
      sourceText: sentence.text,
      name: introducedName(sentence.text),
    };
  }

  function attachNamedHead(current, entries) {
    const before = String(current || "");
    if (/^(?:that|this|it)\b/i.test(before)) {
      return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    }
    const sentence = (entries || []).find((entry) => namedHead(entry?.text) && introducedName(entry?.text));
    if (!sentence) return { text: before, attached: false, rewritten: false, index: null, sourceText: "", name: "" };
    const head = namedHead(sentence.text);
    const clause = referredClause(sentence.text);
    const opening = before.match(new RegExp(`^the\\s+${escapeRegExp(head)}\\b(.*)`, "i"));
    if (!opening || !head || clause.split(/\s+/).filter(Boolean).length < 4) {
      return { text: before, attached: false, rewritten: false, index: sentence.index ?? null, sourceText: sentence.text, name: "" };
    }
    const rest = opening[1] || "";
    const text = `The ${head} that ${clause}${rest.startsWith(" ") ? rest : ` ${rest}`}`;
    return {
      text,
      attached: text !== before,
      rewritten: text !== before,
      index: sentence.index ?? null,
      sourceText: sentence.text,
      name: introducedName(sentence.text),
    };
  }

  function resolveFromOmitted(current, entries) {
    const list = entries || [];
    const sentence = list.find((entry) => introducedName(entry?.text));
    const name = sentence ? introducedName(sentence.text) : "";
    const before = String(current || "");
    const opening = before.match(/^(?:that|this)\s+([A-Za-z]+)\b/i);
    if (!name || !opening) return { text: before, name: "", index: null, sourceText: "" };
    const noun = opening[1];
    const omittedText = list.map((entry) => entry?.text || "").join("\n");
    const head = namedHead(sentence.text);
    const pointsAtDefinition = noun.toLowerCase() === head.toLowerCase() || UTTERANCE_ANAPHOR.has(noun.toLowerCase());
    if (!pointsAtDefinition || wordCount(omittedText, noun) >= 2) {
      return { text: before, name: "", index: null, sourceText: "" };
    }
    const text = before.replace(/^(?:that|this)\s+[A-Za-z]+\b/i, name);
    if (text === before) return { text: before, name: "", index: null, sourceText: "" };
    return { text, name, index: sentence.index, sourceText: sentence.text };
  }

  function bindMention(current, summary, extra) {
    const text = String(current || "");
    const summaryText = String(summary || "");
    const source = [summaryText, String(extra || "")].filter(Boolean).join("\n");
    const summaryName = introducedName(summaryText);
    const name = summaryName || introducedName(source);
    if (!name) return { text, name: "", nameSource: "" };
    const at = source.indexOf(name);
    const near = source.slice(Math.max(0, at - 80), at + name.length + 40).toLowerCase();
    let replaced = false;
    let bound = text.replace(/\b(?:that|this)\s+([A-Za-z]+)/gi, (match, noun) => {
      if (!near.includes(String(noun).toLowerCase())) return match;
      replaced = true;
      return name;
    });
    // A name the omitted summary already states can fill the opening
    // that/this, even when that noun is not the one next to the name.
    // A that/this whose noun is already common in the previous text stays.
    if (!replaced && summaryName) {
      const counts = new Map();
      source.toLowerCase().split(/[^a-z]+/).forEach((word) => {
        if (word) counts.set(word, (counts.get(word) || 0) + 1);
      });
      bound = text.replace(/^(?:that|this)\s+([A-Za-z]+)\b/i, (match, noun) => {
        if ((counts.get(noun.toLowerCase()) || 0) >= 2) return match;
        replaced = true;
        return summaryName;
      });
    }
    return { text: bound, name, nameSource: "" };
  }

  async function attachOmittedSummary(plan, carried, options) {
    if (!plan?.omittedIndexes?.length || typeof options.summarizeText !== "function") return plan;
    const omittedText = carried
      .filter((entry) => plan.omittedIndexes.includes(entry.index))
      .map((entry) => entry.text)
      .join("\n");
    if (!omittedText) return plan;
    try {
      const summary = String(await options.summarizeText(omittedText) || "").replace(/\s+/g, " ").trim();
      if (!summary) return plan;
      const lines = String(plan.text || "").split("\n");
      const currentLine = lines.pop() || "";
      const packedText = lines.join("\n");
      const fromSummary = introducedName(summary);
      const fromOmitted = introducedName(omittedText);
      const fromPacked = introducedName(packedText);
      const mention = bindMention(currentLine, summary, `${packedText}\n${omittedText}`);
      const bound = mention.text;
      const applied = bound !== currentLine;
      plan.name = applied ? mention.name : "";
      plan.nameSource = !applied ? "" : fromSummary ? "summary" : fromOmitted ? "omitted" : fromPacked ? "packed-context" : "";
      const used = lines.join("\n").length;
      const budget = Number(options.contextBudget) > 0 ? Number(options.contextBudget) : CONTEXT_BUDGET;
      const room = budget - used - bound.length - 2;
      const name = definedName(summary);
      const names = name ? [name] : [];
      let preferred = summary;
      if (names.length) {
        const at = summary.indexOf(names[0]);
        const start = Math.max(summary.lastIndexOf(".", at), summary.lastIndexOf("\n", at), summary.lastIndexOf("*", at));
        preferred = summary.slice(start + 1, at + names[0].length).replace(/^[\s.*]+/, "").trim();
      }
      let clipped = "";
      if (room >= 24) {
        clipped = preferred.length <= room
          ? preferred
          : preferred.slice(Math.max(0, preferred.length - room)).trim();
      }
      if (!clipped) {
        plan.summaryError = "摘要比剩余字数长，没有放进这次请求";
        plan.summaryInRequest = false;
        plan.boundCurrent = bound;
        if (bound !== currentLine) {
          lines.push(bound);
          plan.text = lines.join("\n");
          plan.chars = plan.text.length;
          plan.boundCurrent = bound;
        }
        return plan;
      }
      lines.push(clipped, bound);
      plan.text = lines.join("\n");
      plan.chars = plan.text.length;
      plan.contextLineCount = (plan.contextLineCount || 0) + 1;
      plan.omittedSummary = summary;
      plan.boundCurrent = bound;
      plan.summaryInRequest = true;
      return plan;
    } catch (error) {
      plan.summaryError = error?.message || String(error);
      return plan;
    }
  }

  function spanForCurrent(entries, current, room) {
    const words = new Set(contentWords(current));
    const chosen = [];
    function tryAdd(entry) {
      if (!entry || chosen.some((item) => item.index === entry.index)) return false;
      if (entry.text.length > room) return false;
      const next = [...chosen, entry].sort((left, right) => left.index - right.index);
      if (joinText(next).length > room) return false;
      chosen.push(entry);
      return true;
    }
    const counts = new Map();
    entries.forEach((entry) => {
      new Set(contentWords(entry.text)).forEach((word) => counts.set(word, (counts.get(word) || 0) + 1));
    });
    const rare = new Set([...words].filter((word) => (counts.get(word) || 0) <= Math.max(2, entries.length * 0.15)));
    entries.forEach((entry) => {
      if (contentWords(entry.text).some((word) => rare.has(word))) tryAdd(entry);
    });
    let left = 0;
    let right = entries.length - 1;
    while (left <= right) {
      tryAdd(entries[left]);
      if (left !== right) tryAdd(entries[right]);
      left += 1;
      right -= 1;
    }
    chosen.sort((left, right) => left.index - right.index);
    return chosen;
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
    bindMention,
    resolveFromOmitted,
    attachReferredContent,
    attachItContent,
    recurringTerms,
    mergeGlossary,
    applyIdioms,
    CONTEXT_BUDGET,
  };
})(globalThis);
