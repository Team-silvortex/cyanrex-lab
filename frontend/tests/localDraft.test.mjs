import assert from "node:assert/strict";
import test from "node:test";
import { withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";

const { openLocalDraft, saveLocalDraft, resolvePendingDraft, removeLocalDraft, inspectSlot, sameSlot } =
  await withPayloadImports(() => import("../src/features/tasks/localDraft/recovery.ts"));
const coordinator = async store => {
  const { createLocalDraftCoordinator } = await withPayloadImports(() =>
    import("../src/features/tasks/localDraft/coordinator.ts"));
  return createLocalDraftCoordinator(store);
};
const sample = (title = "行动记录 🐲", text = "小组发言\r\n검토\n") => ({
  format: "cyanrex.task-draft", version: 1, title,
  payload: [{ id: "entry-1", revision: 7, kind: "text", filename: "周报.md", language: "markdown", text },
    { id: "entry-2", revision: 3, kind: "text", filename: "plan", language: "custom.v2", text: "Ω" }],
});
const phrase = "fixture only 🔑 0123";
const signal = new AbortController().signal;

test("compare the actual items, including equal revision numbers, moves, missing items and repeated names", async () => {
  const { compareDrafts } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  const a = sample("Minutes", "Saturday");
  const [minutes, plan] = a.payload;
  const b = { ...a, payload: [{ ...minutes, text: "Sunday" }, { ...plan, id: "another" }] };
  const original = structuredClone([a, b]);
  const { changes, titleChanged } = compareDrafts(a, b);
  assert.equal(titleChanged, false);
  assert.deepEqual(changes.map(x => x.kind), ["body", "removed", "added"]);
  assert.equal(changes[0].before, minutes);
  assert.equal(changes[0].after, b.payload[0]);
  assert.equal(changes[1].after, undefined);
  assert.equal(changes[2].before, undefined);
  assert.deepEqual([a, b], original);
  assert.deepEqual(compareDrafts(a, structuredClone(a)), { changes: [], titleChanged: false });
  assert.deepEqual(compareDrafts(a, { ...a, title: "" }), { changes: [], titleChanged: true });
  assert.deepEqual(compareDrafts(a, { ...a, payload: [plan, minutes] }).changes.map(x => [x.kind, x.from, x.to]),
    [["details", 1, 2], ["details", 2, 1]]);
  for (const patch of [{ revision: 1 }, { language: "plaintext" }, { filename: plan.filename }]) {
    const result = compareDrafts(a, { ...a, payload: [{ ...minutes, ...patch }, plan] });
    assert.deepEqual(result.changes.map(x => x.kind), ["details"]);
  }
});

test("separated passages retain exact original lines, line endings and one-sided changes", async () => {
  const { changedPassages } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  const part = (line, text) => ({ line, text });
  assert.deepEqual(changedPassages("📚\r\nold\nkeep\nend", "📚\r\nnew\nnext\nkeep\n"), {
    grouped: false, passages: [
      { before: part(2, "old\n"), after: part(2, "new\nnext\n") },
      { before: part(4, "end"), after: part(5, "") },
    ],
  });
  assert.deepEqual(changedPassages("x\r\n\t\n\n", "x\n \n\n").passages,
    [{ before: part(1, "x\r\n\t\n"), after: part(1, "x\n \n") }]);
  assert.deepEqual(changedPassages("same\n", "same\n").passages, []);
  assert.deepEqual(changedPassages("", "\r").passages, [{ before: part(1, ""), after: part(1, "\r") }]);
  assert.deepEqual(changedPassages("abc", "abc\n").passages, [{ before: part(1, "abc"), after: part(1, "abc\n") }]);
});

test("the first changed span opens on the right page without splitting an emoji or CRLF", async () => {
  const { firstDifference, readingPages } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  const edge = "x".repeat(8191);
  for (const [a, b, left, right, positions] of [
    ["周六下午", "周日下午", "六", "日", [0, 0]],
    [edge + "📖读", edge + "📚读", "📖", "📚", [1, 1]],
    [edge + "\r\n", edge + "\n", "\r\n", "\n", [1, 0]],
    [edge + "a", edge + "ab", "", "b", [0, 1]],
    ["x".repeat(20000), "x".repeat(19999) + "!", "x", "!", [2, 2]],
    ["\n".repeat(1024), "\n".repeat(1024) + "a", "", "a", [0, 1]],
    ["\r\n".repeat(1024) + "日", "\r\n".repeat(1024) + "六", "日", "六", [1, 1]],
    ["", "new", "", "new", [0, 0]],
  ]) {
    const { before, after } = firstDifference(a, b);
    for (const [text, focus, value, expected] of [[a, before, left, positions[0]], [b, after, right, positions[1]]]) {
      const { initial, pages } = readingPages(text, focus);
      assert.equal(initial, expected);
      assert.equal(pages.filter(p => p.range).length, 1);
      const page = pages[initial];
      assert.equal(page.text.slice(page.range.from, page.range.to), value);
    }
  }
});

test("long documents keep a bounded comparison and never omit the middle of a large change", async () => {
  const { changedPassages } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  const prefix = "\n".repeat(220000), before = "A\n".repeat(20000), after = "B\r".repeat(20000);
  const result = changedPassages(prefix + before + "end", prefix + after + "end");
  assert.equal(result.grouped, true);
  assert.deepEqual(result.passages, [{ before: { line: 220001, text: before }, after: { line: 220001, text: after } }]);
  assert.equal(changedPassages(prefix + "a", prefix + "b").grouped, false);
});

test("review pages preserve CRLF and surrogate boundaries with exact original line offsets", async () => {
  const { readingPages } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  for (const text of ["\r\n".repeat(131072), "\n".repeat(262144), "x".repeat(262144),
    "A".repeat(8191) + "📚" + "B".repeat(8190) + "\r\nends", "图书馆".repeat(8192)]) {
    const chunks = [];
    const { pages, initial } = readingPages(text);
    assert.equal(initial, 0);
    let lines = 0;
    for (const page of pages) {
      assert.equal(page.skipped, lines);
      assert.ok(page.text.length > 0 && page.text.length <= 8192 && page.text.isWellFormed());
      if (chunks.at(-1)?.endsWith("\r")) assert.ok(!page.text.startsWith("\n"));
      chunks.push(page.text);
      const breaks = page.text.match(/\r\n?|\n/g)?.length ?? 0;
      assert.ok(breaks <= 1024);
      lines += breaks;
    }
    assert.equal(chunks.join(""), text);
  }
});

test("every difference is accounted for even with duplicate lines and mixed separators", async () => {
  const { changedPassages } = await import("../src/features/tasks/localDraft/compareDrafts.ts");
  const parts = ["", "A\r", "\r\n", "A\n", "A", "\t ", "📚\n", "B\n"];
  const samples = parts.flatMap(a => parts.map(b => a + b));
  const split = value => value ? value.split(/(?<=\n|\r(?!\n))/u) : [];
  for (const a of samples) for (const b of samples) {
    const left = split(a), right = split(b);
    let x = 0, y = 0;
    for (const { before, after } of changedPassages(a, b).passages) {
      const i = before.line - 1, j = after.line - 1;
      assert.ok(i >= x && j >= y);
      assert.deepEqual(left.slice(x, i), right.slice(y, j));
      x = i + split(before.text).length;
      y = j + split(after.text).length;
      assert.equal(left.slice(i, x).join(""), before.text);
      assert.equal(right.slice(j, y).join(""), after.text);
      assert.notEqual(before.text, after.text);
    }
    assert.deepEqual(left.slice(x), right.slice(y));
  }
});

test("the isolated offline preview translates every label and error in the six client languages", async () => {
  const { localDraftMessages } = await import("../src/i18n/locales/localDraft.ts");
  const { interfaceLocales } = await import("./helpers/interfaceLocales.mjs");
  assert.deepEqual(Object.keys(localDraftMessages).sort(), [...interfaceLocales].sort());
  for (const [locale, messages] of Object.entries(localDraftMessages)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(localDraftMessages.en).sort(), locale);
    for (const [key, value] of Object.entries(messages)) {
      assert.ok(value.trim(), locale + "." + key);
      assert.deepEqual(value.match(/\{\w+\}/g), localDraftMessages.en[key].match(/\{\w+\}/g), locale + "." + key);
    }
  }
});

