import test from "node:test";
import assert from "node:assert/strict";

await import("../lib/catalog.js");
await import("../lib/languages.js");
await import("../lib/settings.js");
await import("../lib/translate.js");
await import("../lib/dubbing.js");

const { collapseStutter, cleanChinese } = globalThis.TingyiDubbing;

test("machine-translation stutters collapse while spoken reduplication stays", () => {
  assert.equal(collapseStutter("我们会会开始开始。"), "我们会开始。");
  assert.equal(collapseStutter("可以可以继续。"), "可以继续。");
  assert.equal(cleanChinese("请 看看 这个。"), "请看看这个。");
  assert.equal(collapseStutter("慢慢走，刚刚好。"), "慢慢走，刚刚好。");
  assert.equal(collapseStutter("谢谢大家。"), "谢谢大家。");
});
