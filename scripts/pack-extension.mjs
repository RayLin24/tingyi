import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const { deflateRawSync, inflateRawSync } = zlib;
const nativeCrc32 = typeof zlib.crc32 === "function" ? zlib.crc32 : null;

const ALREADY_COMPRESSED = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".gz", ".zip", ".mp3", ".ogg", ".woff2"]);
const INCLUDE_ROOTS = [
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
const BANNED_FRAGMENTS = ["test/", "docs/", "scripts/", ".git", "README.md", "_metadata/", "node_modules/", ".chrome-profile"];
const HTML_PAGES = ["popup/popup.html", "local/player.html", "local/notes.html", "offscreen/offscreen.html"];
const KUROMOJI_DICTS = [
  "base.dat.gz",
  "cc.dat.gz",
  "check.dat.gz",
  "tid.dat.gz",
  "tid_map.dat.gz",
  "tid_pos.dat.gz",
  "unk.dat.gz",
  "unk_char.dat.gz",
  "unk_compat.dat.gz",
  "unk_invoke.dat.gz",
  "unk_map.dat.gz",
  "unk_pos.dat.gz",
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let bit = 0; bit < 8; bit += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(buffer) {
  if (typeof nativeCrc32 === "function") return nativeCrc32(buffer) >>> 0;
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const dosTime = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  return { dosTime, dosDate };
}

export function buildZip(entries) {
  const locals = [];
  const centrals = [];
  const seen = new Set();
  let offset = 0;
  const stamp = dosTimeDate(new Date("2026-01-01T00:00:00Z"));

  for (const entry of entries) {
    const normalizedName = String(entry.name || "").replaceAll("\\", "/").replace(/^\/+/, "");
    if (!normalizedName) throw new Error("zip 条目路径不能为空");
    if (normalizedName.split("/").some((segment) => !segment || segment === "." || segment === "..")) {
      throw new Error("zip 条目路径不安全: " + normalizedName);
    }
    if (seen.has(normalizedName)) throw new Error("zip 条目路径重复: " + normalizedName);
    seen.add(normalizedName);
    const nameBuf = Buffer.from(normalizedName, "utf8");
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32Bytes(raw);
    const ext = extname(normalizedName).toLowerCase();
    let method = 0;
    let payload = raw;
    if (raw.length > 64 && !ALREADY_COMPRESSED.has(ext)) {
      const deflated = deflateRawSync(raw, { level: 6 });
      if (deflated.length < raw.length) {
        method = 8;
        payload = deflated;
      }
    }

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(stamp.dosTime, 10);
    local.writeUInt16LE(stamp.dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, payload);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(stamp.dosTime, 12);
    central.writeUInt16LE(stamp.dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + payload.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralDir, eocd]);
}

export function parseZip(zipBuffer) {
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  if (buf.length < 22) throw new Error("无效的 zip 文件：内容过短");
  let eocdAt = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let pos = buf.length - 22; pos >= minPos; pos -= 1) {
    if (buf.readUInt32LE(pos) === 0x06054b50 && buf.readUInt16LE(pos + 20) === buf.length - pos - 22) {
      eocdAt = pos;
      break;
    }
  }
  if (eocdAt < 0) throw new Error("无效的 zip 文件：缺少中央目录结束记录");

  const entryCount = buf.readUInt16LE(eocdAt + 10);
  const centralSize = buf.readUInt32LE(eocdAt + 12);
  const centralOffset = buf.readUInt32LE(eocdAt + 16);
  if (centralOffset + centralSize > eocdAt) throw new Error("无效的 zip 文件：中央目录越界");

  const entries = [];
  let cursor = centralOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > eocdAt) throw new Error("无效的 zip 文件：中央目录截断");
    if (buf.readUInt32LE(cursor) !== 0x02014b50) throw new Error("无效的 zip 文件：中央目录头损坏");
    const method = buf.readUInt16LE(cursor + 10);
    const crc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    if (cursor + 46 + nameLen + extraLen + commentLen > eocdAt) {
      throw new Error("无效的 zip 文件：中央目录条目越界");
    }
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    entries.push({ name, method, crc, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return {
    entries,
    read(name) {
      const item = entries.find((entry) => entry.name === name);
      if (!item) return null;
      const offset = item.localOffset;
      if (offset < 0 || offset + 30 > buf.length) throw new Error("本地文件头越界: " + name);
      if (buf.readUInt32LE(offset) !== 0x04034b50) throw new Error("本地文件头损坏: " + name);
      const nameLen = buf.readUInt16LE(offset + 26);
      const extraLen = buf.readUInt16LE(offset + 28);
      const dataStart = offset + 30 + nameLen + extraLen;
      if (dataStart + item.compressedSize > buf.length) throw new Error("本地文件数据越界: " + name);
      const rawSlice = buf.subarray(dataStart, dataStart + item.compressedSize);
      const data = item.method === 0 ? Buffer.from(rawSlice)
        : item.method === 8 ? inflateRawSync(rawSlice)
        : (() => { throw new Error("不支持的压缩方式: " + item.method); })();
      if (data.length !== item.uncompressedSize) throw new Error("解压长度不匹配: " + name);
      if (crc32Bytes(data) !== item.crc) throw new Error("CRC 校验失败: " + name);
      return data;
    },
  };
}

function walkFiles(baseDir, currentDir = baseDir, list = []) {
  const items = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"));
  for (const item of items) {
    const full = join(currentDir, item.name);
    if (item.isDirectory()) {
      walkFiles(baseDir, full, list);
    } else if (item.isFile()) {
      list.push(relative(baseDir, full).replaceAll("\\", "/"));
    }
  }
  return list;
}

export function collectReferencedFiles(root) {
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const refs = new Set(["manifest.json", "rules.json"]);
  const add = (value) => {
    if (typeof value === "string" && value.trim()) {
      refs.add(value.replaceAll("\\", "/").replace(/^\/+/, ""));
    }
  };

  add(manifest.background?.service_worker);
  add(manifest.action?.default_popup);
  Object.values(manifest.action?.default_icon || {}).forEach(add);
  Object.values(manifest.icons || {}).forEach(add);
  (manifest.declarative_net_request?.rule_resources || []).forEach((rule) => add(rule.path));
  (manifest.content_scripts || []).forEach((entry) => {
    (entry.js || []).forEach(add);
    (entry.css || []).forEach(add);
  });
  (manifest.web_accessible_resources || []).forEach((entry) => {
    (entry.resources || []).forEach(add);
  });

  const bgPath = join(root, manifest.background?.service_worker || "background.js");
  if (existsSync(bgPath)) {
    const bgSource = readFileSync(bgPath, "utf8");
    const genericBlock = bgSource.match(/const\s+GENERIC_FILES\s*=\s*\[([\s\S]*?)\];/);
    if (genericBlock) {
      for (const match of genericBlock[1].matchAll(/["']([^"']+)["']/g)) add(match[1]);
    }
    for (const call of bgSource.matchAll(/\bimportScripts\s*\(([\s\S]*?)\)/g)) {
      for (const arg of call[1].matchAll(/["']([^"']+)["']/g)) add(arg[1]);
    }
  }

  for (const htmlFile of HTML_PAGES) {
    const full = join(root, htmlFile);
    if (!existsSync(full)) continue;
    add(htmlFile);
    const html = readFileSync(full, "utf8");
    const baseDir = posix.dirname(htmlFile);
    for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
      const target = match[1].trim();
      if (!target || /^(?:https?:|data:|chrome-extension:|#)/i.test(target)) continue;
      const resolved = posix.normalize(posix.join(baseDir, target));
      add(resolved);
      if (/\.m?js$/i.test(resolved)) {
        const jsFull = join(root, resolved);
        if (existsSync(jsFull)) {
          const jsSrc = readFileSync(jsFull, "utf8");
          const jsDir = posix.dirname(resolved);
          for (const imp of jsSrc.matchAll(/\bimport\s+(?:[^"']*?\s+from\s+)?["'](\.[^"']+)["']/g)) {
            add(posix.normalize(posix.join(jsDir, imp[1])));
          }
        }
      }
    }
  }

  for (const runtimeAsset of [
    "lib/vendor/ort-wasm-simd.wasm",
    "lib/kokoro/ort-wasm-simd-threaded.jsep.mjs",
    "lib/kokoro/ort-wasm-simd-threaded.jsep.wasm",
    ...KUROMOJI_DICTS.map((name) => `lib/kuromoji/dict/${name}`),
  ]) {
    add(runtimeAsset);
  }

  return [...refs].sort();
}

function validExtensionVersion(version) {
  if (typeof version !== "string" || !/^\d+(?:\.\d+){0,3}$/.test(version)) return false;
  return version.split(".").every((part) => {
    if (part.length > 1 && part.startsWith("0")) return false;
    const value = Number(part);
    return Number.isInteger(value) && value >= 0 && value <= 65535;
  });
}

export function validateExtensionFiles(root) {
  const manifestPath = join(root, "manifest.json");
  const pkgPath = join(root, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, "utf8")) : null;
  const errors = [];

  if (manifest.manifest_version !== 3) errors.push("manifest_version 必须是 3");
  if (!manifest.name || !manifest.version) errors.push("manifest 缺少 name 或 version");
  else if (!validExtensionVersion(manifest.version)) errors.push("manifest version 格式无效: " + manifest.version);
  if (manifest.minimum_chrome_version !== undefined && !/^\d+(?:\.\d+){0,3}$/.test(String(manifest.minimum_chrome_version))) {
    errors.push("manifest minimum_chrome_version 格式无效: " + manifest.minimum_chrome_version);
  }
  if (typeof manifest.description === "string" && [...manifest.description].length > 132) {
    errors.push(`manifest description 超过 Chrome 商店 132 字符上限 (${[...manifest.description].length})`);
  }
  if (!manifest.background?.service_worker) errors.push("manifest 缺少 background.service_worker");
  if (pkg?.version && pkg.version !== manifest.version) {
    errors.push(`package.json (${pkg.version}) 与 manifest.json (${manifest.version}) 版本号不一致`);
  }
  if (manifest.icons && typeof manifest.icons === "object") {
    for (const [sizeKey, relPath] of Object.entries(manifest.icons)) {
      const expected = Number(sizeKey);
      if (!Number.isInteger(expected) || expected <= 0 || typeof relPath !== "string") continue;
      const fullPath = join(root, relPath);
      if (!existsSync(fullPath)) continue;
      const bytes = readFileSync(fullPath);
      const isPng = bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      if (!isPng) {
        errors.push(`图标不是有效 PNG (${relPath})`);
        continue;
      }
      const w = bytes.readUInt32BE(16);
      const h = bytes.readUInt32BE(20);
      if (w !== expected || h !== expected) {
        errors.push(`图标尺寸不匹配 (${relPath}: 实际 ${w}x${h}, 声明 ${expected}x${expected})`);
      }
    }
  }

  for (const rule of manifest.declarative_net_request?.rule_resources || []) {
    const relPath = typeof rule?.path === "string" ? rule.path.trim() : "";
    if (!relPath) {
      errors.push("declarative_net_request 规则缺少有效 path");
      continue;
    }
    const rulePath = join(root, relPath);
    if (!existsSync(rulePath)) {
      errors.push("declarative_net_request 规则文件缺失: " + relPath);
      continue;
    }
    try {
      const parsedRules = JSON.parse(readFileSync(rulePath, "utf8"));
      const ids = new Set();
      if (!Array.isArray(parsedRules) || !parsedRules.length
        || parsedRules.some((item) => {
          if (!item || !Number.isInteger(item.id) || item.id < 1 || !item.action || !item.condition) return true;
          if (ids.has(item.id)) return true;
          ids.add(item.id);
          return false;
        })) {
        errors.push("规则文件格式或 ID 无效: " + relPath);
      } else if (parsedRules.some((item) => item.condition?.tabIds != null || item.condition?.excludedTabIds != null)) {
        errors.push("静态 DNR 规则不允许使用 tabIds/excludedTabIds: " + relPath);
      }
    } catch (error) {
      errors.push(`规则文件 JSON 解析失败 (${relPath}): ${error.message}`);
    }
  }

  const referenced = collectReferencedFiles(root);
  for (const rel of referenced) {
    if (!existsSync(join(root, rel))) errors.push("清单或页面引用的文件缺失: " + rel);
  }
  return { ok: errors.length === 0, errors, manifest, referenced };
}

export function packExtension(root) {
  const audit = validateExtensionFiles(root);
  if (!audit.ok) throw new Error(audit.errors.join("\n"));

  const dist = join(root, "dist");
  const stage = join(dist, "tingyi");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });

  for (const name of INCLUDE_ROOTS) {
    const from = join(root, name);
    if (!existsSync(from)) throw new Error("打包缺少目录或文件: " + name);
    cpSync(from, join(stage, name), {
      recursive: true,
      filter: (src) => !/(?:^|[\\/])(?:\.DS_Store|Thumbs\.db|.*\.log|.*\.bak)$/i.test(src),
    });
  }

  const stagedFiles = walkFiles(stage);
  const entries = stagedFiles.map((rel) => ({
    name: rel,
    data: readFileSync(join(stage, rel)),
  }));

  const zipName = `tingyi-${audit.manifest.version}.zip`;
  const zipPath = join(dist, zipName);
  const zipBuffer = buildZip(entries);
  writeFileSync(zipPath, zipBuffer);

  const parsed = parseZip(readFileSync(zipPath));
  const entryNames = new Set(parsed.entries.map((entry) => entry.name));
  for (const name of entryNames) {
    if (name.includes("\\")) throw new Error("zip 含有 Windows 反斜杠路径: " + name);
    for (const banned of BANNED_FRAGMENTS) {
      if (name.includes(banned)) throw new Error("zip 含有不应发布的路径: " + name);
    }
  }
  for (const rel of audit.referenced) {
    if (!entryNames.has(rel)) throw new Error("zip 缺少清单引用文件: " + rel);
  }
  for (const entry of parsed.entries) {
    parsed.read(entry.name);
  }
  const roundTripped = parsed.read("manifest.json");
  if (!roundTripped || !roundTripped.equals(readFileSync(join(root, "manifest.json")))) {
    throw new Error("zip 中 manifest.json 校验失败");
  }

  const bytes = statSync(zipPath).size;
  const report = {
    zip: zipName,
    bytes,
    version: audit.manifest.version,
    files: parsed.entries.length,
    referenced: audit.referenced.length,
  };
  writeFileSync(join(dist, "pack-report.json"), JSON.stringify(report, null, 2));
  return { ok: true, ...report, zip: zipPath, zipName };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  try {
    const result = packExtension(root);
    console.log(JSON.stringify({ ok: true, zip: result.zip, bytes: result.bytes, version: result.version, files: result.files }));
  } catch (error) {
    console.error(error?.message || String(error));
    process.exit(1);
  }
}
