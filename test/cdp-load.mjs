const version = await fetch("http://127.0.0.1:9335/json/version").then((response) => response.json());
const socket = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve);
  socket.addEventListener("error", () => reject(new Error("cdp socket failed")));
});

let next = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method) {
    console.log("event", message.method);
  }
});

function send(method, params = {}) {
  const id = ++next;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}

const path = `${process.env.TEMP}\\tingyi-ext`;
const loaded = await send("Extensions.loadUnpacked", { path });
console.log("load", JSON.stringify(loaded));
if (!loaded.result?.id) {
  socket.close();
  process.exit(1);
}
const extensionId = loaded.result.id;
const target = await send("Target.createTarget", {
  url: `chrome-extension://${extensionId}/offscreen/offscreen.html`,
});
console.log("target", JSON.stringify(target.result || target.error));
const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.url.includes(extensionId) && item.type === "page");
if (!page) {
  console.log(targets.map((item) => item.url).join("\n"));
  process.exit(1);
}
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
await pageSend("Runtime.enable");
const spoken = await pageSend("Runtime.evaluate", {
  expression: `globalThis.TingyiTTS.synthesize("你好，这是一句配音测试。", "zh-CN-XiaoxiaoNeural").then(audio => audio.length).catch(error => "ERR " + error.message)`,
  awaitPromise: true,
  returnByValue: true,
});
console.log("speak", JSON.stringify(spoken.result?.result || spoken));
socket.close();
pageSocket.close();
