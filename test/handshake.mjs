import https from "node:https";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/drm.js", import.meta.url), "utf8"));

const token = globalThis.TingyiDRM.token();
const id = crypto.randomBytes(16).toString("hex");
const path = `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4&ConnectionId=${id}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=2-143.0.3650.75`;

function handshake(label, extra) {
  return new Promise((resolve) => {
    console.log("start", label);
    let settled = false;
    const finish = (line) => {
      if (settled) return;
      settled = true;
      console.log(line);
      req.destroy();
      resolve();
    };
    const req = https.request({
      hostname: "speech.platform.bing.com",
      path,
      method: "GET",
      timeout: 8000,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
        ...extra,
      },
    });
    req.on("upgrade", (res) => finish(`${label} UPGRADE ${res.statusCode}`));
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8").slice(0, 180).replace(/\s+/g, " ");
        finish(`${label} HTTP ${res.statusCode} ${body}`);
      });
    });
    req.on("timeout", () => finish(`${label} TIMEOUT`));
    req.on("error", (error) => finish(`${label} ERR ${error.message}`));
    req.end();
  });
}

const edgeUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const chromeUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

await handshake("full", {
  Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
  "User-Agent": edgeUa,
  Pragma: "no-cache",
  "Cache-Control": "no-cache",
  "Accept-Language": "en-US,en;q=0.9",
  Cookie: `muid=${crypto.randomBytes(16).toString("hex").toUpperCase()};`,
});
await handshake("ua-only", { "User-Agent": edgeUa });
await handshake("chrome-ua", { "User-Agent": chromeUa, Origin: "https://www.youtube.com" });
await handshake("no-extra", {});
