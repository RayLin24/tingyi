(function (root) {
  const BASE = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";

  function connectionId() {
    return crypto.randomUUID().replace(/-/g, "");
  }

  function dateStamp() {
    const now = new Date();
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const pad = (value) => String(value).padStart(2, "0");
    return `${days[now.getUTCDay()]} ${months[now.getUTCMonth()]} ${pad(now.getUTCDate())} ${now.getUTCFullYear()} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
  }

  function escapeXml(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function ssml(voice, text) {
    return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
      + `<voice name='${voice}'>`
      + `<prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escapeXml(text)}</prosody>`
      + "</voice></speak>";
  }

  function parseBinary(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const headerLength = (bytes[0] << 8) | bytes[1];
    if (headerLength <= 0 || headerLength >= bytes.length) return null;
    const headerText = new TextDecoder("latin1").decode(bytes.subarray(0, headerLength));
    const headers = {};
    headerText.split("\r\n").forEach((line) => {
      const splitAt = line.indexOf(":");
      if (splitAt > 0) headers[line.slice(0, splitAt)] = line.slice(splitAt + 1).trim();
    });
    return { headers, body: bytes.subarray(headerLength + 2) };
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const step = 0x8000;
    for (let index = 0; index < bytes.length; index += step) {
      binary += String.fromCharCode(...bytes.subarray(index, index + step));
    }
    return btoa(binary);
  }

  function synthesize(text, voice) {
    const spoken = String(text || "").replace(/\s+/g, " ").trim();
    if (!spoken) return Promise.reject(new Error("没有可朗读的文本"));
    const drm = root.TingyiDRM;
    const url = `${BASE}?TrustedClientToken=${drm.TOKEN}`
      + `&ConnectionId=${connectionId()}`
      + `&Sec-MS-GEC=${drm.token()}`
      + `&Sec-MS-GEC-Version=${drm.VERSION}`;

    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      const chunks = [];
      let settled = false;
      const timer = setTimeout(() => fail(new Error("语音生成超时")), 15000);

      function finish(error, audio) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { socket.close(); } catch { /* already closed */ }
        if (error) reject(error);
        else resolve(audio);
      }

      function fail(error) {
        finish(error);
      }

      socket.onerror = () => fail(new Error("连不上语音服务"));
      socket.onopen = () => {
        socket.send(
          `X-Timestamp:${dateStamp()}\r\n`
          + "Content-Type:application/json; charset=utf-8\r\n"
          + "Path:speech.config\r\n\r\n"
          + '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
        );
        socket.send(
          `X-RequestId:${connectionId()}\r\n`
          + "Content-Type:application/ssml+xml\r\n"
          + `X-Timestamp:${dateStamp()}Z\r\n`
          + "Path:ssml\r\n\r\n"
          + ssml(voice, spoken),
        );
      };
      socket.onmessage = (event) => {
        if (typeof event.data === "string") {
          if (event.data.includes("Path:turn.end")) {
            if (!chunks.length) {
              fail(new Error("语音服务没有返回音频"));
              return;
            }
            const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
            const audio = new Uint8Array(total);
            let offset = 0;
            chunks.forEach((chunk) => {
              audio.set(chunk, offset);
              offset += chunk.length;
            });
            finish(null, bytesToBase64(audio));
          }
          return;
        }
        const parsed = parseBinary(event.data);
        if (!parsed || parsed.headers.Path !== "audio") return;
        if (!parsed.headers["Content-Type"]) return;
        if (!parsed.body.length) return;
        chunks.push(parsed.body);
      };
      socket.onclose = () => {
        if (!settled) fail(new Error("语音连接被关掉了"));
      };
    });
  }

  root.TingyiTTS = { synthesize };
})(globalThis);
