const app = document.querySelector("#app");
let settings = TingyiLang.DEFAULTS;
let prepared = null;
let busy = false;
let generation = 0;
let currentWindowId = null;
const MAX_IMPORT_BYTES = 500_000;
const ui = TingyiControls.mount(app, {
  variant: "popup",
  onChange: async (patch) => {
    try {
      update(await TingyiSettings.save(patch));
    } catch {
      hint("保存失败，请重新打开听译。");
    }
  },
  onExport: async () => {
    try {
      const payload = TingyiSettings.exportPayload(await TingyiSettings.load());
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "tingyi-settings.json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      hint("已导出设置和术语表。");
    } catch {
      hint("导出失败，请重新打开听译。");
    }
  },
  onImport: async (file) => {
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        hint("设置文件过大，请选择听译导出的 JSON 文件。");
        return;
      }
      const next = TingyiSettings.importPayload(await file.text());
      update(await TingyiSettings.save(next));
      const count = next.glossary?.length || 0;
      hint(count ? `已导入设置和术语表（共 ${count} 条术语）。` : "已导入设置和术语表。");
    } catch (error) {
      hint(globalThis.TingyiErrors?.friendly(error, "导入失败，请选择听译导出的设置文件。") || "导入失败，请选择听译导出的设置文件。");
    }
  },
});
const dub = app.querySelector("[data-dub]");
const fine = app.querySelector("[data-fine]");

function hint(text = "") {
  fine.textContent = text;
  fine.hidden = !text;
}

function update(next) {
  settings = next;
  ui.update(settings);
}

function refreshAction() {
  const active = Boolean(prepared?.enabled);
  dub.disabled = busy || !prepared?.tab?.id || prepared.blocked;
  ui.setAction(active, busy ? (active ? "正在停止…" : "正在准备…") : prepared?.needsRequest ? "允许访问并配音" : "");
}

async function prepare() {
  const gen = ++generation;
  prepared = null;
  refreshAction();
  hint();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (gen !== generation) return;
    if (tab?.windowId != null) currentWindowId = tab.windowId;
    if (!tab?.id || !tab.url) {
      ui.setStatus("未找到页面");
      hint("打开视频页面，或选择本地视频。");
      return;
    }
    const plan = TingyiSettings.siteAccessPlan(tab.url, false);
    const needsRequest = plan.optional && !(await chrome.permissions.contains({ origins: [plan.pattern] }));
    const status = !plan.blocked && !needsRequest
      ? await chrome.tabs.sendMessage(tab.id, { type: "tingyi-status" }).catch(() => null) : null;
    if (gen !== generation) return;
    prepared = { tab, ...plan, needsRequest, injected: Boolean(status?.ok), enabled: Boolean(status?.enabled) };
    if (plan.blocked) {
      ui.setStatus(plan.restricted ? "当前页面受限" : "等待视频");
      hint(plan.restricted
        ? "浏览器扩展商店页面不支持注入听译，请切换到视频网页。"
        : "请打开视频页面，或选择右上角的本地视频。");
    } else if (needsRequest) {
      ui.setStatus("需要网站授权");
      hint("首次使用，请允许听译访问 " + new URL(tab.url).hostname + "。");
    } else if (prepared.enabled) {
      ui.setStatus(status.status || "配音中", status.kind);
    } else {
      ui.setStatus(status?.ok ? "配音已就绪" : "等待视频", status?.ok ? "sync" : "info");
      if (plan.known && !status?.ok) hint("请先打开视频。刚安装或更新后，需要刷新视频页面。");
    }
  } catch {
    ui.setStatus("读取页面失败", "error");
    hint("请刷新视频页，再打开听译。");
  } finally {
    if (gen === generation) refreshAction();
  }
}

// The popup receives the actual user gesture. Downloading a language pack
// in the content script after a tabs message can lose that activation.
async function warmPair(tabId, status) {
  if (!globalThis.Translator) return;
  // Give a published target-language track time to arrive before asking
  // Chrome for a translation pack the video won't need.
  for (let attempt = 0; status?.mode === "idle" && attempt < 6; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 180));
    status = await chrome.tabs.sendMessage(tabId, { type: "tingyi-status" }).catch(() => null);
  }
  if (!status?.enabled || status.skipTranslation || (status.mode !== "captions" && status.mode !== "asr")) return;
  const automatic = status.sourceLang || "en";
  const sourceLanguage = TingyiLang.translatorCode(settings.sourceLang === "auto" ? automatic : settings.sourceLang);
  const targetLanguage = TingyiLang.translatorCode(settings.targetLang);
  if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) return;
  const pair = { sourceLanguage, targetLanguage };
  try {
    const available = await Translator.availability(pair);
    if (available !== "downloadable" && available !== "downloading") return;
    ui.setStatus("准备浏览器翻译…");
    const model = await Translator.create({ ...pair, monitor(monitor) {
      monitor.addEventListener("downloadprogress", (event) => {
        ui.setStatus("准备浏览器翻译 " + Math.round(event.loaded * 100) + "%");
      });
    } });
    model.destroy?.();
  } catch { /* The content script can still use an existing track or online translation. */ }
}

