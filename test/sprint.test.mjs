import test from "node:test";
import assert from "node:assert/strict";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/settings.js");
await import("../lib/translate.js");
await import("../lib/dubbing.js");

const { collapseStutter, cleanChinese, createSession } = globalThis.TingyiDubbing;
const { unsupportedVoiceError, markVoiceFailed, loadVoiceHealth, voiceFor, voiceLabel, findVoice } = globalThis.TingyiLang;
const { exportPayload, importPayload, normalize } = globalThis.TingyiSettings;

test("machine-translation stutters collapse while spoken reduplication stays", () => {
  assert.equal(collapseStutter("我们会会开始开始。"), "我们会开始。");
  assert.equal(collapseStutter("可以可以继续。"), "可以继续。");
  assert.equal(cleanChinese("请 看看 这个。"), "请看看这个。");
  assert.equal(collapseStutter("慢慢走，刚刚好。"), "慢慢走，刚刚好。");
  assert.equal(collapseStutter("谢谢大家。"), "谢谢大家。");
});

test("later lines reuse a Latin name that already survived translation", async () => {
  const seen = [];
  const session = createSession({
    segments: [
      { text: "Ada Lovelace wrote the notes.", start: 0, end: 2 },
      { text: "Ada Lovelace then published them.", start: 2, end: 4 },
    ],
    source: "en-US",
    target: "zh-CN",
    local: async (input) => {
      seen.push(input);
      const tokens = input.match(/\{\{\d+\}\}|XQ\d+Z/g) || [];
      if (input.includes("wrote")) return (tokens[0] || "Ada Lovelace") + " 写下了这些笔记。";
      return (tokens[0] || "后来") + " 然后发表了它们。";
    },
    online: async () => { throw new Error("offline"); },
  });
  const first = await session.get(0);
  const second = await session.get(1);
  assert.match(first.text, /Ada Lovelace/);
  assert.match(second.text, /Ada Lovelace/);
  assert.ok(seen.some((line) => /XQ\d+Z|\{\{\d+\}\}/.test(line) && /published|them/.test(line)));
  session.close();
});

test("unsupported voices are marked and fall back to a working sibling", () => {
  loadVoiceHealth({ failed: [] });
  assert.equal(unsupportedVoiceError("1007 Unsupported voice ja-JP-AoiNeural."), true);
  assert.equal(unsupportedVoiceError("语音生成超时"), false);
  markVoiceFailed("zh-CN-XiaoxiaoNeural");
  const next = voiceFor({ targetLang: "zh-CN", gender: "female", voice: "zh-CN-XiaoxiaoNeural" });
  assert.notEqual(next, "zh-CN-XiaoxiaoNeural");
  assert.match(voiceLabel(findVoice("zh-CN-XiaoxiaoNeural")), /暂不可用/);
  loadVoiceHealth({ failed: [] });
});

test("settings export round-trips glossary and ignores enabled", () => {
  const payload = exportPayload({
    sourceLang: "en-US",
    targetLang: "zh-CN",
    glossary: [{ source: "GPU", target: "显卡" }],
    enabled: true,
    dubbed: 80,
  });
  assert.equal(payload.app, "tingyi");
  assert.equal(payload.settings.enabled, undefined);
  const imported = importPayload(JSON.stringify(payload));
  assert.equal(imported.enabled, false);
  assert.equal(imported.dubbed, 80);
  assert.deepEqual(imported.glossary, [{ source: "GPU", target: "显卡" }]);
  assert.throws(() => importPayload({ app: "other" }), /听译设置文件/);
  assert.equal(normalize({ dubbed: 80 }).dubbed, 80);
});
