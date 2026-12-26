import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import { BUILTIN_LANGUAGES } from "../src/features/editor/languages.ts";

// Match the bundler's one extensionless TypeScript dependency without rewriting production code.
const draftUrl = new URL("../src/features/tasks/taskDraft.ts", import.meta.url).href;
const resolver = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === draftUrl && specifier === "./taskPayloadLanguage") {
    return nextResolve(new URL("../src/features/tasks/taskPayloadLanguage.ts", import.meta.url).href, context);
  }
  return nextResolve(specifier, context);
} });
let api;
try { api = await import(draftUrl); } finally { resolver.deregister(); }
const { createTaskDraft, createTextPayloadItem, updateTaskTitle, addPayloadItem, updatePayloadItem,
  removePayloadItem, snapshotTaskDraft, serializeTaskDraft, parseTaskDraft, MAX_TASK_PAYLOAD_ITEMS, MAX_TASK_DRAFT_BYTES } = api;
const encoder = new TextEncoder();
const item = (patch = {}) => ({ id: "local_1", revision: 1, kind: "text", filename: "untitled.txt",
  language: "plaintext", text: "", ...patch });
const draft = (payload = [item()], patch = {}) => ({ format: "cyanrex.task-draft", version: 1, title: "", payload, ...patch });
const bytes = value => encoder.encode(JSON.stringify(value));
const parse = value => parseTaskDraft(bytes(value));
const fails = (fn, key = "invalid") => assert.throws(fn, { name: "Error", message: `taskDraft.${key}` });
const frozen = value => {
  assert.ok(Object.isFrozen(value)); assert.ok(Object.isFrozen(value.payload));
  for (const entry of value.payload) assert.ok(Object.isFrozen(entry));
};

test("empty factories are explicit local drafts, with no server identity or implicit content", () => {
  assert.deepEqual(createTaskDraft(), draft([]));
  assert.deepEqual(createTextPayloadItem("local_1"), item());
  frozen(createTaskDraft()); assert.ok(Object.isFrozen(createTextPayloadItem("local_1")));
  assert.equal(MAX_TASK_PAYLOAD_ITEMS, 32); assert.equal(MAX_TASK_DRAFT_BYTES, 8 * 1024 * 1024);
});

test("title updates preserve content, enforce UTF-8 bytes and never mutate the source", () => {
  const source = draft(); const next = updateTaskTitle(source, "中文 task");
  assert.equal(next.title, "中文 task"); assert.equal(source.title, "");
  assert.deepEqual(next.payload, source.payload); assert.notEqual(next.payload, source.payload); frozen(next);
  assert.equal(updateTaskTitle(next, "").title, "");
  assert.equal(updateTaskTitle(next, "é".repeat(128)).title.length, 128);
  fails(() => updateTaskTitle(next, "é".repeat(129)), "tooLarge");
  for (const title of [null, 4, "bad\nname", "bad\tname", "\0", "\ud800"]) fails(() => updateTaskTitle(next, title));
});

test("adding content preserves order and owns an immutable copy of caller data", () => {
  const source = draft(); const added = item({ id: "second", text: "fn main() {}", language: "rust", filename: "main.rs" });
  const next = addPayloadItem(source, added);
  assert.deepEqual(next.payload.map(value => value.id), ["local_1", "second"]); assert.equal(source.payload.length, 1);
  added.text = "changed outside"; source.payload[0].text = "also changed";
  assert.equal(next.payload[1].text, "fn main() {}"); assert.equal(next.payload[0].text, ""); frozen(next);
  assert.throws(() => { next.payload[0].text = "not allowed"; }, TypeError);
});