// A disposable store with transaction boundaries. Browser tests exercise real IndexedDB.
function memory() {
  const log = [];
  let value;
  return {
    log, set(valueToRead) { value = valueToRead; }, get() { return structuredClone(value); },
    async read(s) { s.throwIfAborted(); log.push("read"); return structuredClone(value); },
    async replace(expected, next, s) {
      s.throwIfAborted();
      if (!sameSlot(inspectSlot(value), expected)) throw new Error("localDraft.conflict");
      log.push(next === undefined ? "remove" : next.pending ? "stage" : "commit");
      value = structuredClone(next);
    },
  };
}

test("the coordinator binds an action to this open draft, never to an account or a copied receipt", async () => {
  const db = memory();
  const a = await coordinator(db);
  const checked = await a.perform(a.current, { kind: "inspect" });
  assert.equal(checked.stage, "editing");
  const saved = await a.perform(checked, { kind: "create", draft: sample(), phrase });
  assert.equal(saved.view.saved.revision, 1);
  assert.ok(Object.isFrozen(saved) && Object.isFrozen(saved.view));
  assert.deepEqual(Object.keys(saved.view).sort(), ["pending", "saved"]);
  assert.equal(JSON.stringify(saved).includes(phrase), false);
  const change = { kind: "save", draft: sample("revised") };
  const before = db.log.length;
  await assert.rejects(saveLocalDraft(db, change.draft, saved.view, signal), /localDraft.locked/);
  await assert.rejects(a.perform({ ...saved }, change), /localDraft.changed/);
  await assert.rejects(a.perform(checked, change), /localDraft.changed/);
  await assert.rejects(a.perform(saved, { kind: "publish", workspace: "approved" }), /localDraft.locked/);
  assert.equal(db.log.length, before);
  const b = await coordinator(db);
  const locked = await b.perform(b.current, { kind: "inspect" });
  assert.equal(locked.stage, "locked");
  assert.equal(locked.view, null);
  await assert.rejects(b.perform(saved, change), /localDraft.changed/);
  await assert.rejects(b.perform(locked, { kind: "unlock", role: "admin", account: "same" }), /localDraft.phrase/);
  await assert.rejects(b.perform(b.current, { kind: "remove" }), /localDraft.locked/);
  const opened = await b.perform(b.current, { kind: "unlock", phrase });
  assert.deepEqual(opened.view, saved.view);
  await assert.rejects(b.perform(saved, change), /localDraft.changed/);
  const lockedAgain = await b.perform(b.lock(), { kind: "inspect" });
  assert.equal(lockedAgain.stage, "locked");
  await assert.rejects(b.perform(opened, change), /localDraft.changed/);
  const second = await a.perform(saved, change);
  assert.equal(second.view.saved.revision, 2);
  await assert.rejects(a.perform(saved, { kind: "remove" }), /localDraft.changed/);
  const empty = await a.perform(second, { kind: "remove" });
  assert.equal(empty.view, null);
  assert.equal(db.get(), undefined);
});

