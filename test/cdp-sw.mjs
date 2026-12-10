const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const worker = targets.find((item) => item.type === "service_worker" && item.url.includes("background.js"));
if (!worker) {
  console.log(targets.map((item) => `${item.type} ${item.url}`).join("\n"));
  process.exit(1);
}
const socket = new WebSocket(worker.webSocketDebuggerUrl);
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
const result = await send("Runtime.evaluate", {
  expression: `(async () => {
    try {
      const exists = await chrome.offscreen.hasDocument();
      if (!exists) {
        await chrome.offscreen.createDocument({
          url: "offscreen/offscreen.html",
          reasons: ["AUDIO_PLAYBACK"],
          justification: "Generate dubbed speech in sync with the YouTube video.",
        });
      }
      const response = await chrome.runtime.sendMessage({
        type: "tts-offscreen",
        text: "你好",
        voice: "zh-CN-XiaoxiaoNeural",
      });
      return JSON.stringify({ exists, ok: response?.ok, error: response?.error, len: response?.audio?.length || 0 });
    } catch (error) {
      return "ERR " + error.message;
    }
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
