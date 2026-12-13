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
        sentences.push({ start: current.start, end: current.end, text });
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
      if (!current) {
        current = { start, end, text, wordTimed: Boolean(cue.words?.length) };
      } else {
        const cjk = /[\u3400-\u9fff]$/.test(current.text) || /^[\u3400-\u9fff]/.test(text);
        current.text += `${cjk ? "" : " "}${text}`;
        current.end = Math.max(current.end, end);
        current.wordTimed = current.wordTimed || Boolean(cue.words?.length);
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

  root.TingyiSegment = { isNoise, segmentCues, indexAt };
})(globalThis);
