const app = document.querySelector("#app");
const dubButton = document.querySelector("[data-dub]");
const localButton = document.querySelector("[data-local]");
const fine = document.querySelector("[data-fine]");
const counts = TingyiLang.stats();
fine.textContent = `${counts.languages} languages · ${counts.voices} voices · ${counts.locales} regional variants. Edge 公开神经音色，不是付费云音色库。`;

const ui = TingyiControls.mount(app, {
  variant: "popup",
  catalog: true,
  loadStudy: async () => ({ ok: false, reason: "章节和学习笔记在正在播放的视频页面里生成。" }),
  onChange: async (patch) => {
    const settings = await TingyiSettings.save(patch);
    ui.update(settings);
  },
});

TingyiSettings.load().then((settings) => ui.update(settings));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[TingyiSettings.KEY]) return;
  ui.update(TingyiSettings.normalize(changes[TingyiSettings.KEY].newValue));
});

function knownHost(hostname) {
  const host = hostname.replace(/^www\./, "");
  return host === "youtube.com" || host === "m.youtube.com"
    || host.endsWith("udemy.com") || host.endsWith("coursera.org")
    || host.endsWith("bilibili.com") || host === "x.com" || host === "twitter.com"
    || host.endsWith("gumroad.com");
}

async function enableTab(tabId) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: "tingyi-enable" });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  return false;
}

dubButton.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    fine.textContent = "找不到当前页面。";
    return;
  }
  let url;
  try { url = new URL(tab.url); } catch {
    fine.textContent = "这个页面不能配音。";
    return;
  }
  if (url.protocol === "chrome-extension:" || url.protocol === "chrome:" || url.protocol === "about:") {
    fine.textContent = "这个页面不能配音。本地文件用旁边的按钮。";
    return;
  }
  if (!knownHost(url.hostname)) {
    const pattern = `${url.origin}/*`;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (!granted) {
      fine.textContent = "没有允许这个网站，所以还不能配。";
      return;
    }
    const response = await chrome.runtime.sendMessage({ type: "allow-origin", pattern, tabId: tab.id });
    if (!response?.ok) {
      fine.textContent = response?.error || "注入失败";
      return;
    }
  }
  const ok = await enableTab(tab.id);
  fine.textContent = ok ? "已在当前页面打开听译。" : "页面还没准备好。刷新后再点一次。";
  if (ok) window.close();
});

localButton.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("local/player.html") });
});