test("snapshots isolate mutable callers and share only validated immutable items", () => {
  const source = draft([item({ text: "original 😀" })], { title: "initial" });
  const first = snapshotTaskDraft(source);
  source.title = "changed"; source.payload[0].text = "different"; source.payload.length = 0;
  assert.equal(first.title, "initial"); assert.equal(first.payload[0].text, "original 😀");
  frozen(first);
  const next = snapshotTaskDraft(first);
  assert.equal(next.payload[0], first.payload[0]); frozen(next);
  const copy = Object.freeze({ ...first.payload[0], text: "other" });
  const external = snapshotTaskDraft(draft([copy]));
  assert.notEqual(external.payload[0], copy); assert.equal(external.payload[0].text, "other");
  fails(() => snapshotTaskDraft(draft([first.payload[0], copy])));
  const getter = Object.defineProperty({ ...copy }, "text", { get() { throw Error("unexpected getter"); } });
  fails(() => snapshotTaskDraft(draft([Object.freeze(getter)])));
  fails(() => snapshotTaskDraft(draft([Object.freeze({ ...copy, text: "\0" })])));
});

test("snapshot and portable JSON limits agree at the last byte including escaping and UTF-8", () => {
  const source = draft(Array.from({ length: 32 }, (_, i) => item({
    id: "part_" + i, filename: '章"😀.txt', revision: 9,
    text: i < 31 ? "x".repeat(256 * 1024) : '😀"\\\t\r\n中文',
  })), { title: '💡"\\' });
  const padding = MAX_TASK_DRAFT_BYTES - bytes(source).length;
  assert.ok(padding > 0 && padding < 256 * 1024);
  source.payload[31].text += "y".repeat(padding);
  const exact = snapshotTaskDraft(source);
  assert.equal(bytes(exact).length, MAX_TASK_DRAFT_BYTES);
  assert.equal(serializeTaskDraft(exact), JSON.stringify(source));
  const shorter = updateTaskTitle(exact, exact.title.slice(0, -1));
  assert.equal(bytes(snapshotTaskDraft(shorter)).length, MAX_TASK_DRAFT_BYTES - 2);
  for (const over of [
    updateTaskTitle(exact, exact.title + "x"),
    updatePayloadItem(exact, "part_0", 9, { text: exact.payload[0].text }),
    draft([...exact.payload.slice(0, 31), Object.freeze({ ...exact.payload[31], text: exact.payload[31].text + "\t" })],
      { title: exact.title }),
  ]) {
    fails(() => snapshotTaskDraft(over), "tooLarge");
    fails(() => serializeTaskDraft(over), "tooLarge");
  }
});

test("repeated snapshots never stringify the entire draft or remeasure unchanged text", t => {
  const original = parse(draft([item({ text: "first body" }), item({ id: "other", text: "second body" })]));
  const stringify = JSON.stringify;
  const measured = [];
  const observed = t.mock.method(JSON, "stringify", (value, ...args) => {
    if (value?.payload?.length) measured.push("whole draft");
    if (value?.kind === "text") measured.push(value.text);
    return stringify(value, ...args);
  });
  try {
    const first = snapshotTaskDraft(original);
    snapshotTaskDraft(updateTaskTitle(first, "new title"));
    snapshotTaskDraft(updatePayloadItem(first, "other", 1, { text: "new body" }));
  } finally { observed.mock.restore(); }
  assert.deepEqual(measured, ["first body", "second body", "new body"]);
});

test("editing reuses unchanged validated items and replaces only the selected revision", () => {
  const original = parse(draft([item(), item({ id: "notes", text: "筆記 😀" })]));
  const renamed = updateTaskTitle(original, "Title");
  assert.equal(renamed.payload[0], original.payload[0]);
  assert.equal(renamed.payload[1], original.payload[1]);
  const edited = updatePayloadItem(renamed, "local_1", 1, { text: "Typing" });
  assert.equal(edited.payload[1], original.payload[1]);
  assert.notEqual(edited.payload[0], original.payload[0]);
  assert.deepEqual(edited.payload[0], item({ revision: 2, text: "Typing" }));
  assert.equal(original.payload[0].text, "");
  fails(() => updatePayloadItem(edited, "local_1", 1, { text: "stale" }), "stale");
  fails(() => addPayloadItem(edited, original.payload[0]));
  assert.deepEqual(parseTaskDraft(encoder.encode(serializeTaskDraft(edited))), edited);
  frozen(edited);
});

