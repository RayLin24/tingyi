const targets = await fetch("http://127.0.0.1:9335/json/list").then((response) => response.json());
const page = targets.find((item) => item.type === "page" && item.url.includes("dQw4w9WgXcQ"));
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
const result = await send("Runtime.evaluate", {
  expression: `(() => {
    const response = document.querySelector("#movie_player").getPlayerResponse();
    const track = response.captions.playerCaptionsTracklistRenderer.captionTracks[4];
    const hits = [];
    const walk = (value, path, depth) => {
      if (!value || depth > 7) return;
      if (Array.isArray(value)) {
        value.slice(0, 8).forEach((item, index) => walk(item, path + "[" + index + "]", depth + 1));
        return;
      }
      if (typeof value !== "object") return;
      Object.entries(value).forEach(([key, child]) => {
        if (/transcript|timedtext|baseUrl|params/i.test(key)) hits.push(path + "." + key);
        walk(child, path + "." + key, depth + 1);
      });
    };
    walk(response.captions, "captions", 0);
    walk(response.engagementPanels || [], "panels", 0);
    return JSON.stringify({
      trackKeys: Object.keys(track),
      baseHead: String(track.baseUrl).slice(0, 220),
      hits: hits.slice(0, 40),
    });
  })()`,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
