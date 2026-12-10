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
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    className: document.querySelector("#movie_player")?.className,
    skip: Boolean(document.querySelector(".ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern")),
    title: document.querySelector(".ytp-title-link")?.textContent || document.title,
    duration: document.querySelector("video")?.duration
  })`,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result));
socket.close();
