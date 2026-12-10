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
  expression: `(async () => {
    const player = document.querySelector("#movie_player");
    const tracks = player?.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!tracks.length) return JSON.stringify({ tracks: 0 });
    const url = new URL(tracks[0].baseUrl, location.origin);
    url.searchParams.set("fmt", "json3");
    const response = await fetch(url);
    const text = await response.text();
    return JSON.stringify({
      count: tracks.length,
      lang: tracks.map(track => track.languageCode + ":" + (track.kind || "manual")).slice(0, 6),
      status: response.status,
      type: response.headers.get("content-type"),
      head: text.slice(0, 180)
    });
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
