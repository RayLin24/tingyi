(function (root) {
  const NETWORK = /failed to fetch|networkerror|err_internet_disconnected|err_network_changed|err_connection_|err_name_not_resolved|err_address_unreachable|err_timed_out|net::err_|load failed|network request failed|internet disconnected|offline/i;
  const RATE = /\b429\b|too many requests|rate[\s-]?limit|ratelimited/i;
  const TIMEOUT = /aborterror|timeouterror|the operation was aborted|signal timed out|timed?\s*out|timeout|etimedout/i;
  const SERVER = /\b50[0-4]\b|internal server error|bad gateway|service unavailable|gateway timeout/i;
  const DISCONNECT = /receiving end does not exist|extension context invalidated|message (?:port|channel) closed/i;
  const VOICE = /(?:^|\b)1007\b|unsupported voice/i;
  const QUOTA = /quotaexceedederror|quota[\s_-]*exceeded|kquota/i;
  const AUTH = /\b40[13]\b|unauthorized|forbidden/i;
  const WS_DROP = /(?:^|\b)1006\b|abnormal closure/i;
  const HAS_CJK = /[\u3400-\u9fff]/;

  function rawText(input) {
    if (input == null) return "";
    if (typeof input === "string") return input;
    if (typeof input === "object") {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const body = String(input.message || input.error || input.reason || "").trim();
      if (name && body && !body.toLowerCase().startsWith(name.toLowerCase())) {
        return `${name}: ${body}`;
      }
      return body || name;
    }
    return String(input);
  }

  function friendly(input, fallback) {
    const original = rawText(input).replace(/\s+/g, " ").trim();
    const text = original.replace(/^(?:TypeError|RangeError|SyntaxError|ReferenceError|URIError|Error|DOMException|AbortError|TimeoutError|QuotaExceededError):\s*/i, "").trim();
    const unknown = fallback || "网络请求失败，请稍后重试";
    if (!text) return unknown;
    const hasCjk = HAS_CJK.test(text);
    if (NETWORK.test(text) || NETWORK.test(original)) return "网络连接失败，无法访问在线服务";
    if (!hasCjk && DISCONNECT.test(original)) return "扩展连接已断开，请刷新页面后重试";
    if (!hasCjk && QUOTA.test(original)) return "存储空间不足，请清理后重试";
    if (!hasCjk && VOICE.test(original)) return "当前音色暂不可用，请切换其他音色";
    if (!hasCjk && RATE.test(original)) return "请求过于频繁，请稍后再试";
    if (!hasCjk && TIMEOUT.test(original)) return "请求超时，请稍后重试";
    if (!hasCjk && AUTH.test(original)) return "服务拒绝访问，请稍后重试";
    if (!hasCjk && SERVER.test(original)) return "服务暂时不可用，请稍后重试";
    if (!hasCjk && WS_DROP.test(original)) return "语音连接已中断，请稍后重试";
    if (hasCjk) return text;
    if (/^\d{3,4}$/.test(text)) return unknown;
    if (/[A-Za-z]{3,}/.test(text)) return unknown;
    return text;
  }

  root.TingyiErrors = { friendly };
})(globalThis);
