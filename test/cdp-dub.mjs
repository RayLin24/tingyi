const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("watch?v="));
if (!page) {
  console.log("no watch page");
  process.exit(1);
}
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
await send("Runtime.enable");
await send("Runtime.evaluate", {
  expression: `document.querySelector(".ty-btn").click()`,
});
await new Promise((resolve) => setTimeout(resolve, 7000));
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    on: document.querySelector(".ty-btn")?.dataset.on,
    status: document.querySelector(".ty-status")?.textContent || "",
    sub: document.querySelector(".ty-sub-main")?.textContent || "",
    source: document.querySelector(".ty-sub-source")?.textContent || ""
  })`,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result));
socket.close();