test("frozen caller copies receive full validation even when IDs and revisions match owned items", () => {
  const owned = createTextPayloadItem("local_1");
  const copy = Object.freeze({ ...owned });
  const accepted = updateTaskTitle(draft([copy]), "Title");
  assert.notEqual(accepted.payload[0], copy);
  const bad = Object.freeze({ ...owned, text: "\0" });
  const getter = Object.freeze(Object.defineProperty({ ...owned }, "text", {
    get() { throw new Error("must not execute getter"); },
  }));
  for (const external of [bad, getter]) {
    fails(() => updateTaskTitle(draft([external]), "Title"));
    fails(() => updatePayloadItem(draft([external]), "local_1", 1, { text: "replacement" }));
    fails(() => serializeTaskDraft(draft([external])));
  }
});

test("bounded local IDs and duplicate detection never treat IDs as server references", () => {
  for (const id of ["a", "_-A09", "x".repeat(80), "__proto__", "constructor"]) {
    assert.equal(createTextPayloadItem(id).id, id);
  }
  for (const id of ["", "x".repeat(81), "has space", "../x", "a/b", "a\\b", "中", null, 42]) fails(() => createTextPayloadItem(id));
  fails(() => addPayloadItem(draft(), item()));
  fails(() => parse(draft([item(), item()])));
  fails(() => serializeTaskDraft(draft([item(), item()])));
});

test("item changes are revision-checked immutable updates of only filename, language and text", () => {
  const source = draft([item(), item({ id: "other" })]);
  const next = updatePayloadItem(source, "local_1", 1, { filename: "hello.py", language: "python", text: "print('你好')\n" });
  assert.deepEqual(next.payload[0], item({ revision: 2, filename: "hello.py", language: "python", text: "print('你好')\n" }));
  assert.deepEqual(source.payload[0], item()); assert.deepEqual(next.payload[1], item({ id: "other" })); frozen(next);
  assert.equal(updatePayloadItem(next, "local_1", 2, {}).payload[0].revision, 3);
  fails(() => updatePayloadItem(next, "local_1", 1, { text: "old response" }), "stale");
  fails(() => updatePayloadItem(next, "absent", 1, { text: "x" }));
  for (const patch of [null, [], { id: "other" }, { revision: 1 }, { kind: "artifact" }, { text: undefined }, { future: true }]) {
    fails(() => updatePayloadItem(next, "local_1", 2, patch));
  }
});

test("removing content requires the current revision and does not mutate survivors", () => {
  const source = draft([item(), item({ id: "other", revision: 3 })]);
  fails(() => removePayloadItem(source, "other", 1), "stale");
  fails(() => removePayloadItem(source, "absent", 1));
  const next = removePayloadItem(source, "other", 3);
  assert.deepEqual(next.payload, [item()]); assert.equal(source.payload.length, 2); frozen(next);
  assert.deepEqual(removePayloadItem(next, "local_1", 1).payload, []);
});

test("revisions must be positive JSON-safe integers and cannot overflow on mutation", () => {
  for (const revision of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, "1", null]) {
    fails(() => addPayloadItem(createTaskDraft(), item({ revision })));
    fails(() => updatePayloadItem(draft(), "local_1", revision, { text: "x" }));
    fails(() => removePayloadItem(draft(), "local_1", revision));
  }
  const max = draft([item({ revision: Number.MAX_SAFE_INTEGER })]);
  assert.equal(parse(max).payload[0].revision, Number.MAX_SAFE_INTEGER);
  fails(() => updatePayloadItem(max, "local_1", Number.MAX_SAFE_INTEGER, { text: "x" }));
  assert.deepEqual(removePayloadItem(max, "local_1", Number.MAX_SAFE_INTEGER).payload, []);
});

test("language hints preserve valid unknown metadata without requiring an editor profile", () => {
  for (const { id } of BUILTIN_LANGUAGES) assert.equal(parse(draft([item({ language: id })])).payload[0].language, id);
  for (const language of ["a", "future-lang+v2", "tsx", "js", "constructor", "x_0+.-", "a".repeat(64)]) {
    const value = draft([item({ language, filename: "unchanged.data" })]);
    assert.deepEqual(parse(value), value);
    assert.deepEqual(parseTaskDraft(encoder.encode(serializeTaskDraft(value))), value);
    const edited = updatePayloadItem(value, "local_1", 1, { text: "Only the body changes." });
    assert.equal(edited.payload[0].language, language);
    assert.equal(edited.payload[0].filename, "unchanged.data");
    assert.equal(edited.payload[0].revision, 2);
  }
});

