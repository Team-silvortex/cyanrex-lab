import assert from "node:assert/strict";
import test from "node:test";
import * as contract from "../../engine/src/bin/cyanrex-platform/session_ui/task-contract.js";

const id = n => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const workspace = { authority_id: id(1), workspace_id: id(2) };
const owner = { authority_id: id(1), principal_id: id(3) };
const title = "  讨论提纲 😀 · code is optional  ";
const stamp = "2026-12-02T01:02:03.123456789Z";
const invalid = { message: "taskCreate.invalid" };
const clone = value => structuredClone(value);
const wire = value => JSON.stringify(value);
const prepare = (...args) => contract.prepareEmptyTaskCreate(...args);
const parse = (...args) => contract.parseEmptyTaskCreated(...args);
function receipt(descriptor = prepare(id(10), title)) {
  return { schema_version: 1, task: { schema_version: 1,
    reference: { workspace: clone(workspace), task_id: descriptor.task_id }, owner: clone(owner),
    title: descriptor.body.title, definition: null, input_refs: [], status: "draft", revision: 1,
    created_at: stamp, updated_at: stamp },
  manifest: { schema_version: 1, title: descriptor.body.title, payload: [] } };
}
function frozen(value) {
  if (!value || typeof value !== "object") return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}

test("creation prepares only one supplied identifier and exact title without inventing scope or owner", () => {
  const descriptor = prepare(id(10), title);
  assert.deepEqual(descriptor, { task_id: id(10), body: { schema_version: 1, task_id: id(10), title },
    workspace: null, owner: null });
  frozen(descriptor);
  assert.throws(() => { descriptor.body.title = "substitution"; }, TypeError);
  assert.ok(!Object.hasOwn(descriptor.body, "payload") && !Object.hasOwn(descriptor.body, "owner"));
});

test("known workspace and owner are independent optional frozen comparisons, never outbound authority", () => {
  for (const [selectedScope, selectedOwner] of [[workspace, null], [null, owner], [workspace, owner]]) {
    const scopeInput = clone(selectedScope), ownerInput = clone(selectedOwner);
    const descriptor = prepare(id(10), title, scopeInput, ownerInput), before = clone(descriptor);
    if (scopeInput) scopeInput.workspace_id = id(8);
    if (ownerInput) ownerInput.principal_id = id(9);
    assert.deepEqual(descriptor, before); frozen(descriptor);
    assert.deepEqual(Object.keys(descriptor.body), ["schema_version", "task_id", "title"]);
    assert.deepEqual(parse(wire(receipt(descriptor)), descriptor), receipt(descriptor));
  }
});

test("identifier and title validation preserves exact Unicode and rejects unsafe or oversized input", () => {
  assert.equal(prepare(id(10), "😀".repeat(64)).body.title, "😀".repeat(64));
  for (const value of [null, 10, "", id(10).toUpperCase().replace(/a$/, "A"),
    "00000000-0000-0000-0000-000000000000", id(10) + "\n", id(10) + "/", " " + id(10)])
    assert.throws(() => prepare(value, title), invalid);
  for (const value of [undefined, null, 1, "", " \u2003 ", "line\n", "line\t", "x\x7f", "x\x85",
    "\ud800", "\udfff", "😀".repeat(64) + "x", "é".repeat(129)])
    assert.throws(() => prepare(id(10), value), invalid);
});

test("scope and owner snapshots reject wrong shapes, identifiers and inconsistent authorities", () => {
  const scopeInputs = [{}, { ...workspace, extra: true }, { authority_id: id(1) },
    { ...workspace, workspace_id: "invalid" }, { ...workspace, authority_id: null }, []];
  for (const value of scopeInputs) assert.throws(() => prepare(id(10), title, value), invalid);
  const ownerInputs = [{}, { ...owner, extra: true }, { principal_id: id(3) },
    { ...owner, principal_id: "00000000-0000-0000-0000-000000000000" }, []];
  for (const value of ownerInputs) assert.throws(() => prepare(id(10), title, null, value), invalid);
  assert.throws(() => prepare(id(10), title, workspace, { ...owner, authority_id: id(9) }), invalid);
});

