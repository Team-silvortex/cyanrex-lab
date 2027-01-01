import assert from "node:assert/strict";
import test from "node:test";
import { localLeseMessages } from "../src/i18n/locales/localLese.ts";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";

const categories = ["document", "table", "image", "audio", "video", "archive", "other"];
const keys = [
  "organize", "orderBy", "type", "name", "size", ...categories, "organizeHint", "localOnly",
  "preview", "before", "after", "originalPosition", "selected", "unchanged", "confirm", "undo",
  "confirmUndo", "organized", "restored", "retained", "next",
  "review", "reviewHandoff", "hideReview", "previousPage", "nextPage", "reviewHint", "partial", "query", "queryHint", "run", "none", "matches", "lines",
  "limited", "line", "marker", "unchecked", "literal", "locate", "back", "clear", "invalidQuery",
  "cancel", "stop", "stopped", "busy", "verifying", "unsupported", "failed", "stale", "report",
].sort();

test("local Lese actions and reports have standalone copy in every interface language", () => {
  assert.deepEqual(Object.keys(localLeseMessages).sort(), [...interfaceLocales].sort());
  for (const [locale, copy] of Object.entries(localLeseMessages)) {
    assert.deepEqual(Object.keys(copy).sort(), keys, locale);
    for (const [key, text] of Object.entries(copy)) {
      assert.ok(typeof text === "string" && text.trim(), locale + "." + key);
      const numbered = ["line", "lines", "matches"].includes(key);
      if (numbered) assert.ok(text.includes("{n}"), locale + "." + key);
      assert.doesNotMatch(numbered ? text.replace("{n}", "") : text, /[{}]/, locale + "." + key);
    }
    assert.match(copy.organize, /^Lese · .+/, locale);
    assert.match(copy.review, /^Lese · .+/, locale);
    assert.notEqual(copy.organize, copy.review, locale);
    assert.equal(new Set(categories.map(key => copy[key])).size, categories.length, locale);
    assert.notEqual(copy.confirm, copy.confirmUndo, locale);
    assert.notEqual(copy.retained, copy.failed, locale);
    assert.notEqual(copy.retained, copy.stopped, locale);
  }
});

test("review copy distinguishes the preview, matching line and single-line query limits", () => {
  for (const [locale, copy] of Object.entries(localLeseMessages)) {
    assert.deepEqual(copy.partial.match(/\d+ KiB/g), ["512 KiB"], locale);
    assert.deepEqual(copy.limited.match(/\d+/g), ["40"], locale);
    assert.deepEqual(copy.invalidQuery.match(/\d+/g), ["100"], locale);
    assert.notEqual(copy.matches, copy.lines, locale);
    assert.notEqual(copy.nextPage, copy.previousPage, locale);
    assert.notEqual(copy.review, copy.hideReview, locale);
  }
});

test("the local scope and case-sensitive search hints are translated explicitly", () => {
  const terms = {
    en: ["originals", "No model", "case-sensitive"],
    "zh-CN": ["原件", "不调用模型", "区分大小写"],
    "zh-Hant": ["原檔", "不會呼叫模型", "區分大小寫"],
    es: ["originales", "No se usa ningún modelo", "mayúsculas"],
    ko: ["원본", "모델을 사용하지", "대소문자"],
    ja: ["原本", "モデルは使わず", "大文字と小文字"],
  };
  for (const [locale, copy] of Object.entries(localLeseMessages)) {
    const [originals, noModel, caseSensitive] = terms[locale];
    assert.ok(copy.localOnly.includes(originals), locale + ".localOnly");
    assert.ok(copy.reviewHint.includes(noModel), locale + ".reviewHint");
    assert.ok(copy.queryHint.includes(caseSensitive), locale + ".queryHint");
  }
});

test("review hints distinguish whitespace from literal searches and describe the length budget", () => {
  const terms = {
    en: ["spaces", "emoji"], "zh-CN": ["空白", "表情"], "zh-Hant": ["空白", "表情"],
    es: ["espacios", "emoji"], ko: ["공백", "이모지"], ja: ["空白", "絵文字"],
  };
  for (const [locale, copy] of Object.entries(localLeseMessages)) {
    const [spaces, emoji] = terms[locale];
    assert.ok(copy.queryHint.includes(spaces), locale);
    assert.ok(copy.invalidQuery.includes(emoji), locale);
  }
});