test("language hint syntax is bounded and full-string rather than normalized or guessed", () => {
  for (const language of ["", "Python", "__proto__", "0js", "-rust", "a".repeat(65), "rust ", " rust",
    "rust\n", "rust\r", "rust\r\n", "rust\t", "rust\0", "rust\u0085", "rust\u2028", "rust\u2029",
    "ru/st", "ru\\st", "ru st", "中文", "\ud800", null, 1]) {
    fails(() => parse(draft([item({ language })])));
    fails(() => updatePayloadItem(draft(), "local_1", 1, { language }));
    fails(() => serializeTaskDraft(draft([item({ language })])));
  }
});

test("filenames are bounded display basenames, never paths or control sequences", () => {
  for (const filename of ["README", "中文.md", ".env", "a".repeat(128)]) {
    assert.equal(parse(draft([item({ filename })])).payload[0].filename, filename);
  }
  for (const filename of ["", ".", "..", "a".repeat(129), "/tmp/x", "a/b", "C:\\x", "a\nb", "a\tb", "a\0b", "a\x7fb", "\udfff", null]) {
    fails(() => parse(draft([item({ filename })])));
  }
});

test("text round trips byte-for-byte, including Unicode, indentation and literal HTML", () => {
  const source = draft([item({ text: "\t<script>not executed()</script>\r\n中文 👩‍💻 é \" \\\n", filename: "readme.md", language: "markdown" })], { title: "Draft 🌟" });
  const serialized = serializeTaskDraft(source);
  assert.equal(typeof serialized, "string"); assert.deepEqual(parseTaskDraft(encoder.encode(serialized)), source);
  frozen(parseTaskDraft(encoder.encode(serialized)));
});

test("binary controls and invalid Unicode cannot enter through JSON escapes or mutation", () => {
  for (const text of ["\0", "\x01", "\x08", "\x0b", "\x0c", "\x1b", "\x1f", "\x7f", "\x85", "\ud800", "\udfff"]) {
    fails(() => parse(draft([item({ text })])));
    fails(() => updatePayloadItem(draft(), "local_1", 1, { text }));
  }
  assert.equal(parse(draft([item({ text: "\t\n\r😀" })])).payload[0].text, "\t\n\r😀");
});

test("per-item text limit counts UTF-8 bytes rather than characters", () => {
  const limit = 256 * 1024;
  for (const text of ["x".repeat(limit), "😀".repeat(limit / 4)]) {
    assert.equal(parse(draft([item({ text })])).payload[0].text, text);
  }
  for (const text of ["x".repeat(limit + 1), "😀".repeat(limit / 4) + "x"]) {
    fails(() => parse(draft([item({ text })])), "tooLarge");
    fails(() => serializeTaskDraft(draft([item({ text })])), "tooLarge");
  }
});

test("small middle and trailing edits encode bounded spans of an owned document", () => {
  const half = "中abc".repeat(20000);
  let current = parse(draft([item({ text: half + half })]));
  const original = TextEncoder.prototype.encode;
  const counts = [];
  try {
    let units = 0;
    TextEncoder.prototype.encode = function (value) {
      units += value.length;
      return original.call(this, value);
    };
    for (const text of [half + "😀" + half, half + "😀" + half + "!", half + "😀" + half, half + half]) {
      units = 0;
      current = updatePayloadItem(current, "local_1", current.payload[0].revision, { text });
      counts.push(units);
    }
  } finally { TextEncoder.prototype.encode = original; }
  for (const units of counts) assert.ok(units < 16384, "small edit re-encoded " + units + " UTF-16 units");
  assert.deepEqual(current.payload[0], item({ revision: 5, text: half + half }));
  frozen(current);
});