test("creation confirmation returns a deeply frozen empty Task receipt without a content-read projection", () => {
  const descriptor = prepare(id(10), title), expected = receipt(descriptor);
  const result = parse(wire(expected), descriptor);
  assert.deepEqual(result, expected); frozen(result);
  assert.deepEqual(Object.keys(result), ["schema_version", "task", "manifest"]);
  for (const key of ["contents", "authenticated", "committed", "permission", "retry"])
    assert.equal(Object.hasOwn(result, key), false);
});

test("confirmation requires the exact identifier and title, empty manual Draft, first revision and equal timestamps", () => {
  const descriptor = prepare(id(10), title);
  const mutations = [value => { value.schema_version = 2; }, value => { value.task.schema_version = 2; },
    value => { value.task.reference.task_id = id(11); }, value => { value.task.title = "another"; },
    value => { value.manifest.title = "another"; },
    value => { value.task.title = value.manifest.title = "another"; },
    value => { value.task.definition = {}; }, value => { value.task.status = "ready"; },
    value => { value.task.revision = 0; }, value => { value.task.revision = 2; },
    value => { value.task.input_refs = [{}]; }, value => { value.manifest.payload = [{}]; },
    value => { value.manifest.schema_version = 2; }, value => { value.task.updated_at = "2026-12-02T01:02:04Z"; },
    value => { value.task.created_at = value.task.updated_at = "2026-02-30T00:00:00Z"; },
    value => { value.task.created_at = value.task.updated_at = "2026-12-02"; },
    value => { value.task.owner.authority_id = id(8); },
    value => { value.task.owner.principal_id = "00000000-0000-0000-0000-000000000000"; }];
  for (const change of mutations) {
    const value = receipt(descriptor); change(value);
    assert.throws(() => parse(wire(value), descriptor), invalid);
  }
});

test("every receipt object rejects extra or missing fields, including full GET contents", () => {
  const descriptor = prepare(id(10), title);
  const paths = [[], ["task"], ["manifest"], ["task", "reference"], ["task", "reference", "workspace"], ["task", "owner"]];
  for (const path of paths) {
    const sample = path.reduce((value, key) => value[key], receipt(descriptor));
    for (const key of [null, ...Object.keys(sample)]) {
      const value = receipt(descriptor), selected = path.reduce((value, key) => value[key], value);
      if (key === null) selected.extra = true; else delete selected[key];
      assert.throws(() => parse(wire(value), descriptor), invalid);
    }
  }
  const value = receipt(descriptor); value.contents = [];
  assert.throws(() => parse(wire(value), descriptor), invalid);
});

test("known workspace and owner require exact agreement while absent comparisons stay absent", () => {
  const descriptor = prepare(id(10), title, workspace, owner);
  for (const change of [value => { value.task.reference.workspace.workspace_id = id(8); },
    value => { value.task.owner.principal_id = id(9); }, value => {
      value.task.reference.workspace.authority_id = value.task.owner.authority_id = id(7);
    }]) {
    const value = receipt(descriptor); change(value);
    assert.throws(() => parse(wire(value), descriptor), invalid);
  }
  const unknown = prepare(id(10), title), response = receipt(unknown);
  response.task.owner.principal_id = id(9); response.task.reference.workspace.workspace_id = id(8);
  assert.deepEqual(parse(wire(response), unknown), response);
  assert.equal(unknown.workspace, null); assert.equal(unknown.owner, null);
});

test("the descriptor is independently revalidated before accepting any matching response", () => {
  const original = prepare(id(10), title, workspace, owner);
  const mutations = [value => { value.task_id = id(11); }, value => { value.body.task_id = id(11); },
    value => { value.body.schema_version = 2; }, value => { value.body.owner = owner; },
    value => { value.body.title = ""; }, value => { value.body.title = "\ud800"; },
    value => { value.extra = true; }, value => { delete value.workspace; }, value => { delete value.owner; },
    value => { value.workspace.extra = true; }, value => { value.owner.extra = true; },
    value => { value.owner.authority_id = id(8); }];
  for (const change of mutations) {
    const value = clone(original); change(value);
    assert.throws(() => parse(wire(receipt(original)), value), invalid);
  }
  assert.deepEqual(parse(wire(receipt(original)), clone(original)), receipt(original));
});

