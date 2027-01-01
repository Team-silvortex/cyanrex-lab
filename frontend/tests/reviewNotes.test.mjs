import assert from "node:assert/strict";
import test from "node:test";
import { MAX_REVIEW_QUERY, MAX_REVIEW_TEXT, reviewDocument } from "../src/features/personal/documentReview.ts";
import { reviewNoteMessages } from "../src/i18n/locales/reviewNotes.ts";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const { MAX_NOTE_PICKS, MAX_NOTE_TEXT, buildReviewNotes, sameExcerpt, validNoteExcerpt, validNoteText } =
  await withFeatureImports(() => import("../src/features/personal/reviewNotes.ts"));

const labels = reviewNoteMessages["zh-CN"];

function first(text, query, page) {
  return reviewDocument(text, query, page).findings[0];
}

test("notes quote only picked excerpts in selection order across queries, pages and mixed line endings", () => {
  const text = "📗 开会时间\r\nTODO 不摘录\n".concat("TODO 跳过\r".repeat(39), "- [ ] 预约场地\r\n会后讨论");
  const picks = Object.freeze([first(text, "", 1), first(text, "开会")]);
  const note = "  请核对\t场地\n📋 第二行  ";
  const result = buildReviewNotes(text, picks, note, true, labels);
  assert.equal(result, [
    labels.title, labels.scope, labels.partial, "", labels.comment, note, "",
    "第 42 行", "> - [ ] 预约场地", "", "第 1 行", "> 📗 开会时间", "",
  ].join("\n"));
  assert.equal(new TextDecoder().decode(new TextEncoder().encode(result)), result);
  assert.equal(buildReviewNotes(text, [picks[1]], " \t\n", false, labels), [
    labels.title, labels.scope, "", "第 1 行", "> 📗 开会时间", "",
  ].join("\n"));
});

test("all interface languages keep scope, optional boundaries and line numbers separate from user text", () => {
  const text = "开场\nTBD {n} $&";
  const pick = first(text);
  for (const m of Object.values(reviewNoteMessages)) {
    assert.match(m.line, /\{n\}/);
    const result = buildReviewNotes(text, [pick], "{n}", true, m);
    assert.deepEqual(result.split("\n"), [
      m.title, m.scope, m.partial, "", m.comment, "{n}", "", m.line.replace("{n}", "2"), "> TBD {n} $&", "",
    ]);
  }
});

test("identity uses visible content and line number, independent of the highlight and search mode", () => {
  const text = "TODO read chapter 2\nTODO read chapter 2";
  const [one, two] = reviewDocument(text).findings;
  const other = first(text, "read");
  assert.ok(sameExcerpt(one, other));
  assert.ok(!sameExcerpt(one, two));
  assert.throws(() => buildReviewNotes(text, [one, other], "", false, labels));
  assert.equal(buildReviewNotes(text, [two, one], "", false, labels).split("> ").length, 3);
});

test("two different windows on one long line remain clipped exactly as displayed", () => {
  const text = "开头" + "📝".repeat(50) + "a待定" + "📚".repeat(30) + "中间" + "b".repeat(80) + "会后" + "c".repeat(30) + "结尾";
  const left = first(text), right = first(text, "会后");
  assert.ok(!sameExcerpt(left, right));
  assert.equal(buildReviewNotes(text, [right, left], "", false, labels), [
    labels.title, labels.scope, "", "第 1 行", "> " + right.context, "", "第 1 行", "> " + left.context, "",
  ].join("\n"));
});

test("wholly invalid, empty, duplicate, sparse or oversized selections never export partial notes", () => {
  assert.equal(MAX_NOTE_PICKS, 12);
  const text = "TODO review\n".repeat(13);
  const { findings } = reviewDocument(text);
  const picks = findings.slice(0, 12);
  assert.equal(buildReviewNotes(text, picks, "", false, labels).match(/^> /gm).length, 12);
  for (const items of [null, {}, [], [null], Array(2), [picks[0], picks[0]], findings]) {
    assert.throws(() => buildReviewNotes(text, items, "", false, labels));
  }
});

