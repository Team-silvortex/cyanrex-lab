import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_REVIEW_FINDINGS, MAX_REVIEW_QUERY, MAX_REVIEW_TEXT, reviewDocument,
} from "../src/features/personal/documentReview.ts";

function matches(text, query) {
  return reviewDocument(text, query).findings.map(({ line, kind, start, end }) =>
    [line, kind, text.slice(start, end)]);
}

test("one-based lines and half-open UTF-16 ranges address the exact mixed-ending source", () => {
  const text = "\ufeff💡\r\n\r讨论：待确认\n- [ ] TODO: invite\rTBD / FIXME\r\n";
  const report = reviewDocument(text);
  assert.deepEqual(report, {
    lines: 6, total: 3,
    findings: [
      { line: 3, start: 9, end: 12, kind: "marker", context: "讨论：待确认", contextOffset: 3 },
      { line: 4, start: 15, end: 18, kind: "unchecked", context: "- [ ] TODO: invite", contextOffset: 2 },
      { line: 5, start: 32, end: 35, kind: "marker", context: "TBD / FIXME", contextOffset: 0 },
    ],
  });
  assert.deepEqual(reviewDocument(text), report);
  assert.ok([report, report.findings, ...report.findings].every(Object.isFrozen));
  assert.deepEqual(reviewDocument(""), { lines: 1, total: 0, findings: [] });
  assert.deepEqual(reviewDocument("New\r\n\n\rweek"), { lines: 4, total: 0, findings: [] });
});

test("default cues use explicit markers in all six UI languages and keep the first cue on each line", () => {
  const cues = [
    "TODO", "FIXME", "TBD", "TBC", "Pending confirmation", "to be confirmed", "to be determined",
    "待确认", "待办", "待定", "待確認", "待辦", "待補充", "待补充", "待填写", "待填寫",
    "Por confirmar", "pendiente de confirmación", "pendiente de confirmar", "por definir",
    "要確認", "未定", "要対応", "확인 필요", "미정", "확인 대기",
  ];
  const text = cues.map(cue => "📄 (" + cue + ") / TODO").join("\n");
  assert.deepEqual(matches(text), cues.map((cue, index) => [index + 1, "marker", cue]));
  for (const query of ["", "   ", "\t　"]) assert.deepEqual(reviewDocument(text, query), reviewDocument(text));
});

test("ordinary words, parts of identifiers and accidental prefixes are not default markers", () => {
  const text = [
    "Todo está listo para todo el grupo.", "TODOS", "abcTODO", "FIXME2", "_TBD", "TBC_note",
    "éTODO", "TBDñ", "TBD\u0301", "por confirmarlo", "NOTto be confirmed", "已确认", "確認済み", "참석: 김미정",
  ].join("\n");
  assert.equal(reviewDocument(text).total, 0);
});

test("Markdown finds the unmarked checkbox itself on bullet or numbered task lines", () => {
  const text = [
    "\ufeff- [ ] agenda", "  * [ ]  notes", "\t+\t[ ]\tread", "1. [ ]", "12) [ ] TODO",
    "- [x] sent", "1. [X] read", "in the text - [ ]", "- [ ](link)", "-[ ] heading", "1.[ ] item",
  ].join("\r\n");
  assert.deepEqual(matches(text), [1, 2, 3, 4, 5].map(line => [line, "unchecked", "[ ]"]));
});

test("a literal query replaces marker detection and preserves case, spaces and punctuation", () => {
  const query = " A.*[$&](? 💡 ";
  const text = "TODO\r" + query.toLowerCase() + "\n" + query.trim() + "\r\n- [ ]" + query + query;
  assert.deepEqual(matches(text, query), [[4, "literal", query]]);
  assert.equal(reviewDocument(text, query).findings[0].start, text.indexOf(query));
  assert.deepEqual(matches("résumé\nre\u0301sume\u0301", "résumé"), [[1, "literal", "résumé"]]);
  assert.deepEqual(matches("TODO\n- [ ] read", "absent"), []);
});

