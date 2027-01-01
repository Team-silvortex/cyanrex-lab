import assert from "node:assert/strict";
import test from "node:test";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const [{ prepareAssembly, matchesAssembly, availableAssemblyName }, draft] = await withFeatureImports(() => Promise.all([
  import("../src/features/tasks/documentAssembly.ts"), import("../src/features/tasks/taskDraft.ts"),
]));
const { createTaskDraft, createTextPayloadItem, snapshotTaskDraft, MAX_TASK_PAYLOAD_ITEMS,
  MAX_TEXT_BYTES, MAX_TASK_DRAFT_BYTES } = draft;
const document = (id, filename, text = "") => ({ ...createTextPayloadItem(id), filename, text });
const collection = (...payload) => snapshotTaskDraft({ ...createTaskDraft(), title: "Reading group", payload });
const rejects = (run, message) => assert.throws(run, { name: "Error", message });

test("combine appends one independent document in the chosen order and keeps the original items by reference", () => {
  const before = collection(
    { ...document("first", "讲义.md", "\ufeff\ufeff  💡\r\n\t第二行\r末行\n"), language: "markdown", revision: Number.MAX_SAFE_INTEGER },
    document("skip", "笔记.txt", "Do not include"),
    document("last", "摘记.txt", "\ufeff$& <b>text</b>  "),
  );
  const { draft: after, item, sources } = prepareAssembly(before, ["last", "first"], "combine", "new", "合稿.TXT");
  assert.equal(after.title, before.title);
  assert.equal(before.payload.length, 3);
  assert.equal(after.payload.length, 4);
  before.payload.forEach((source, index) => assert.equal(after.payload[index], source));
  assert.equal(sources.length, 2);
  assert.equal(sources[0], before.payload[2]);
  assert.equal(sources[1], before.payload[0]);
  assert.equal(item, after.payload[3]);
  assert.deepEqual(item, document("new", "合稿.TXT", "1. 摘记.txt\n$& <b>text</b>  \n\n2. 讲义.md\n\ufeff  💡\r\n\t第二行\r末行\n"));
  assert.ok([after, after.payload, item, sources].every(Object.isFrozen));
  assert.deepEqual(draft.parseTaskDraft(Buffer.from(draft.serializeTaskDraft(after))), after);
});

test("both modes distinguish duplicate names using draft positions, even when only one namesake was selected", () => {
  const before = collection(document("a", "Notes.txt", "body A"), document("b", "Review.md"),
    document("c", "Notes.txt", "body C"), document("d", "NOTES.txt", "body D"));
  const prepare = (ids, mode) => prepareAssembly(before, ids, mode, "result", "Group.txt").item.text;
  assert.equal(prepare(["c", "b", "a"], "index"), "1. Notes.txt [#3]\n2. Review.md\n3. Notes.txt [#1]");
  assert.equal(prepare(["d"], "index"), "1. NOTES.txt [#4]");
  assert.equal(prepare(["c", "a"], "combine"), "1. Notes.txt [#3]\nbody C\n\n2. Notes.txt [#1]\nbody A");
  assert.equal(prepare(["b"], "combine"), "1. Review.md\n");
});

test("only a suggested name gets a suffix, and manual names are validated without rewriting", () => {
  const before = collection(document("a", "Group.txt"), document("b", "group-2.TXT"));
  const prepare = name => prepareAssembly(before, ["a"], "index", "result", name);
  assert.equal(availableAssemblyName(before, "Group.txt"), "Group-3.txt");
  assert.equal(availableAssemblyName(before, "New.TXT"), "New.TXT");
  assert.equal(prepare("Résumé 1.TxT").item.filename, "Résumé 1.TxT");
  rejects(() => prepare("GROUP.TXT"), "assembly.nameTaken");
  for (const name of ["", ".txt", "   .txt", " Foo.txt", "Foo.txt ", "a.md", "a.txt.md", "../a.txt", "a\\b.txt",
    "C:a.txt", "NUL.txt", "a\nb.txt", "a\u2028b.txt", "x\ud800.txt", "x".repeat(125) + ".txt"]) {
    rejects(() => prepare(name), "assembly.nameInvalid");
  }
});