test("both boundaries can split surrogate pairs but an edit cannot leave an orphan half", () => {
  const left = "a".repeat(2047) + "😀", right = "😇" + "b".repeat(2047);
  const original = parse(draft([item({ text: left + "old" + right })]));
  const next = updatePayloadItem(original, "local_1", 1, { text: left + "新" + right });
  assert.equal(next.payload[0].text, left + "新" + right);
  for (const text of [left.slice(0, -1) + "x" + right, left + "x" + right.slice(1), left.slice(0, -1),
    left + "\u0085" + right, left + "\0" + "x".repeat(256 * 1024) + right]) {
    fails(() => updatePayloadItem(next, "local_1", 2, { text }));
  }
  assert.equal(updatePayloadItem(next, "local_1", 2, { text: "" }).payload[0].text, "");
});

test("mixed-width replacements preserve exact byte limits across accepted and rejected revisions", () => {
  const half = "a".repeat((256 * 1024 - 4) / 2);
  const edited = (current, middle) => updatePayloadItem(current, "local_1", current.payload[0].revision,
    { text: half + middle + half });
  let current = parse(draft([item({ text: half + "😀" + half })]));
  for (const middle of ["", "中", "中!", "éé", "1234", "😀"]) {
    current = edited(current, middle);
    assert.equal(current.payload[0].text, half + middle + half);
    fails(() => edited(current, "😀!"), "tooLarge");
    fails(() => edited(current, "😀!\0"));
  }
  assert.equal(current.payload[0].revision, 7);
});

test("deterministic edits agree with independent full validation at arbitrary UTF-16 offsets", () => {
  let seed = 512;
  const random = n => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  };
  const inserts = ["", "é", "正文", "a😀b", "\r\n\t", "\udfff", "\ud800", "\0", "\x85"];
  let current = parse(draft([item({ text: "字a😀é".repeat(2400) })]));
  for (let i = 0; i < 160; i++) {
    const { text: old, revision } = current.payload[0];
    const pos = random(old.length + 1);
    const text = old.slice(0, pos) + inserts[random(inserts.length)] + old.slice(pos + random(8));
    const edit = () => updatePayloadItem(current, "local_1", revision, { text });
    let expected;
    try { expected = parse(draft([item({ text, revision: revision + 1 })])); }
    catch (error) {
      assert.equal(error.message, "taskDraft.invalid");
      fails(edit);
      continue;
    }
    current = edit();
    assert.deepEqual(current, expected);
  }
});

test("at most 32 items are accepted and the 33rd cannot be added or imported", () => {
  const full = draft(Array.from({ length: 32 }, (_, index) => item({ id: `item_${index}` })));
  assert.equal(parse(full).payload.length, 32);
  fails(() => addPayloadItem(full, item({ id: "one_more" })), "tooMany");
  fails(() => parse({ ...full, payload: [...full.payload, item({ id: "one_more" })] }), "tooMany");
  fails(() => serializeTaskDraft({ ...full, payload: [...full.payload, item({ id: "one_more" })] }), "tooMany");
});

test("JSON byte limit is enforced before decoding and exactly at the import boundary", () => {
  const value = bytes(draft([]));
  const exact = new Uint8Array(MAX_TASK_DRAFT_BYTES).fill(32); exact.set(value);
  assert.deepEqual(parseTaskDraft(exact), draft([]));
  fails(() => parseTaskDraft(new Uint8Array(MAX_TASK_DRAFT_BYTES + 1).fill(0xff)), "tooLarge");
});

test("JSON escaping overhead is bounded on export, not hidden by the raw text limit", () => {
  const large = draft(Array.from({ length: 17 }, (_, index) => item({ id: `i_${index}`, text: "\\".repeat(256 * 1024) })));
  fails(() => serializeTaskDraft(large), "tooLarge");
  const ordinary = draft(Array.from({ length: 16 }, (_, index) => item({ id: `i_${index}`, text: "x".repeat(256 * 1024) })));
  assert.deepEqual(parseTaskDraft(encoder.encode(serializeTaskDraft(ordinary))), ordinary);
});