test("descriptor and comparison accessors, symbols and prototypes are rejected without running getters", () => {
  let touched = 0;
  const getter = object => Object.defineProperty(object, Object.keys(object)[0], {
    enumerable: true, get() { touched++; throw Error("untrusted getter"); } });
  for (const selected of [getter(clone(workspace)), Object.assign(Object.create({ inherited: true }), workspace),
    { ...workspace, [Symbol("extra")]: true }])
    assert.throws(() => prepare(id(10), title, selected), invalid);
  assert.throws(() => prepare(id(10), title, null, getter(clone(owner))), invalid);
  const original = prepare(id(10), title, workspace, owner), response = wire(receipt(original));
  for (const path of [[], ["body"], ["workspace"], ["owner"]]) {
    const value = clone(original); getter(path.reduce((value, key) => value[key], value));
    assert.throws(() => parse(response, value), invalid);
  }
  for (const value of [{ ...original, [Symbol("extra")]: true },
    Object.assign(Object.create({ inherited: true }), original), null, []])
    assert.throws(() => parse(response, value), invalid);
  assert.equal(touched, 0);
});

test("raw confirmation rejects duplicate or escaped keys, unsafe numeric tokens and trailing input", () => {
  const descriptor = prepare(id(10), title), raw = wire(receipt(descriptor));
  for (const candidate of [raw.replace('"schema_version":1', '"schema_version":1,"schema_version":1'),
    raw.replace('"title":', '"ti\\u0074le":'),
    raw.replace('"principal_id":', `"principal_id":"${id(9)}","principal_id":`),
    ...["9007199254740992", "9007199254740993", "1.0", "1e0", "-0", "01"].map(token => raw.replace('"revision":1', `"revision":${token}`)),
    raw + "x", "null", "[]", "{}", raw.slice(0, -1)])
    assert.throws(() => parse(candidate, descriptor), invalid);
});

test("wire budgets are inclusive and reject oversized, deep or excessive-token input before JSON allocation", () => {
  const descriptor = prepare(id(10), title), value = receipt(descriptor), raw = wire(value);
  const exact = raw + " ".repeat(128 * 1024 - Buffer.byteLength(raw));
  assert.deepEqual(parse(exact, descriptor), value);
  const original = JSON.parse; let calls = 0;
  JSON.parse = function(...args) { calls++; return original.apply(this, args); };
  try {
    for (const candidate of [exact + " ", exact + "é", "[".repeat(40) + "0" + "]".repeat(40),
      "{" + Array.from({ length: 4097 }, (_, index) => `"x${index}":0`).join(",") + "}"])
      assert.throws(() => parse(candidate, descriptor), invalid);
    assert.equal(calls, 0);
  } finally { JSON.parse = original; }
});

test("preparation and parsing neither generate identifiers nor read clocks, network, browser or storage", () => {
  const keys = ["fetch", "document", "localStorage", "sessionStorage", "crypto", "Date"];
  const originals = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  // Timestamp syntax uses Date.parse, not a current-time sample; keep only that static capability.
  const ActualDate = Date;
  try {
    for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true,
      get() { if (key === "Date") return class extends ActualDate {
        constructor(...args) { if (!args.length) throw Error("clock lookup forbidden"); super(...args); }
        static now() { throw Error("clock lookup forbidden"); }
      }; throw Error("I/O or random identifier generation forbidden"); } });
    const descriptor = prepare(id(10), title);
    assert.deepEqual(parse(wire(receipt(descriptor)), descriptor), receipt(descriptor));
  } finally {
    for (const [key, property] of originals) {
      if (property) Object.defineProperty(globalThis, key, property); else delete globalThis[key];
    }
  }
});
