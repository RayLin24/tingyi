const doc = document.querySelector("#doc");
const statusNode = document.querySelector("[data-note-status]");

function setStatus(text = "", kind = "info") {
  if (!statusNode) return;
  statusNode.textContent = text;
  statusNode.dataset.kind = kind;
}

function downloadBytes(filename, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

chrome.storage.session.get("tingyiNotes").catch(() => ({})).then((stored) => {
  const tingyiNotes = stored?.tingyiNotes;
  const hasNotes = Boolean(tingyiNotes?.markdown && String(tingyiNotes.markdown).trim());
  const notes = hasNotes ? tingyiNotes : { title: "听译笔记", markdown: "没有笔记内容。" };
  const title = notes.title || "听译笔记";
  document.title = title;
  doc.innerHTML = TingyiNotes.markdownToHtml(notes.markdown || "");
  const wordBtn = document.querySelector("[data-word]");
  const pdfBtn = document.querySelector("[data-pdf]");
  const mdBtn = document.querySelector("[data-md]");
  const copyBtn = document.querySelector("[data-copy]");
  const printBtn = document.querySelector("[data-print]");
  const actionButtons = [wordBtn, pdfBtn, mdBtn, copyBtn, printBtn].filter(Boolean);
  if (!hasNotes) {
    actionButtons.forEach((btn) => { btn.disabled = true; });
    setStatus("当前没有可导出的笔记内容", "info");
    return;
  }
  actionButtons.forEach((btn) => { btn.disabled = false; });

  mdBtn?.addEventListener("click", () => {
    try {
      const filename = TingyiNotes.safeFilename(title, "听译笔记", "md");
      downloadBytes(filename, notes.markdown || "", "text/markdown;charset=utf-8");
      setStatus("已开始下载 Markdown", "info");
    } catch (error) {
      setStatus(globalThis.TingyiErrors?.friendly(error, "Markdown 导出失败，请重试") || "Markdown 导出失败，请重试", "error");
    }
  });

  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(notes.markdown || "");
      setStatus("已复制 Markdown", "info");
    } catch {
      setStatus("复制失败，请手动选中复制或下载 Markdown", "error");
    }
  });

  printBtn?.addEventListener("click", () => {
    window.print();
  });

  wordBtn?.addEventListener("click", () => {
    try {
      const filename = TingyiNotes.safeFilename(title, "听译笔记", "docx");
      downloadBytes(
        filename,
        TingyiNotes.toDocx(notes.markdown || "", title),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
      setStatus("已开始下载 Word", "info");
    } catch (error) {
      setStatus(globalThis.TingyiErrors?.friendly(error, "Word 导出失败，请重试") || "Word 导出失败，请重试", "error");
    }
  });

  let pdfBusy = false;
  pdfBtn?.addEventListener("click", async () => {
    if (pdfBusy) return;
    pdfBusy = true;
    pdfBtn.disabled = true;
    pdfBtn.setAttribute("aria-busy", "true");
    const prev = pdfBtn.textContent;
    pdfBtn.textContent = "正在生成 PDF…";
    setStatus("", "info");
    try {
      const filename = TingyiNotes.safeFilename(title, "听译笔记", "pdf");
      const bytes = await TingyiNotes.renderNotesPdf(notes.markdown || "", title);
      downloadBytes(filename, bytes, "application/pdf");
      setStatus("已开始下载 PDF", "info");
    } catch (error) {
      setStatus(globalThis.TingyiErrors?.friendly(error, "PDF 导出失败，请重试") || "PDF 导出失败，请重试", "error");
    } finally {
      pdfBusy = false;
      pdfBtn.disabled = false;
      pdfBtn.removeAttribute("aria-busy");
      pdfBtn.textContent = prev;
    }
  });
});
