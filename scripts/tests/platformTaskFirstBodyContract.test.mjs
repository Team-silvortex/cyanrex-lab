// Pure supplied-value planning only. HTTP status, current Session and GET provenance stay with the caller.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { prepareFirstBodySave, prepareBodySave, decodeSaveReceipt } from "../../engine/src/bin/cyanrex-platform/session_ui/body-contract.js";

const uuid = n => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const scope = { authority_id: uuid(1), workspace_id: uuid(2) };
const stamp = "2026-12-02T01:02:03.123456789Z";
const invalid = { message: "taskSave.invalid" };
const clone = value => structuredClone(value);
const digest = text => createHash("sha256").update(text, "utf8").digest("hex");
const guard = revision => ({ generation: 2, revision: revision ?? 1, contextEpoch: 3 });
const allocations = () => [{ artifact_id: uuid(300), revision_id: uuid(400) }];
const edits = (text = "讨论\r\n한국어 café 😀\t\r\n") => ({ title: "Renamed discussion",
  items: [{ filename: "notes.md", language: "future-notes+v9", text }] });
function snapshot(texts = []) {
  const payload = texts.map((text, index) => ({ kind: "text", filename: "existing.txt", language: "plaintext",
    artifact: { workspace: clone(scope), artifact_id: uuid(100 + index), revision_id: uuid(200 + index), sha256: digest(text) } }));
  return { schema_version: 1, task: { schema_version: 1,
    reference: { workspace: clone(scope), task_id: uuid(3) },
    owner: { authority_id: scope.authority_id, principal_id: uuid(4) }, title: "Original discussion",
    definition: null, input_refs: payload.map(item => clone(item.artifact)), status: "draft", revision: 1,
    created_at: stamp, updated_at: stamp },
  manifest: { schema_version: 1, title: "Original discussion", payload },
  contents: payload.map((item, index) => ({ artifact: clone(item.artifact), text: texts[index] })) };
}
const prepare = (value = snapshot(), input = edits(), selected = guard(value.task.revision), targets = allocations()) =>
  prepareFirstBodySave(value, input, selected, targets);
const decoded = value => decodeSaveReceipt(JSON.stringify(value));
function publication(step) {
  const original = step.body.expected;
  return { schema_version: 1, artifact: { schema_version: 1,
    reference: { workspace: clone(original.task.reference.workspace), artifact_id: step.body.artifact_id,
      revision_id: step.body.revision_id, sha256: digest(step.body.text) },
    owner: clone(original.task.owner), sequence: 1, parent: null, kind: "cyanrex.task-text",
    title: original.task.title, media_type: "text/plain", byte_length: Buffer.byteLength(step.body.text), created_at: stamp } };
}
function replacement(step, value = snapshot()) {
  return { schema_version: 1, task: { ...clone(value.task), title: step.body.manifest.title,
    input_refs: step.body.manifest.payload.map(item => clone(item.artifact)), revision: value.task.revision + 1,
    updated_at: "2026-12-02T01:02:04.987654321Z" }, manifest: clone(step.body.manifest) };
}
function frozen(value) {
  if (!value || typeof value !== "object") return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}
async function published(value = snapshot(), input = edits()) {
  const attempt = await prepare(value, input), step = attempt.next(guard(value.task.revision));
  const receipt = decoded(publication(step));
  assert.equal(attempt.confirm(step, receipt, guard(value.task.revision)), true);
  return { attempt, step, receipt, next: attempt.next(guard(value.task.revision)) };
}

test("one first-body publication pins the complete empty baseline and original title before separate replacement", async () => {
  const value = snapshot(), input = edits(), selected = guard();
  const attempt = await prepare(value, input), step = attempt.next(selected);
  assert.deepEqual(step, { kind: "publish", index: 0, task_id: value.task.reference.task_id,
    body: { schema_version: 1, expected: { task: value.task, manifest: value.manifest },
      ...allocations()[0], text: input.items[0].text } });
  assert.deepEqual(Object.keys(step.body).sort(), ["artifact_id", "expected", "revision_id", "schema_version", "text"]);
  frozen(step); assert.equal(attempt.progress().taskConfirmed, false);
  const receipt = decoded(publication(step));
  assert.equal(receipt.artifact.title, value.task.title);
  assert.notEqual(receipt.artifact.title, input.title);
  assert.equal(attempt.confirm(step, receipt, selected), true);
  const next = attempt.next(selected);
  assert.deepEqual(next, { kind: "replace", task_id: value.task.reference.task_id,
    body: { schema_version: 1, expected_revision: 1,
      manifest: { schema_version: 1, title: input.title, payload: [{ kind: "text", filename: input.items[0].filename,
        language: input.items[0].language, artifact: receipt.artifact.reference }] } } });
  frozen(next); assert.equal(attempt.progress().confirmedArtifacts, 1);
  assert.equal(attempt.progress().taskConfirmed, false);
  assert.equal(attempt.confirm(next, decoded(replacement(next)), selected), true);
  assert.deepEqual(attempt.progress(), { state: "complete", confirmedArtifacts: 1, taskConfirmed: true, pending: null, reason: null });
  assert.equal(attempt.next(selected), null);
});

