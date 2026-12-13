const doc = document.querySelector("#doc");

function downloadBytes(filename, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

chrome.storage.session.get("tingyiNotes").then(({ tingyiNotes }) => {
  const notes = tingyiNotes || { title: "听译笔记", markdown: "没有笔记内容。" };
  document.title = notes.title || "听译笔记";
  doc.innerHTML = TingyiNotes.markdownToHtml(notes.markdown || "");
  document.querySelector("[data-word]").addEventListener("click", () => {
    downloadBytes(
      "tingyi-notes.docx",
      TingyiNotes.toDocx(notes.markdown || "", notes.title),
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
  });
  document.querySelector("[data-pdf]").addEventListener("click", async () => {
    const bytes = await TingyiNotes.renderNotesPdf(notes.markdown || "", notes.title);
    downloadBytes("tingyi-notes.pdf", bytes, "application/pdf");
  });
});
