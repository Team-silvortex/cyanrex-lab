import assert from "node:assert/strict";
import test from "node:test";
import { withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { COVER_BYTES, MAX_ENTRIES, MAX_ENTRY_BYTES, parseSnapshot } from "../src/features/files/snapshot.ts";

const { createCollectionCoordinator, collectionRecord, serializeCollection, parseCollection } =
  await withPayloadImports(() => import("../src/features/files/collection.ts"));
const { sameSlot, openLocalDraft, saveLocalDraft } = await withPayloadImports(() =>
  import("../src/features/tasks/localDraft/recovery.ts"));

const signal = new AbortController().signal;
const phrase = "example passphrase only";
const entry = { name: "회의록.md", note: "Review 照片", bytes: 12 };
const doc = { title: "Project 🐲", entries: [entry] };
const bytes = value => Buffer.from(JSON.stringify(value));
const serialize = value => Buffer.from(serializeCollection(value));
function memory() {
  let raw;
  const writes = [];
  return {
    writes,
    set(value) { raw = structuredClone(value); },
    async read() { return structuredClone(raw); },
    async replace(expected, next, s) {
      s.throwIfAborted();
      if (!sameSlot(expected, collectionRecord.inspectSlot(raw))) throw new Error("localDraft.conflict");
      writes.push(next === undefined ? "remove" : next.pending ? "stage" : "confirm");
      raw = structuredClone(next);
    },
  };
}

test("local serialization permits absent fingerprints, never accesses a File or stores incidental fields", () => {
  const ref = { ...entry, get file() { throw Error("file access"); }, path: "/private/path", source: "origin" };
  const data = serialize({ ...doc, entries: [ref], key: "not an export" });
  const value = parseCollection(data);
  assert.deepEqual(value, doc);
  assert.ok([value, value.entries, value.entries[0]].every(Object.isFrozen));
  assert.ok(!data.includes("private") && !data.includes("origin") && !data.includes("not an export"));
  assert.throws(() => parseSnapshot(data), /invalid/);
});

test("all 32 covers fit private storage independently of the public snapshot budget", () => {
  const many = { title: "题".repeat(96), entries: Array.from({ length: MAX_ENTRIES }, () => ({
    name: "页".repeat(255), note: "密".repeat(512), bytes: MAX_ENTRY_BYTES,
    chunksSha256: "a".repeat(64), cover: Buffer.alloc(COVER_BYTES, 1).toString("base64"),
  })) };
  const data = serialize(many);
  assert.ok(data.length > 64 * 1024);
  assert.deepEqual(parseCollection(data), many);
  assert.throws(() => parseSnapshot(data), /budget/);
});

test("a saved collection has one unambiguous private representation", () => {
  const canonical = JSON.parse(serializeCollection(doc));
  for (const wrong of [
    { ...canonical, title: "" }, { ...canonical, version: 2 }, { ...canonical, entries: [] },
    { ...canonical, format: "cyanrex.references" }, { ...canonical, path: "/x" },
    { ...canonical, entries: Array(33).fill(entry) },
    ...[{ file: {} }, { name: "../mine" }, { note: "line\nline" }, { cover: "not an image" }, { bytes: -2 },
      { bytes: 0.5 }, { chunksSha256: null }, { chunksSha256: "x".repeat(64) }].map(update =>
        ({ ...canonical, entries: [{ ...entry, ...update }] })),
  ]) assert.throws(() => parseCollection(bytes(wrong)));
  for (const input of [Buffer.of(255), Buffer.alloc(700000), Buffer.from(" " + serializeCollection(doc)),
    Buffer.from(serializeCollection(doc).replace('"title":', '"title":"other","title":'))]) {
    assert.throws(() => parseCollection(input));
  }
  assert.throws(() => serializeCollection({ title: "ok", entries: new Array(2) }));
});

test("saved lists, encrypted drafts and live handles stay separate even with the same phrase", async () => {
  const store = memory();
  const first = createCollectionCoordinator(store);
  const call = action => first.perform(first.current, action);
  await call({ kind: "inspect" });
  const state = await call({ kind: "create", phrase, draft: doc });
  assert.deepEqual(store.writes, ["stage", "confirm"]);
  assert.deepEqual(state.view.saved.draft, doc);
  await assert.rejects(openLocalDraft(store, phrase, signal), /localDraft.locked/);
  await assert.rejects(call({ kind: "save", draft: doc }), /localDraft.unchanged/);
  assert.equal(store.writes.length, 2);
  const other = memory();
  const draft = { format: "cyanrex.task-draft", version: 1, title: "Text", payload: [] };
  await saveLocalDraft(other, draft, phrase, signal);
  const second = createCollectionCoordinator(other);
  await second.perform(second.current, { kind: "inspect" });
  await assert.rejects(second.perform(second.current, { kind: "unlock", phrase }), /localDraft.locked/);
  await assert.rejects(second.perform(state, { kind: "remove" }), /localDraft.changed/);
  assert.deepEqual((await openLocalDraft(other, phrase, signal)).saved.draft, draft);
});

test("interruption leaves two distinguishable revisions and a decision still compares the exact slot", async () => {
  const store = memory();
  const app = createCollectionCoordinator(store);
  const perform = action => app.perform(app.current, action);
  await perform({ kind: "inspect" });
  await perform({ kind: "create", phrase, draft: doc });
  const replace = store.replace;
  store.replace = async (...args) => {
    if (args[0]?.pending) throw Error("interrupted");
    return replace(...args);
  };
  const next = { ...doc, title: "changed" };
  await assert.rejects(perform({ kind: "save", draft: next }), /localDraft.unknown/);
  assert.equal(app.current.blocked, "unknown");
  store.replace = replace;
  const a = createCollectionCoordinator(store), b = createCollectionCoordinator(store);
  for (const source of [a, b]) {
    await source.perform(source.current, { kind: "inspect" });
    const reopened = await source.perform(source.current, { kind: "unlock", phrase });
    assert.equal(reopened.stage, "recovery");
    assert.deepEqual(reopened.view.saved.draft, doc);
    assert.deepEqual(reopened.view.pending.draft, next);
  }
  const kept = await a.perform(a.current, { kind: "resolve", choice: "keep-saved" });
  assert.deepEqual(kept.view.saved.draft, doc);
  await assert.rejects(b.perform(b.current, { kind: "resolve", choice: "use-pending" }), /localDraft.conflict/);
  assert.deepEqual(store.writes, ["stage", "confirm", "stage", "confirm"]);
});

test("a corrupt local slot never becomes a new writable collection", async () => {
  const store = memory();
  store.set({ version: 1, saved: null, pending: null });
  const app = createCollectionCoordinator(store);
  await assert.rejects(app.perform(app.current, { kind: "inspect" }), /localDraft.invalid/);
  assert.equal(app.current.stage, "blocked");
  await assert.rejects(app.perform(app.current, { kind: "create", phrase, draft: doc }), /localDraft.locked/);
  assert.deepEqual(store.writes, []);
});

test("the collection store translates actions, statuses and errors in every client language", async () => {
  const { collectionMessages } = await import("../src/i18n/locales/localCollection.ts");
  assert.deepEqual(Object.keys(collectionMessages).sort(), [...interfaceLocales].sort());
  for (const [lang, messages] of Object.entries(collectionMessages)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(collectionMessages.en).sort());
    for (const [key, text] of Object.entries(messages)) {
      assert.ok(text.trim(), lang + "." + key);
      assert.deepEqual(text.match(/\{\w+\}/g), collectionMessages.en[key].match(/\{\w+\}/g));
    }
  }
});