for (const [name, text] of [["empty", ""], ["CRLF and mixed endings", "alpha\r\nbeta\rgamma\n"],
  ["Unicode and inert markup", "合作😀 café 한국어\t<script>inert()</script>"]]) {
  test(`the first ${name} text keeps exact bytes, labels and allocated references`, async () => {
    const value = snapshot(), input = edits(text), { attempt, step, receipt, next } = await published(value, input);
    assert.equal(step.body.text, text); assert.equal(receipt.artifact.byte_length, Buffer.byteLength(text));
    assert.equal(receipt.artifact.reference.sha256, digest(text));
    assert.equal(next.body.manifest.payload.length, 1);
    assert.deepEqual(next.body.manifest.payload[0].artifact, receipt.artifact.reference);
    assert.equal(attempt.confirm(next, decoded(replacement(next)), guard()), true);
  });
}

test("the inclusive 256KiB UTF-8 text boundary also counts escaping in the existing POST envelope", async () => {
  for (const text of ["😀".repeat(64 * 1024), "\\".repeat(256 * 1024)]) {
    const { attempt, step, receipt, next } = await published(snapshot(), edits(text));
    assert.equal(Buffer.byteLength(text), 256 * 1024);
    assert.ok(Buffer.byteLength(JSON.stringify(step.body)) <= 2 * 1024 * 1024);
    assert.equal(receipt.artifact.reference.sha256, digest(text));
    assert.equal(attempt.confirm(next, decoded(replacement(next)), guard()), true);
  }
});

test("oversized or invalid text fails before hashing and no local identity reaches the server descriptor", async t => {
  let hashes = 0;
  t.mock.method(crypto.subtle, "digest", async () => { hashes++; throw Error("invalid text reached hashing"); });
  for (const text of ["x".repeat(256 * 1024 + 1), "😀".repeat(64 * 1024) + "x", "\ud800", "\udfff", "x\0", "x\x85"])
    await assert.rejects(prepare(snapshot(), edits(text)), invalid);
  assert.equal(hashes, 0);
});

test("an empty Draft at another observed revision keeps that original revision for PUT", async () => {
  for (const revision of [2, 7, Number.MAX_SAFE_INTEGER - 1]) {
    const value = snapshot(); value.task.revision = revision;
    const { attempt, step, next } = await published(value);
    assert.equal(step.body.expected.task.revision, revision);
    assert.equal(next.body.expected_revision, revision);
    assert.equal(attempt.confirm(next, decoded(replacement(next, value)), guard(revision)), true);
  }
});

test("zero or multiple new items are rejected without widening the old fixed-slot bridge", async () => {
  const value = snapshot();
  for (const items of [[], [edits().items[0], edits().items[0]], Array(33).fill(edits().items[0])])
    await assert.rejects(prepare(value, { ...edits(), items }), invalid);
  await assert.rejects(prepareBodySave(value, edits(), guard(), allocations()), invalid);
  const existing = snapshot(["old"]), input = edits("changed");
  await assert.rejects(prepare(existing, input), invalid);
  const fixed = await prepareBodySave(existing, input, guard(), allocations());
  assert.equal(fixed.next(guard()).body.text, "changed");
});

test("nonempty baseline refs, manifest or contents never become a first-body target", async () => {
  await assert.rejects(prepare(snapshot([""])), invalid);
  const nonempty = snapshot(["old"]);
  for (const change of [value => { value.task.input_refs = clone(nonempty.task.input_refs); },
    value => { value.manifest.payload = clone(nonempty.manifest.payload); },
    value => { value.contents = clone(nonempty.contents); }]) {
    const value = snapshot(); change(value);
    await assert.rejects(prepare(value), invalid);
  }
});

