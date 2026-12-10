const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("youtube.com/watch"));
const socket = new WebSocket(page.webSocketDebuggerUrl);
const contexts = [];
await new Promise((resolve) => socket.addEventListener("open", resolve));
let next = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.method === "Runtime.executionContextCreated") contexts.push(message.params.context);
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
await new Promise((resolve) => setTimeout(resolve, 500));
const isolated = contexts.filter((context) => context.auxData && context.auxData.isDefault === false);
console.log("contexts", contexts.map((context) => `${context.origin} default=${context.auxData?.isDefault} type=${context.auxData?.type}`).join(" | "));
const context = isolated.find((item) => String(item.origin).includes("chrome-extension")) || isolated[0];
if (!context) process.exit(1);
const result = await send("Runtime.evaluate", {
  contextId: context.id,
  expression: `chrome.runtime.sendMessage({ type: "tts", text: "你好", voice: "zh-CN-XiaoxiaoNeural" }).then((response) => JSON.stringify({ ok: response && response.ok, error: response && response.error, len: response && response.audio ? response.audio.length : 0 })).catch((error) => "ERR " + error.message)`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
