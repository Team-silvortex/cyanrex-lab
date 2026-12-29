import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as views from "../../engine/src/platform_http/review/ui/receipt-views.js";

const plan = (...texts) => views.compareDates(...texts);
const draft = (items, choices = []) => views.dateDraft(items, new Map(choices), "待定");

test("two days for distinct activities need no intervention, including short meeting notes", () => {
  const items = plan("周四交稿", "周五进场");
  assert.deepEqual(draft(items), { lines: ["周四交稿", "周五进场"], remaining: 0 });
  assert.deepEqual(items.map(x => x.options.map(o => o.source)), [[0], [1]]);
  assert.deepEqual(draft(plan("进场：周四", "交稿：周五")).lines, ["进场：周四", "交稿：周五"]);
});

test("only the disputed item pauses, then changing the choice keeps the rest in source order", () => {
  const items = plan("初稿：周一\n周四交稿\n预算：9,500 元\n开会：周六", "交稿：周五\n进场：周六\n开会：星期六");
  const original = structuredClone(items);
  assert.deepEqual(draft(items), { lines: ["初稿：周一", "开会：周六", "进场：周六"], remaining: 1 });
  assert.deepEqual(items.filter(item => item.disputed).map(item => item.subject), ["交稿"]);
  assert.deepEqual(items[1].options.map(o => [o.value, o.source]), [["周四", 0], ["周五", 1]]);
  assert.deepEqual(items[2].options.map(o => o.source), [0, 1]);
  for (const [choice, lines] of [
    [0, ["周四交稿"]], [1, ["交稿：周五"]], ["pending", ["交稿 · 待定"]], ["both", ["周四交稿", "交稿：周五"]],
  ]) {
    assert.deepEqual(draft(items, [["交稿", choice]]),
      { lines: ["初稿：周一", ...lines, "开会：周六", "进场：周六"], remaining: 0 });
  }
  assert.deepEqual(items, original);
  assert.doesNotMatch(JSON.stringify(items), /预算|9,500/);
});

test("separate disputes never borrow a decision or accept a misspelled value", () => {
  const items = plan("Review: Monday\nPublish: Tuesday", "Publish: Thursday\nReview: Wednesday");
  assert.deepEqual(draft(items, [["Review", 1], ["Publish", "1"]]), { lines: ["Review: Wednesday"], remaining: 1 });
  assert.deepEqual(draft(items, [["Publish", 0], ["Review", 1]]),
    { lines: ["Review: Wednesday", "Publish: Tuesday"], remaining: 0 });
  assert.deepEqual(draft(items, [["Else", 0]]), { lines: [], remaining: 2 });
});

test("same named weekdays retain the first source spelling in all four languages", () => {
  for (const [first, second] of [
    ["交稿：週四", "交稿：星期四"], ["排版：周天", "排版：星期日"],
    ["최종 원고: 목요일", "최종 원고: Thursday"], ["Due day: Friday", "Due day: friday"],
  ]) {
    assert.deepEqual(draft(plan(first, second)), { lines: [first], remaining: 0 });
  }
  assert.deepEqual(draft(plan("Report: Monday", "report: Wednesday")),
    { lines: ["Report: Monday", "report: Wednesday"], remaining: 0 });
});

test("literal calendar days use real Gregorian dates with no time zone or week inference", () => {
  assert.deepEqual(draft(plan("Copy: 2028-02-29", "Copy: 2028-03-01")), { lines: [], remaining: 1 });
  assert.deepEqual(draft(plan("印刷：2000-02-29", "印刷：2000-02-29")), { lines: ["印刷：2000-02-29"], remaining: 0 });
  for (const token of ["2026-02-29", "1900-02-29", "0000-01-01", "2025-04-31", "2026-13-01", "2026-01-00",
    "2026-1-2", "2026-01-02T01:00Z", "2026-11-28?", "Thursday", "tomorrow", "1/2"]) {
    assert.deepEqual(plan("Due: 2026-12-30", "Due: " + token), [], token);
  }
});

test("questions, alternatives, instructions and ambiguous rows stay in the originals", () => {
  for (const text of ["周四？", "交稿：周四？", "周四不交稿", "交稿：周四或周五", "交稿：下周四",
    "交稿：周四下午", "交稿：周五\n交稿：周六", "交稿：周五？\n进场：周五", "先别改，周四交稿",
    "周五交稿？\n进场：周六", "星期四交稿?\n进场：周六", "周五交稿 ？\n周五进场",
    "<img src=x>：周四", "交\u202e稿：周四", "\u200b交稿：周四", "交稿：周五\n交稿：周五"]) {
    assert.deepEqual(plan("周四交稿", text), [], text);
  }
  assert.deepEqual(plan("Budget: 30", "Approved"), []);
  assert.deepEqual(draft(plan("Review: Friday\n<redacted>", "Publish: Sunday\nChange the budget")),
    { lines: ["Review: Friday", "Publish: Sunday"], remaining: 0 });
});

test("item names are literal data, never dictionary properties, markup or replacement patterns", () => {
  const items = plan("constructor: Monday\ntoString: Tuesday", "constructor: Thursday\ntoString: Tuesday");
  assert.deepEqual(draft(items, [["constructor", 1]]), { lines: ["constructor: Thursday", "toString: Tuesday"], remaining: 0 });
  assert.deepEqual(plan("A".repeat(300) + ": Tuesday", "B: Thursday"), []);
});

test("the comparison helper has no transport, persistence, markup or automated submission", async () => {
  const source = await readFile(new URL("../../engine/src/platform_http/review/ui/receipt-dates.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|innerHTML|sendMessage|requestSubmit)\b/);
});

const pairs = (...texts) => views.datePairs(texts.map((text, i) => ({ sequence: i + 22, text })));

test("offer direct comparisons only for exactly two differing mentions of the very same subject", () => {
  const one = "周四交稿\n交接：周日\n秘密备注", two = "Copy: Friday", three = "交稿：周五\n交接：星期天";
  assert.deepEqual(pairs(one, two, three), [{ subject: "交稿", sequences: [22, 24], values: ["周四", "周五"] }]);
  for (const extra of ["周六交稿", "周四交稿", "交稿：周日？", "交稿：待定", "周六交稿？"]) {
    assert.deepEqual(pairs(one, two, three, extra), [], extra);
  }
  assert.deepEqual(pairs("周四交稿", "周五进场"), []);
  assert.deepEqual(pairs("交稿：周四", "交稿：2026-12-31"), []);
  assert.deepEqual(pairs("交稿：周四\n交稿：周日", "交稿：周五"), []);
  assert.deepEqual(pairs("交稿：周四\n进场：周日", "交稿：周五\n进场：2026-12-29"), []);
  assert.deepEqual(pairs("교정: 월요일", "교정: 화요일", "교정: 수요일"), []);
});

test("show each matching pair once and never offer a pair whose full preview would be partial", () => {
  const left = "Copy: Tuesday\nReview: Monday", right = "Copy: Thursday\nReview: Tuesday";
  assert.deepEqual(pairs(left, right), [{ subject: "Copy", sequences: [22, 23], values: ["Tuesday", "Thursday"] }]);
  const others = Array.from({ length: 7 }, (_, i) => "Other " + i + ": Monday");
  assert.deepEqual(plan(left, [right, ...others].join("\n")), []);
  assert.deepEqual(pairs(left, [right, ...others].join("\n")), []);
  assert.deepEqual(pairs(...Array(100).fill(left)), []);
});
