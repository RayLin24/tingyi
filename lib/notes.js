(function (root) {
  const MIN_SPAN = 300;

  function clock(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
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

  function buildStudy(segments, glossary) {
    const usable = (segments || []).filter((segment) => segment && segment.text && !isChatter(segment.text));
    if (!usable.length) return { ok: false, reason: "还没有字幕或识别文本" };
    const span = usable[usable.length - 1].end - usable[0].start;
    if (span < MIN_SPAN) {
      return { ok: false, reason: "需要至少 5 分钟的字幕才能生成章节速览和学习笔记" };
    }
    const groups = [];
    let current = [];
    usable.forEach((segment) => {
      const previous = current[current.length - 1];
      const gap = previous ? segment.start - previous.end : 0;
      const drifted = previous && overlap(wordSet(previous.text), wordSet(segment.text)) < 0.12
        && current.length >= 2
        && segment.start - current[0].start >= 40;
      if (current.length && (gap > 12 || drifted)) {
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
    const chapters = grouped.slice(0, 12).map((group) => {
      const ranked = distinct(group.map((segment) => segment.text.trim()))
        .sort((a, b) => words(b).length - words(a).length);
      const title = titleFrom(ranked[0] || group[0].text);
      const bullets = ranked
        .filter((text) => overlap(wordSet(text), wordSet(title)) < 0.85)
        .slice(0, 3)
        .map((text) => clip(text, 90));
      return {
        start: group[0].start,
        end: group[group.length - 1].end,
        title,
        bullets: bullets.length ? bullets : [clip(ranked[0] || group[0].text, 90)],
      };
    });
    if (chapters.length < 2) return { ok: false, reason: "字幕太碎，分不出章节" };
    const terms = (glossary || []).filter((row) => row && row.source && row.target);
    return {
      ok: true,
      chapters,
      overview: clip(chapters.map((chapter) => titleFrom(chapter.bullets[0] || chapter.title)).join("；"), 280),
      terms,
      span,
      method: "extractive",
    };
  }

  function toMarkdown(study, title) {
    if (!study?.ok) return study?.reason || "还不能生成笔记";
    const lines = [`# ${title || "学习笔记"}`, ""];
    if (study.method === "summarizer" && study.excerpt) {
      lines.push("## 摘录", "", study.excerpt, "", "## 本机摘要", "", study.overview, "");
    } else {
      lines.push("## 概要", "", study.overview, "");
    }
    study.chapters.forEach((chapter) => {
      lines.push(`## ${clock(chapter.start)} ${chapter.title}`, "");
      chapter.bullets.forEach((bullet) => lines.push(`- ${bullet}`));
      lines.push("");
    });
    if (study.terms.length) {
      lines.push("## 术语", "");
      study.terms.forEach((term) => lines.push(`- ${term.source} → ${term.target}`));
      lines.push("");
    }
    lines.push(study.chapterMethod === "summarizer"
      ? "章节要点由本机英文摘要模型按各章改写成要点，再译成中文。摘录仍是译成中文的字幕原句。"
      : study.method === "summarizer"
        ? "本机摘要先由浏览器的英文摘要模型写成，再经免费翻译换成目标语言。摘录和章节要点是译成目标语言的字幕原句，不是另一套改写。"
        : "章节标题和要点是译成目标语言的字幕原句，没有再改写成另一套话。");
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
    String(markdown || "").split("\n").forEach((line) => {
      const text = line
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      if (text.startsWith("# ")) {
        flushList();
        chunks.push(`<h1>${text.slice(2)}</h1>`);
      } else if (text.startsWith("## ")) {
        flushList();
        chunks.push(`<h2>${text.slice(3)}</h2>`);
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

  function toWordHtml(markdown, title) {
    const safeTitle = String(title || "听译笔记")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${safeTitle}</title></head><body>${markdownToHtml(markdown)}</body></html>`;
  }

  root.TingyiNotes = {
    MIN_SPAN,
    clock,
    isChatter,
    buildStudy,
    toMarkdown,
    markdownToHtml,
    withTranslatedSummary,
    toWordHtml,
  };
})(globalThis);
