import vm from "node:vm";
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

function readManifestSafe() {
  try {
    return { manifest: JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")), error: null };
  } catch (error) {
    return { manifest: null, error: `manifest.json 解析失败: ${error?.message || String(error)}` };
  }
}

function checkGenericFilesParity(manifest) {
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

function checkKnownDubHostParity(manifest) {
  const sandbox = { URL };
  sandbox.globalThis = sandbox;
  for (const rel of ["lib/catalog.js", "lib/languages.js", "lib/settings.js"]) {
    vm.runInNewContext(readFileSync(join(root, rel), "utf8"), sandbox, { filename: rel });
  }
  const knownDubHost = sandbox.TingyiSettings?.knownDubHost;
  if (typeof knownDubHost !== "function") return ["无法加载 TingyiSettings.knownDubHost"];
  const missing = [];
  for (const entry of manifest.content_scripts || []) {
    for (const pattern of entry.matches || []) {
      const m = String(pattern).match(/^(?:\*|https?):\/\/([^/]+)\//i);
      if (!m) continue;
      const hostPattern = m[1].toLowerCase();
      const samples = hostPattern.startsWith("*.")
        ? [hostPattern.slice(2), `www.${hostPattern.slice(2)}`]
        : [hostPattern];
      for (const sample of samples) {
        if (!knownDubHost(sample)) {
          missing.push(`manifest.json content_scripts 域名 ${sample} (来自 ${pattern}) 未被 TingyiSettings.knownDubHost 识别`);
        }
      }
    }
  }
  return [...new Set(missing)];
}

function checkSharedScriptParity(manifest) {
  const multiEntry = (manifest.content_scripts || []).find((entry) => (entry.js || []).includes("content/sites/multi.js"));
  const ytEntry = (manifest.content_scripts || []).find((entry) => (entry.js || []).includes("content/sites/youtube.js"));
  const playerHtml = readFileSync(join(root, "local/player.html"), "utf8");
  const playerScripts = [...playerHtml.matchAll(/<script\s+src="\.\.\/([^"]+)"/gi)].map((m) => m[1]);
  const errors = [];
  if (!manifest.minimum_chrome_version) {
    errors.push("manifest.json 缺少 minimum_chrome_version");
  }
  if (!multiEntry || !ytEntry) return [...errors, "无法定位 manifest.json youtube.js 或 multi.js 内容脚本"];
  const sharedBase = multiEntry.js.filter((item) => item !== "content/sites/multi.js");
  const ytShared = ytEntry.js.filter((item) => item !== "content/sites/youtube.js" && item !== "lib/youtube-url.js");
  if (ytShared.join("|") !== sharedBase.join("|")) {
    errors.push(`manifest.json youtube.js 与 multi.js 共享脚本列表不一致:\n  youtube: ${ytShared.join(", ")}\n  multi:   ${sharedBase.join(", ")}`);
  }
  if (playerScripts.join("|") !== sharedBase.join("|")) {
    errors.push(`local/player.html 与 manifest.json multi.js 共享脚本列表不一致:\n  player: ${playerScripts.join(", ")}\n  multi:  ${sharedBase.join(", ")}`);
  }
  return errors;
}

const errors = [];
const { manifest, error: manifestError } = readManifestSafe();
let audit = { ok: false, errors: [], manifest: null, referenced: [] };
if (manifestError) {
  errors.push(manifestError);
} else {
  audit = validateExtensionFiles(root);
  if (!audit.ok) errors.push(...audit.errors);
  errors.push(...checkGenericFilesParity(manifest));
  errors.push(...checkSharedScriptParity(manifest));
  errors.push(...checkKnownDubHostParity(manifest));
}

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
