(function (root) {
  const NETWORK = /failed to fetch|networkerror|err_internet_disconnected|err_network_changed|err_connection_|err_name_not_resolved|err_address_unreachable|err_timed_out|net::err_|load failed|network request failed|internet disconnected|offline/i;
  const RATE = /\b429\b|too many requests|rate[\s-]?limit|ratelimited/i;
  const TIMEOUT = /aborterror|the operation was aborted|signal timed out|timed?\s*out|timeout|etimedout/i;
  const SERVER = /\b50[0-4]\b|internal server error|bad gateway|service unavailable|gateway timeout/i;
  const HAS_CJK = /[\u3400-\u9fff]/;

  function rawText(input) {
    if (input == null) return "";
    if (typeof input === "string") return input;
    if (typeof input === "object") {
      return String(input.message || input.error || input.reason || input.name || "");
    }
    return String(input);
  }

  function friendly(input, fallback) {
    const original = rawText(input).replace(/\s+/g, " ").trim();
    const text = original.replace(/^(?:TypeError|Error|DOMException):\s*/i, "").trim();
    const unknown = fallback || "网络请求失败，请稍后重试";
    if (!text) return unknown;
    if (NETWORK.test(text) || NETWORK.test(original)) return "网络连接失败，无法访问在线服务";
    if (RATE.test(text) && !HAS_CJK.test(text)) return "请求过于频繁，请稍后再试";
    if (TIMEOUT.test(text) && !HAS_CJK.test(text)) return "请求超时，请稍后重试";
    if (SERVER.test(text) && !HAS_CJK.test(text)) return "服务暂时不可用，请稍后重试";
    if (HAS_CJK.test(text)) return text;
    if (/[A-Za-z]{3,}/.test(text)) return unknown;
    return text;
  }

  root.TingyiErrors = { friendly };
})(globalThis);