test("a full read snapshot remains mandatory and every snapshot object rejects missing or extra fields", async () => {
  const paths = [[], ["task"], ["task", "reference"], ["task", "reference", "workspace"], ["task", "owner"], ["manifest"]];
  for (const path of paths) {
    const sample = path.reduce((value, key) => value[key], snapshot());
    for (const key of [null, ...Object.keys(sample)]) {
      const value = snapshot(), object = path.reduce((value, key) => value[key], value);
      if (key === null) object.extra = true; else delete object[key];
      await assert.rejects(prepare(value, edits(), guard()), invalid);
    }
  }
  const receipt = snapshot(); delete receipt.contents;
  await assert.rejects(prepare(receipt), invalid);
});

test("first-body snapshots retain schema, manual Draft, title, scope, timestamp and revision validation", async () => {
  const mutations = [value => { value.schema_version = 2; }, value => { value.task.schema_version = 2; },
    value => { value.task.definition = {}; }, value => { value.task.title = "mismatched"; },
    ...["ready", "in_progress", "blocked", "in_review", "cancelled", "accepted"].map(status => value => { value.task.status = status; }),
    value => { value.task.owner.authority_id = uuid(99); }, value => { value.task.reference.task_id = "00000000-0000-0000-0000-000000000000"; },
    value => { value.task.reference.workspace.workspace_id = "invalid"; },
    value => { value.task.revision = 0; }, value => { value.task.revision = Number.MAX_SAFE_INTEGER; },
    value => { value.task.created_at = "2026-02-30T00:00:00Z"; }, value => { value.task.updated_at = "2026-12-02"; }];
  for (const change of mutations) {
    const value = snapshot(); change(value);
    await assert.rejects(prepare(value, edits(), guard()), invalid);
  }
});

test("new item records reject missing fields and supplied identities instead of adopting them", async () => {
  for (const key of ["filename", "language", "text", "id", "revision", "artifact", "kind", "owner", "scope"]) {
    const input = edits();
    if (Object.hasOwn(input.items[0], key)) delete input.items[0][key]; else input.items[0][key] = uuid(999);
    await assert.rejects(prepare(snapshot(), input), invalid);
  }
  for (const change of [input => { delete input.title; }, input => { delete input.items; },
    input => { input.owner = uuid(999); }, input => { input.task_id = uuid(999); }, input => { input.contents = []; }]) {
    const input = edits(); change(input); await assert.rejects(prepare(snapshot(), input), invalid);
  }
});

test("title, filename and inert language limits preserve valid Unicode and future language hints", async () => {
  const input = edits(); input.title = "😀".repeat(64);
  input.items[0].filename = "😀".repeat(64); input.items[0].language = "a".repeat(64);
  const { next } = await published(snapshot(), input);
  assert.equal(next.body.manifest.title, input.title);
  assert.equal(next.body.manifest.payload[0].filename, input.items[0].filename);
  for (const change of [input => { input.title = " \u2003 "; }, input => { input.title = "😀".repeat(64) + "x"; },
    input => { input.title = "line\n"; }, input => { input.items[0].filename += "x"; },
    ...["", ".", "..", "../x", "dir\\x", "x\n"].map(filename => input => { input.items[0].filename = filename; }),
    ...["", "Rust", "-first", "with space", "a".repeat(65)].map(language => input => { input.items[0].language = language; })]) {
    const bad = clone(input); change(bad); await assert.rejects(prepare(snapshot(), bad), invalid);
  }
});

test("exactly one canonical allocation is required, separate from Task and local slot identities", async () => {
  for (const targets of [[], [...allocations(), ...allocations()], [{ artifact_id: "slot-0", revision_id: uuid(400) }],
    [{ artifact_id: "00000000-0000-0000-0000-000000000000", revision_id: uuid(400) }], [{ artifact_id: uuid(300), revision_id: "slot-0" }],
    [{ ...allocations()[0], owner: uuid(999) }]])
    await assert.rejects(prepare(snapshot(), edits(), guard(), targets), invalid);
  const attempt = await prepare(), step = attempt.next(guard());
  assert.equal(step.body.artifact_id, allocations()[0].artifact_id);
  assert.equal(step.body.revision_id, allocations()[0].revision_id);
  assert.notEqual(step.body.artifact_id, step.task_id);
  assert.ok(!JSON.stringify(step).includes("slot-0"));
});

