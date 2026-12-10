import { readFileSync } from "node:fs";

eval(readFileSync(new URL("../lib/drm.js", import.meta.url), "utf8"));

const expected = "492D7694A183A45E-56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876";
const actual = globalThis.TingyiDRM.token(1791888000);
if (actual !== expected) {
  console.error("ticks", globalThis.TingyiDRM.ticksString(1791888000));
  console.error("actual", actual);
  console.error("expect", expected);
  process.exit(1);
}
console.log("token vector ok");