test("every selected range, first hit, cue, line and exact excerpt must belong to the supplied text", () => {
  const text = "📚\r\nTODO private TODO\r会议";
  const item = first(text);
  const keep = first(text, "会议");
  const rejects = error => !error.message.includes("private") && !error.message.includes("comment");
  for (const change of [
    { line: 1 }, { line: "2" }, { line: 2.5 }, { start: -1 }, { start: item.start + 0.5 },
    { end: item.end + 1 }, { end: Infinity }, { end: item.start }, { kind: "unchecked" }, { kind: "invented" },
    { contextOffset: 1 }, { context: "TODO private" }, { context: item.context + "\n第 1 行" },
    { kind: "literal", start: item.start + 13, end: item.end + 13, contextOffset: 13 },
  ]) {
    assert.throws(() => buildReviewNotes(text, [keep, { ...item, ...change }], "comment", false, labels), rejects);
  }
  for (const other of [text.replace("private", "changed"), "x" + text, text + "\ud800", text + "a".repeat(MAX_REVIEW_TEXT)]) {
    assert.throws(() => buildReviewNotes(other, [item], "comment", false, labels), rejects);
  }
});

test("selection validation preserves the original document and literal search bounds", () => {
  const query = "📙".repeat(MAX_REVIEW_QUERY / 2);
  const text = "\n".repeat(MAX_REVIEW_TEXT - query.length - 1) + query + "!";
  const pick = first(text, query);
  assert.ok(buildReviewNotes(text, [pick], "", false, labels).endsWith("> " + query + "!\n"));
  assert.throws(() => buildReviewNotes(text, [{ ...pick, end: pick.end + 1 }], "", false, labels));
  const blank = { ...first("a b", "a"), start: 1, end: 2, contextOffset: 1 };
  assert.throws(() => buildReviewNotes("a b", [blank], "", false, labels));
});

test("comments count UTF-16 units and preserve ordinary multilingual text, joiners, tabs and LF", () => {
  assert.equal(MAX_NOTE_TEXT, 500);
  const text = "TODO\tالعَرَبِيَّة می‌روم 👩🏽‍🎓 e\u0301";
  const pick = first(text);
  const max = "💡".repeat(250);
  assert.ok(validNoteExcerpt(pick));
  for (const note of ["", text + "\n下一页", max]) {
    assert.ok(validNoteText(note));
    assert.ok(buildReviewNotes(text, [pick], note, false, labels).includes(note));
  }
  for (const note of [null, 1, max + "x", "\ud800", "\udc00", "\ufeff", "text\r\nnext"]) {
    assert.equal(validNoteText(note), false);
    assert.throws(() => buildReviewNotes(text, [pick], note, false, labels));
  }
});

test("line separators, controls and direction overrides are rejected only in content that would be included", () => {
  for (const ch of ["\0", "\u000b", "\r", "\u001b", "\u007f", "\u0085", "\u061c", "\u200b", "\u200f",
    "\u2028", "\u2029", "\u202e", "\u2066", "\u2069", "\ufeff"]) {
    const text = "TODO ok\nTODO " + ch + "private";
    const [ok, bad] = reviewDocument(text).findings;
    assert.equal(validNoteText(ch), false);
    assert.doesNotThrow(() => buildReviewNotes(text, [ok], "", false, labels));
    if (ch === "\r") continue; // An actual CR already ended the excerpt.
    assert.equal(validNoteExcerpt(bad), false);
    assert.throws(() => buildReviewNotes(text, [ok, bad], "", false, labels));
  }
  const text = "\ufeff- [ ] 阅读\n\ufeffTODO 阅读\n\ufeff\ufeffTODO";
  const [start, middle, doubled] = reviewDocument(text).findings;
  assert.ok(validNoteExcerpt(start));
  assert.ok(buildReviewNotes(text, [start], "", false, labels).endsWith("> " + start.context + "\n"));
  for (const item of [middle, doubled, first("\ufeff\ufeffTODO"), { ...start, context: "TODO\n> extra" }]) {
    assert.equal(validNoteExcerpt(item), false);
  }
});
