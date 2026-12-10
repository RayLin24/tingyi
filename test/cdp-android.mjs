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
    const response = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: { client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en" } },
        videoId: "dQw4w9WgXcQ",
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    const player = await response.json();
    const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!tracks.length) return JSON.stringify({ status: response.status, playability: player?.playabilityStatus?.status, keys: Object.keys(player || {}) });
    const english = tracks.find(track => track.languageCode === "en") || tracks[0];
    const url = new URL(english.baseUrl);
    url.searchParams.set("fmt", "json3");
    const timed = await fetch(url, { credentials: "include" });
    const text = await timed.text();
    return JSON.stringify({
      status: timed.status,
      type: timed.headers.get("content-type"),
      len: text.length,
      head: text.slice(0, 160),
      langs: tracks.map(track => track.languageCode).slice(0, 8),
      host: url.host,
    });
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
