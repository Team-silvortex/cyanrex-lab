import assert from "node:assert/strict";
import test from "node:test";
import { localLeseMessages } from "../src/i18n/locales/localLese.ts";
import { reviewNoteMessages } from "../src/i18n/locales/reviewNotes.ts";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";

const keys = [
  "title", "scope", "partial", "comment", "line", "pick", "remove", "removeLabel", "count",
  "hint", "limit", "optional", "invalid", "blocked", "prepare", "preview", "download",
  "downloadHint", "downloadStarted", "downloadFailed", "empty", "picker", "done", "clear", "confirmClear",
].sort();

test("every review note label is a single line with only the expected placeholders", () => {
  assert.deepEqual(Object.keys(reviewNoteMessages).sort(), [...interfaceLocales].sort());
  for (const [locale, copy] of Object.entries(reviewNoteMessages)) {
    assert.deepEqual(Object.keys(copy).sort(), keys, locale);
    for (const [key, text] of Object.entries(copy)) {
      const name = locale + "." + key;
      assert.ok(typeof text === "string" && text.trim(), name);
      assert.doesNotMatch(text, /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u, name);
      const numbered = ["line", "pick", "remove", "count"].includes(key);
      assert.doesNotMatch(numbered ? text.replace("{n}", "") : text, /[{}]/, name);
      if (numbered) assert.ok(text.includes("{n}"), name);
    }
    assert.equal(copy.line, localLeseMessages[locale].line, locale);
    assert.equal(new Set([copy.pick, copy.remove, copy.line]).size, 3, locale);
    assert.notEqual(copy.picker, copy.done, locale);
    assert.notEqual(copy.clear, copy.confirmClear, locale);
  }
});

test("review notes distinguish selection, comment and partial review limits", () => {
  for (const [locale, copy] of Object.entries(reviewNoteMessages)) {
    assert.match(copy.count, /\{n\} \/ 12(?!\d)/, locale);
    assert.deepEqual(copy.limit.match(/\d+/g), ["12"], locale);
    assert.match(copy.invalid, /\b500(?!\d)/, locale);
    assert.notEqual(copy.invalid, copy.blocked, locale);
    assert.deepEqual(copy.partial.match(/\d+ KiB/g), ["512 KiB"], locale);
  }
});

test("the notes describe their scope and distinguish preparing text from requesting a download", () => {
  const terms = {
    en: ["not a formal decision", "unencrypted", "requested"],
    "zh-CN": ["不代表正式决定", "未加密", "已请求"],
    "zh-Hant": ["不代表正式決定", "未加密", "已要求"],
    es: ["no constituyen una decisión formal", "sin cifrar", "solicitado"],
    ja: ["正式な決定ではありません", "暗号化されていません", "リクエスト"],
    ko: ["공식 결정이 아닙니다", "암호화되지 않은", "요청"],
  };
  for (const [locale, copy] of Object.entries(reviewNoteMessages)) {
    const [scope, plaintext, requested] = terms[locale];
    assert.ok(copy.scope.includes(scope), locale + ".scope");
    assert.ok(copy.downloadHint.includes(plaintext), locale + ".downloadHint");
    assert.ok(copy.downloadStarted.includes(requested), locale + ".downloadStarted");
    assert.notEqual(copy.downloadStarted, copy.downloadFailed, locale);
    assert.match(copy.prepare, /Lese/, locale);
    assert.match(copy.download, /\.txt/, locale);
  }
});
