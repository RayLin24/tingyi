(function (root) {
  function isNoise(text) {
    const trimmed = text.trim();
    if (!trimmed || !/[\p{L}\p{N}]/u.test(trimmed)) return true;
    if (/^[\[(][a-z]*([aeiouh])\1{3,}[a-z]*[!.?]*[\])]$/i.test(trimmed)) return true;
    return /^[\[(（【].{0,32}[\])）】]$/.test(trimmed)
      && /music|applause|laughter|singing|音乐|掌声|笑声|字幕|subscribe|bell/i.test(trimmed);
  }

  function clean(text) {
    return String(text || "")
      .replace(/\[(?:music|applause|laughter|laughs|cheering|silence|inaudible|音乐|掌声|笑声)\]/gi, " ")
      .replace(/\s+/g, " ").trim();
  }

  function join(left, right) {
    if (!left || !right) return left || right;
    const tight = /[\u3040-\u30ff\u3400-\u9fff]$/.test(left)
      || /^[\u3040-\u30ff\u3400-\u9fff，。！？、,.!?:;)]/.test(right)
      || /^['’](?:s|ll|d|re|ve|m|t)\b/i.test(right);
    return left + (tight ? "" : " ") + right;
  }

  function endsSentence(text) {
    const tail = text.replace(/["'”’）)\]」』】》]+$/, "");
    if (/(?:\.{2,}|…)$/.test(tail)) return false;
    if (/(?:^|\s)(?:Mr|Ms|Mrs|Dr|Prof|Sr|Jr|St|vs|e\.g|i\.e|(?:[a-z]\.)+[a-z])\.$/i.test(tail)) return false;
    return /[.!?。！？]$/.test(tail);
  }

  // Some ASR tracks put a whole unpunctuated paragraph in a single event.
  // Prefer a clause or a real pause; never slice a timed word or a decimal.
  function shorterCuts(text, start, end, words, offsets, boundaries) {
    const span = end - start;
    if (span <= 10 && text.length <= 190) return boundaries;
    const split = [];
    const timeAt = (cut) => {
      if (cut === text.length) return end;
      if (!words.length) return start + span * cut / text.length;
      return words[offsets.get(cut) - 1]?.end;
    };
    const choices = [];
    for (const match of text.matchAll(/[,;:，；、]\s*|\s+/g)) {
      const cut = match.index + match[0].length;
      if (/^\d/.test(text.slice(cut)) && /\d/.test(text[match.index - 1])) continue;
      const time = timeAt(cut);
      if (!Number.isFinite(time)) continue;
      const word = offsets.get(cut);
      const gap = (words[word]?.start || time) - time;
      const strong = /[,;:，；、]/.test(match[0]) || gap > 0.22;
      const clause = /^(?:and|then|but|so|now|because|while|when|if|which|or|until|that)\b/i.test(text.slice(cut));
      choices.push({ cut, time, weight: strong ? 3 : clause ? 2 : 0 });
    }
    if (!choices.length && words.length && offsets.size) {
      for (const [cut, word] of offsets.entries()) {
        if (cut <= 0 || cut >= text.length) continue;
        const time = timeAt(cut);
        if (!Number.isFinite(time)) continue;
        const gap = (words[word]?.start ?? time) - time;
        choices.push({ cut, time, weight: gap > 0.22 ? 3 : gap > 0.08 ? 1 : 0 });
      }
    }
    let from = 0;
    let at = start;
    for (const until of [...boundaries, text.length]) {
      const finish = timeAt(until);
      if (!Number.isFinite(finish)) continue;
      while (finish - at > 10 || until - from > 190) {
        const groups = Math.max(2, Math.ceil((finish - at) / 8.5), Math.ceil((until - from) / 155));
        const goal = Math.min((until - from) / groups, 150);
        let best = null;
        for (const choice of choices) {
          const length = choice.cut - from;
          if (length < goal * 0.55 || choice.time - at < 0.65) continue;
          if (length > goal * 1.44 || length > 185 || choice.cut >= until || finish - choice.time < 0.65) break;
          const cost = Math.abs(length / goal - 1) * 7 + Math.max(0, choice.time - at - 9) * 2 - choice.weight;
          if (!best || cost < best.cost) best = { ...choice, cost };
        }
        if (!best) break;
        split.push(best.cut);
        at = best.time;
        from = best.cut;
      }
      if (until < text.length) split.push(until);
      from = until;
      at = finish;
    }
    return split;
  }

  // A subtitle's display interval is not a sentence boundary. In particular,
  // one manual YouTube cue often contains the end of A and the start of B.
  function splitCue(cue) {
    const text = clean(cue.text);
    const marker = /^(?:>>\s*|[-–—]\s+(?=\p{L}))/u;
    const turn = marker.test(text);
    const plain = text.replace(marker, "");
    // Keep offsets and the cleaned text in the same coordinate system.
    // JSON3 often attaches ">> " to the first timed word. Keeping it in
    // only the word array moves or drops every later sentence boundary.
    const words = (cue.words || []).filter((w) => w.text && w.end >= w.start)
      .map(({ text, start, end }) => ({ text: clean(text), start, end }))
      .filter((word) => word.text);
    if (turn && words.length) {
      words[0].text = words[0].text.replace(marker, "").replace(/^[-–—]$/, "");
      if (!words[0].text) words.shift();
    }
    const start = words[0]?.start ?? cue.start;
    const end = words.at(-1)?.end ?? cue.end;
    if (isNoise(text) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    if (!plain) return [];
    const pieces = [];
    const boundaries = [];
    for (const match of plain.matchAll(/(?:[.!?]+["'”’)\]」』】》]*(?=\s)|[。！？]+[”’）\]」』】》]*)\s*/g)) {
      const cut = match.index + match[0].length;
      if (cut < plain.length && endsSentence(plain.slice(0, cut).trim())) boundaries.push(cut);
    }
    // Only split a timed cue at an actual word boundary. For ordinary SRT
    // cues estimate the sentence cut, without manufacturing word timestamps.
    let from = 0;
    let wordFrom = 0;
    let cursor = start;
    const offsets = new Map();
    if (words.length) {
      let word = 0;
      let count = 0;
      let expected = words[0].text.replace(/\s/g, "").length;
      for (let i = 0; i < plain.length && word < words.length; i++) {
        if (!/\s/.test(plain[i])) count++;
        if (count === expected) {
          offsets.set(i + 1, word + 1);
          if (!/\s/.test(plain[i + 1])) {
            word++;
            expected += words[word]?.text.replace(/\s/g, "").length || 0;
          }
        }
      }
    }
    const cuts = shorterCuts(plain, start, end, words, offsets, boundaries);
    for (const cut of [...cuts, plain.length]) {
      const last = cut === plain.length;
      const wordTo = last ? words.length : offsets.get(cut);
      if (words.length && !(wordTo > wordFrom)) continue;
      const at = last ? end : words.length ? words[wordTo - 1].end : start + (end - start) * cut / plain.length;
      if (!last && (at - cursor < 0.2 || end - at < 0.1)) continue;
      const part = { text: plain.slice(from, cut).trim(), start: cursor, end: at, turn: !from ? turn : !boundaries.includes(from) };
      if (!from && turn) part.speakerChange = true;
      if (words.length) part.words = words.slice(wordFrom, wordTo);
      pieces.push(part);
      from = cut;
      wordFrom = wordTo;
      cursor = words[wordTo]?.start ?? at;
    }
    return pieces;
  }

  // YouTube's rolling English ASR often has no punctuation at all. Its
  // display-line breaks are unrelated to clauses. Use real word boundaries
  // and choose a sequence of short, speakable intervals across those lines.
  function splitSpeech(words, estimated = false) {
    const lower = words.map((word) => word.text.toLowerCase());
    const prices = new Float64Array(words.length + 1);
    const next = new Int32Array(words.length);
    const breaks = lower.map((right, index) => {
      if (!index) return 0;
      const left = lower[index - 1];
      const pair = right + " " + (lower[index + 1] || "");
      const phrase = pair + " " + (lower[index + 2] || "");
      const across = left + " " + right;
      const pause = words[index].start - words[index - 1].end;
      let cost = pause >= 0.32 ? -4 : pause >= 0.15 ? -2 : 0;
      if (estimated && words[index].cueStart) cost -= 0.75;
      // Strong signs of a new clause, and phrases that should stay together.
      if (/^but (?:on|at|under|over|for|with|inside|outside|the|there|here|this|that|when)$/.test(pair)) cost -= 6;
      // Keep the consequence of "so ... that" and the complement of a
      // passive verb with the clause that introduces them.
      if (right === "that" && /\bso (?!(?:we|you|he|she|it|i|the|they|now|that|this)\b)\w+/.test(
        lower.slice(Math.max(0, index - 10), index).join(" "))) cost += 9;
      if (/^(?:with|for|by)$/.test(right) && /^(?:is|was|been)$/.test(lower[index - 2]) && /ed$/.test(left)) cost += 6;
      // A possessive noun phrase or a plural subject with a finite verb
      // can start a new sentence even on a track with no punctuation.
      if (/^(?:its|his|her|their|our|my|your) [a-z]{3,} [a-z]{3,}$/.test(phrase)
        && /^(?:is|are|was|can|will|has|does)$/.test(lower[index + 3])) cost -= 10;
      if (/^[a-z]{3,} [a-z]{4,}s (?:will|can|often|should|have)$/.test(phrase)
        && !/^(?:when|where|while|if|that|which|the|our|its|many|these|those|my|and|most|your|of|for|with|all|by|some|his|their)$/.test(left)) cost -= 10;
      if (left === lower[index - 2] && /^(?:we|you|i|they|it|she|he)$/.test(right)) cost -= 6;
      // Object "you" can end a clause. Offset the subject penalty below.
      if (/^(?:every|each|all)$/.test(right) && /^(?:you|them|me|us)$/.test(left)
        && /^(?:of|is|has|will|was)$/.test(lower[index + 2])) cost -= left === "you" ? 20 : 8;
      if (/^(?:but (?:did|do|can|what|soon|now|then|in|if)|when (?:we|i|you|they)|did you|think of|imagine (?:you|a)|for instance|thanks for|thank you)$/.test(pair)) cost -= 6;
      if (/^(?:even though|follow (?:me|us|for))$/.test(pair)) cost -= 10;
      if (/^(?:it's|they're|we're|it|we|they) still$/.test(pair)
        && /\b(?:even though|although|despite)\b/.test(lower.slice(Math.max(0, index - 16), index).join(" "))) cost += 8;
      if (/^(?:right now|as well|in fact|such as|one of|part of|more than|less than|as if|as though|each other|so that|have to|as much|other hand|even though|computing power|data science|machine learning|source code|learning rate|itself is|in order|more capable|more efficient)$/.test(across)
        || /^(?:highly|most|less|becoming|become|almost|soon|quite|strongly|very|every|too|much|extremely|already|such|both|either|neither|several|many|named|called|using)$/.test(left)) cost += 10;
      if (right === "as" && /\b(?:think of|treat|use|picture|imagine)\b/.test(lower.slice(Math.max(0, index - 8), index).join(" "))) cost += 8;
      if (/^[a-z]+ (?:is|has|uses|allows|provides|was)$/.test(pair)
        && /^(?:[A-Z][a-z]+|python|javascript|typescript|rust|go|java)$/.test(words[index].text)) cost -= 6;
      if (/^(?:why (?:you|you'll|we|they)|that it|which is)$/.test(across)) cost += 10;
      if (/^(?:depending on|so many|but (?:crucially|importantly)|it's (?:commonly|often)|many (?:students|people|developers)|its (?:code|name|main)|define (?:a|an)|create (?:a|an)|it also|the (?:syntax|reason|problem)|this (?:eliminates|explains))$/.test(pair)) cost -= 5;
      if (/^(?:as (?:outlined|described|explained)|those \w+ed|instead of|think of)$/.test(pair)
        || /^(?:hit the (?:like|subscribe)|it might (?:be|figure)|this has been)$/.test(phrase)) cost -= 6;
      if (/^which is (why|how|where)$/.test(phrase)) cost -= 6;
      if (/^(?:with a (?:literal|single)|with the (?:help|same))$/.test(phrase)) cost += 6;
      if (/^[a-z]{5,}s (?:are|were) (?:not|never|required|optional|often|usually)$/.test(phrase)
        && !/^(?:the|these|those|many|some|our|their|all|both|any|most|no|your|and|or|type|such)$/.test(left)) cost -= 11;
      if (/^(?:it's|that's) (?:strongly|usually|often|actually|also|generally|still)$/.test(pair)
        || /^the [a-z]{3,} (?:is|was|has|can)$/.test(phrase)) cost -= 4;
      if (pair === "instead of" && !/^(?:we|you|they|he|she|it|[a-z]+) (?:use|uses|will|can|could|should|is|are)$/.test(lower.slice(index + 3, index + 5).join(" "))) cost += 4;
      if (estimated && /^(?:From|So|But|Now|How|When|What|The|It|In|You|To|Here|We|This|At)$/.test(words[index].text)) cost -= 6;
      if (/^(?:to|of|or|from)$/.test(right) && lower.slice(Math.max(0, index - 5), index).includes("from")) cost += 6;
      if (/^(?:identify|identifies|recognize|recognizes|explains?|describes?|detects?|finds?|makes?|provides?|outlined|defined|named)$/.test(left)) cost += 5;
      if (/^(?:and|but|as|so|when|because|then)$/.test(left) && /^(?:we|it|they|you|i|he|she|there|we're|you'll|it's)$/.test(right)) cost += 7;
      if (/^(?:a|an|the|this|these|those|my|his|her|your|their|its|we|you|they|i|and|or|if|when|for|from|of|in|with|to|by|as|at|on|than|into|is|are|was|were|will|can|has|have|more|very|not|new|just|how|each|our|some|every|it|which|because)$/.test(left)
        || /^(?:then|however|today|finally|but|so|before|after|although|until|because|unless|crucially|often)$/.test(left)
        || (left === "now" && lower[index - 2] !== "right")
        || /-(?:based|level|time|threaded|paradigm)$/.test(left)) cost += 12;
      if (/^(?:with the (?:goal|aim|intention|purpose)|as a result|in order to|on the other)$/.test(phrase)) cost -= 4;
      if (right !== "but"
        && /^(?:think|believe|thought|know|say|says|said|guess|assume|whether|that|like|wish|hope|wonder|suppose|mean|means)$/.test(left)) cost += 7;
      // A new subject followed by a finite verb often begins a new idea,
      // even when both clauses are shorter than our ideal narration slot.
      if (/^(?:it|this|they|we|he|she) (?:is|was|are|were)\b/.test(pair)) cost -= 3.5;
      if (/^(?:it|this|that|there|he|she|we|they|you|i) (?:is|was|are|were|can|could|might|did|do|need|want|have|has|will|may|means|should|allows|use|used|get|looks|takes|makes)\b/.test(pair)
        || /^(?:let's|it's|that's|here's|you'll|we're|there's|you've|i'm|today|however|now|finally|next)$/.test(right)
        || /^(?:for example|in fact|as a|at first|to do)$/.test(pair)) cost -= 5;
      else if (/^(?:but|because|while|although|then|so|instead|before|after|unless|until|when|without)$/.test(right)
        || /^(?:and|with) (?:it|a|the|i|you|we|they|that|this|now)$/.test(pair)) cost -= 3.5;
      else if (/^(?:and|with|which|that|where|to|by|or)$/.test(right)) cost -= 1;
      if (/^(?:is|are|was|were|has|have|had|of|than|can|could|should|will|would|did|does|a|an|the)$/.test(right)) cost += 3;
      if (/[;,:]$/.test(left)) cost -= 4;
      return cost;
    });
    // A bounded lookahead (at most 42 words) keeps long lectures linear.
    for (let i = words.length - 1; i >= 0; i--) {
      let best = Infinity;
      let length = 0;
      for (let j = i + 1; j <= Math.min(words.length, i + 42); j++) {
        const duration = words[j - 1].end - words[i].start;
        length += words[j - 1].text.length + (j > i ? 1 : 0);
        if (j > i + 1 && (length > 198 || duration > 10.5)) break;
        const short = Math.max(0, 2.6 - duration);
        const cost = prices[j] + (breaks[j] || 0) + 4.2 + (duration - 5.8) ** 2 / 4
          + short ** 2 * 2 + Math.max(0, length - 145) ** 2 / 400;
        if (cost < best) {
          best = cost;
          next[i] = j;
        }
      }
      prices[i] = best;
    }
    const result = [];
    for (let i = 0; i < words.length;) {
      const j = next[i] || i + 1;
      const part = words.slice(i, j);
      const row = { text: part.map((w) => w.text).join(" "), start: part[0].start,
        end: part.at(-1).end, turn: true, complete: true };
      if (!estimated) row.words = part;
      result.push(row);
      i = j;
    }
    return result;
  }

  // A creator may have corrected ASR text without adding punctuation.
  // Estimate clause boundaries within the *original* display intervals.
  // The estimates are never exposed or highlighted as real word timings.
  function estimatedTokens(part) {
    const tokens = [...part.text.matchAll(/\S+/g)];
    const at = (i) => i === tokens.length ? part.end
      : part.start + (part.end - part.start) * tokens[i].index / part.text.length;
    return tokens.map((match, i) => ({ text: match[0], start: at(i), end: at(i + 1), cueStart: i === 0 }));
  }

  function regroupSpeech(parts) {
    const result = [];
    const run = [];
    const singleWord = /^[a-z'-]+[,.!?;:]?$/i;
    const flush = () => {
      if (!run.length) return;
      const span = run.at(-1).end - run[0].start;
      const estimated = !run[0].words;
      const full = run.map((p) => p.text).join(" ");
      if ((span > 9 || full.length > 185) && (!estimated || run.length >= 3)
        && /\b(?:the|that|with|and|from|this|you|we|to|it)\b/i.test(full)) {
        const rows = splitSpeech(estimated ? run.flatMap(estimatedTokens) : run.flatMap((p) => p.words), estimated);
        if (run[0].speakerChange) rows[0].speakerChange = true;
        result.push(...rows);
      } else result.push(...run);
      run.length = 0;
    };
    for (const [index, part] of parts.entries()) {
      // JSON3 occasionally ends a timed line with a separate one-word
      // event. Its entire interval belongs to that word, with no offsets.
      if (!part.words && !part.turn && run.at(-1)?.words && singleWord.test(part.text)
        && part.start - run.at(-1).end < 0.25
        && (!parts[index + 1] || parts[index + 1].words || singleWord.test(parts[index + 1].text))) {
        part.words = [{ text: part.text, start: part.start, end: part.end }];
      }
      // Include the final word in the run before honoring its full stop.
      const timed = part.words?.length && !/[.!?。！？♪\u3040-\u30ff\u3400-\u9fff]/.test(part.text.replace(/[.!?]$/, ""))
        && part.words.map((word) => word.text).join(" ") === part.text;
      const manual = !part.words && /[a-z]/i.test(part.text) && !/[♪\u3040-\u30ff\u3400-\u9fff]/.test(part.text);
      if ((!timed && !manual) || part.turn || (run.length && (Boolean(run[0].words) !== Boolean(timed)
        || part.start - run.at(-1).end > 0.85))) flush();
      if (timed || manual) run.push(part);
      else result.push(part);
      if ((manual || timed) && endsSentence(part.text)) flush();
    }
    flush();
    return result;
  }

  function segmentCues(cues) {
    const sentences = [];
    let current = null;
    function appendWords(target, nextWords) {
      if (!target.words || !nextWords?.length) {
        delete target.words;
        return;
      }
      const lastStart = target.words.at(-1)?.start ?? -Infinity;
      if (nextWords[0].start < lastStart - 0.001) {
        delete target.words;
        return;
      }
      target.words.push(...nextWords);
    }
    function flush() {
      if (current && !isNoise(current.text)) sentences.push(current);
      current = null;
    }
    const parts = regroupSpeech((cues || []).flatMap(splitCue).sort((a, b) => a.start - b.start));
    for (const part of parts) {
      const { text, start, end, words } = part;
      const lyric = text.includes("♪");
      if (current) {
        const span = end - current.start;
        const long = span > 6.5 || current.text.length + text.length > 130;
        const continuation = /(?:[,，:;…]|\.{2,}|\b(?:a|an|the|to|that|if|of|for|and|or|is|are|with|in|how|what|which))$/i.test(current.text)
          || /^(?:and|or|but|so|which|that|of|in|on|to|for|with|by|because|from|when|as)\b/i.test(text);
        if (part.turn || lyric || start - current.end > 1.05 || span > 10 || current.text.length + text.length > 210
          || (long && !continuation && !endsSentence(text))) flush();
      }
      if (!current) {
        current = { start, end, text };
        if (part.speakerChange) current.speakerChange = true;
        if (words) current.words = words.map((w) => ({ ...w }));
      } else {
        current.text = join(current.text, text);
        current.end = Math.max(current.end, end);
        appendWords(current, words ? words.map((w) => ({ ...w })) : null);
      }
      if (part.complete || lyric || endsSentence(current.text)) flush();
    }
    flush();
    const merged = [];
    for (const sentence of sentences) {
      const prev = merged[merged.length - 1];
      if (prev && sentence.start <= prev.start + 0.001) {
        if (prev.text !== sentence.text) {
          prev.text = join(prev.text, sentence.text);
          appendWords(prev, sentence.words);
        } else if (!prev.words && sentence.words) {
          prev.words = sentence.words;
        }
        prev.end = Math.max(prev.end, sentence.end);
      } else {
        merged.push(sentence);
      }
    }
    for (let i = 0; i < merged.length; i += 1) {
      const sentence = merged[i];
      const next = merged[i + 1];
      sentence.end = Math.max(sentence.end, sentence.start + 0.45);
      if (next) sentence.end = Math.min(sentence.end, next.start);
      if (sentence.words?.length) {
        const clamped = sentence.words
          .filter((word) => word.start < sentence.end)
          .map((word) => ({ ...word, end: Math.max(word.start, Math.min(word.end, sentence.end)) }));
        if (clamped.length) sentence.words = clamped;
        else delete sentence.words;
      }
    }
    return merged.filter((sentence) => sentence.end > sentence.start);
  }

  // Each source token belongs to at most one target interval. Different
  // caption editors often split the two languages at different points.
  function alignOriginal(sentences, cues) {
    if (!Array.isArray(sentences) || !sentences.length) return sentences;
    let index = 0;
    function assign(text, time) {
      if (!text || !Number.isFinite(time)) return;
      while (index > 0 && time < (sentences[index - 1].end + sentences[index].start) / 2) index--;
      while (index + 1 < sentences.length && time >= (sentences[index].end + sentences[index + 1].start) / 2) index++;
      const row = sentences[index];
      if (!row || time < row.start - 0.8 || time > row.end + 0.8) return;
      row.original = join(row.original, text);
    }
    const sorted = [...(cues || [])]
      .filter((cue) => cue && Number.isFinite(cue.start) && Number.isFinite(cue.end))
      .sort((a, b) => a.start - b.start);
    for (const cue of sorted) {
      const text = clean(cue.text);
      if (isNoise(text)) continue;
      while (index > 0 && cue.start < sentences[index].start - 0.45) index--;
      while (index + 1 < sentences.length && cue.start >= sentences[index].end - 0.25) index++;
      const target = sentences[index];
      if (!target) break;
      if (cue.start >= target.start - 0.45 && cue.end <= target.end + 0.45) {
        assign(text, (cue.start + cue.end) / 2);
      } else if (cue.words?.length) {
        for (const word of cue.words) {
          const piece = clean(word.text);
          if (!piece || isNoise(piece)) continue;
          assign(piece, (word.start + word.end) / 2);
        }
      } else {
        const tokens = (/[\u3040-\u30ff\u3400-\u9fff]/.test(text) && !/\s/.test(text))
          ? subtitleUnits(text).map((u) => u.text.trim()).filter(Boolean)
          : text.split(/\s+/).filter(Boolean);
        tokens.forEach((token, i) => assign(token, cue.start + (i + 0.5) / tokens.length * (cue.end - cue.start)));
      }
    }
    return sentences;
  }

  function speechSpan(words) {
    return (words || []).reduce((sum, word) => sum + Math.max(0, word.end - word.start), 0);
  }

  function speechElapsed(words, time) {
    let elapsed = 0;
    (words || []).forEach((word) => {
      const span = Math.max(0, word.end - word.start);
      if (time >= word.end) elapsed += span;
      else if (time > word.start) elapsed += time - word.start;
    });
    return elapsed;
  }

  function wordAt(sentence, time) {
    const words = sentence?.words;
    if (!words?.length || typeof time !== "number") return null;
    return words.find((word) => time >= word.start && time < word.end) || null;
  }

  function playbackClock(segment, videoTime, bufferDuration) {
    if (segment?.words?.length) {
      const pace = dubPace(segment.words, videoTime, bufferDuration);
      return { source: "words", fit: pace.fit, offset: pace.offset, spoken: pace.spoken };
    }
    const slot = Math.max(0.3, (segment?.end || 0) - (segment?.start || 0));
    const offsetVideo = Math.max(0, videoTime - (segment?.start || 0));
    const natural = bufferDuration / slot;
    const fit = natural < 0.92 ? 1 : Math.min(natural, 1.45);
    return { source: "sentence", fit, offset: offsetVideo * fit, spoken: slot };
  }

  function dubPace(words, time, bufferDuration) {
    if (!words?.length) return null;
    const spoken = Math.max(0.3, speechSpan(words));
    const natural = bufferDuration / spoken;
    const fit = natural < 0.92 ? 1 : Math.min(natural, 1.45);
    const elapsed = Math.min(spoken, Math.max(0, speechElapsed(words, time)));
    return { fit, offset: Math.min(bufferDuration, elapsed * fit), spoken };
  }

  function nextIndex(sentences, time) {
    let low = 0;
    let high = sentences.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sentences[mid].start < time) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  // Synthesize a run of rapid cuts together. Subtitle times, revisions,
  // translation and navigation all continue to use the individual rows.
  function narrationEnd(rows, index) {
    const first = rows[index];
    if (!first || first.end - first.start > 1.65 || first.correction) return index;
    let last = index;
    for (let i = index + 1; i <= index + 5 && i < rows.length; i++) {
      const next = rows[i];
      if (next.speakerChange || next.correction || /^(?:[-–—]|\w{1,18}: )/.test(next.text)
        || next.start - rows[i - 1].end > 0.3 || next.end - first.start > 5.25
        || next.end - next.start > 1.9) break;
      last = i;
    }
    return last;
  }

  // Read a complete sentence but show only a comfortable amount at a time.
  // Keep real word intervals attached to the original side of each page.
  let wordBreaker;
  function subtitleUnits(text, words) {
    if (words?.length && words.map((word) => word.text).join(" ") === text) {
      return words.map((word, index) => ({ text: (index ? " " : "") + word.text, word }));
    }
    if (/[\u3040-\u30ff\u3400-\u9fff]/.test(text) && typeof Intl.Segmenter === "function") {
      wordBreaker ||= new Intl.Segmenter("zh", { granularity: "word" });
      const list = [];
      for (const part of wordBreaker.segment(text)) {
        if (!part.isWordLike && list.length) list.at(-1).text += part.segment;
        else list.push({ text: part.segment });
      }
      return list;
    }
    return Array.from(text.matchAll(/\s*\S+/g), (match) => ({ text: match[0] }));
  }

  function lineWidth(text) {
    let width = 0;
    for (const letter of text) {
      width += /\s/.test(letter) ? 0.3 : /[\x00-\x7f]/.test(letter) ? 0.53 : 1;
    }
    return width;
  }

  function pageBreaks(units, count, goals) {
    const lengths = [0];
    for (const item of units) lengths.push(lengths.at(-1) + lineWidth(item.text));
    const total = lengths.at(-1) || 1;
    const cuts = [0];
    for (let page = 1; page < count; page++) {
      let best = cuts.at(-1) + 1;
      let price = Infinity;
      const goal = goals?.[page] ?? page / count;
      for (let i = cuts.at(-1) + 1; i <= units.length - (count - page); i++) {
        const left = units[i - 1].text.trim();
        const right = units[i].text.trim();
        const delta = Math.abs(lengths[i] / total - goal);
        let cost = delta * count * 12;
        if (/[.!?。！？]$/.test(left)) cost -= 6;
        else if (/[,;:，；：]$/.test(left)) cost -= 5;
        else if (/、$/.test(left)) cost -= 2;
        if (/^(?:the|an?|to|from|of|in|at|this|their|and|is|are|with|for|的|把|是|和|用|与|让|从|在|对|被|更|不|也|能)$/i.test(left)) cost += 4;
        if (/^(?:and|but|or|when|if|so|因为|但是|因此|如果|然后|所以)$/i.test(right)) cost -= 1.3;
        if (/^(?:的|了|着|过|地|得|中|层|们|上|下|里|性|化|者|等|时|吗|呢|吧|啊)[，。！？、；：]?$/.test(right)) cost += 6;
        // Avoid splitting a domain name, decimal, measurement or extension.
        if ((/\w[./-]$/.test(left) && /^\w/.test(right))
          || (/\d$/.test(left) && /^(?:%|公里|千米|毫秒|分钟|小时|秒|年|月|日|个|次)/.test(right))) cost += 12;
        if (/^[，。！？、；：）】》]/.test(right) || /[（《【“]$/.test(left)) cost += 10;
        if (lengths[i] - lengths[cuts.at(-1)] < total / count * 0.5 || total - lengths[i] < total / count * 0.5) cost += 6;
        if (cost < price) { best = i; price = cost; }
      }
      cuts.push(best);
    }
    cuts.push(units.length);
    return { cuts, fractions: cuts.map((i) => lengths[i] / total) };
  }

  function subtitleFrames(row, width, size, mediaDuration, showSource = true) {
    const { start, end, text = "", translated = "", words } = row;
    const duration = (mediaDuration > start ? Math.min(end, mediaDuration) : end) - start;
    const room = Math.max(11, Math.min(38, width / size - 1.6));
    const translationWidth = lineWidth(translated) / room;
    // A full translation can reorder clauses. Avoid manufacturing extra
    // partial pairs solely to save a second line of the smaller source text.
    const sourceWidth = showSource ? lineWidth(text) * 0.81 / room : 0;
    const ratio = Math.max(translationWidth, sourceWidth);
    const bothWrap = Math.min(translationWidth, sourceWidth) > 0.94 && ratio > 1.04;
    const desired = Math.max(Math.ceil(translationWidth - 0.12), Math.ceil(ratio / 1.45),
      bothWrap ? Math.ceil(Math.min(translationWidth, sourceWidth) + 0.06) : 1);
    const clauses = translated.split(/[，。！？；：]/).filter((s) => lineWidth(s.trim()) >= 4).length;
    const natural = Math.min(clauses, Math.ceil(lineWidth(translated) / 14), Math.floor(duration / 1.65));
    const requested = Math.min(5, Math.floor(duration / 1.42), Math.max(desired, natural));
    if (requested < 2 || !translated || !text || text === translated) return [row];
    if (!bothWrap && translationWidth <= 1.25 && ratio < 1.95 && !/[,;?!，。！？；].{4,}/.test(translated)) return [row];
    const original = subtitleUnits(text, words);
    const chinese = subtitleUnits(translated);
    const count = Math.min(requested, original.length, chinese.length);
    if (count < 2) return [row];
    const preferPauses = natural >= count;
    const first = pageBreaks(preferPauses ? chinese : original, count);
    const second = pageBreaks(preferPauses ? original : chinese, count, first.fractions);
    const [source, target] = preferPauses ? [second, first] : [first, second];
    const frames = [];
    for (let i = 0; i < count; i++) {
      const left = original.slice(source.cuts[i], source.cuts[i + 1]);
      const right = chinese.slice(target.cuts[i], target.cuts[i + 1]);
      const at = left[0].word?.start ?? start + duration * source.fractions[i];
      if (i && (at - frames.at(-1).start < 0.85 || start + duration - at < 0.85)) return [row];
      if (i) frames.at(-1).end = at;
      const frame = {
        text: left.map((item) => item.text).join("").trim(),
        translated: right.map((item) => item.text).join("").trim(),
        start: i ? at : start, end,
      };
      if (left[0].word) frame.words = left.map((unit) => unit.word);
      frames.push(frame);
    }
    return frames;
  }

  // Detect pauses in the actual narration, not in the video's soundtrack.
  // Return media offsets in the voice clip's clock, which already accounts
  // for speed changes and pausing. Never pretend these are word timings.
  function narrationPauses(frames, buffer) {
    if (frames.length < 2 || !buffer?.numberOfChannels || buffer.duration < 1.6) return null;
    const rate = buffer.sampleRate;
    const step = Math.max(1, Math.round(rate / 100));
    const peaks = new Float32Array(Math.ceil(buffer.length / step));
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < peaks.length; i++) {
        let level = peaks[i];
        const end = Math.min(samples.length, (i + 1) * step);
        for (let k = i * step; k < end; k++) level = Math.max(level, Math.abs(samples[k]));
        peaks[i] = level;
        peak = Math.max(peak, level);
      }
    }
    if (peak < 0.001) return null;
    const floor = Math.min(0.008, peak * 0.02);
    const gaps = [];
    let start, end;
    for (let i = 0; i < peaks.length; i++) {
      if (peaks[i] <= floor) continue;
      const t = i * step / rate;
      if (end != null && t - end >= 0.09) gaps.push({ at: (end + t) / 2, duration: t - end });
      if (start == null) start = t;
      end = (i + 1) * step / rate;
    }
    if (!gaps.length || start == null || end == null) return null;
    const weights = frames.map((frame) => lineWidth(frame.translated));
    const total = weights.reduce((sum, n) => sum + n, 0);
    if (!(total > 0)) return null;
    const cuts = [0];
    let before = 0;
    for (let i = 1; i < frames.length; i++) {
      before += weights[i - 1];
      const goal = start + (end - start) * before / total;
      let cut, best = Infinity;
      for (const gap of gaps) {
        if (gap.at - Math.max(start, cuts.at(-1)) < 0.8 || end - gap.at < (frames.length - i) * 0.75) continue;
        if (Math.abs(gap.at - goal) > Math.min(0.85, (end - start) * 0.18)) continue;
        const score = Math.abs(gap.at - goal) - Math.min(gap.duration, 0.45);
        if (score < best) { best = score; cut = gap.at; }
      }
      if (cut == null) return null;
      cuts.push(cut);
    }
    return cuts;
  }

  // A media element can be playing well before its first audible sample.
  // Only skip verified encoder padding. Keep the quiet onset of consonants,
  // respect the earliest channel and leave a long deliberate pause intact.
  function speechStart(buffer) {
    const { length, sampleRate, numberOfChannels } = buffer;
    const limit = Math.min(length, Math.floor(0.45 * sampleRate));
    let first = limit;
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < first; i++) {
        if (Math.abs(samples[i]) > 0.0003) {
          first = i;
          break;
        }
      }
    }
    if (first >= limit || first < 0.12 * sampleRate) return 0;
    return Math.min(0.12, first / sampleRate - 0.065);
  }

  // Synthesized speech can contain half a second of near-digital silence
  // after the last consonant. Only inspect the tail, on *all* channels.
  // Leave breathing room, and never trim a silent/unknown buffer by guess.
  function speechEnd(buffer) {
    const { duration, sampleRate, numberOfChannels, length } = buffer;
    const from = Math.max(0, length - Math.ceil(1.2 * sampleRate));
    let last = -1;
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = length - 1; i >= from && i > last; i--) {
        if (Math.abs(samples[i]) > 0.0003) {
          last = i;
          break;
        }
      }
    }
    if (last < 0) return duration;
    const end = (last + 1) / sampleRate + 0.14;
    return duration - end >= 0.18 ? end : duration;
  }

  function speechRate(segment, next, now, duration, playbackRate = 1, mediaDuration = Infinity) {
    const speed = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    const clipDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const until = next?.start ?? mediaDuration;
    const extra = Number.isFinite(until) ? Math.min(0.8, Math.max(0, until - segment.end - 0.08)) : 0;
    // YouTube sometimes keeps the last caption on screen beyond the end of
    // the actual recording. Leave time for the audio element to start/stop.
    const limit = Number.isFinite(mediaDuration) && mediaDuration > 0 ? mediaDuration - 0.18 : Infinity;
    const remaining = Math.max(0.3, Math.min(segment.end + extra, limit) - now);
    // Do not squeeze speech into the sum of the word durations. Pauses
    // between words, and a small gap before the next sentence, are available.
    const fit = Math.max(1, clipDuration / remaining);
    return Math.min(1.45, Math.max(0.5, fit * speed));
  }

  function indexAt(sentences, time) {
    let found = -1;
    let low = 0;
    let high = sentences.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (sentences[mid].start <= time) {
        found = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    if (found < 0) return -1;
    if (time > sentences[found].end + 0.08) return -1;
    return found;
  }

  root.TingyiSegment = { isNoise, segmentCues, alignOriginal, indexAt, nextIndex, narrationEnd, subtitleFrames, narrationPauses, speechRate, speechStart, speechEnd, wordAt, speechElapsed, speechSpan, dubPace, playbackClock };
})(globalThis);