test("a retired read never starts unlocking, even if the store returns later", async t => {
  const db = memory();
  await saveLocalDraft(db, sample(), phrase, signal);
  const control = new AbortController();
  const imported = t.mock.method(crypto.subtle, "importKey");
  const late = { read: async () => {
    control.abort();
    return db.get();
  } };
  await assert.rejects(openLocalDraft(late, phrase, control.signal), { name: "AbortError" });
  assert.equal(imported.mock.callCount(), 0);
});

test("locking while the browser imports a passphrase does not start a new derivation or stage a write", async t => {
  const db = memory(), control = new AbortController();
  const original = crypto.subtle.importKey.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "importKey", async (...args) => {
    const result = await original(...args);
    control.abort();
    return result;
  });
  const derived = t.mock.method(crypto.subtle, "deriveKey");
  await assert.rejects(saveLocalDraft(db, sample(), phrase, control.signal), { name: "AbortError" });
  assert.equal(derived.mock.callCount(), 0);
  assert.deepEqual(db.log, []);
});

test("a retired unlock clears late bytes without parsing them or opening the pending edition", async t => {
  const { createRecord } = await import("../src/features/personal/record.ts");
  const db = memory(), control = new AbortController();
  let parses = 0;
  const record = createRecord({
    domain: "fixture.local-record", maxBytes: 256, serialize: JSON.stringify,
    parse: bytes => { parses++; return JSON.parse(new TextDecoder().decode(bytes)); },
  });
  const saved = await record.save(db, "first synthetic edition", phrase, signal);
  const interrupted = { ...db, read: async () => undefined };
  await assert.rejects(record.save(interrupted, "second synthetic edition", saved, signal), /localDraft.unknown/);
  assert.ok(db.get().saved && db.get().pending);
  const before = db.get(), bytes = [];
  parses = 0;
  const original = crypto.subtle.decrypt.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "decrypt", async (...args) => {
    const value = await original(...args);
    bytes.push(new Uint8Array(value));
    control.abort();
    return value;
  });
  await assert.rejects(record.open(db, phrase, control.signal), { name: "AbortError" });
  assert.equal(bytes.length, 1);
  assert.equal(parses, 0);
  assert.ok(bytes[0].length > 0 && bytes[0].every(b => b === 0));
  assert.deepEqual(db.get(), before);
});