test("empty, repeated, missing or malformed inputs cannot produce a partial result", () => {
  const before = collection(document("a", "Notes.txt"), document("b", "Break\u2029line.txt"));
  const prepare = (ids, mode = "combine", id = "new") => prepareAssembly(before, ids, mode, id, "Group.txt");
  rejects(() => prepare([]), "assembly.select");
  rejects(() => prepare(["a", "a"]), "assembly.select");
  rejects(() => prepare(["a", "gone"]), "taskDraft.stale");
  rejects(() => prepare(["a", "b"], "index"), "taskDraft.invalid");
  rejects(() => prepare(["a"], "other"), "taskDraft.invalid");
  rejects(() => prepare(["a"], "index", "a"), "taskDraft.invalid");
  rejects(() => prepare(["a"], "index", "bad id"), "taskDraft.invalid");
  for (const change of [{ revision: 0 }, { text: "\udc00" }, { kind: "other" }]) {
    const bad = { ...before, payload: [{ ...before.payload[0], ...change }] };
    rejects(() => prepareAssembly(bad, ["a"], "combine", "new", "Group.txt"), "taskDraft.invalid");
  }
  assert.equal(before.payload.length, 2);
});

test("UTF-8 byte limits include headings and separators, while a directory fits even with large bodies", () => {
  const space = MAX_TEXT_BYTES - Buffer.byteLength("1. 💡.txt\n\n\n2. B.txt\n");
  const body = "文".repeat(Math.floor(space / 3)) + "x".repeat(space % 3);
  const input = extra => collection(document("a", "💡.txt", body), document("b", "B.txt", extra));
  const prepare = (before, mode = "combine") => prepareAssembly(before, ["a", "b"], mode, "new", "Group.txt");
  assert.equal(Buffer.byteLength(prepare(input("")).item.text), MAX_TEXT_BYTES);
  rejects(() => prepare(input("x")), "taskDraft.tooLarge");
  const big = input("y".repeat(MAX_TEXT_BYTES));
  rejects(() => prepare(big), "taskDraft.tooLarge");
  assert.equal(prepare(big, "index").item.text, "1. 💡.txt\n2. B.txt");
});

test("the new entry must fit both the item count and the escaped portable JSON budget", () => {
  const prepare = before => prepareAssembly(before, ["0"], "index", "new", "Group.txt");
  const items = Array.from({ length: MAX_TASK_PAYLOAD_ITEMS }, (_, index) => document(String(index), index + ".txt"));
  rejects(() => prepare(collection(...items)), "taskDraft.tooMany");
  assert.equal(prepare(collection(...items.slice(0, -1))).draft.payload.length, MAX_TASK_PAYLOAD_ITEMS);
  const payload = items.slice(0, 16);
  const next = { ...createTaskDraft(), payload: [...payload, document("new", "Group.txt", "1. 0.txt")] };
  let remaining = MAX_TASK_DRAFT_BYTES - Buffer.byteLength(JSON.stringify(next));
  for (const source of payload) {
    const bytes = Math.min(2 * MAX_TEXT_BYTES, remaining);
    source.text = '"'.repeat(Math.floor(bytes / 2)) + "x".repeat(bytes % 2);
    remaining -= bytes;
  }
  const before = snapshotTaskDraft({ ...createTaskDraft(), payload });
  assert.equal(prepare(before).draft.payload.length, 17);
  rejects(() => prepare(draft.updateTaskTitle(before, "x")), "taskDraft.tooLarge");
});

test("verification accepts only the exact appended result with every existing item retained in place", () => {
  const before = collection(document("a", "A.txt", "a"), document("b", "B.txt", "b"));
  const { draft: after, item } = prepareAssembly(before, ["a"], "combine", "new", "Group.txt");
  assert.equal(matchesAssembly(before, after, item), true);
  assert.equal(matchesAssembly(before, draft.addPayloadItem(before, { ...item }), item), true);
  for (const changed of [before, draft.updateTaskTitle(after, "changed"),
    draft.addPayloadItem(after, createTextPayloadItem("fourth")),
    draft.updatePayloadItem(after, "b", 1, { text: "b" }),
    { ...after, payload: [before.payload[1], before.payload[0], item] },
    draft.parseTaskDraft(Buffer.from(draft.serializeTaskDraft(after))),
    ...[{ id: "other" }, { revision: 2 }, { filename: "other.txt" }, { language: "markdown" }, { text: "other" }]
      .map(change => draft.addPayloadItem(before, { ...item, ...change })),
  ]) assert.equal(matchesAssembly(before, changed, item), false);
});

test("verification rejects missing originals, invalid records and malformed output even if the fields appear to match", () => {
  const before = collection(document("a", "Notes.txt", "original"));
  const { draft: after, item } = prepareAssembly(before, ["a"], "index", "new", "Group.txt");
  assert.equal(matchesAssembly({ ...before, payload: Array(1) }, after, item), false);
  assert.equal(matchesAssembly(collection(), collection(item), item), false);
  assert.equal(matchesAssembly(before, { ...after, extra: true }, item), false);
  for (const change of [{ revision: 2 }, { filename: "NOTES.TXT" }, { language: "markdown" }]) {
    const changed = { ...item, ...change };
    assert.equal(matchesAssembly(before, draft.addPayloadItem(before, changed), changed), false);
  }
});
