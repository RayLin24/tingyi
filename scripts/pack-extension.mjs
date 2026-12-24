import { mkdirSync, readFileSync, rmSync, cpSync, existsSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (manifest.manifest_version !== 3) fail("manifest_version 必须是 3");
if (!manifest.name || !manifest.version) fail("manifest 缺少 name 或 version");
if (!manifest.background?.service_worker) fail("manifest 缺少 background.service_worker");

const required = [
  manifest.background.service_worker,
  manifest.action?.default_popup,
  "rules.json",
  "content/engine.js",
  "content/controls.js",
  "popup/popup.html",
  "offscreen/offscreen.html",
  "local/player.html",
].filter(Boolean);

for (const file of required) {
  if (!existsSync(join(root, file))) fail("缺少文件: " + file);
}

const include = [
  "manifest.json",
  "background.js",
  "rules.json",
  "content",
  "icons",
  "lib",
  "local",
  "offscreen",
  "page",
  "popup",
];

const dist = join(root, "dist");
const stage = join(dist, "tingyi");
rmSync(dist, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const name of include) {
  const from = join(root, name);
  if (!existsSync(from)) fail("打包缺少: " + name);
  cpSync(from, join(stage, name), { recursive: true });
}

const zipName = `tingyi-${manifest.version}.zip`;
const zipPath = join(dist, zipName);
const packed = spawnSync("zip", ["-r", "-q", zipPath, "tingyi"], { cwd: dist, encoding: "utf8" });
if (packed.status !== 0) fail(packed.stderr || "zip 失败");

const listing = spawnSync("unzip", ["-l", zipPath], { encoding: "utf8" });
if (listing.status !== 0) fail("无法读取 zip");
const text = listing.stdout;
for (const banned of ["test/", "docs/", "scripts/", ".git", "README.md"]) {
  if (text.includes(banned)) fail("zip 含有不应发布的路径: " + banned);
}
if (!text.includes("tingyi/manifest.json")) fail("zip 缺少 manifest.json");

const size = statSync(zipPath).size;
writeFileSync(join(dist, "pack-report.json"), JSON.stringify({
  zip: zipName,
  bytes: size,
  version: manifest.version,
  files: text.trim().split("\n").length - 3,
}, null, 2));
console.log(JSON.stringify({ ok: true, zip: zipPath, bytes: size, version: manifest.version }));
