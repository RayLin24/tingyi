import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { validateExtensionFiles } from "./pack-extension.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([".git", "node_modules", "dist", "_metadata", "kokoro", "kuromoji", "vendor"]);
const JS_EXTS = new Set([".js", ".mjs", ".cjs"]);

function collectJsFiles(dir, out = []) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(item.name) || item.name.startsWith(".chrome-profile")) continue;
    const full = join(dir, item.name);
    if (item.isDirectory()) collectJsFiles(full, out);
    else if (item.isFile() && JS_EXTS.has(extname(item.name).toLowerCase())) out.push(full);
  }
  return out.sort();
}

function checkGenericFilesParity() {
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const multiEntry = (manifest.content_scripts || []).find((entry) => (entry.js || []).includes("content/sites/multi.js"));
  const bgSource = readFileSync(join(root, "background.js"), "utf8");
  const match = bgSource.match(/const\s+GENERIC_FILES\s*=\s*\[([\s\S]*?)\];/);
  if (!multiEntry || !match) return ["无法定位 manifest.json multi.js 或 background.js GENERIC_FILES"];
  const generic = [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
  const manifestList = multiEntry.js || [];
  if (generic.join("|") !== manifestList.join("|")) {
    return [
      `background.js GENERIC_FILES 与 manifest.json multi.js 内容脚本列表不一致:\n  GENERIC_FILES: ${generic.join(", ")}\n  manifest.json: ${manifestList.join(", ")}`,
    ];
  }
  return [];
}

const errors = [];
const audit = validateExtensionFiles(root);
if (!audit.ok) errors.push(...audit.errors);
errors.push(...checkGenericFilesParity());

const jsFiles = collectJsFiles(root);
for (const file of jsFiles) {
  const checked = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (checked.status !== 0) {
    errors.push(`语法检查失败 (${relative(root, file)}): ${(checked.stderr || "").trim()}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(JSON.stringify({
  ok: true,
  checkedJs: jsFiles.length,
  referencedFiles: audit.referenced.length,
  version: audit.manifest.version,
}));
