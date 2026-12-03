import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { prepareTextReferenceRemoval, parseTextReferenceRemoved,
  prepareMetadataSave, parseMetadataSaved } from "../../engine/src/bin/cyanrex-platform/session_ui/task-contract.js";

const uuid = n => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const scope = { authority_id: uuid(1), workspace_id: uuid(2) };
const stamp = "2026-12-03T01:02:03.123456789Z";
const clone = value => structuredClone(value), raw = value => JSON.stringify(value);
const invalid = { message: "taskRemoval.invalid" };
function baseline(texts = ["First\r\n", "同名笔记 😀\t", "Last\n"]) {
  const payload = texts.map((text, index) => ({ kind: "text", filename: "same.txt", language: "future-lang+v2",
    artifact: { workspace: { ...scope }, artifact_id: uuid(100 + index), revision_id: uuid(200 + index),
      sha256: createHash("sha256").update(text, "utf8").digest("hex") } }));
  return { schema_version: 1, task: { schema_version: 1,
    reference: { workspace: { ...scope }, task_id: uuid(3) },
    owner: { authority_id: scope.authority_id, principal_id: uuid(4) }, title: "Discussion", definition: null,
    input_refs: payload.map(item => clone(item.artifact)), status: "draft", revision: 7,
    created_at: stamp, updated_at: stamp }, manifest: { schema_version: 1, title: "Discussion", payload },
  contents: payload.map((item, index) => ({ artifact: clone(item.artifact), text: texts[index] })) };
}
function receipt(value, descriptor) {
  return { schema_version: 1, task: { ...clone(value.task),
    input_refs: descriptor.body.manifest.payload.map(item => clone(item.artifact)),
    revision: descriptor.body.expected_revision + 1, updated_at: "2026-12-03T01:02:04.987654321Z" },
  manifest: clone(descriptor.body.manifest) };
}
function frozen(value) {
  if (!value || typeof value !== "object") return;
  assert.ok(Object.isFrozen(value)); for (const child of Object.values(value)) frozen(child);
}

for (const index of [0, 1, 2]) test(`removing original index ${index} preserves exact other labels, pins and order`, () => {
  const value = baseline(), descriptor = prepareTextReferenceRemoval(value, index);
  assert.deepEqual(descriptor, { task_id: uuid(3), body: { schema_version: 1, expected_revision: 7,
    manifest: { schema_version: 1, title: value.task.title,
      payload: value.manifest.payload.filter((_, position) => position !== index) } }, removed_index: index });
  frozen(descriptor);
  assert.deepEqual(Object.keys(descriptor.body), ["schema_version", "expected_revision", "manifest"]);
  assert.ok(!raw(descriptor).includes("First\\r\\n"));
  const response = receipt(value, descriptor), parsed = parseTextReferenceRemoved(raw(response), value, descriptor);
  assert.deepEqual(parsed, response); frozen(parsed);
  assert.deepEqual(Object.keys(parsed), ["schema_version", "task", "manifest"]);
});

test("the sole reference can be removed without deleting or completing the Task", () => {
  const value = baseline(["Still an optional payload\r\n"]), descriptor = prepareTextReferenceRemoval(value, 0);
  assert.deepEqual(descriptor.body.manifest.payload, []);
  const parsed = parseTextReferenceRemoved(raw(receipt(value, descriptor)), value, descriptor);
  assert.deepEqual(parsed.task.input_refs, []); assert.equal(parsed.task.status, "draft");
  assert.equal(parsed.task.title, value.task.title); assert.equal(parsed.task.revision, 8);
});

test("selection uses an exact bounded original integer position, never a filename or coerced index", () => {
  const value = baseline();
  for (const index of [-1, -0, 3, 32, 0.5, NaN, Infinity, "1", null, undefined, true, {}, [], 1n])
    assert.throws(() => prepareTextReferenceRemoval(value, index), invalid);
  for (const index of [0, 1]) assert.throws(() => prepareTextReferenceRemoval(baseline([]), index), invalid);
});

