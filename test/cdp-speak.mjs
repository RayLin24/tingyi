const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("offscreen"));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve));
let next = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method === "Runtime.exceptionThrown") {
    console.log("exception", message.params.exceptionDetails.text);
  }
});
function send(method, params = {}) {
  const id = ++next;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
await send("Runtime.enable");
const spoken = await send("Runtime.evaluate", {
  expression: `globalThis.TingyiTTS.synthesize("你好，这是一句配音测试。", "zh-CN-XiaoxiaoNeural").then(audio => "OK " + audio.length).catch(error => "ERR " + (error && error.message))`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(spoken.result?.result?.value || JSON.stringify(spoken.result || spoken));
socket.close();
