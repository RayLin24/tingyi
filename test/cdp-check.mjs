const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("offscreen"));
if (!page) {
  console.log(targets.map((item) => `${item.type} ${item.url}`).join("\n"));
  process.exit(1);
}
console.log("page", page.url);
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
await send("Console.enable");
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    ready: document.readyState,
    drm: typeof TingyiDRM,
    tts: typeof TingyiTTS,
    scripts: [...document.scripts].map(script => script.src + " " + (script.sheet ? "" : "")),
    text: document.body ? document.body.innerText.slice(0, 200) : ""
  })`,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result));
socket.close();
