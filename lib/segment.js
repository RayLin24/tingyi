(function (root) {
  function isNoise(text) {
    const trimmed = text.trim();
    if (!trimmed || trimmed === "♪" || trimmed === "[Music]") return true;
    return /^[\[(（【].{0,32}[\])）】]$/.test(trimmed)
      && /music|applause|laughter|singing|音乐|掌声|笑声|字幕|subscribe|bell/i.test(trimmed);
  }

  function segmentCues(cues) {
    const sentences = [];
    let current = null;

    function flush() {
      if (!current) return;
      const text = current.text.replace(/\s+/g, " ").trim();
      if (text && !isNoise(text)) {
        const sentence = { start: current.start, end: current.end, text };
        if (current.words.length) sentence.words = current.words;
        sentences.push(sentence);
      }
      current = null;
    }

    function cueStart(cue) {
      return cue.words?.length ? cue.words[0].start : cue.start;
    }

    function cueEnd(cue) {
      return cue.words?.length ? cue.words[cue.words.length - 1].end : cue.end;
    }

    cues.forEach((cue) => {
      const text = String(cue.text || "").replace(/\s+/g, " ").trim();
      if (!text || isNoise(text)) return;
      const start = cueStart(cue);
      const end = cueEnd(cue);
      const lyric = text.includes("♪");
      if (current && (start - current.end > 1.05 || end - current.start > 6.5 || lyric)) flush();
      const words = (cue.words || []).map((word) => ({ text: word.text, start: word.start, end: word.end }));
      if (!current) {
        current = { start, end, text, words };
      } else {
        const cjk = /[\u3400-\u9fff]$/.test(current.text) || /^[\u3400-\u9fff]/.test(text);
        current.text += `${cjk ? "" : " "}${text}`;
        current.end = Math.max(current.end, end);
        if (words.length) current.words.push(...words);
      }
      if (lyric || /[.!?。！？…]["'”’）)\]]*$/.test(current.text) || current.text.length >= 140) flush();
    });
    flush();

    for (let index = 0; index < sentences.length; index += 1) {
      if (sentences[index].end - sentences[index].start < 0.45) {
        sentences[index].end = sentences[index].start + 0.45;
      }
      if (index > 0 && sentences[index].start < sentences[index - 1].end) {
        sentences[index - 1].end = Math.max(sentences[index - 1].start + 0.2, sentences[index].start);
      }
    }
    return sentences.filter((sentence) => sentence.end > sentence.start && sentence.text);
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

  root.TingyiSegment = { isNoise, segmentCues, indexAt, wordAt, speechElapsed, speechSpan, dubPace, playbackClock };
})(globalThis);
