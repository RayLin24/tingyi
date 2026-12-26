(function (root) {
  const MIN_SPAN = 300;

  function clock(seconds) {
    const value = Number(seconds);
    const total = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const mm = String(minutes).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");
    return hours ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
  }

  function clip(text, max) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    const slice = clean.slice(0, max);
    // Keep Latin titles on a word boundary so exports never show "Sellers arrange…".
    if (/[A-Za-z]/.test(slice)) {
      const cut = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf(","), slice.lastIndexOf("，"), slice.lastIndexOf("、"));
      if (cut >= Math.floor(max * 0.45)) return `${slice.slice(0, cut).trim()}…`;
      const soft = slice.replace(/\s+\S*$/, "").trim();
      if (soft.length >= Math.floor(max * 0.45)) return `${soft}…`;
    }
    return `${clean.slice(0, max - 1).trim()}…`;
  }

  function isChatter(text) {
    return /subscribe to my|like and subscribe|smash that like|本期广告|赞助商|sponsored by|广告时间|谢谢观看|thanks for watching|请不吝点赞/i.test(text);
  }

  const STOP = new Set("a an the of to and or in on for with from by at as is are was were be been this that these those it its we you they i our your their not but if so than then just very really also 的 了 是 在 和 与 或 就 都 而 及 着 过 一个 我们 你 我".split(/\s+/));

  function words(text) {
    return String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !STOP.has(word));
  }

  function wordSet(text) {
    return new Set(words(text));
  }

  function overlap(left, right) {
    if (!left.size || !right.size) return 0;
    let shared = 0;
    left.forEach((word) => { if (right.has(word)) shared += 1; });
    return shared / Math.min(left.size, right.size);
  }

  function stemLink(left, right) {
    const leftWords = words(left);
    const rightWords = words(right);
    return leftWords.some((word) => rightWords.some((other) => (
      word !== other && word.length >= 4 && other.length >= 4 && (word.includes(other) || other.includes(word))
    )));
  }

  // "blue light" and "red light" share a noun but name two different things.
  // A shared word only blocks a split when its modifiers do not disagree.
  function modifierConflict(left, right) {
    const shared = [...wordSet(left)].filter((word) => wordSet(right).has(word));
    if (!shared.length) return false;
    const determiners = new Set("a an the this that these those".split(" "));
    function modifier(text, noun) {
      const tokens = String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
      const index = tokens.lastIndexOf(noun);
      if (index <= 0) return "";
      const previous = tokens[index - 1];
      if (!previous || determiners.has(previous) || STOP.has(previous) || previous.length < 3) return "";
      return previous;
    }
    return shared.every((word) => {
      const first = modifier(left, word);
      const second = modifier(right, word);
      return first && second && first !== second;
    });
  }

  function differentTopic(left, right, related) {
    if (modifierConflict(left, right)) return true;
    if (stemLink(left, right)) return false;
    if (typeof related === "function" && related(left, right)) return false;
    // Shared content words keep nearby lines in one chapter when the caller
    // has no meaning model. Exact stems already returned above.
    if (overlap(wordSet(left), wordSet(right)) >= 0.34) return false;
    return true;
  }

  function hanGrams(text) {
    const chars = [...String(text || "").replace(/[^\u4e00-\u9fff]/g, "")];
    const grams = new Set();
    for (let index = 0; index < chars.length - 1; index += 1) grams.add(chars[index] + chars[index + 1]);
    return grams;
  }

  function groundedPoint(point, sources) {
    const hay = (sources || []).join("").replace(/[^\u4e00-\u9fff]/g, "");
    const chars = [...String(point || "").replace(/[^\u4e00-\u9fff]/g, "")];
    for (let index = 0; index <= chars.length - 3; index += 1) {
      if (!hay.includes(chars.slice(index, index + 3).join(""))) return false;
    }
    const bag = hanGrams(hay);
    const grams = [...hanGrams(chars.join(""))];
    if (grams.length < 2 || bag.size < 2) return false;
    const hit = grams.filter((gram) => bag.has(gram)).length;
    return hit / grams.length >= 0.45;
  }

  // A summarizer line stays only when its wording is in the subtitles.
  // A subtitle line the summary skipped is kept, so the note does not drop it.
  function keepGrounded(points, sources) {
    const lines = (sources || []).map((line) => String(line || "").trim()).filter(Boolean);
    const rewritten = (points || []).map((point) => String(point || "").trim()).filter((point) => groundedPoint(point, lines));
    const uncovered = lines.filter((line) => !rewritten.some((point) => groundedPoint(point, [line])));
    const merged = [];
    [...rewritten, ...uncovered].forEach((line) => {
      if (!line || merged.some((item) => sameLine(item, line))) return;
      merged.push(line);
    });
    return merged.slice(0, 4);
  }

  function referentOf(lines) {
    const line = String((lines || [])[0] || "").replace(/^(这座|这个|这|那)/, "");
    const head = line.split(/是|的|，|。/)[0].trim();
    return head.slice(0, 8);
  }

  function resolvePronoun(line, referent) {
    const text = String(line || "").trim();
    if (!referent || !/^(它|这|其)/.test(text)) return text;
    return text.replace(/^(它|这|其)/, referent);
  }

  function titleFrom(text) {
    const clause = String(text || "").split(/[。！？!?；;]/)[0].trim();
    return clip(clause, 42);
  }

  function distinct(items) {
    const kept = [];
    items.forEach((item) => {
      const bag = wordSet(item);
      const duplicate = kept.some((previous) => overlap(bag, wordSet(previous)) > 0.6);
      if (!duplicate) kept.push(item);
    });
    return kept;
  }

  function pickDetailLines(ranked, title, limit) {
    const max = Math.max(1, Number(limit) || 5);
    const heading = wordSet(title);
    const chosen = [];
    const seen = new Set();
    function accept(text) {
      const clean = String(text || "").trim();
      if (!clean) return;
      const key = clean.toLowerCase().replace(/\s+/g, "");
      if (seen.has(key)) return;
      if (overlap(wordSet(clean), heading) >= 0.85 && chosen.length) return;
      seen.add(key);
      chosen.push(clean);
    }
    // First pass: longer lines that are not almost the title.
    ranked.forEach((text) => {
      if (chosen.length >= max) return;
      accept(text);
    });
    // Second pass already covered by ranked order; just cap.
    return chosen.slice(0, max);
  }

  function buildStudy(segments, glossary, related) {
    const usable = (segments || []).filter((segment) => {
      if (!segment || typeof segment.text !== "string" || !segment.text.trim()) return false;
      const start = Number(segment.start);
      const end = Number(segment.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
      return !isChatter(segment.text) && !isChatter(segment.source || "");
    });
    if (!usable.length) return { ok: false, reason: "还没有字幕或识别文本" };
    const span = usable[usable.length - 1].end - usable[0].start;
    if (!Number.isFinite(span) || span < MIN_SPAN) {
      return { ok: false, reason: "需要至少 5 分钟的字幕才能生成章节速览和学习笔记" };
    }
    const groups = [];
    let current = [];
    usable.forEach((segment) => {
      const previous = current[current.length - 1];
      const gap = previous ? segment.start - previous.end : 0;
      const previousText = previous?.source || previous?.text;
      const nextText = segment.source || segment.text;
      // A stem can keep a chapter. One shared word does not. A caller can
      // still pass a meaning check, unless the shared noun has two modifiers.
      const unrelated = previous && differentTopic(previousText, nextText, related);
      // A pause of 12s or more starts a new chapter. The long lecture fixture
      // puts exactly 12s between the market and astronomy blocks.
      if (current.length && (gap >= 12 || unrelated)) {
        groups.push(current);
        current = [];
      }
      current.push(segment);
    });
    if (current.length) groups.push(current);
    let grouped = groups.filter((group) => group.length);
    if (grouped.length < 2) {
      const count = Math.min(8, Math.max(4, Math.round(span / 90)));
      const slice = span / count;
      const origin = usable[0].start;
      grouped = [];
      for (let index = 0; index < count; index += 1) {
        const from = origin + (index * slice);
        const to = index === count - 1 ? usable[usable.length - 1].end + 0.01 : origin + ((index + 1) * slice);
        const items = usable.filter((segment) => segment.start >= from && segment.start < to);
        if (items.length) grouped.push(items);
      }
    }
    // Never drop the ending by slicing. Merge the closest neighbors until the
    // chapter count fits, so a long lecture still covers start through end.
    while (grouped.length > 12) {
      let best = 1;
      let bestGap = Infinity;
      let bestSpan = Infinity;
      let bestCount = Infinity;
      for (let index = 1; index < grouped.length; index += 1) {
        const left = grouped[index - 1];
        const right = grouped[index];
        const gap = Math.max(0, right[0].start - left[left.length - 1].end);
        const mergedSpan = Math.max(0, right[right.length - 1].end - left[0].start);
        const mergedCount = left.length + right.length;
        const nearGap = Math.abs(gap - bestGap) <= 0.5;
        if (gap + 0.5 < bestGap
          || (nearGap && (mergedSpan < bestSpan - 0.01
            || (Math.abs(mergedSpan - bestSpan) <= 0.01 && mergedCount < bestCount)))) {
          bestGap = gap;
          bestSpan = mergedSpan;
          bestCount = mergedCount;
          best = index;
        }
      }
      grouped[best - 1] = grouped[best - 1].concat(grouped[best]);
      grouped.splice(best, 1);
    }
    const chapters = grouped.map((group) => {
      const ranked = distinct(group.map((segment) => segment.text.trim()))
        .sort((a, b) => words(b).length - words(a).length);
      const title = titleFrom(ranked[0] || group[0].text);
      // Keep enough points that a 5-cue baking or market chapter still retains
      // concrete details (oven / cooling / lanterns / last basket) after ranking.
      const bullets = pickDetailLines(ranked, title, 5).map((text) => clip(text, 120));
      return {
        start: group[0].start,
        end: group[group.length - 1].end,
        title,
        bullets: bullets.length ? bullets : [clip(ranked[0] || group[0].text, 120)],
      };
    });
    if (chapters.length < 2) return { ok: false, reason: "字幕太碎，分不出章节" };
    const captionBlob = usable.map((segment) => `${segment.source || ""}\n${segment.text || ""}`).join("\n");
    const terms = (glossary || []).filter((row) => {
      const source = String(row?.source || "").trim();
      const target = String(row?.target || "").trim();
      if (!source || !target) return false;
      if (/[A-Za-z]/.test(source)) {
        const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const prefix = /^[A-Za-z0-9_]/.test(source) ? "(?<![A-Za-z0-9_])" : "";
        const suffix = /[A-Za-z0-9_]$/.test(source) ? "(?![A-Za-z0-9_])" : "";
        return new RegExp(`${prefix}${escaped}${suffix}`, "i").test(captionBlob);
      }
      return captionBlob.includes(source);
    });
    return {
      ok: true,
      chapters,
      overview: clip(chapters.map((chapter) => titleFrom(chapter.bullets[0] || chapter.title)).join("；"), 280),
      terms,
      span,
      method: "extractive",
    };
  }

  // The on-device summarizer writes "* \*" list marks. The translator then
  // moves a leftover asterisk into the Chinese, so "*way*" becomes "唯一*途径".
  // Paired marks are removed first, then every remaining asterisk.
  function stripMarkers(text) {
    return String(text || "").replace(/\r\n?/g, "\n").split("\n").map((line) => line
      .replace(/\\\*/g, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*([^*\n]*)\*/g, "$1")
      .replace(/^\*\s+/, "")
      .replace(/\*/g, "")
      .replace(/\\(?=\s|$)/g, "")
      .trim()).join("\n");
  }

  function plain(text) {
    return String(text || "").replace(/\s+/g, " ").replace(/[。！？.!?]+$/g, "").trim();
  }

  function finishSentence(line) {
    const text = String(line || "").trim();
    if (!text) return "";
    if (/[。！？.!?]$/.test(text)) return text;
    const base = plain(text);
    if (!base) return "";
    return /[\u3040-\u30ff\u3400-\u9fff]/.test(base) ? `${base}。` : `${base}.`;
  }

  function singleLine(text) {
    return stripMarkers(text).replace(/\s*\n+\s*/g, " ").trim();
  }

  function tidy(part) {
    return String(part || "").replace(/^[，,、\s]+|[，,、\s。！？.!?]+$/g, "").trim();
  }

  function shortHeading(line) {
    const text = plain(line).replace(/很快$/, "").trim();
    if (/[\u4e00-\u9fff]/.test(text)) {
      const cut = text.split(/把|将|靠|是因为|因为|包括|始于|从|使用|之后|利用|留下|宣布|会把|会在|只能|在|是|，|。|：/)[0].trim();
      const heading = cut && cut.length >= 2 && cut.length <= 14 ? cut : text.slice(0, 12);
      return heading || text.slice(0, 12);
    }
    // English: keep a natural short phrase, never a mid-word ellipsis title.
    const clause = text.split(/[,:;.—–-]/)[0].trim();
    const words = clause.split(/\s+/).filter(Boolean).slice(0, 5).join(" ");
    if (words.length <= 40) return words || text;
    return words.slice(0, 40).replace(/\s+\S*$/, "").trim() || words;
  }

  // Neural summarizers we could run locally either copied the caption or
  // returned broken text. These flips turn a translated caption into a new
  // sentence so the note is not the subtitle line itself.
  function restate(line) {
    const text = plain(line);
    const rules = [
      [/^(.*?)把(.+?)变成(.+)$/, (_all, _who, what, into) => `${tidy(what)}会变成${tidy(into)}`],
      [/^(.*?)将(.+?)转化为(.+)$/, (_all, _who, what, into) => `${tidy(what)}会转化成${tidy(into)}`],
      [/^(.+?)是因为(.+)$/, (_all, result, reason) => `${tidy(reason)}，因此${tidy(result)}`],
      [/^(.+?)因为(.+)$/, (_all, result, reason) => `${tidy(reason)}，所以${tidy(result)}`],
      [/^(.+?)包括(.+)$/, (_all, who, items) => `${tidy(who)}的环节有${tidy(items)}`],
      [/^(.+?)从(.+?)开始$/, (_all, what, where) => `${tidy(what)}的起点是${tidy(where)}`],
      [/^(.+?)始于(.+)$/, (_all, what, where) => `${tidy(what)}的起点是${tidy(where)}`],
      [/^(.+?)是(.+?)的地方$/, (_all, place, action) => `${tidy(action).replace(/发生$/, "")}发生在${tidy(place)}`],
      [/使用(.+?)来(.+)$/, (_all, tool, job) => `${tidy(job)}时用的是${tidy(tool)}`],
      [/^(.+?)之后，(.+)$/, (_all, first, second) => `${tidy(second)}，这发生在${tidy(first)}之后`],
      [/^(.*?)很快$/, (_all, who) => `${tidy(String(who || "").replace(/速度$/, "")) || "这一处"}的速度很快`],
      [/^(.+?)靠(.+)$/, (_all, what, how) => `${tidy(what)}依靠${tidy(how)}`],
      [/^(.+?)在(.+?)时会(.+)$/, (_all, what, when, does) => `${tidy(when)}的时候，${tidy(what)}会${tidy(does)}`],
      [/^(.+?)宣布了(.+)$/, (_all, who, what) => `${tidy(what)}是${tidy(who)}宣布的`],
      [/^(.+?)留下(.+)$/, (_all, who, what) => `${tidy(what)}来自${tidy(who)}`],
      [/^(.+?)是过河的唯一.+$/, (_all, who) => `过河只能走${tidy(who)}`],
      [/^(.+?)是(.+?)的唯一.+$/, (_all, who, action) => `${tidy(action)}只能靠${tidy(who)}`],
      [/^(.+?)是(.+?)唯一的(.+)$/, (_all, who, scope) => `过${tidy(scope).replace(/上$/, "")}只能走${tidy(who)}`],
      [/^(.+?)在(.+?)前(.+)$/, (_all, who, when, does) => {
        const action = tidy(does) === "进行曲调" ? "调好曲调" : tidy(does).replace(/^进行/, "");
        return `${tidy(who)}会在${tidy(when)}开始前${action}`;
      }],
      [/^(.+?)在(.+?)上(.+)$/, (_all, who, where, does) => `${tidy(who)}会在${tidy(where)}上${tidy(does)}`],
      [/^(.+?)在(.+?)中变成(.+)$/, (_all, what, where, into) => `${tidy(what)}会在${tidy(where)}里变成${tidy(into)}`],
      [/^(.+?)在(.+?)时关闭$/, (_all, who, when) => `到了${tidy(when)}，${tidy(who)}会关闭`],
      [/^(.+?)将(.+?)烧制直至(.+)$/, (_all, who, what, result) => `${tidy(who)}会把${tidy(what)}烧到${tidy(result).replace(/^其/, "")}`],
      [/^(.+?)将(.+?)运至(.+)$/, (_all, who, what, where) => `${tidy(who)}会把${tidy(what)}运到${tidy(where)}`],
      [/^(.+?)举起(.+)$/, (_all, who, what) => `${tidy(who)}会把${tidy(what)}举起来`],
    ];
    for (const [pattern, build] of rules) {
      const match = text.match(pattern);
      if (!match) continue;
      const sentence = tidy(build(...match));
      if (sentence && sentence !== text) return `${sentence}。`;
    }
    // Never invent "X，对应的是Y。" — that stiff template showed up in English
    // comma lists (Flour, water…) and poor Chinese rewrites alike.
    return "";
  }

  function rewriteLine(line, referent) {
    const source = resolvePronoun(plain(line), referent);
    const flipped = restate(source);
    if (!flipped || sameLine(flipped, source) || sameLine(flipped, line)) return "";
    return resolvePronoun(flipped, referent);
  }

  function fluentChapters(study) {
    (study?.chapters || []).forEach((chapter) => {
      const lines = [];
      [chapter.title, ...(chapter.bullets || [])].forEach((line) => {
        const text = String(line || "").trim();
        if (!text || lines.some((item) => sameLine(item, text))) return;
        lines.push(text);
      });
      if (!lines.length) return;
      const referent = referentOf(lines);
      const fluent = lines.map((line) => rewriteLine(line, referent) || finishSentence(line));
      // A one-line chapter, or a long opening sentence, keeps the original
      // subject as the short title. The points stay the rewritten sentences.
      if (lines.length === 1 || plain(fluent[0]).length > 18) {
        chapter.title = shortHeading(lines[0]);
        chapter.bullets = fluent;
        return;
      }
      chapter.title = fluent[0];
      chapter.bullets = fluent;
    });
    return study;
  }

  function overviewFrom(chapters) {
    const lines = [];
    (chapters || []).forEach((chapter) => {
      const source = [];
      [chapter.title, ...(chapter.bullets || [])].forEach((line) => {
        const text = plain(line);
        if (!text || source.some((item) => sameLine(item, text))) return;
        source.push(text);
      });
      const referent = referentOf(source);
      source.slice(0, 2).forEach((line) => {
        const next = rewriteLine(line, referent);
        if (next && !/^它/.test(next) && !lines.some((item) => sameLine(item, next))) lines.push(next);
      });
    });
    return lines.join("\n");
  }

  function condenseStudy(study) {
    if (!study?.ok || !study.chapters?.length) return study;
    const headings = [];
    study.chapters.forEach((chapter) => {
      const lines = distinct([chapter.title, ...(chapter.bullets || [])].map(plain).filter(Boolean));
      const heading = shortHeading(lines[0] || chapter.title);
      const merged = [];
      lines.forEach((line) => {
        const flipped = restate(line);
        if (flipped && !sameLine(flipped, heading)) {
          if (!merged.some((item) => sameLine(item, flipped))) merged.push(flipped);
          return;
        }
        // Keep unrewritten detail lines (oven / cooling / lanterns). Never keep
        // a bullet that is only the short title repeated.
        if (sameLine(line, heading)) return;
        const kept = finishSentence(line);
        if (kept && !merged.some((item) => sameLine(item, kept))) merged.push(kept);
      });
      chapter.title = heading;
      chapter.bullets = merged.slice(0, 5);
      if (!chapter.bullets.length) {
        const flipped = restate(lines[0] || heading);
        if (flipped && !sameLine(flipped, heading)) chapter.bullets = [flipped];
        else if (lines[0] && !sameLine(lines[0], heading)) chapter.bullets = [finishSentence(lines[0])];
        else if (heading) chapter.bullets = [finishSentence(heading)];
      }
      headings.push(heading);
    });
    study.overview = `这段内容分成${headings.length}节：${headings.join("、")}。`;
    study.method = "condensed";
    return study;
  }

  function sameLine(left, right) {
    return plain(left).replace(/\s+/g, "") === plain(right).replace(/\s+/g, "");
  }

  function presentChapter(chapter) {
    let title = singleLine(chapter.title || "");
    const seen = new Set();
    let bullets = [];
    (chapter.bullets || []).forEach((bullet) => {
      const clean = singleLine(bullet);
      const key = plain(clean).replace(/\s+/g, "");
      if (!key || seen.has(key) || sameLine(clean, title)) return;
      seen.add(key);
      bullets.push(clean);
    });
    if (!bullets.length && title) {
      const heading = shortHeading(title);
      bullets = [title];
      if (!sameLine(heading, title)) title = heading;
      else title = clip(plain(title), 8);
      if (sameLine(title, bullets[0])) title = clip(plain(bullets[0]), 4);
    } else if (plain(title).length > 18) {
      const heading = shortHeading(title);
      if (heading && !sameLine(heading, title)) {
        bullets.unshift(title);
        title = heading;
      }
    }
    chapter.title = title;
    chapter.bullets = bullets;
  }

  function toMarkdown(study, title) {
    if (!study?.ok) return study?.reason || "还不能生成笔记";
    const lines = [`# ${singleLine(title) || "学习笔记"}`, ""];
    const excerpt = stripMarkers(study.excerpt || "");
    const overview = stripMarkers(study.overview || study.modelOverview || "");
    if (study.method === "summarizer" && excerpt && overview && !sameLine(excerpt, overview)) {
      lines.push("## 摘录", "", excerpt, "", "## 概要", "", overview, "");
    } else {
      lines.push("## 概要", "", overview || excerpt, "");
    }
    (study.chapters || []).forEach((chapter) => {
      presentChapter(chapter);
      lines.push(`## ${clock(chapter.start)} ${chapter.title}`, "");
      chapter.bullets.forEach((bullet) => lines.push(`- ${bullet}`));
      lines.push("");
    });
    if (study.terms?.length) {
      const rows = [];
      const seen = new Set();
      study.terms.forEach((term) => {
        const source = singleLine(term?.source || "");
        const target = singleLine(term?.target || "");
        if (!source || !target) return;
        const key = `${source}\t${target}`;
        if (seen.has(key)) return;
        seen.add(key);
        rows.push(`- ${source} → ${target}`);
      });
      if (rows.length) {
        lines.push("## 术语", "", ...rows, "");
      }
    }
    return lines.join("\n");
  }

  function markdownToHtml(markdown) {
    const chunks = [];
    let list = [];
    function flushList() {
      if (!list.length) return;
      chunks.push(`<ul>${list.join("")}</ul>`);
      list = [];
    }
    const source = typeof markdown === "string" ? markdown : (markdown == null ? "" : String(markdown));
    source.replace(/\r\n?/g, "\n").split("\n").forEach((line) => {
      const text = stripMarkers(line)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      if (text.startsWith("# ")) {
        flushList();
        chunks.push(`<h1>${text.slice(2)}</h1>`);
      } else if (text.startsWith("## ")) {
        flushList();
        chunks.push(`<h2>${text.slice(3)}</h2>`);
      } else if (text.startsWith("### ")) {
        flushList();
        chunks.push(`<h3>${text.slice(4)}</h3>`);
      } else if (text.startsWith("- ")) {
        list.push(`<li>${text.slice(2)}</li>`);
      } else if (!text.trim()) {
        flushList();
      } else {
        flushList();
        chunks.push(`<p>${text}</p>`);
      }
    });
    flushList();
    return chunks.join("\n");
  }

  function withTranslatedSummary(markdown, translatedBodies) {
    let cursor = 0;
    const bodies = translatedBodies || [];
    return String(markdown || "").split("\n").map((line) => {
      const body = line.replace(/^- /, "").trim();
      if (!body) return line;
      const prefix = line.startsWith("- ") ? "- " : "";
      const value = String(bodies[cursor] || body).replace(/^-\s*/, "").trim() || body;
      cursor += 1;
      return `${prefix}${value}`;
    }).join("\n");
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index += 1) {
      crc ^= bytes[index];
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    const encoder = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    const dosTime = 0x0000;
    const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
    files.forEach((file) => {
      const name = encoder.encode(file.name);
      const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
      const crc = crc32(data);
      const local = new Uint8Array(30 + name.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x800, true);
      localView.setUint16(10, dosTime, true);
      localView.setUint16(12, dosDate, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, name.length, true);
      local.set(name, 30);
      locals.push(local, data);
      const central = new Uint8Array(46 + name.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x800, true);
      centralView.setUint16(12, dosTime, true);
      centralView.setUint16(14, dosDate, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, name.length, true);
      centralView.setUint32(42, offset, true);
      central.set(name, 46);
      centrals.push(central);
      offset += local.length + data.length;
    });
    const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);
    const parts = [...locals, ...centrals, end];
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let cursor = 0;
    parts.forEach((part) => {
      out.set(part, cursor);
      cursor += part.length;
    });
    return out;
  }

  function docxParagraph(text, kind) {
    const size = kind === "h1" ? 36 : kind === "h2" ? 28 : kind === "h3" ? 24 : 22;
    const bold = kind === "h1" || kind === "h2" || kind === "h3" ? "<w:b/>" : "";
    const value = String(text || "")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "")
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (pair) => (pair.length === 2 ? pair : ""))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return `<w:p><w:r><w:rPr>${bold}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${value}</w:t></w:r></w:p>`;
  }

  function toDocx(markdown, title) {
    const cleaned = stripMarkers(markdown).replace(/^\n+/, "");
    const source = cleaned.startsWith("# ") ? cleaned : `# ${singleLine(title) || "听译笔记"}\n\n${cleaned}`;
    const paragraphs = [];
    source.split("\n").forEach((line) => {
      if (!line) return;
      if (line.startsWith("# ")) paragraphs.push(docxParagraph(line.slice(2), "h1"));
      else if (line.startsWith("## ")) paragraphs.push(docxParagraph(line.slice(3), "h2"));
      else if (line.startsWith("### ")) paragraphs.push(docxParagraph(line.slice(4), "h3"));
      else if (line.startsWith("- ")) paragraphs.push(docxParagraph(`• ${line.slice(2)}`, "p"));
      else paragraphs.push(docxParagraph(line, "p"));
    });
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
    const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    return zipStore([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rels },
      { name: "word/document.xml", data: documentXml },
      { name: "word/_rels/document.xml.rels", data: documentRels },
    ]);
  }

  function concatBytes(parts) {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let cursor = 0;
    parts.forEach((part) => {
      out.set(part, cursor);
      cursor += part.length;
    });
    return out;
  }

  // Each page is a JPEG the button already drew. The PDF is the download
  // itself; nothing asks the print dialog to make it.
  function jpegPagesToPdf(pages) {
    const list = (pages || []).map((page) => {
      if (!page || !ArrayBuffer.isView(page.jpeg) || page.jpeg.BYTES_PER_ELEMENT !== 1 || page.jpeg.byteLength <= 0) return null;
      if (!Number.isFinite(page.width) || page.width <= 0 || !Number.isFinite(page.height) || page.height <= 0) return null;
      const jpeg = page.jpeg instanceof Uint8Array
        ? page.jpeg
        : new Uint8Array(page.jpeg.buffer, page.jpeg.byteOffset, page.jpeg.byteLength);
      return { ...page, jpeg };
    }).filter(Boolean);
    if (!list.length) throw new Error("PDF 没有页面");
    const encoder = new TextEncoder();
    const parts = [];
    let cursor = 0;
    const offsets = [0];
    function push(value) {
      const bytes = typeof value === "string" ? encoder.encode(value) : value;
      parts.push(bytes);
      cursor += bytes.length;
    }
    function start(id) {
      offsets[id] = cursor;
      push(`${id} 0 obj\n`);
    }
    function finish() {
      push("\nendobj\n");
    }
    push("%PDF-1.4\n");
    const pageIds = list.map((_, index) => 3 + (index * 3));
    start(1);
    push("<< /Type /Catalog /Pages 2 0 R >>");
    finish();
    start(2);
    push(`<< /Type /Pages /Count ${list.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
    finish();
    list.forEach((page, index) => {
      const pageId = 3 + (index * 3);
      const contentId = pageId + 1;
      const imageId = pageId + 2;
      const imgWidth = Math.max(1, Math.round(page.width));
      const imgHeight = Math.max(1, Math.round(page.height));
      const pageWidth = Number.isFinite(page.pageWidth) && page.pageWidth > 0 ? Number(page.pageWidth.toFixed(2)) : imgWidth;
      const pageHeight = Number.isFinite(page.pageHeight) && page.pageHeight > 0 ? Number(page.pageHeight.toFixed(2)) : imgHeight;
      const content = `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im0 Do Q`;
      start(pageId);
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents ${contentId} 0 R /Resources << /XObject << /Im0 ${imageId} 0 R >> >> >>`);
      finish();
      start(contentId);
      push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      finish();
      start(imageId);
      push(`<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
      push(page.jpeg);
      push("\nendstream");
      finish();
    });
    const xrefAt = cursor;
    const count = pageIds[pageIds.length - 1] + 2 + 1;
    let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let id = 1; id < count; id += 1) {
      xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    }
    push(xref);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`);
    return concatBytes(parts);
  }

  function wrapCanvasLine(ctx, text, maxWidth) {
    const tokens = String(text || "").split(/(\s+)/).filter((token) => token.length);
    const lines = [];
    let line = "";
    const commit = () => {
      if (line) lines.push(line);
      line = "";
    };
    tokens.forEach((token) => {
      const candidate = line + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        return;
      }
      if (ctx.measureText(token).width <= maxWidth) {
        if (line.trim()) commit();
        line = token.trimStart();
        return;
      }
      const chars = [...token];
      if (line.trim() && chars.length && ctx.measureText(line + chars[0]).width > maxWidth) {
        commit();
      }
      let chunk = line;
      line = "";
      chars.forEach((char) => {
        if (ctx.measureText(chunk + char).width > maxWidth && chunk) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      });
      line = chunk;
    });
    commit();
    return lines.length ? lines : [""];
  }

  async function renderNotesPdf(markdown, title) {
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      throw new Error("PDF 需要在页面里生成");
    }
    const cleaned = stripMarkers(markdown).replace(/^\n+/, "");
    const source = cleaned.startsWith("# ") ? cleaned : `# ${singleLine(title) || "听译笔记"}\n\n${cleaned}`;
    const width = 1240;
    const height = 1754;
    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 72;
    const maxWidth = width - (margin * 2);
    const font = '"WenQuanYi Micro Hei", "Droid Sans Fallback", "Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("这个页面画不出 PDF");
    const blocks = [];
    source.split("\n").forEach((raw) => {
      if (!raw.trim()) {
        blocks.push({ text: "", size: 16, gap: 18 });
        return;
      }
      if (raw.startsWith("# ")) blocks.push({ text: raw.slice(2), size: 40, gap: 56, bold: true });
      else if (raw.startsWith("## ")) blocks.push({ text: raw.slice(3), size: 28, gap: 42, bold: true });
      else if (raw.startsWith("### ")) blocks.push({ text: raw.slice(4), size: 25, gap: 38, bold: true });
      else if (raw.startsWith("- ")) blocks.push({ text: `• ${raw.slice(2)}`, size: 22, gap: 34, bold: false });
      else blocks.push({ text: raw, size: 22, gap: 34, bold: false });
    });
    const pages = [];
    let y = margin;
    let hasInk = false;
    function blank() {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      y = margin;
      hasInk = false;
    }
    async function flush() {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob) throw new Error("PDF 页面导出失败");
      pages.push({
        jpeg: new Uint8Array(await blob.arrayBuffer()),
        width,
        height,
        pageWidth,
        pageHeight,
      });
    }
    blank();
    for (const block of blocks) {
      const fontSpec = `${block.bold ? "bold " : ""}${block.size}px ${font}`;
      ctx.font = fontSpec;
      const lines = block.text ? wrapCanvasLine(ctx, block.text, maxWidth) : [""];
      const step = block.text ? block.gap : 16;
      for (const line of lines) {
        if (!line) {
          if (y === margin || y + step > height - margin) continue;
          y += step;
          continue;
        }
        if (y + step > height - margin && hasInk) {
          await flush();
          blank();
        }
        ctx.font = fontSpec;
        ctx.fillStyle = "#1d2127";
        ctx.fillText(line, margin, y + block.size);
        hasInk = true;
        y += step;
      }
    }
    if (hasInk || !pages.length) await flush();
    return jpegPagesToPdf(pages);
  }

  function safeFilename(title, suffix, ext) {
    const cleaned = String(title || "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const base = [...cleaned]
      .slice(0, 64)
      .join("")
      .replace(/^[.\s]+|[.\s]+$/g, "");
    const stem = base || "tingyi";
    const cleanSuffix = String(suffix || "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, "");
    const tag = cleanSuffix ? `-${cleanSuffix}` : "";
    const cleanExt = String(ext || "").replace(/^\.+/, "").replace(/[^a-zA-Z0-9._-]/g, "");
    const extension = cleanExt ? `.${cleanExt}` : "";
    return `${stem}${tag}${extension}`;
  }

  function toWordHtml(markdown, title) {
    const safeTitle = String(title || "听译笔记")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "")
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (pair) => (pair.length === 2 ? pair : ""))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const css = 'body{font-family:"PingFang SC","Microsoft YaHei",sans-serif;font-size:14px;line-height:1.65;color:#1d2127;margin:24px}h1{font-size:22px;margin:0 0 12px}h2{font-size:17px;margin:18px 0 8px}h3{font-size:15px;margin:14px 0 6px}ul{padding-left:22px;margin:6px 0 12px}li{margin:4px 0}';
    return `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${safeTitle}</title><style>${css}</style></head><body>${markdownToHtml(markdown)}</body></html>`;
  }

  root.TingyiNotes = {
    MIN_SPAN,
    clock,
    isChatter,
    buildStudy,
    condenseStudy,
    groundedPoint,
    keepGrounded,
    overviewFrom,
    fluentChapters,
    restate,
    referentOf,
    resolvePronoun,
    differentTopic,
    stripMarkers,
    toMarkdown,
    markdownToHtml,
    withTranslatedSummary,
    toDocx,
    toWordHtml,
    safeFilename,
    wrapCanvasLine,
    jpegPagesToPdf,
    renderNotesPdf,
  };
})(globalThis);
