const version = await fetch("http://127.0.0.1:9335/json/version").then((response) => response.json());
const browser = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve) => browser.addEventListener("open", resolve));
let next = 0;
const pending = new Map();
browser.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
function send(method, params = {}) {
  const id = ++next;
  browser.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
const created = await send("Target.createTarget", {
  url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
});
const targetId = created.result?.targetId;
if (!targetId) {
  console.log("create failed", JSON.stringify(created));
  process.exit(1);
}
await new Promise((resolve) => setTimeout(resolve, 8000));
const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.id === targetId) || targets.find((item) => item.url.includes("youtube"));
console.log("url", page?.url);
if (!page?.webSocketDebuggerUrl) process.exit(1);
const pageSocket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => pageSocket.addEventListener("open", resolve));
let pageId = 0;
const pagePending = new Map();
pageSocket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pagePending.has(message.id)) {
    pagePending.get(message.id)(message);
    pagePending.delete(message.id);
  }
});
function pageSend(method, params = {}) {
  const id = ++pageId;
  pageSocket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pagePending.set(id, resolve));
}
const inspected = await pageSend("Runtime.evaluate", {
  expression: `JSON.stringify({
    title: document.title,
    button: Boolean(document.querySelector(".ty-btn")),
    hook: document.documentElement.dataset.tingyiHook || "",
    videos: document.querySelectorAll("video").length
  })`,
  returnByValue: true,
});
console.log(inspected.result?.result?.value || JSON.stringify(inspected));
browser.close();
pageSocket.close();
