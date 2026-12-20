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
    const tail = text.replace(/["'”’）)\]]+$/, "");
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
    const words = (cue.words || []).filter((w) => w.text && w.end >= w.start)
      .map(({ text, start, end }) => ({ text, start, end }));
    const start = words[0]?.start ?? cue.start;
    const end = words.at(-1)?.end ?? cue.end;
    if (isNoise(text) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    const turn = /^>>\s*/.test(text);
    const plain = text.replace(/^>>\s*/, "");
    if (!plain) return [];
    const pieces = [];
    const boundaries = [];
    for (const match of plain.matchAll(/(?:[.!?]+["'”’)\]]*(?=\s)|[。！？]+[”’）]*)\s*/g)) {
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
      if (!last && (at - cursor < 0.45 || end - at < 0.45)) continue;
      const part = { text: plain.slice(from, cut).trim(), start: cursor, end: at, turn: !from ? turn : !boundaries.includes(from) };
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
  function splitSpeech(words) {
    const lower = words.map((word) => word.text.toLowerCase());
    const prices = new Float64Array(words.length + 1);
    const next = new Int32Array(words.length);
    const breaks = lower.map((right, index) => {
      if (!index) return 0;
      const left = lower[index - 1];
      const pair = right + " " + (lower[index + 1] || "");
      const phrase = pair + " " + (lower[index + 2] || "");
      const pause = words[index].start - words[index - 1].end;
      let cost = pause >= 0.32 ? -4 : pause >= 0.15 ? -2 : 0;
      if (/^(?:a|an|the|this|these|those|my|his|her|your|their|its|we|you|they|i|and|or|if|when|for|from|of|in|with|to|by|as|at|on|than|into|is|are|was|were|will|can|has|have|more|very|not|new|just|how|each|our|some|every|it|which|because)$/.test(left)
        || /^(?:then|now|however|today|finally|but|so|before|after|although|until|because|unless)$/.test(left)
        || /-(?:based|level|time|threaded|paradigm)$/.test(left)) cost += 12;
      if (/^(?:with the (?:goal|aim|intention|purpose)|as a result|in order to|on the other)$/.test(phrase)) cost -= 4;
      if (/^(?:think|believe|thought|know|say|says|said|guess|assume|whether|that|like|wish|hope|wonder|suppose|mean|means)$/.test(left)) cost += 7;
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
      result.push({ text: part.map((w) => w.text).join(" "), start: part[0].start,
        end: part.at(-1).end, words: part, turn: true, complete: true });
      i = j;
    }
    return result;
  }

  function regroupSpeech(parts) {
    const result = [];
    const run = [];
    const flush = () => {
      if (!run.length) return;
      const span = run.at(-1).end - run[0].start;
      if (span > 9 && /\b(?:the|that|with|and|from|this|you|we|to|it)\b/i.test(run.map((p) => p.text).join(" "))) {
        result.push(...splitSpeech(run.flatMap((p) => p.words)));
      } else result.push(...run);
      run.length = 0;
    };
    for (const part of parts) {
      const timed = part.words?.length && !/[.!?。！？♪\u3040-\u30ff\u3400-\u9fff]/.test(part.text)
        && part.words.map((word) => word.text).join(" ") === part.text;
      if (!timed || part.turn || (run.length && part.start - run.at(-1).end > 0.85)) flush();
      if (timed) run.push(part);
      else result.push(part);
    }
    flush();
    return result;
  }

  function segmentCues(cues) {
    const sentences = [];
    let current = null;
    function flush() {
      if (current && !isNoise(current.text)) sentences.push(current);
      current = null;
    }
    const parts = regroupSpeech(cues.flatMap(splitCue).sort((a, b) => a.start - b.start));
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
        if (words) current.words = words;
      } else {
        current.text = join(current.text, text);
        current.end = Math.max(current.end, end);
        if (current.words && words) current.words.push(...words);
        else delete current.words; // Partial word times would drop part of the audio.
      }
      if (part.complete || lyric || endsSentence(current.text)) flush();
    }
    flush();
    for (let i = 0; i < sentences.length; i += 1) {
      const sentence = sentences[i];
      const next = sentences[i + 1];
      sentence.end = Math.max(sentence.end, sentence.start + 0.45);
      if (next) sentence.end = Math.min(sentence.end, next.start);
    }
    return sentences.filter((sentence) => sentence.end > sentence.start);
  }

  // Each source token belongs to at most one target interval. Different
  // caption editors often split the two languages at different points.
  function alignOriginal(sentences, cues) {
    let index = 0;
    function assign(text, time) {
      while (index + 1 < sentences.length && time >= (sentences[index].end + sentences[index + 1].start) / 2) index++;
      const row = sentences[index];
      if (!row || time < row.start - 0.8 || time > row.end + 0.8) return;
      row.original = join(row.original, text);
    }
    for (const cue of cues || []) {
      const text = clean(cue.text);
      if (isNoise(text)) continue;
      if (!sentences[index]) break;
      // Prefer complete source cues when the mismatch is just an editor's
      // small boundary offset. This keeps "but" attached to its clause.
      while (index + 1 < sentences.length && cue.start >= sentences[index].end - 0.25) index++;
      const target = sentences[index];
      if (cue.start >= target.start - 0.45 && cue.end <= target.end + 0.45) {
        assign(text, (cue.start + cue.end) / 2);
      } else if (cue.words?.length) {
        for (const word of cue.words) assign(word.text, (word.start + word.end) / 2);
      } else {
        const tokens = text.split(/\s+/);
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
    const extra = next ? Math.min(0.8, Math.max(0, next.start - segment.end - 0.08)) : 0;
    // YouTube sometimes keeps the last caption on screen beyond the end of
    // the actual recording. Leave time for the audio element to start/stop.
    const limit = Number.isFinite(mediaDuration) && mediaDuration > 0 ? mediaDuration - 0.18 : Infinity;
    const remaining = Math.max(0.3, Math.min(segment.end + extra, limit) - now);
    // Do not squeeze speech into the sum of the word durations. Pauses
    // between words, and a small gap before the next sentence, are available.
    const fit = Math.max(1, duration / remaining);
    return Math.min(1.45, fit * playbackRate);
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

  root.TingyiSegment = { isNoise, segmentCues, alignOriginal, indexAt, nextIndex, speechRate, speechEnd, wordAt, speechElapsed, speechSpan, dubPace, playbackClock };
})(globalThis);
