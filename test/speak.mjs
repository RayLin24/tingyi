import https from "node:https";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/drm.js", import.meta.url), "utf8"));
eval(readFileSync(new URL("../lib/tts.js", import.meta.url), "utf8"));

const token = globalThis.TingyiDRM.token();
const id = crypto.randomBytes(16).toString("hex");
const path = `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${globalThis.TingyiDRM.TOKEN}&ConnectionId=${id}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${globalThis.TingyiDRM.VERSION}`;

function maskFrame(opcode, payload) {
  const mask = crypto.randomBytes(4);
  const header = [0x80 | opcode];
  if (payload.length < 126) header.push(0x80 | payload.length);
  else if (payload.length < 65536) header.push(0x80 | 126, payload.length >> 8, payload.length & 255);
  else throw new Error("frame too large");
  const masked = Buffer.alloc(payload.length);
  for (let index = 0; index < payload.length; index += 1) masked[index] = payload[index] ^ mask[index % 4];
  return Buffer.concat([Buffer.from(header), mask, masked]);
}

function readFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let start = offset + 2;
    if (length === 126) {
      if (start + 2 > buffer.length) break;
      length = buffer.readUInt16BE(start);
      start += 2;
    } else if (length === 127) break;
    if (start + length > buffer.length) break;
    frames.push({ opcode, payload: buffer.subarray(start, start + length) });
    offset = start + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

const audio = await new Promise((resolve, reject) => {
  const req = https.request({
    hostname: "speech.platform.bing.com",
    path,
    method: "GET",
    timeout: 15000,
    headers: {
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
    },
  });
  req.on("error", reject);
  req.on("response", (res) => reject(new Error(`HTTP ${res.statusCode}`)));
  req.on("upgrade", (res, socket) => {
    const chunks = [];
    let pending = Buffer.alloc(0);
    const stamp = new Date().toUTCString();
    const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getUTCDay()];
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][new Date().getUTCMonth()];
    const pad = (value) => String(value).padStart(2, "0");
    const now = new Date();
    const date = `${day} ${month} ${pad(now.getUTCDate())} ${now.getUTCFullYear()} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
    const config = `X-Timestamp:${date}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`;
    const ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='zh-CN-XiaoxiaoNeural'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>你好，这是一句配音测试。</prosody></voice></speak>";
    const message = `X-RequestId:${crypto.randomBytes(16).toString("hex")}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${date}Z\r\nPath:ssml\r\n\r\n${ssml}`;
    socket.write(maskFrame(1, Buffer.from(config)));
    socket.write(maskFrame(1, Buffer.from(message)));
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("timeout"));
    }, 12000);
    socket.on("data", (data) => {
      pending = Buffer.concat([pending, data]);
      const parsed = readFrames(pending);
      pending = Buffer.from(parsed.rest);
      parsed.frames.forEach((frame) => {
        if (frame.opcode === 1) {
          const text = frame.payload.toString("utf8");
          if (text.includes("Path:turn.end")) {
            clearTimeout(timer);
            socket.destroy();
            resolve(Buffer.concat(chunks));
          }
        } else if (frame.opcode === 2) {
          const headerLength = frame.payload.readUInt16BE(0);
          const header = frame.payload.subarray(0, headerLength).toString("latin1");
          if (header.includes("Path:audio") && header.includes("audio/mpeg")) {
            chunks.push(frame.payload.subarray(headerLength + 2));
          }
        }
      });
    });
  });
  req.end();
});

console.log("audio", audio.length, audio.subarray(0, 3).toString("latin1"));
if (audio.length < 500) process.exit(1);