test("invalid UTF-8 and malformed or wrong-shaped JSON never silently recover", () => {
  for (const data of [new Uint8Array([0xc3, 0x28]), new Uint8Array([0xff]), new Uint8Array(), encoder.encode("{"), encoder.encode("{} trailing")]) {
    fails(() => parseTaskDraft(data));
  }
  for (const value of [null, true, 1, "draft", [], {}, { ...draft(), payload: null }, { ...draft(), payload: {} }]) fails(() => parse(value));
  for (const value of [null, "{}", [], new ArrayBuffer(2)]) fails(() => parseTaskDraft(value));
});

test("format, version, kind and exact field sets cannot masquerade as server objects", () => {
  for (const patch of [{ format: "TaskSnapshot" }, { version: 2 }, { version: "1" }, { owner: "teacher" }, { input_refs: [] }, { artifact_ref: {} }, { task_id: "x" }]) {
    fails(() => parse(draft([item()], patch)));
  }
  for (const patch of [{ kind: "artifact" }, { sha256: "abc" }, { owner: "teacher" }, { authority_id: "x" }, { extra: true }]) {
    fails(() => parse(draft([item(patch)])));
  }
  for (const key of Object.keys(draft())) { const source = draft(); delete source[key]; fails(() => parse(source)); }
  for (const key of Object.keys(item())) { const source = item(); delete source[key]; fails(() => parse(draft([source]))); }
  const polluted = JSON.parse('{"format":"cyanrex.task-draft","version":1,"title":"","payload":[],"__proto__":{"polluted":true}}');
  fails(() => parse(polluted)); assert.equal({}.polluted, undefined);
});

test("serializing and all mutations revalidate caller-provided state rather than trusting types", () => {
  const bad = draft([item({ kind: "artifact" })]);
  for (const invoke of [() => serializeTaskDraft(bad), () => updateTaskTitle(bad, "x"),
    () => addPayloadItem(bad, item({ id: "next" })), () => updatePayloadItem(bad, "local_1", 1, { text: "x" }),
    () => removePayloadItem(bad, "local_1", 1)]) fails(invoke);
  const source = draft(); source.payload.push(undefined); fails(() => serializeTaskDraft(source));
  const extra = draft(); extra[Symbol("extra")] = true; fails(() => serializeTaskDraft(extra));
  const custom = Object.assign(Object.create({ title: "hidden" }), draft()); fails(() => serializeTaskDraft(custom));
  const getter = draft(); Object.defineProperty(getter, "title", { get() { throw new Error("must not execute getter"); }, enumerable: true });
  fails(() => serializeTaskDraft(getter));
});

test("payload arrays cannot hide extra properties, holes, accessors or custom iterators", () => {
  const extra = [item()]; extra.future = true;
  const sparse = new Array(1);
  const getter = [item()]; Object.defineProperty(getter, "0", { get() { throw new Error("must not execute array getter"); } });
  const iterator = [item()]; iterator[Symbol.iterator] = function* () { throw new Error("must not execute iterator"); };
  const custom = [item()]; Object.setPrototypeOf(custom, { hidden: true });
  for (const payload of [extra, sparse, getter, iterator, custom]) fails(() => serializeTaskDraft(draft(payload)));
});

test("shared native-import fixtures are ordinary byte-exact local exports with no server authority", async () => {
  const folder = new URL("../../engine/tests/fixtures/task-draft-publication/", import.meta.url);
  const cases = [];
  for (const filename of ["named-empty.json", "multilingual.json"]) {
    const bytes = await readFile(new URL(filename, folder));
    const value = parseTaskDraft(bytes), serialized = serializeTaskDraft(value);
    // The sole trailing newline belongs to the checked-in fixture, not the download format.
    assert.equal(serialized, bytes.toString("utf8").replace(/\n$/, ""), filename);
    assert.deepEqual(parseTaskDraft(encoder.encode(serialized)), value); frozen(value); cases.push(value);
  }
  assert.equal(cases[0].title, "A named task without code"); assert.deepEqual(cases[0].payload, []);
  const items = cases[1].payload;
  assert.deepEqual(items.map(item => item.language), BUILTIN_LANGUAGES.map(language => language.id));
  assert.equal(items.at(-1).revision, Number.MAX_SAFE_INTEGER); assert.equal(items.at(-1).text, "");
  assert.equal(items[0].filename, items[1].filename, "labels need not be unique");
  assert.ok(items.some(item => item.text.includes("\r\n")));
  assert.ok(items.some(item => item.text.includes("\t中文 👩‍💻 e\u0301")), "composition, tabs and supplementary Unicode stay exact");
});

