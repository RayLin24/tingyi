(function () {
  if (window.__tingyiCaptionHook) return;
  window.__tingyiCaptionHook = true;
  const pattern = /caption|subtitle|\.vtt(\?|$)|\.srt(\?|$)|aisubtitle|timedtext/i;

  function consider(url, text) {
    const href = String(url || "");
    if (!pattern.test(href)) return;
    if (!text || text.length < 8 || text.length > 1500000) return;
    window.postMessage({ source: "tingyi", type: "caption-file", url: href, text: String(text) }, location.origin);
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = async function (...args) {
      const response = await originalFetch.apply(this, args);
      try {
        const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
        if (pattern.test(String(url))) {
          response.clone().text().then((text) => consider(url, text)).catch(() => {});
        }
      } catch {
        /* Ignore bodies that cannot be cloned. */
      }
      return response;
    };
  }

  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__tingyiUrl = url;
    return xhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", () => {
      try {
        if (typeof this.responseText === "string") consider(this.__tingyiUrl, this.responseText);
      } catch {
        /* Binary responses have no text. */
      }
    });
    return xhrSend.apply(this, args);
  };
})();
