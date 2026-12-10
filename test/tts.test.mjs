import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/drm.js", import.meta.url), "utf8"));
eval(readFileSync(new URL("../lib/tts.js", import.meta.url), "utf8"));

const audio = await globalThis.TingyiTTS.synthesize("你好，这是一句配音测试。", "zh-CN-XiaoxiaoNeural");
const bytes = Buffer.from(audio, "base64");
const head = bytes.subarray(0, 3).toString("latin1");
if (bytes.length < 500 || (head !== "ID3" && bytes[0] !== 0xff)) {
  console.error("unexpected audio", bytes.length, bytes.subarray(0, 8).toString("hex"));
  process.exit(1);
}
console.log("tts ok", bytes.length, head);
