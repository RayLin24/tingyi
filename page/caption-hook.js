(function () {
  if (window.__tingyiCaptionHook) return;
  window.__tingyiCaptionHook = true;
  const pattern = /caption|subtitle|\.vtt(\?|$)|\.srt(\?|$)|\.ass(\?|$)|\.ssa(\?|$)|aisubtitle|timedtext/i;

  function postOrigin() {
    return location.origin && location.origin !== "null" ? location.origin : "*";
  }

  function consider(url, text) {
    const href = String(url || "");
    if (!pattern.test(href)) return;
    if (!text || text.length < 8 || text.length > 1500000) return;
    try {
      window.postMessage({ source: "tingyi", type: "caption-file", url: href, text: String(text) }, postOrigin());
    } catch {
      /* Ignore frames that disallow postMessage. */
    }
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = async function (...args) {
      const response = await originalFetch.apply(this, args);
      try {
        const input = args[0];
        const url = typeof input === "string" ? input : (input?.url || (input instanceof URL ? input.href : ""));
        if (response?.ok && pattern.test(String(url))) {
          response.clone().text().then((text) => consider(response.url || url, text)).catch(() => {});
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
      if (pattern.test(href)) {
        this.addEventListener("load", () => {
          try {
            if (this.status >= 200 && this.status < 300 && typeof this.responseText === "string") {
              consider(this.responseURL || href, this.responseText);
            }
          } catch {
            /* Binary responses have no text. */
          }
        }, { once: true });
      }
      return xhrSend.apply(this, args);
    };
  }
})();
