const app = document.querySelector("#app");
const dubButton = document.querySelector("[data-dub]");
const localButton = document.querySelector("[data-local]");
const fine = document.querySelector("[data-fine]");
const counts = TingyiLang.stats();
fine.textContent = `${counts.languages} languages · ${counts.voices} voices · ${counts.locales} regional variants. Edge 公开神经音色，不是付费云音色库。`;

const ui = TingyiControls.mount(app, {
  variant: "popup",
  catalog: true,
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

// Checked before the click. permissions.request is only used when the site
// is not allowed yet, and it is called in the click itself. A click that is
// not a real user gesture never settles that call.
let prepared = null;

async function prepare() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    prepared = { tab: null };
    return prepared;
  }
  const plan = TingyiSettings.siteAccessPlan(tab.url, false);
  let url = null;
  try { url = new URL(tab.url); } catch { url = null; }
  let needsRequest = false;
  if (plan.optional) needsRequest = !(await chrome.permissions.contains({ origins: [plan.pattern] }));
  prepared = { tab, url, ...plan, needsRequest };
  return prepared;
}

dubButton.disabled = true;
fine.textContent = "正在确认当前网站…";
prepare().finally(() => {
  dubButton.disabled = false;
  if (!prepared?.tab) fine.textContent = "找不到当前页面。";
  else if (prepared.blocked || prepared.internal) fine.textContent = "这个页面不能配音。本地文件用旁边的按钮。";
  else if (prepared.needsRequest) fine.textContent = "第一次配这个网站时，点按钮后在浏览器里允许。";
  else fine.textContent = `${counts.languages} languages · ${counts.voices} voices · ${counts.locales} regional variants. Edge 公开神经音色，不是付费云音色库。`;
});
chrome.tabs.onActivated.addListener(() => { prepare(); });
chrome.tabs.onUpdated.addListener((_id, _info, tab) => {
  if (tab.active) prepare();
});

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

dubButton.addEventListener("click", () => {
  if (!prepared) {
    fine.textContent = "再点一次。";
    prepare();
    return;
  }
  const snap = prepared;
  if (!snap.tab?.id || !snap.url) {
    fine.textContent = snap.blocked ? "这个页面不能配音。" : "找不到当前页面。";
    return;
  }
  if (snap.internal || snap.blocked) {
    fine.textContent = "这个页面不能配音。本地文件用旁边的按钮。";
    return;
  }
  const finish = async () => {
    if (snap.optional) {
      const response = await chrome.runtime.sendMessage({
        type: "allow-origin",
        pattern: snap.pattern,
        tabId: snap.tab.id,
      });
      if (!response?.ok) {
        fine.textContent = response?.error || "注入失败";
        return;
      }
    }
    const ok = await enableTab(snap.tab.id);
    fine.textContent = ok ? "已在当前页面打开听译。" : "页面还没准备好。刷新后再点一次。";
    if (ok) window.close();
  };
  if (!snap.needsRequest) {
    finish();
    return;
  }
  // Called in this click, before any await, so the browser still has the gesture.
  chrome.permissions.request({ origins: [snap.pattern] }).then((granted) => {
    if (!granted) {
      fine.textContent = "没有允许这个网站，所以还不能配。";
      prepared = null;
      prepare();
      return;
    }
    snap.needsRequest = false;
    return finish();
  }).catch(() => {
    fine.textContent = "没有允许这个网站，所以还不能配。";
  });
});

localButton.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("local/player.html") });
});