test("all inputs are owned before the first async digest without freezing the caller", async () => {
  const value = snapshot(), input = edits(), selected = guard(), targets = allocations();
  const original = clone(value), wanted = clone(input), wantedTargets = clone(targets);
  const promise = prepare(value, input, selected, targets);
  value.task.reference.task_id = uuid(999); value.task.owner.principal_id = uuid(999);
  value.task.title = "outside"; value.task.revision = 999; value.manifest.title = "outside";
  value.manifest.payload.push(snapshot(["old"]).manifest.payload[0]); value.contents.push({});
  input.title = "outside"; input.items[0].filename = "outside"; input.items[0].text = "outside";
  input.items.push(clone(input.items[0])); selected.contextEpoch = 999;
  targets[0].artifact_id = uuid(999); targets.push(clone(targets[0]));
  const attempt = await promise, step = attempt.next(guard()); frozen(step);
  assert.deepEqual(step.body.expected, { task: original.task, manifest: original.manifest });
  assert.equal(step.body.text, wanted.items[0].text); assert.equal(step.body.artifact_id, wantedTargets[0].artifact_id);
  for (const object of [value, input, targets, selected]) assert.equal(Object.isFrozen(object), false);
  assert.equal(attempt.confirm(step, decoded(publication(step)), guard()), true);
  const next = attempt.next(guard()); assert.equal(next.body.manifest.title, wanted.title);
  assert.equal(next.body.manifest.payload[0].filename, wanted.items[0].filename);
});

test("accessors, prototype fields, symbols, sparse arrays and custom hooks never execute", async () => {
  let touched = 0;
  const getter = object => Object.defineProperty(object, Object.keys(object)[0], {
    enumerable: true, get() { touched++; throw Error("untrusted getter"); } });
  for (const path of [[], ["task"], ["task", "reference"], ["task", "reference", "workspace"], ["task", "owner"], ["manifest"]]) {
    const value = snapshot(); getter(path.reduce((value, key) => value[key], value));
    await assert.rejects(prepare(value, edits(), guard()), invalid);
  }
  for (const path of [[], ["items", 0]]) {
    const input = edits(); getter(path.reduce((value, key) => value[key], input));
    await assert.rejects(prepare(snapshot(), input), invalid);
  }
  const inputs = [];
  const sparse = edits(); delete sparse.items[0]; inputs.push(sparse);
  const symbolic = edits(); symbolic[Symbol("extra")] = true; inputs.push(symbolic);
  inputs.push(Object.assign(Object.create({ inherited: true }), edits()));
  const hook = edits(); hook.items.toJSON = () => { touched++; return []; }; inputs.push(hook);
  const iterator = edits(); iterator.items[Symbol.iterator] = () => { touched++; return [][Symbol.iterator](); }; inputs.push(iterator);
  for (const input of inputs) await assert.rejects(prepare(snapshot(), input), invalid);
  for (const key of ["input_refs", "payload", "contents"]) {
    const value = snapshot(), parent = key === "input_refs" ? value.task : key === "payload" ? value.manifest : value;
    parent[key].toJSON = () => { touched++; return []; };
    await assert.rejects(prepare(value), invalid);
  }
  const badGuard = getter(guard()), badAllocation = getter(allocations()[0]);
  await assert.rejects(prepare(snapshot(), edits(), badGuard), invalid);
  await assert.rejects(prepare(snapshot(), edits(), guard(), [badAllocation]), invalid);
  assert.equal(touched, 0);
});

test("one-shot handoff and exact step identity survive the reused first-body planner", async () => {
  const attempt = await prepare(), step = attempt.next(guard());
  assert.throws(() => attempt.next(guard()), { message: "taskSave.busy" });
  const receipt = decoded(publication(step));
  assert.equal(attempt.confirm(clone(step), receipt, guard()), false);
  assert.equal(attempt.confirm(step, receipt, guard()), true);
  assert.equal(attempt.confirm(step, receipt, guard()), false);
  assert.throws(() => { receipt.artifact.reference.artifact_id = uuid(999); }, TypeError);
});

test("publication receipt mismatches stop before PUT and cannot be replaced by a late valid receipt", async () => {
  for (const change of [value => { value.schema_version = 2; }, value => { value.artifact.title = edits().title; },
    value => { value.artifact.reference.artifact_id = uuid(999); }, value => { value.artifact.reference.revision_id = uuid(999); },
    value => { value.artifact.reference.sha256 = "0".repeat(64); },
    value => { value.artifact.reference.workspace.workspace_id = uuid(999); },
    value => { value.artifact.owner.principal_id = uuid(999); }, value => { value.artifact.byte_length++; },
    value => { value.artifact.sequence = 2; }, value => { value.artifact.parent = {}; },
    value => { value.artifact.kind = "other"; }, value => { value.artifact.media_type = "text/html"; },
    value => { value.artifact.created_at = "2026-02-30T00:00:00Z"; }, value => { value.status = 201; }]) {
    const attempt = await prepare(), step = attempt.next(guard()), response = publication(step); change(response);
    assert.equal(attempt.confirm(step, decoded(response), guard()), false);
    assert.equal(attempt.progress().reason, "invalid_confirmation");
    assert.equal(attempt.progress().confirmedArtifacts, 0);
    assert.equal(attempt.confirm(step, decoded(publication(step)), guard()), false);
    assert.equal(attempt.next(guard()), null);
  }
});