test("handing off a saved edition verifies the original slot without writing or following another tab", async () => {
  const store = memory(), a = await coordinator(store);
  const start = await a.perform(a.current, { kind: "inspect" });
  await assert.rejects(a.perform(start, { kind: "verify" }), /localDraft.locked/);
  const saved = await a.perform(start, { kind: "create", draft: sample(), phrase });
  const before = store.log.length;
  const checked = await a.perform(saved, { kind: "verify" });
  assert.deepEqual(store.log.slice(before), ["read"]);
  assert.equal(checked.view.saved, saved.view.saved);
  const b = await coordinator(store);
  const locked = await b.perform(b.current, { kind: "inspect" });
  const opened = await b.perform(locked, { kind: "unlock", phrase });
  await b.perform(opened, { kind: "save", draft: sample("another tab") });
  await assert.rejects(a.perform(checked, { kind: "verify" }), /localDraft.conflict/);
  assert.equal(a.current.blocked, "conflict");
});

test("a text handoff freezes only the chosen item and local save revision, not its siblings or title", async () => {
  const { encodeTextHandoff, decodeTextHandoff } = await withPayloadImports(() => import("../src/features/tasks/taskTextHandoff.ts"));
  const draft = sample();
  const copy = encodeTextHandoff(3, draft.payload[0]);
  draft.payload[0].text = "edited after selection";
  const raw = await copy;
  const value = await decodeTextHandoff(raw);
  assert.deepEqual(value, { revision: 3, filename: "周报.md", language: "markdown", text: sample().payload[0].text });
  assert.ok(Object.isFrozen(value));
  assert.deepEqual(Object.keys(JSON.parse(raw)), ["format", "version", "revision", "filename", "language", "text", "checksum"]);
  for (const privateValue of ["entry-1", "entry-2", draft.title, "custom.v2", "Ω", draft.payload[0].text]) assert.ok(!raw.includes(privateValue));
  const item = sample().payload[1];
  for (const revision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(encodeTextHandoff(revision, item));
  for (const edit of [{ filename: "../fake" }, { text: "\0" }, { text: "a".repeat(262145) }, { language: "a/b" }]) {
    await assert.rejects(encodeTextHandoff(1, { ...item, ...edit }));
  }
  for (const bad of [raw + "\n", "\uFEFF" + raw, raw.replace("周报", "other"), raw.replace('"revision":3', '"revision":4'),
    raw.replace('"revision":3', '"revision":2,"revision":3'), raw.replace('"revision":3', '"revision":3.0'),
    raw.replace("{", '{"origin":"https://example.invalid",'), JSON.stringify(sample()), "null", "[]", "{}"]) {
    await assert.rejects(decodeTextHandoff(bad), /taskDraft.invalid/);
  }
  const large = "🐲".repeat(65536);
  assert.equal((await decodeTextHandoff(await encodeTextHandoff(7, { ...item, text: large }))).text, large);
});

test("a synthetic record written by 0.8.6 still opens as a draft after the storage extraction", async () => {
  const db = memory();
  const unpack = hex => new Uint8Array(Buffer.from(hex, "hex"));
  // Fixed browser record generated by the pre-extraction writer. Synthetic data only.
  db.set({ version: 1, saved: {
    revision: 1, savedAt: 1798277073039,
    salt: unpack("7a89633f159b7b85551e12241319856e"), iv: unpack("75701b9af603ce3fa5f28404"),
    body: unpack("c9cc91deb540fb836ef4e1ef53111c7e99a71459b2c9b0899d9442d78a871343d25e25dcda96fbefdde5304f58fc3efc" +
      "e60140f05e74ab72075e68958359b4db2ca412629c78efd77b208b9f10893dba034500e39a8465bc39fd2970ceb5bb6a0a155f2f56b625df72"),
  }, pending: null });
  const opened = await openLocalDraft(db, "test fixture only 0.8.6", signal);
  assert.deepEqual(opened.saved.draft,
    { format: "cyanrex.task-draft", version: 1, title: "0.8.6 synthetic sample", payload: [] });
});

test("locking the coordinator cancels an outstanding check and ignores its late result", async () => {
  const hold = Promise.withResolvers();
  let calls = 0, firstSignal;
  const app = await coordinator({ read(s) {
    if (++calls > 1) return undefined;
    firstSignal = s;
    return hold.promise;
  } });
  const checking = app.perform(app.current, { kind: "inspect" });
  await assert.rejects(app.perform(app.current, { kind: "inspect" }), /localDraft.changed/);
  assert.equal(calls, 1);
  const reset = app.lock();
  assert.equal(firstSignal.aborted, true);
  const current = await app.perform(reset, { kind: "inspect" });
  hold.resolve({ broken: true });
  await assert.rejects(checking, { name: "AbortError" });
  assert.equal(app.current, current);
  assert.equal(current.stage, "editing");
});

test("a competing copy stops writes and deletion until the coordinator checks and unlocks again", async () => {
  const db = memory();
  const app = await coordinator(db);
  await app.perform(app.current, { kind: "inspect" });
  const first = await app.perform(app.current, { kind: "create", draft: sample(), phrase });
  const owner = await openLocalDraft(db, phrase, signal);
  await saveLocalDraft(db, sample("other copy"), owner, signal);
  const edit = { kind: "save", draft: sample("mine") };
  await assert.rejects(app.perform(first, edit), /localDraft.conflict/);
  assert.equal(app.current.blocked, "conflict");
  assert.equal(app.current.view.saved.revision, 1);
  const writes = db.log.length;
  await assert.rejects(app.perform(app.current, edit), /localDraft.changed/);
  await assert.rejects(app.perform(app.current, { kind: "remove" }), /localDraft.changed/);
  assert.equal(db.log.length, writes);
  await app.perform(app.lock(), { kind: "inspect" });
  const current = await app.perform(app.current, { kind: "unlock", phrase });
  assert.equal(current.view.saved.draft.title, "other copy");
});

test("a coordinator never upgrades an uncertain save to a receipt, even after re-opening", async () => {
  const db = memory();
  let missing = false;
  const app = await coordinator({ ...db, read: async s => missing ? undefined : db.read(s) });
  await app.perform(app.current, { kind: "inspect" });
  missing = true;
  await assert.rejects(app.perform(app.current, { kind: "create", draft: sample(), phrase }), /localDraft.unknown/);
  assert.equal(app.current.blocked, "unknown");
  assert.equal(app.current.view, null);
  assert.deepEqual(db.log, ["read", "stage"]);
  missing = false;
  await app.perform(app.lock(), { kind: "inspect" });
  const recovery = await app.perform(app.current, { kind: "unlock", phrase });
  assert.equal(recovery.stage, "recovery");
  assert.equal(recovery.view.saved, null);
  assert.equal(recovery.view.pending.revision, 1);
  await assert.rejects(app.perform(recovery, { kind: "save", draft: sample("unrelated") }), /localDraft.locked/);
  await assert.rejects(app.perform(recovery, { kind: "remove" }), /localDraft.locked/);
  assert.equal(db.log.includes("commit"), false);
  const chosen = await app.perform(recovery, { kind: "resolve", choice: "use-pending" });
  assert.equal(chosen.stage, "editing");
  assert.equal(chosen.view.saved.revision, 1);
  assert.equal(chosen.view.pending, null);
});

test("a confirmed local revision reopens exactly, without an account, a model or an external service", async () => {
  const db = memory();
  const input = sample();
  const saving = saveLocalDraft(db, input, phrase, signal);
  input.payload[0].text = "late change";
  const first = await saving;
  assert.deepEqual(first.saved.draft, sample());
  assert.equal(first.saved.revision, 1);
  assert.equal(first.pending, null);
  assert.ok(Object.isFrozen(first.saved.draft.payload[0]));
  assert.deepEqual(db.log.slice(-4), ["stage", "read", "commit", "read"]);
  const stored = db.get();
  assert.equal(stored.pending, null);
  assert.deepEqual(Object.keys(stored.saved).sort(), ["body", "iv", "revision", "salt", "savedAt"]);
  assert.ok(stored.saved.body instanceof Uint8Array);
  const disk = JSON.stringify(stored) + new TextDecoder().decode(stored.saved.body);
  for (const privateValue of [phrase, sample().title, "小组发言", "周报.md", "entry-2"]) assert.ok(!disk.includes(privateValue));
  const opened = await openLocalDraft(db, phrase, signal);
  assert.deepEqual(opened.saved, first.saved);
  assert.deepEqual(Object.keys(opened).sort(), ["pending", "saved"], "the view never receives the key");
  const changed = await saveLocalDraft(db, sample("第二版"), opened, signal);
  assert.equal(changed.saved.revision, 2);
  assert.equal(changed.saved.draft.payload[0].revision, 7, "document and per-item revisions are independent");
  assert.notDeepEqual(db.get().saved.iv, stored.saved.iv);
  assert.deepEqual((await openLocalDraft(db, phrase, signal)).saved, changed.saved);
});

test("an empty or locked slot, malformed data and changed headers never turn into a fresh draft", async () => {
  const db = memory();
  await assert.rejects(openLocalDraft(db, phrase, signal), /localDraft.empty/);
  await saveLocalDraft(db, sample(), phrase, signal);
  const prior = db.get();
  await assert.rejects(openLocalDraft(db, "another fixture phrase", signal), /localDraft.locked/);
  for (const change of [s => s.saved.revision++, s => s.saved.savedAt++, s => s.saved.body[0] ^= 1]) {
    const changed = structuredClone(prior);
    change(changed);
    db.set(changed);
    await assert.rejects(openLocalDraft(db, phrase, signal), /localDraft.locked/);
  }
  for (const bad of [null, {}, { ...prior, version: 2 }, { ...prior, extra: 1 }, { ...prior, saved: null },
    { ...prior, pending: prior.saved }, { ...prior, saved: { ...prior.saved, revision: 0 } },
    { ...prior, saved: { ...prior.saved, body: new Uint8Array(8 * 1024 * 1024 + 17) } },
    { ...prior, saved: { ...prior.saved, iv: "bad" } }, { ...prior, saved: { ...prior.saved, salt: [] } }]) {
    db.set(bad);
    await assert.rejects(openLocalDraft(db, phrase, signal), /localDraft.invalid/);
  }
  assert.equal(db.log.filter(x => x === "commit").length, 1);
});

test("creating, editing and erasing compare the reviewed contents atomically even with stale tabs", async () => {
  const db = memory();
  const older = await saveLocalDraft(db, sample(), phrase, signal);
  const peer = await openLocalDraft(db, phrase, signal);
  await assert.rejects(saveLocalDraft(db, sample(), older, signal), /localDraft.unchanged/);
  const winner = await saveLocalDraft(db, sample("winner"), peer, signal);
  const stable = db.get();
  await assert.rejects(saveLocalDraft(db, sample(), older, signal), /localDraft.conflict/,
    "returning to the original title must not label a stale revision as saved");
  await assert.rejects(saveLocalDraft(db, sample("loser"), older, signal), /localDraft.conflict/);
  await assert.rejects(saveLocalDraft(db, sample("new"), phrase, signal), /localDraft.conflict/);
  await assert.rejects(removeLocalDraft(db, older, signal), /localDraft.conflict/);
  assert.deepEqual(db.get(), stable);
  await removeLocalDraft(db, winner, signal);
  assert.equal(db.get(), undefined);
  await saveLocalDraft(db, sample("independent"), phrase, signal);
  await assert.rejects(removeLocalDraft(db, older, signal), /localDraft.conflict/, "same number, new slot");
  assert.deepEqual((await openLocalDraft(db, phrase, signal)).saved.draft, sample("independent"));
});

test("unlock never presents a snapshot deleted or superseded during decryption", async () => {
  const db = memory();
  const initial = await saveLocalDraft(db, sample(), phrase, signal);
  const stale = db.get();
  await saveLocalDraft(db, sample("new title"), initial, signal);
  for (const latest of [db.get(), undefined]) {
    let reads = 0;
    const racing = { ...db, read: async () => ++reads === 1 ? stale : latest };
    await assert.rejects(openLocalDraft(racing, phrase, signal), /localDraft.changed/);
    assert.equal(reads, 2);
  }
  assert.equal(db.log.filter(entry => entry === "stage").length, 2);
});

test("a crash after staging preserves both copies and requires a fresh explicit reconciliation", async () => {
  const db = memory();
  const original = await saveLocalDraft(db, sample(), phrase, signal);
  const interrupted = { ...db, read: async () => { throw new Error("private storage detail"); } };
  await assert.rejects(saveLocalDraft(interrupted, sample("next"), original, signal), { message: "localDraft.unknown" });
  const before = db.get();
  const resumed = await openLocalDraft(db, phrase, signal);
  assert.deepEqual(resumed.saved, original.saved);
  assert.equal(resumed.pending.revision, 2);
  assert.deepEqual(resumed.pending.draft, sample("next"));
  await assert.rejects(saveLocalDraft(db, sample("overwrite"), resumed, signal), /localDraft.pending/);
  assert.deepEqual(db.get(), before);
  const restored = await resolvePendingDraft(db, resumed, "keep-saved", signal);
  assert.deepEqual(restored.saved, original.saved);
  assert.equal(restored.pending, null);
  await assert.rejects(resolvePendingDraft(db, resumed, "use-pending", signal), /localDraft.conflict/);
  db.set(before);
  const promoted = await resolvePendingDraft(db, resumed, "use-pending", signal);
  assert.deepEqual(promoted.saved, resumed.pending);
  assert.deepEqual((await openLocalDraft(db, phrase, signal)).saved, resumed.pending);
});

test("interruption on the first revision is visible and never silently accepted", async () => {
  const db = memory();
  const interrupted = { ...db, read: async () => { throw new Error("offline"); } };
  await assert.rejects(saveLocalDraft(interrupted, sample(), phrase, signal), /localDraft.unknown/);
  const opened = await openLocalDraft(db, phrase, signal);
  assert.equal(opened.saved, null);
  assert.deepEqual(opened.pending.draft, sample());
  await assert.rejects(resolvePendingDraft(db, opened, "keep-saved", signal), /localDraft.invalid/);
  await assert.rejects(resolvePendingDraft(db, opened, "other", signal), /localDraft.invalid/);
  assert.equal((await resolvePendingDraft(db, opened, "use-pending", signal)).saved.revision, 1);
});

test("a missing receipt after the commit is reported once, with no retry or false rollback", async () => {
  const db = memory();
  const closed = { ...db, read: async s => db.log.includes("commit") ? undefined : db.read(s) };
  await assert.rejects(saveLocalDraft(closed, sample(), phrase, signal), /localDraft.unknown/);
  assert.equal(db.log.filter(x => x === "commit").length, 1);
  const opened = await openLocalDraft(db, phrase, signal);
  assert.equal(opened.saved.revision, 1);
  assert.deepEqual(opened.saved.draft, sample());
});

test("invalid content, unsafe passphrase input and cancellation cannot leave a partial silent save", async () => {
  const db = memory();
  for (const invalid of ["", "short", " ".repeat(16), "x".repeat(1025), phrase + "\ud800"]) {
    await assert.rejects(saveLocalDraft(db, sample(), invalid, signal), /localDraft.phrase/);
  }
  await assert.rejects(saveLocalDraft(db, sample("x", "A".repeat(262145)), phrase, signal), /taskDraft.tooLarge/);
  await assert.rejects(saveLocalDraft(db, { ...sample(), grant: "not portable" }, phrase, signal), /taskDraft.invalid/);
  const stop = new AbortController();
  const saving = saveLocalDraft(db, sample(), phrase, stop.signal);
  stop.abort();
  await assert.rejects(saving, { name: "AbortError" });
  assert.deepEqual(db.log, []);
  assert.equal(db.get(), undefined);
});
