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

  function buildStudy(segments, glossary) {
    const usable = (segments || []).filter((segment) => segment && segment.text && !isChatter(segment.text));
    if (!usable.length) return { ok: false, reason: "还没有字幕或识别文本" };
    const span = usable[usable.length - 1].end - usable[0].start;
    if (span < MIN_SPAN) {
      return { ok: false, reason: "需要至少 5 分钟的字幕才能生成章节速览和学习笔记" };
    }
    const count = Math.min(12, Math.max(4, Math.round(span / 360)));
    const slice = span / count;
    const origin = usable[0].start;
    const chapters = [];
    for (let index = 0; index < count; index += 1) {
      const from = origin + (index * slice);
      const to = index === count - 1 ? usable[usable.length - 1].end + 0.01 : origin + ((index + 1) * slice);
      const items = usable.filter((segment) => segment.start >= from && segment.start < to);
      if (!items.length) continue;
      const bullets = items
        .filter((segment) => segment.text.length >= 12)
        .sort((a, b) => b.text.length - a.text.length)
        .slice(0, 3)
        .map((segment) => clip(segment.text, 90));
      chapters.push({
        start: items[0].start,
        end: items[items.length - 1].end,
        title: clip(items[0].text, 36),
        bullets: bullets.length ? bullets : [clip(items[0].text, 90)],
      });
    }
    if (chapters.length < 2) return { ok: false, reason: "字幕太碎，分不出章节" };
    const terms = (glossary || []).filter((row) => row && row.source && row.target);
    return {
      ok: true,
      chapters,
      overview: clip(chapters.map((chapter) => chapter.title).join("；"), 280),
      terms,
      span,
    };
  }

  function toMarkdown(study, title) {
    if (!study?.ok) return study?.reason || "还不能生成笔记";
    const lines = [`# ${title || "学习笔记"}`, "", "## 概要", "", study.overview, ""];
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
    lines.push("免费方案：按时间把字幕分成章节，去掉明显口播广告。不调用付费模型。若浏览器已装好本机摘要模型，播放器里会再试一次润色。");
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
    toWordHtml,
  };
})(globalThis);