test("thirty-two existing references can remove exactly one within the unchanged PUT budget", () => {
  const value = baseline(Array(32).fill("x")), descriptor = prepareTextReferenceRemoval(value, 15);
  assert.equal(descriptor.body.manifest.payload.length, 31);
  assert.ok(Buffer.byteLength(raw(descriptor.body)) <= 64 * 1024);
  assert.throws(() => prepareTextReferenceRemoval(baseline(Array(33).fill("x")), 0), invalid);
});

test("both caller baseline and result are independent immutable snapshots", () => {
  const value = baseline(), before = clone(value), descriptor = prepareTextReferenceRemoval(value, 1), expected = clone(descriptor);
  assert.deepEqual(value, before); assert.ok(!Object.isFrozen(value));
  value.task.title = "Outside title"; value.task.reference.task_id = uuid(9);
  value.manifest.payload[0].artifact.sha256 = "a".repeat(64); value.contents[0].text = "Outside bytes";
  assert.deepEqual(descriptor, expected); frozen(descriptor);
  assert.throws(() => { descriptor.body.manifest.payload[0].filename = "changed"; }, TypeError);
});

test("only a complete manual Draft baseline is eligible even when the removed bytes are otherwise hidden", () => {
  const mutations = [value => { delete value.contents; }, value => { value.extra = true; },
    value => { value.schema_version = 2; }, value => { value.task.definition = {}; },
    value => { value.task.title = "Wrong"; }, value => { value.task.owner.authority_id = uuid(9); },
    value => { value.task.input_refs.reverse(); }, value => { value.contents.reverse(); },
    value => { value.contents.pop(); }, value => { value.contents[1].artifact.sha256 = "a".repeat(64); },
    value => { value.contents[1].text = "\0"; }, value => { value.contents[1].extra = true; },
    value => { value.contents[1].text = "x".repeat(256 * 1024 + 1); },
    value => { value.manifest.payload[0].artifact.workspace.workspace_id = uuid(9); },
    value => { value.task.created_at = "2026-02-30T00:00:00Z"; }];
  for (const change of mutations) {
    const value = baseline(); change(value); assert.throws(() => prepareTextReferenceRemoval(value, 1), invalid);
  }
  for (const status of ["ready", "in_progress", "blocked", "in_review", "cancelled", "accepted"]) {
    const value = baseline(); value.task.status = status;
    assert.throws(() => prepareTextReferenceRemoval(value, 1), invalid);
  }
});

test("safe revision increment is bounded at preparation and checked exactly at confirmation", () => {
  const value = baseline(); value.task.revision = Number.MAX_SAFE_INTEGER - 1;
  const descriptor = prepareTextReferenceRemoval(value, 1), response = receipt(value, descriptor);
  assert.equal(parseTextReferenceRemoved(raw(response), value, descriptor).task.revision, Number.MAX_SAFE_INTEGER);
  for (const revision of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    value.task.revision = revision;
    assert.throws(() => prepareTextReferenceRemoval(value, 1), invalid);
  }
});

test("supplied descriptor cannot select another target or alter any surviving manifest coordinate", () => {
  const value = baseline(), original = prepareTextReferenceRemoval(value, 1);
  const mutations = [descriptor => { descriptor.task_id = uuid(9); }, descriptor => { descriptor.extra = true; },
    descriptor => { delete descriptor.removed_index; }, descriptor => { descriptor.removed_index = 0; },
    descriptor => { descriptor.removed_index = "1"; }, descriptor => { descriptor.body.schema_version = 2; },
    descriptor => { descriptor.body.expected_revision++; }, descriptor => { descriptor.body.owner = value.task.owner; },
    descriptor => { descriptor.body.manifest.title = "Mixed title"; },
    descriptor => { descriptor.body.manifest.payload.reverse(); },
    descriptor => { descriptor.body.manifest.payload.pop(); },
    descriptor => { descriptor.body.manifest.payload = clone(value.manifest.payload); },
    descriptor => { descriptor.body.manifest.payload[0].filename = "Mixed label"; },
    descriptor => { descriptor.body.manifest.payload[0].language = "other-valid"; },
    descriptor => { descriptor.body.manifest.payload[0].artifact.sha256 = "a".repeat(64); },
    descriptor => { descriptor.body.manifest.payload[0].artifact.artifact_id = uuid(9); },
    descriptor => { descriptor.body.manifest.payload[0].text = "New bytes"; }];
  for (const change of mutations) {
    const descriptor = clone(original); change(descriptor);
    assert.throws(() => parseTextReferenceRemoved(raw(receipt(value, descriptor)), value, descriptor), invalid);
  }
});

