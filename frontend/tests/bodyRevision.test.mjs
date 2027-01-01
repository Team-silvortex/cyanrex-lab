import assert from "node:assert/strict";
import test from "node:test";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const [{ prepareBodyRevision, matchesBodyRevision }, draft] = await withFeatureImports(() => Promise.all([
  import("../src/features/tasks/bodyRevision.ts"), import("../src/features/tasks/taskDraft.ts"),
]));
const { MAX_TEXT_BYTES, createTextPayloadItem: blank, snapshotTaskDraft, updatePayloadItem } = draft;
function minutes(text, version = 1) {
  const original = snapshotTaskDraft({ ...draft.createTaskDraft(), title: "Reading group",
    payload: [blank("other"), { ...blank("minutes"), text, revision: version }] });
  const selected = original.payload[1];
  return { original, selected, prepare: proposal => prepareBodyRevision(original, selected, proposal) };
}

test("a literal change preserves every unrelated byte, including mixed line endings and replacement metacharacters", () => {
  const { prepare, original, selected } = minutes("\ufeff💡\r\nx.*x.*\r X.*\n", 2 ** 35);
  const preview = prepare({ mode: "replace", find: "x.*", value: "$&$1" });
  assert.equal(preview.count, 2);
  assert.equal(preview.item.text, "\ufeff💡\r\n$&$1$&$1\r X.*\n");
  assert.equal(preview.item.revision, 2 ** 35 + 1);
  assert.equal(selected.text, "\ufeff💡\r\nx.*x.*\r X.*\n");
  assert.ok(Object.isFrozen(preview.item));
  const applied = updatePayloadItem(original, selected.id, selected.revision, { text: preview.item.text });
  assert.equal(matchesBodyRevision(original, applied, preview.item), true);
  for (const other of [original, draft.updateTaskTitle(applied, "Title changed"),
    updatePayloadItem(applied, "other", 1, { text: "edit" }),
    updatePayloadItem(applied, selected.id, preview.item.revision, { text: preview.item.text }),
    draft.parseTaskDraft(Buffer.from(draft.serializeTaskDraft(applied)))]) {
    assert.equal(matchesBodyRevision(original, other, preview.item), false);
  }
});
test("append fills an empty item or starts a paragraph without rewriting previous line endings", () => {
  for (const [body, expected] of [["", "a\nb"], ["\ufeff", "\ufeffa\nb"], ["Day", "Day\n\na\nb"],
    ["Day\r\n", "Day\r\n\r\na\r\nb"], ["Day\r\n\r\n", "Day\r\n\r\na\r\nb"],
    ["Day\rnote\nrest", "Day\rnote\nrest\r\ra\rb"]]) {
    assert.equal(minutes(body).prepare({ mode: "append", value: "a\nb" }).item.text, expected);
  }
});
test("only an explicit restore can return to an originally empty body; imported text stays literal", () => {
  const { prepare } = minutes("draft");
  const raw = "<b>文</b>\r\n$&\napply_revision();";
  assert.equal(prepare({ mode: "model", value: raw }).item.text, raw);
  assert.equal(prepare({ mode: "restore", value: "" }).item.text, "");
  for (const proposal of [
    { mode: "append", value: " \t " }, { mode: "model", value: "\n" }, { mode: "model", value: "\udc00" },
    { mode: "replace", find: "draft", value: "" }, { mode: "replace", find: "", value: "x" },
    { mode: "replace", find: "a\nb", value: "x" }, { mode: "replace", find: "x", value: "x" },
    { mode: "bogus", value: "x" },
  ]) assert.throws(() => prepare(proposal));
  assert.throws(() => prepare({ mode: "model", value: "draft" }), /bodyRevision.unchanged/);
  assert.throws(() => prepare({ mode: "replace", find: "F", value: "f" }), /bodyRevision.noMatch/);
  assert.throws(() => prepare({ mode: "replace", find: "d", value: "d" }), /bodyRevision.unchanged/);
  assert.equal(prepare({ mode: "replace", find: "d", value: "" }).item.text, "raft");
});
test("preflight bounds match expansion, counts UTF-8, and checks escaped portable JSON before a write", () => {
  const many = minutes("m".repeat(MAX_TEXT_BYTES));
  assert.throws(() => many.prepare({ mode: "replace", find: "m", value: "z".repeat(MAX_TEXT_BYTES) }), /taskDraft.tooLarge/);
  assert.throws(() => many.prepare({ mode: "replace", find: "m", value: "字" }), /taskDraft.tooLarge/);
  assert.equal(many.prepare({ mode: "replace", find: "mm", value: "yy" }).count, MAX_TEXT_BYTES / 2);
  const originals = Array.from({ length: 15 }, (_, index) => ({ ...blank("n" + index), text: '"'.repeat(MAX_TEXT_BYTES) }));
  const before = snapshotTaskDraft({ ...draft.createTaskDraft(), payload: [blank("a"), ...originals] });
  assert.throws(() => prepareBodyRevision(before, before.payload[0], { mode: "append", value: '"'.repeat(MAX_TEXT_BYTES) }),
    /taskDraft.tooLarge/);
  const { original, selected } = minutes("First");
  assert.throws(() => prepareBodyRevision(original, { ...selected }, { mode: "append", value: "two" }), /stale/);
  assert.throws(() => minutes("First", Number.MAX_SAFE_INTEGER).prepare({ mode: "append", value: "two" }));
});

test("review points to the first differing grapheme or an insertion point, counting CRLF once", () => {
  for (const [source, value, line, from, to] of [
    ["\ufeffa\r\nb\rc\n💡x", "\ufeffa\r\nb\rc\n💼x", 4, "💡", "💼"],
    ["e\u0301crire", "e\u0300crire", 1, "e\u0301", "e\u0300"],
    ["Team 👩‍💻", "Team 👩‍🎨", 1, "👩‍💻", "👩‍🎨"],
    ["A\r\nB", "A\nB", 1, "\r\n", "\n"],
    ["a\nb", "a\n+b", 2, "", "+"],
    ["a\nb", "a\n", 2, "b", ""],
    ["", "First", 1, "", "F"],
    ["A", "", 1, "A", ""],
  ]) {
    const { focus } = minutes(source).prepare({ mode: "restore", value });
    assert.equal(focus.line, line);
    assert.equal(source.slice(focus.before.from, focus.before.to), from);
    assert.equal(value.slice(focus.after.from, focus.after.to), to);
  }
});
