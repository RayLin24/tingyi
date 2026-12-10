const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("youtube.com/watch"));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve));
let next = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
function send(method, params = {}) {
  const id = ++next;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
await send("Page.enable");
await send("Runtime.enable");
await send("Page.navigate", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
await new Promise((resolve) => setTimeout(resolve, 8000));
await send("Runtime.evaluate", { expression: `document.querySelector(".ty-btn")?.click()` });
await new Promise((resolve) => setTimeout(resolve, 8000));
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    href: location.href,
    on: document.querySelector(".ty-btn")?.dataset.on || "",
    status: document.querySelector(".ty-status")?.textContent || "",
    sub: document.querySelector(".ty-sub-main")?.textContent || "",
    source: document.querySelector(".ty-sub-source")?.textContent || "",
    paused: document.querySelector("video")?.paused
  })`,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result));
socket.close();