test("short excerpts keep distant hits, adjacent Unicode and ellipses only on clipped sides", () => {
  const query = "📝".repeat(50);
  const left = "💡".repeat(9000) + "a", right = "b" + "📖".repeat(9000);
  const text = [left + query + right, query + right, left + query, query].join("\r");
  const { findings } = reviewDocument(text, query);
  assert.equal(findings.length, 4);
  for (const { line, context, start, end } of findings) {
    assert.equal(text.slice(start, end), query);
    assert.ok(context.includes(query));
    assert.ok(context.length <= 160);
    assert.ok(context.isWellFormed());
    assert.equal(context.startsWith("…"), line === 1 || line === 3);
    assert.equal(context.endsWith("…"), line === 1 || line === 2);
  }
  assert.equal(findings[3].context, query);
  const [cue] = reviewDocument(left + " TODO " + right).findings;
  assert.ok(cue.context.includes(" TODO ") && cue.context.length <= 160);
});

test("display limits never shorten the full count or change the first matching lines", () => {
  assert.equal(MAX_REVIEW_FINDINGS, 40);
  const text = "none\nTODO TODO\r\n".repeat(1000);
  const { lines, total, findings } = reviewDocument(text);
  assert.equal(lines, 2001);
  assert.equal(total, 1000);
  assert.deepEqual(findings.map(item => item.line), Array.from({ length: 40 }, (_, i) => 2 * i + 2));
  assert.equal(reviewDocument(text, "TODO").total, 1000);
});

test("only bounded text and single-line queries enter the review", () => {
  assert.equal(MAX_REVIEW_TEXT, 524288);
  assert.equal(MAX_REVIEW_QUERY, 100);
  const text = "\n".repeat(MAX_REVIEW_TEXT - 3) + "TBD";
  assert.deepEqual(matches(text), [[MAX_REVIEW_TEXT - 2, "marker", "TBD"]]);
  assert.throws(() => reviewDocument(text + "x"), RangeError);
  assert.throws(() => reviewDocument("a\ud800"), RangeError);
  for (const value of [null, 1, [], {}, false]) {
    assert.throws(() => reviewDocument(value), TypeError);
    assert.throws(() => reviewDocument("notes", value), TypeError);
  }
  for (const query of [
    "💡".repeat(50) + "x", " ".repeat(101), "\r", "a\nb", "\r\n", "x\u2028y", "x\u2029y", "\0", "\udc00",
  ]) assert.throws(() => reviewDocument("notes", query), RangeError);
});

test("paging preserves full counts, source offsets and the hard display bound", () => {
  const source = "begin\r\n" + "未定 📝\r\ndone\r".repeat(84);
  for (const [page, first, n] of [[0, 2, 40], [1, 82, 40], [2, 162, 4]]) {
    const { lines, total, findings } = reviewDocument(source, "", page);
    assert.equal(lines, 170);
    assert.equal(total, 84);
    assert.equal(findings.length, n);
    assert.deepEqual(findings.map(i => i.line), Array.from({ length: n }, (_, i) => first + i * 2));
    for (const item of findings) assert.equal(source.slice(item.start, item.end), "未定");
  }
  for (const page of [3, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER, "1"]) {
    assert.throws(() => reviewDocument(source, "", page), /documentReview.page/);
  }
});

test("excerpt highlight is the selected occurrence, even with an earlier prefix or clipped emoji", () => {
  for (const [line, query, token] of [
    ["TODOS, then TODO", "", "TODO"],
    ["📖".repeat(60) + "a".repeat(27) + "待確認", "", "待確認"],
    ["本月 " + "📝".repeat(50), "📝".repeat(50), "📝".repeat(50)],
    ["- [ ] Read chapter 4", "", "[ ]"],
    ["a".repeat(40) + " 金曜日 ", " 金曜日 ", " 金曜日 "],
  ]) {
    const [hit] = reviewDocument(line, query).findings;
    assert.ok(Number.isInteger(hit.contextOffset));
    assert.equal(hit.context.slice(hit.contextOffset, hit.contextOffset + hit.end - hit.start), token);
    if (line.startsWith("TODOS")) assert.equal(hit.contextOffset, line.lastIndexOf("TODO"));
  }
});
