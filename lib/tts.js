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
    return String(text || "")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "")
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (pair) => (pair.length === 2 ? pair : ""))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function ssml(voice, text) {
    return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>"
      + `<voice name='${escapeXml(voice)}'>`
      + `<prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escapeXml(text)}</prosody>`
      + "</voice></speak>";
  }

  function parseBinary(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length < 2) return null;
    const headerLength = (bytes[0] << 8) | bytes[1];
    if (headerLength <= 0 || headerLength + 2 > bytes.length) return null;
    const headerText = new TextDecoder("latin1").decode(bytes.subarray(2, headerLength + 2));
    const headers = {};
    headerText.split("\r\n").forEach((line) => {
      const splitAt = line.indexOf(":");
      if (splitAt > 0) {
        const key = line.slice(0, splitAt).trim();
        const val = line.slice(splitAt + 1).trim();
        headers[key] = val;
        headers[key.toLowerCase()] = val;
      }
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

  const MAX_SPOKEN_CHARS = 1500;

  function boundText(text) {
    if (text.length <= MAX_SPOKEN_CHARS) return text;
    const head = text.slice(0, MAX_SPOKEN_CHARS);
    const cut = Math.max(head.lastIndexOf("。"), head.lastIndexOf("."), head.lastIndexOf("！"), head.lastIndexOf("!"), head.lastIndexOf("？"), head.lastIndexOf("?"), head.lastIndexOf(" "), head.lastIndexOf("，"));
    return (cut >= MAX_SPOKEN_CHARS * 0.6 ? head.slice(0, cut + 1) : head).trim();
  }

  function synthesize(text, voice) {
    const rawSpoken = String(text || "").replace(/\s+/g, " ").trim();
    const cleanVoice = String(voice || "").trim();
    if (!cleanVoice) return Promise.reject(new Error("没有选择语音音色"));
    const spoken = boundText(rawSpoken);
    if (!spoken || !escapeXml(spoken).trim()) return Promise.reject(new Error("没有可朗读的文本"));
    const drm = root.TingyiDRM;
    const url = `${BASE}?TrustedClientToken=${drm.TOKEN}`
      + `&ConnectionId=${connectionId()}`
      + `&Sec-MS-GEC=${drm.token()}`
      + `&Sec-MS-GEC-Version=${drm.VERSION}`;

    return new Promise((resolve, reject) => {
      // Chrome sets this through declarativeNetRequest. Node has no such rule,
      // and the public socket closes the handshake without an Edge user agent.
      const socket = typeof window === "undefined"
        ? new WebSocket(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
          },
        })
        : new WebSocket(url);
      socket.binaryType = "arraybuffer";
      const chunks = [];
      let settled = false;
      let sawError = false;
      let errorTimer = 0;
      const timer = setTimeout(() => fail(new Error("语音生成超时")), 15000);

      function finish(error, audio) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(errorTimer);
        try { socket.close(); } catch { /* already closed */ }
        if (error) reject(error);
        else resolve(audio);
      }

      function fail(error) {
        finish(error);
      }

      socket.onerror = () => {
        if (settled) return;
        sawError = true;
        clearTimeout(errorTimer);
        errorTimer = setTimeout(() => fail(new Error("连不上语音服务")), 60);
      };
      socket.onopen = () => {
        try {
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
            + ssml(cleanVoice, spoken),
          );
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error || "语音请求发送失败")));
        }
      };
      socket.onmessage = (event) => {
        if (typeof event.data === "string") {
          const splitAt = event.data.indexOf("\r\n\r\n");
          const body = splitAt >= 0 ? event.data.slice(splitAt + 4).trim() : "";
          if (body.startsWith("{")) {
            try {
              const payload = JSON.parse(body);
              const code = payload?.error?.code || payload?.error?.ErrorCode || "";
              const message = payload?.error?.message || payload?.error?.Message || "";
              if (code || message) {
                fail(new Error([code, message].filter(Boolean).join(" ")));
                return;
              }
            } catch { /* the body is not an error payload */ }
          }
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
        if (!parsed || parsed.headers.path !== "audio") return;
        if (!parsed.headers["content-type"]) return;
        if (!parsed.body.length) return;
        chunks.push(parsed.body);
      };
      socket.onclose = (event) => {
        if (settled) return;
        const code = Number(event?.code) || 0;
        const reason = String(event?.reason || "").trim();
        if (reason || (code && code !== 1000 && !(sawError && code === 1006))) {
          fail(new Error([code, reason].filter(Boolean).join(" ")));
        } else if (sawError) {
          fail(new Error("连不上语音服务"));
        } else {
          fail(new Error("语音连接被关掉了"));
        }
      };
    });
  }

  root.TingyiTTS = { synthesize, parseBinary, escapeXml, ssml };
})(globalThis);