test("strict confirmation preserves Task identity, owner, creation, Draft status and exact revision", () => {
  const value = baseline(), descriptor = prepareTextReferenceRemoval(value, 1);
  const mutations = [response => { response.schema_version = 2; }, response => { response.contents = clone(value.contents); },
    response => { response.extra = true; }, response => { delete response.manifest; },
    response => { response.task.reference.task_id = uuid(9); },
    response => { response.task.reference.workspace.workspace_id = uuid(9); },
    response => { response.task.owner.principal_id = uuid(9); },
    response => { response.task.created_at = "2026-12-02T01:02:03Z"; },
    response => { response.task.status = "ready"; }, response => { response.task.definition = {}; },
    response => { response.task.revision = 7; }, response => { response.task.revision = 9; },
    response => { response.task.title = "Different title"; },
    response => { response.task.updated_at = "2026-02-30T00:00:00Z"; }];
  for (const change of mutations) {
    const response = receipt(value, descriptor); change(response);
    assert.throws(() => parseTextReferenceRemoved(raw(response), value, descriptor), invalid);
  }
});

test("receipt must contain the exact remaining manifest and input reference sequence, not the original content", () => {
  const value = baseline(), descriptor = prepareTextReferenceRemoval(value, 1);
  const mutations = [response => { response.task.input_refs = clone(value.task.input_refs); },
    response => { response.manifest = clone(value.manifest); },
    response => { response.task.input_refs.reverse(); response.manifest.payload.reverse(); },
    response => { response.manifest.payload[0].filename = "Changed"; },
    response => { response.manifest.payload[0].language = "plaintext"; },
    response => { response.task.title = response.manifest.title = "Mixed edit"; },
    response => { response.task.input_refs.pop(); response.manifest.payload.pop(); },
    response => { response.task.input_refs[0].sha256 = response.manifest.payload[0].artifact.sha256 = "a".repeat(64); }];
  for (const change of mutations) {
    const response = receipt(value, descriptor); change(response);
    assert.throws(() => parseTextReferenceRemoved(raw(response), value, descriptor), invalid);
  }
});

test("duplicate or escaped keys, unsafe or noncanonical numeric tokens and non-object wire replies reject", () => {
  const value = baseline(), descriptor = prepareTextReferenceRemoval(value, 1), response = raw(receipt(value, descriptor));
  for (const candidate of [response.replace('"schema_version":1', '"schema_version":1,"schema_version":1'),
    response.replace('"title":', '"ti\\u0074le":'), response.replace('"filename":', '"filename":"same","filename":'),
    ...["9007199254740992", "9007199254740993", "8.0", "8e0", "-0"].map(token => response.replace('"revision":8', `"revision":${token}`)),
    response + "x", "[1,{},{}]", "null"]) assert.throws(() => parseTextReferenceRemoved(candidate, value, descriptor), invalid);
});

