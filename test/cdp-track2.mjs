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
    const tracks = document.querySelector("#movie_player").getPlayerResponse().captions.playerCaptionsTracklistRenderer.captionTracks;
    const english = tracks.find(track => track.languageCode === "en" && track.kind !== "asr") || tracks[0];
    async function probe(label, href) {
      const response = await fetch(href, { credentials: "include" });
      const text = await response.text();
      return { label, status: response.status, type: response.headers.get("content-type"), len: text.length, head: text.slice(0, 120) };
    }
    const plain = english.baseUrl;
    const json3 = new URL(plain, location.origin);
    json3.searchParams.set("fmt", "json3");
    const srv3 = new URL(plain, location.origin);
    srv3.searchParams.set("fmt", "srv3");
    return JSON.stringify({
      pot: plain.includes("pot="),
      host: new URL(plain, location.origin).host,
      path: new URL(plain, location.origin).pathname,
      probes: await Promise.all([
        probe("plain", plain),
        probe("json3", json3.toString()),
        probe("srv3", srv3.toString()),
      ]),
    });
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
console.log(result.result?.result?.value || JSON.stringify(result.result || result));
socket.close();