test("meeting minutes and follow-ups reopen in order and can be edited independently", async () => {
  const input = JSON.parse(await readFile(new URL("../../engine/tests/fixtures/meeting-minutes.json", import.meta.url), "utf8"));
  const opened = parseTaskDraft(await readFile(new URL("../../examples/meeting-minutes.json", import.meta.url)));
  const minutes = item({ id: "minutes", filename: "minutes.txt", text: input.minutes });
  const actions = item({ id: "actions", filename: "actions.txt", text: input.actions });
  assert.deepEqual(opened, draft([minutes, actions], { title: input.title }));
  const updated = updatePayloadItem(opened, actions.id, 1, { text: "Check the room layout." });
  const reopened = parseTaskDraft(encoder.encode(serializeTaskDraft(updated)));
  assert.deepEqual(reopened.payload, [minutes, { ...actions, revision: 2, text: "Check the room layout." }]);
  assert.deepEqual(opened.payload[1], actions);
  frozen(reopened);
});

test("Gewyvern review reopens as a plain text draft without plugin or authorization fields", async () => {
  const bytes = await readFile(new URL("../../examples/gewyvern-review.json", import.meta.url));
  const value = parseTaskDraft(bytes);
  const text = JSON.parse(bytes.toString("utf8")).payload[0].text;
  assert.match(text, /Unverified report for human review\./);
  const expected = draft([item({ id: "release-gate", filename: "gewyvern-release-gate.txt", text })],
    { title: "Gewyvern release review" });
  assert.deepEqual(value, expected);
  const serialized = serializeTaskDraft(value);
  assert.equal(serialized, JSON.stringify(expected));
  assert.deepEqual(parseTaskDraft(encoder.encode(serialized)), expected);
  fails(() => parse({ ...value, authorization: "approved" }));
  fails(() => parse({ ...value, payload: [{ ...value.payload[0], plugin: "gewyvern" }] }));
});

test("shared future language fixture round trips as inert metadata without gaining a capability", async () => {
  const bytes = await readFile(new URL("../../engine/tests/fixtures/task-draft-publication/future-language.json", import.meta.url));
  const value = parseTaskDraft(bytes);
  assert.equal(value.payload[0].language, "future-lang+v2");
  assert.ok(!BUILTIN_LANGUAGES.some(profile => profile.id === value.payload[0].language));
  assert.equal(serializeTaskDraft(value), bytes.toString("utf8").replace(/\n$/, ""));
  assert.deepEqual(parseTaskDraft(encoder.encode(serializeTaskDraft(value))), value);
});

test("local raw JSON compatibility is broader than the native strict publication importer", () => {
  const canonical = serializeTaskDraft(draft([], { title: "Named draft" }));
  const duplicate = canonical.replace('"title":"Named draft"', '"title":"discarded","title":"Named draft"');
  const exponent = canonical.replace('"version":1', '"version":1e0');
  // TextDecoder strips a leading BOM and JSON.parse keeps the last duplicate / numeric value.
  // Normal local exports contain none of these forms; native strict rejection is intentional.
  for (const raw of [`\uFEFF${canonical}`, duplicate, exponent]) {
    assert.equal(serializeTaskDraft(parseTaskDraft(encoder.encode(raw))), canonical);
  }
  assert.equal(parseTaskDraft(encoder.encode(serializeTaskDraft(draft([])))).title, "");
  assert.equal(parseTaskDraft(encoder.encode(serializeTaskDraft(draft([], { title: "   " })))).title, "   ");
});
