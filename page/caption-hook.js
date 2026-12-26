(function () {
  if (window.__tingyiCaptionHook) return;
  window.__tingyiCaptionHook = true;
  try {
    if (document?.documentElement?.dataset) document.documentElement.dataset.tingyiCaptionHook = "1";
  } catch { /* ignore */ }
  const pattern = /caption|subtitle|\.vtt(\?|$)|\.srt(\?|$)|\.ass(\?|$)|\.ssa(\?|$)|aisubtitle|timedtext/i;

  const recent = [];

  function postOrigin() {
    return location.origin && location.origin !== "null" ? location.origin : "*";
  }

  function postEntry(entry) {
    try {
      window.postMessage({
        source: "tingyi",
        type: "caption-file",
        url: entry.url,
        text: entry.text,
        href: entry.href,
      }, postOrigin());
    } catch {
      /* Ignore frames that disallow postMessage. */
    }
  }

  function consider(url, text, sourceUrl = "") {
    const href = String(url || "");
    const originHref = String(sourceUrl || "");
    if (!pattern.test(href) && !(originHref && pattern.test(originHref))) return;
    if (!text || text.length < 8 || text.length > 1500000) return;
    const entry = {
      url: href || originHref,
      text: String(text),
      href: String(location.href || ""),
    };
    const existing = recent.findIndex((item) => item.url === entry.url && item.href === entry.href);
    if (existing !== -1) recent.splice(existing, 1);
    recent.push(entry);
    if (recent.length > 10) recent.shift();
    postEntry(entry);
  }

  window.addEventListener?.("message", (event) => {
    if (event.source !== window || event.data?.source !== "tingyi-cs" || event.data.type !== "caption-ping") return;
    const nowHref = String(location.href || "");
    for (const entry of recent) {
      if (!entry.href || entry.href === nowHref) postEntry(entry);
    }
  });

  function readXhrBody(xhr) {
    const type = xhr.responseType || "";
    if (!type || type === "text") return typeof xhr.responseText === "string" ? xhr.responseText : "";
    if (type === "json" && xhr.response != null) {
      try { return JSON.stringify(xhr.response); } catch { return ""; }
    }
    if (type === "arraybuffer" && xhr.response instanceof ArrayBuffer && xhr.response.byteLength <= 1500000) {
      try { return new TextDecoder("utf-8").decode(xhr.response); } catch { return ""; }
    }
    return "";
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = async function (...args) {
      const response = await originalFetch.apply(this, args);
      try {
        const input = args[0];
        const url = typeof input === "string" ? input : (input?.url || (input instanceof URL ? input.href : ""));
        const finalUrl = response?.url || url;
        if (response?.ok && (pattern.test(String(url)) || pattern.test(String(finalUrl)))) {
          response.clone().text().then((text) => consider(finalUrl, text, url)).catch(() => {});
        }
      } catch {
        /* Ignore bodies that cannot be cloned. */
      }
      return response;
    };
  }

  if (typeof XMLHttpRequest === "function" && XMLHttpRequest.prototype) {
    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__tingyiUrl = typeof url === "string" ? url : (url instanceof URL ? url.href : String(url || ""));
      return xhrOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const href = this.__tingyiUrl || "";
      this.addEventListener("load", () => {
        try {
          if (this.status < 200 || this.status >= 300) return;
          const finalUrl = this.responseURL || href;
          if (!pattern.test(finalUrl) && !pattern.test(href)) return;
          const body = readXhrBody(this);
          if (body) consider(finalUrl, body, href);
        } catch {
          /* Binary or unreadable responses are ignored. */
        }
      }, { once: true });
      return xhrSend.apply(this, args);
    };
  }
})();
