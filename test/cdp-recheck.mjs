const version = await fetch("http://127.0.0.1:9335/json/version").then((response) => response.json());
const socket = new WebSocket(version.webSocketDebuggerUrl);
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
const loaded = await send("Extensions.loadUnpacked", { path: `${process.env.TEMP}\\tingyi-ext` });
console.log("reload", loaded.result?.id || JSON.stringify(loaded.error || loaded));
const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("dQw4w9WgXcQ"));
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
await pageSend("Page.enable");
await pageSend("Page.reload", { ignoreCache: true });
await new Promise((resolve) => setTimeout(resolve, 10000));
const result = await pageSend("Runtime.evaluate", {
  expression: `JSON.stringify({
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
pageSocket.close();