async function run() {
  const snap = prepared;
  if (busy || !snap?.tab?.id || snap.blocked) return;
  ui.stopPreview();
  busy = true;
  refreshAction();
  hint();
  try {
    // Keep permissions.request in the click, before any asynchronous checks.
    if (snap.needsRequest) {
      const granted = await chrome.permissions.request({ origins: [snap.pattern] });
      if (!granted) { hint("未授权，听译不会访问这个网站。"); return; }
      snap.needsRequest = false;
    }
    if (snap.optional && !snap.injected && !snap.enabled) {
      const result = await chrome.runtime.sendMessage({ type: "allow-origin", pattern: snap.pattern, tabId: snap.tab.id });
      if (!result?.ok) throw new Error("该页面无法加载听译，请刷新页面后重试。");
      snap.injected = true;
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await chrome.tabs.sendMessage(snap.tab.id, {
        type: snap.enabled ? "tingyi-disable" : "tingyi-enable",
      }).catch(() => null);
      if (response?.ok) {
        // Do not hold playback behind a language-pack download. A video
        // with a published translation doesn't need the model at all.
        if (!snap.enabled) {
          await Promise.race([warmPair(snap.tab.id, response), new Promise((resolve) => setTimeout(resolve, 8000))]);
        }
        window.close();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    ui.setStatus(snap.enabled ? "停止失败" : "未找到视频", "error");
    hint(snap.enabled ? "无法联系视频页面，请刷新页面后重试。" : "请先播放视频。若已在播放，请刷新页面后重试。");
  } catch (error) {
    ui.setStatus(snap.enabled ? "停止失败" : "启动失败", "error");
    hint(globalThis.TingyiErrors?.friendly(error, "请刷新视频页面后重试。") || "请刷新视频页面后重试。");
  } finally {
    busy = false;
    refreshAction();
  }
}

dub.addEventListener("click", run);
app.querySelector("[data-local]").addEventListener("click", () => {
  ui.stopPreview();
  chrome.tabs.create({ url: chrome.runtime.getURL("local/player.html") });
});
window.addEventListener("pagehide", () => ui.stopPreview());
document.addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key !== "D" && event.key !== "d") return;
  if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
  const target = event.target;
  const tag = target?.tagName;
  const isTextInput = tag === "INPUT"
    && /^(?:text|search|url|tel|email|password|number|date|time|datetime-local|month|week)$/i.test(target.type || "text");
  if (isTextInput || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
  if (!app.querySelector("[data-pop]")?.hidden || !app.querySelector("[data-sheet]")?.hidden) return;
  if (dub.disabled) return;
  event.preventDefault();
  run();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.tingyiVoiceHealth) {
    TingyiLang.loadVoiceHealth(changes.tingyiVoiceHealth.newValue);
    update(TingyiSettings.normalize(settings));
  }
  if (changes[TingyiSettings.KEY]) update(TingyiSettings.normalize(changes[TingyiSettings.KEY].newValue));
});
chrome.tabs.onActivated.addListener((info) => {
  if (busy) return;
  if (currentWindowId != null && info?.windowId != null && info.windowId !== currentWindowId) return;
  prepare();
});
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (busy || !tab?.active) return;
  if (currentWindowId != null && tab.windowId != null && tab.windowId !== currentWindowId) return;
  if (info.url || info.status === "complete") prepare();
});
dub.disabled = true;
chrome.storage.local.get("tingyiVoiceHealth")
  .catch(() => ({}))
  .then((stored) => {
    TingyiLang.loadVoiceHealth(stored?.tingyiVoiceHealth);
    return TingyiSettings.load();
  })
  .then((loaded) => {
    update(TingyiSettings.normalize(loaded));
  })
  .catch(() => {})
  .finally(prepare);
