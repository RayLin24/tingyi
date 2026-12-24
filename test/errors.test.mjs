import test from "node:test";
import assert from "node:assert/strict";

await import("../lib/errors.js");

const { friendly } = globalThis.TingyiErrors;

test("English network failures become Chinese and never leak Failed to fetch", () => {
  for (const raw of [
    "Failed to fetch",
    "TypeError: Failed to fetch",
    "NetworkError when attempting to fetch resource.",
    "ERR_INTERNET_DISCONNECTED",
    "net::ERR_CONNECTION_REFUSED",
  ]) {
    const text = friendly(raw);
    assert.equal(text, "网络连接失败，无法访问在线服务");
    assert.doesNotMatch(text, /Failed to fetch|NetworkError|ERR_/i);
  }
});

test("rate limits, timeouts and HTTP 5xx each get a distinct Chinese hint", () => {
  assert.equal(friendly("429"), "请求过于频繁，请稍后再试");
  assert.equal(friendly("Too Many Requests"), "请求过于频繁，请稍后再试");
  assert.equal(friendly({ name: "AbortError", message: "The operation was aborted" }), "请求超时，请稍后重试");
  assert.equal(friendly("signal timed out"), "请求超时，请稍后重试");
  assert.equal(friendly("HTTP 503"), "服务暂时不可用，请稍后重试");
  assert.equal(friendly("Bad Gateway"), "服务暂时不可用，请稍后重试");
});

test("unknown English errors fall back to Chinese; existing Chinese stays", () => {
  assert.equal(friendly("Unexpected token < in JSON"), "网络请求失败，请稍后重试");
  assert.equal(friendly("在线翻译限流，已保留原声"), "在线翻译限流，已保留原声");
  assert.equal(friendly(""), "网络请求失败，请稍后重试");
  assert.equal(friendly(null, "无法访问翻译服务"), "无法访问翻译服务");
});