test("replacement receipt requires the exact new pin, title, owner, target and next revision", async () => {
  for (const change of [value => { value.task.reference.task_id = uuid(999); }, value => { value.task.owner.principal_id = uuid(999); },
    value => { value.task.reference.workspace.workspace_id = uuid(999); }, value => { value.task.revision = 1; },
    value => { value.task.revision = 3; }, value => { value.task.status = "ready"; }, value => { value.task.definition = {}; },
    value => { value.task.created_at = "2026-12-02T01:02:00Z"; },
    value => { value.task.title = value.manifest.title = "another"; }, value => { value.manifest.payload = []; },
    value => { value.manifest.payload[0].artifact.artifact_id = uuid(999); }, value => { value.contents = []; },
    value => { value.status = 200; }]) {
    const { attempt, next } = await published(), response = replacement(next); change(response);
    assert.equal(attempt.confirm(next, decoded(response), guard()), false);
    assert.equal(attempt.progress().confirmedArtifacts, 1); assert.equal(attempt.progress().taskConfirmed, false);
    assert.equal(attempt.confirm(next, decoded(replacement(next)), guard()), false);
    assert.equal(attempt.next(guard()), null);
  }
});

test("raw acknowledgements retain duplicate-key, escaped-key and exact numeric rejection", async () => {
  const attempt = await prepare(), step = attempt.next(guard()), raw = JSON.stringify(publication(step));
  for (const candidate of [raw.replace('"schema_version":1', '"schema_version":1,"schema_version":1'),
    raw.replace('"title":', '"ti\\u0074le":'), raw.replace('"sequence":1', '"sequence":1e0'),
    raw.replace('"sequence":1', '"sequence":9007199254740993'), raw + "x"])
    assert.throws(() => decodeSaveReceipt(candidate), invalid);
  assert.equal(attempt.progress().state, "pending");
});

for (const field of ["generation", "revision", "contextEpoch"]) {
  test(`a stale ${field} before or after handoff cannot advance the first-body attempt`, async () => {
    const changed = { ...guard(), [field]: guard()[field] + 1 };
    const before = await prepare(); assert.equal(before.next(changed), null);
    const after = await prepare(), step = after.next(guard());
    assert.equal(after.confirm(step, decoded(publication(step)), changed), false);
    assert.equal(after.progress().reason, "stale"); assert.equal(after.next(guard()), null);
  });
}

for (const reason of ["unconfirmed", "conflict", "cancelled", "stale"]) {
  test(`${reason} keeps first-body publication and Task confirmation separate without replay`, async () => {
    const before = await prepare(), first = before.next(guard()); before.stop(reason);
    assert.equal(before.confirm(first, decoded(publication(first)), guard()), false);
    assert.equal(before.next(guard()), null); assert.equal(before.progress().confirmedArtifacts, 0);
    const { attempt, next } = await published(); attempt.stop(reason);
    assert.equal(attempt.progress().confirmedArtifacts, 1); assert.equal(attempt.progress().taskConfirmed, false);
    assert.equal(attempt.confirm(next, decoded(replacement(next)), guard()), false);
    assert.equal(attempt.next(guard()), null);
  });
}

test("pure first-body planning and body-free progress read no network, DOM, credentials or storage", async () => {
  const names = ["fetch", "document", "localStorage", "sessionStorage", "WebSocket"];
  const originals = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  try {
    for (const name of names) Object.defineProperty(globalThis, name, {
      configurable: true, get() { throw Error(`forbidden I/O: ${name}`); },
    });
    const { attempt, next } = await published(), progress = attempt.progress(); frozen(progress);
    for (const field of ["text", "body", "manifest", "expected", "owner", "cookie", "token"])
      assert.equal(Object.hasOwn(progress.pending, field), false);
    assert.equal(attempt.confirm(next, decoded(replacement(next)), guard()), true);
    assert.equal(attempt.progress().taskConfirmed, true);
  } finally {
    for (const [name, property] of originals) {
      if (property) Object.defineProperty(globalThis, name, property); else delete globalThis[name];
    }
  }
});
