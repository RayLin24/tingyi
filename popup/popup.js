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

function knownHost(hostname) {
  const host = hostname.replace(/^www\./, "");
  return host === "youtube.com" || host === "m.youtube.com"
    || host.endsWith("udemy.com") || host.endsWith("coursera.org")
    || host.endsWith("bilibili.com") || host === "x.com" || host === "twitter.com"
    || host.endsWith("gumroad.com");
}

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
  let url;
  try { url = new URL(tab.url); } catch {
    prepared = { tab, blocked: true };
    return prepared;
  }
  const internal = url.protocol === "chrome-extension:" || url.protocol === "chrome:" || url.protocol === "about:";
  const pattern = `${url.origin}/*`;
  const optional = !internal && !knownHost(url.hostname) && (url.protocol === "http:" || url.protocol === "https:");
  let needsRequest = false;
  if (optional) needsRequest = !(await chrome.permissions.contains({ origins: [pattern] }));
  prepared = { tab, url, internal, optional, needsRequest, pattern };
  return prepared;
}

prepare();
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
  if (snap.internal) {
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
