const doc = document.querySelector("#doc");

chrome.storage.session.get("tingyiNotes").then(({ tingyiNotes }) => {
  const notes = tingyiNotes || { title: "听译笔记", markdown: "没有笔记内容。" };
  document.title = notes.title || "听译笔记";
  doc.innerHTML = TingyiNotes.markdownToHtml(notes.markdown || "");
  document.querySelector("[data-word]").addEventListener("click", () => {
    const html = TingyiNotes.toWordHtml(notes.markdown || "", notes.title);
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "tingyi-notes.doc";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
});

document.querySelector("[data-print]").addEventListener("click", () => window.print());