test("receipt UTF-8 budget is inclusive and rejects oversized input before JSON allocation", () => {
  const value = baseline(["x"]), descriptor = prepareTextReferenceRemoval(value, 0), response = raw(receipt(value, descriptor));
  const exact = response + " ".repeat(128 * 1024 - Buffer.byteLength(response));
  assert.deepEqual(parseTextReferenceRemoved(exact, value, descriptor), receipt(value, descriptor));
  const original = JSON.parse; let calls = 0;
  JSON.parse = function(...args) { calls++; return original.apply(this, args); };
  try {
    for (const candidate of [exact + " ", exact + "é", "[".repeat(40) + "0" + "]".repeat(40),
      "{" + Array.from({ length: 4097 }, (_, index) => `"x${index}":0`).join(",") + "}"])
      assert.throws(() => parseTextReferenceRemoved(candidate, value, descriptor), invalid);
    assert.equal(calls, 0);
  } finally { JSON.parse = original; }
});

test("valid updated UTC time may move backwards without manufacturing a server-clock guarantee", () => {
  const value = baseline(), descriptor = prepareTextReferenceRemoval(value, 1), response = receipt(value, descriptor);
  response.task.updated_at = "2025-01-01T00:00:00.000000001+00:00";
  assert.equal(parseTextReferenceRemoved(raw(response), value, descriptor).task.updated_at, response.task.updated_at);
});

test("baseline and descriptor accessors, sparse arrays, symbol extras and unexpected prototypes are refused without getters", () => {
  let touched = 0;
  const candidates = [value => { Object.defineProperty(value.contents[1], "text", { enumerable: true, get() { touched++; return "x"; } }); },
    value => { Object.defineProperty(value.manifest.payload, "1", { enumerable: true, get() { touched++; return {}; } }); },
    value => { delete value.contents[1]; }, value => { value[Symbol("owner")] = true; },
    value => { Object.setPrototypeOf(value.task, { extra: true }); }];
  for (const change of candidates) {
    const value = baseline(); change(value); assert.throws(() => prepareTextReferenceRemoval(value, 1), invalid);
  }
  const value = baseline(), original = prepareTextReferenceRemoval(value, 1);
  const descriptorCandidates = [descriptor => { Object.defineProperty(descriptor, "removed_index", { enumerable: true, get() { touched++; return 1; } }); },
    descriptor => { Object.defineProperty(descriptor.body, "expected_revision", { enumerable: true, get() { touched++; return 7; } }); },
    descriptor => { descriptor[Symbol("grant")] = true; }, descriptor => { delete descriptor.body.manifest.payload[0]; },
    descriptor => { Object.setPrototypeOf(descriptor, { approved: true }); }];
  for (const change of descriptorCandidates) {
    const descriptor = clone(original); change(descriptor);
    assert.throws(() => parseTextReferenceRemoved("{}", value, descriptor), invalid);
  }
  assert.equal(touched, 0);
});

test("pure removal checks supplied bytes shape only and cannot fetch, hash, render, persist or delete Artifacts", () => {
  const value = baseline(); value.contents[1].text = "Supplied bytes are not independently rehashed here";
  const keys = ["fetch", "document", "localStorage", "sessionStorage", "crypto"], originals = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  try {
    for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true, get() { throw Error("forbidden I/O or hash"); } });
    const descriptor = prepareTextReferenceRemoval(value, 1);
    assert.deepEqual(parseTextReferenceRemoved(raw(receipt(value, descriptor)), value, descriptor), receipt(value, descriptor));
    assert.ok(!raw(descriptor).includes(value.contents[1].text));
  } finally {
    for (const [key, property] of originals) {
      if (property) Object.defineProperty(globalThis, key, property); else delete globalThis[key];
    }
  }
});

test("existing metadata APIs still forbid removing or changing pins through a metadata save", () => {
  const value = baseline(), removal = prepareTextReferenceRemoval(value, 1);
  assert.throws(() => prepareMetadataSave(value, { title: value.task.title,
    items: removal.body.manifest.payload.map(({ filename, language }) => ({ filename, language })) }), { message: "taskMetadata.invalid" });
  const metadataShape = { task_id: removal.task_id, body: removal.body };
  assert.throws(() => parseMetadataSaved(raw(receipt(value, removal)), value, metadataShape), { message: "taskMetadata.invalid" });
});
