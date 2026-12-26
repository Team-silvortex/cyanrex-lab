// Pure append planning; HTTP status, Session authority and server COMMIT are separate checks.
import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { allocations, artifactResponse, assertFrozen, assertProgress, baseline, clone, draft, guard,
  item, reference, taskResponse, uuid } from "./helpers/taskContentSaveFixtures.mjs";

const resolver = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.includes("/src/features/tasks/") && specifier.startsWith("./") && !/\.[a-z]+$/i.test(specifier))
    return nextResolve(new URL(`${specifier}.ts`, context.parentURL).href, context);
  return nextResolve(specifier, context);
} });
let api;
try { api = await import("../src/features/tasks/taskContentSave.ts"); }
finally { resolver.deregister(); }
const invalid = { message: "taskSave.invalid" };
function fixture(texts = ["Original\r\n合作 😀\r\n"]) {
  const prefix = texts.map((text, index) => item({ id: `old-${index}`, filename: `note-${index}.txt`, text }));
  const original = baseline(prefix.map((value, index) => ({ kind: "text", filename: value.filename,
    language: value.language, artifact: reference({ artifact_id: uuid(1000 + index), revision_id: uuid(2000 + index) }, value.text) })));
  return { original, source: draft([...prefix, item({ id: "append", filename: "新しい.md", language: "future-notes+v9", text: "" })]),
    selected: guard({ revision: original.task.revision }), targets: allocations(1) };
}
const prepare = f => api.prepareTaskBoundTextAppend(f.source, f.original, f.selected, f.targets);
function receipt(step) { return artifactResponse({ body: { ...step.body, title: step.body.expected.task.title } }); }
async function published(f = fixture()) {
  const attempt = await prepare(f), step = attempt.next(f.selected), response = receipt(step);
  assert.equal(attempt.confirm(step, response, f.selected), true);
  return { attempt, step, response, next: attempt.next(f.selected) };
}

test("append publishes only the tail item and retains every exact original binding in one separate PUT", async () => {
  assert.equal(typeof api.prepareTaskBoundTextAppend, "function");
  const f = fixture(["first\r\n", "同名資料😀"]), attempt = await prepare(f);
  assertProgress(attempt, {});
  const step = attempt.next(f.selected);
  assert.deepEqual(step, { kind: "publish", index: 0, task_id: f.original.task.reference.task_id,
    body: { schema_version: 1, expected: f.original, ...f.targets[0], text: "" } });
  assertFrozen(step); assert.equal(attempt.progress().confirmedArtifacts, 0);
  const response = receipt(step);
  assert.equal(response.artifact.title, f.original.task.title);
  assert.notEqual(response.artifact.title, f.source.title);
  assert.equal(attempt.confirm(step, response, f.selected), true);
  const next = attempt.next(f.selected);
  assert.deepEqual(next.body, { schema_version: 1, expected_revision: f.original.task.revision,
    manifest: { schema_version: 1, title: f.source.title, payload: [...f.original.manifest.payload,
      { kind: "text", filename: f.source.payload.at(-1).filename, language: f.source.payload.at(-1).language,
        artifact: response.artifact.reference }] } });
  assert.equal(attempt.progress().confirmedArtifacts, 1); assert.equal(attempt.progress().taskConfirmed, false);
  assert.equal(attempt.confirm(next, taskResponse(next, f.original), f.selected), true);
  assertProgress(attempt, { state: "complete", confirmedArtifacts: 1, taskConfirmed: true });
  assert.equal(attempt.next(f.selected), null);
});

test("legacy and whole-draft Task-bound factories retain their original publication behavior", async () => {
  const f = fixture();
  const whole = await api.prepareTaskBoundContentSave(f.source, f.original, f.selected, allocations(2));
  const first = whole.next(f.selected); assert.equal(first.body.text, f.source.payload[0].text);
  assert.equal(first.index, 0); assert.ok(Object.hasOwn(first.body, "expected"));
  const legacy = await api.prepareTaskContentSave(f.source, f.original, f.selected, allocations(2));
  const old = legacy.next(f.selected); assert.equal(old.body.text, f.source.payload[0].text);
  assert.equal(Object.hasOwn(old.body, "expected"), false);
});

test("append and replacement publish the same text against the same baseline but keep distinct manifests", async () => {
  const f = fixture(["first", "第二项"]);
  const tail = f.source.payload.at(-1);
  tail.text = "새 항목 😀\r\n";
  const append = await prepare(f);
  const replace = await api.prepareTaskBoundContentSave(draft([tail]), f.original, f.selected, f.targets);
  const appendStep = append.next(f.selected), replaceStep = replace.next(f.selected);
  assert.deepEqual(appendStep, replaceStep);
  assert.notEqual(appendStep, replaceStep);
  const verified = receipt(appendStep);
  assert.equal(append.confirm(appendStep, verified, f.selected), true);
  assert.equal(replace.confirm(replaceStep, verified, f.selected), true);
  const retained = append.next(f.selected).body.manifest.payload;
  const replaced = replace.next(f.selected).body.manifest.payload;
  assert.equal(replaced.length, 1);
  assert.deepEqual(retained, [...f.original.manifest.payload, ...replaced]);
});

test("append requires a nonempty prefix, one tail item and exactly one new allocation", async () => {
  for (const change of [f => { f.original = baseline(); f.source = draft([item()]); },
    f => { f.source.payload.pop(); }, f => { f.source.payload.push(item({ id: "extra" })); },
    f => { f.targets = []; }, f => { f.targets = allocations(2); },
    f => { f.original.task.revision = Number.MAX_SAFE_INTEGER; }]) {
    const f = fixture(); change(f); await assert.rejects(prepare(f), invalid);
  }
  const full = fixture(Array(32).fill("old")); await assert.rejects(prepare(full), invalid);
});

test("a 31-item prefix reaches 32 items without counting retained records as new confirmations", async () => {
  const f = fixture(Array(31).fill("")), { attempt, next } = await published(f);
  assert.equal(next.body.manifest.payload.length, 32);
  assert.deepEqual(next.body.manifest.payload.slice(0, 31), f.original.manifest.payload);
  assert.equal(attempt.progress().confirmedArtifacts, 1);
  assert.equal(attempt.confirm(next, taskResponse(next, f.original), f.selected), true);
});

test("prefix labels, order and exact bytes must match the original frozen Artifact pins", async () => {
  for (const change of [f => { f.source.payload[0].filename = "changed.txt"; },
    f => { f.source.payload[0].language = "markdown"; }, f => { f.source.payload[0].text += "x"; },
    f => { f.source.payload[0].text = f.source.payload[0].text.replaceAll("\r\n", "\n"); },
    f => { [f.source.payload[0], f.source.payload[1]] = [f.source.payload[1], f.source.payload[0]]; },
    f => { f.original.manifest.payload[0].artifact.sha256 = "0".repeat(64);
      f.original.task.input_refs[0].sha256 = "0".repeat(64); }]) {
    const f = fixture(["first\r\n", "second"]); change(f); await assert.rejects(prepare(f), invalid);
  }
});

test("allocated identities cannot reuse any original Artifact or revision coordinate", async () => {
  for (const allocationKey of ["artifact_id", "revision_id"]) for (const oldKey of ["artifact_id", "revision_id"]) {
    const f = fixture(); f.targets[0][allocationKey] = f.original.manifest.payload[0].artifact[oldKey];
    await assert.rejects(prepare(f), invalid);
  }
});

test("the entire escaped old-plus-new portable draft is bounded before hashing", async t => {
  let calls = 0;
  t.mock.method(crypto.subtle, "digest", async () => { calls++; throw Error("oversized draft reached hashing"); });
  const f = fixture(Array(31).fill("x".repeat(256 * 1024)));
  f.source.payload.at(-1).text = "x".repeat(256 * 1024);
  await assert.rejects(prepare(f), invalid);
  assert.equal(calls, 0);
});

test("the complete retained-plus-tail draft permits exactly 8MiB including all metadata", async () => {
  const f = fixture(Array(31).fill("x".repeat(256 * 1024)));
  f.source.payload.at(-1).text = "x".repeat(256 * 1024);
  const overhead = Buffer.byteLength(JSON.stringify(f.source)) - 8 * 1024 * 1024;
  f.source.payload.at(-1).text = f.source.payload.at(-1).text.slice(overhead);
  assert.equal(Buffer.byteLength(JSON.stringify(f.source)), 8 * 1024 * 1024);
  const { attempt, next } = await published(f);
  assert.equal(next.body.manifest.payload.length, 32);
  assert.equal(attempt.confirm(next, taskResponse(next, f.original), f.selected), true);
  f.source.payload.at(-1).text += "x";
  await assert.rejects(prepare(f), invalid);
});

test("empty, multilingual, CRLF and maximum-size tail text preserve exact bytes", async () => {
  for (const text of ["", "合作😀\r\n한국어\t", "😀".repeat(64 * 1024)]) {
    const f = fixture(); f.source.payload.at(-1).text = text;
    const { attempt, step, next } = await published(f); assert.equal(step.body.text, text);
    assert.equal(attempt.confirm(next, taskResponse(next, f.original), f.selected), true);
  }
  for (const text of ["x".repeat(256 * 1024 + 1), "\ud800", "x\0"]) {
    const f = fixture(); f.source.payload.at(-1).text = text; await assert.rejects(prepare(f), invalid);
  }
});

test("every caller value is captured before the first prefix digest yields", async () => {
  const f = fixture(), wanted = clone(f), pending = prepare(f);
  f.source.payload[0].text = "outside"; f.source.payload.at(-1).text = "outside"; f.source.title = "outside";
  f.original.manifest.payload[0].artifact.artifact_id = uuid(999); f.original.task.owner.principal_id = uuid(999);
  f.targets[0].artifact_id = uuid(999); f.selected.contextEpoch++;
  const attempt = await pending, step = attempt.next(wanted.selected);
  assert.deepEqual(step.body.expected, wanted.original); assert.equal(step.body.artifact_id, wanted.targets[0].artifact_id);
  assert.equal(step.body.text, wanted.source.payload.at(-1).text);
  assert.equal(attempt.confirm(step, receipt(step), wanted.selected), true);
  const next = attempt.next(wanted.selected); assert.deepEqual(next.body.manifest.payload.slice(0, -1), wanted.original.manifest.payload);
  assert.equal(next.body.manifest.title, wanted.source.title);
  assert.equal(Object.isFrozen(f.source), false); assertFrozen(next);
});

test("malformed manual baselines and caller hooks fail without running getters", async () => {
  for (const change of [f => { f.original.task.status = "ready"; }, f => { f.original.task.definition = {}; },
    f => { f.original.task.owner.authority_id = uuid(999); }, f => { f.original.task.input_refs = []; },
    f => { f.source.payload[0].artifact = f.original.manifest.payload[0].artifact; },
    f => { f.targets[0].extra = true; }]) {
    const f = fixture(); change(f); await assert.rejects(prepare(f), invalid);
  }
  let touched = 0;
  for (const select of [f => f.source.payload[0], f => f.original.task, f => f.targets[0], f => f.selected]) {
    const f = fixture(), object = select(f);
    Object.defineProperty(object, Object.keys(object)[0], { enumerable: true, get() { touched++; throw Error("getter"); } });
    await assert.rejects(prepare(f), invalid);
  }
  assert.equal(touched, 0);
});

test("step identity and publication receipt agreement cannot substitute old prefix IDs as new progress", async () => {
  const f = fixture(), attempt = await prepare(f), step = attempt.next(f.selected);
  assert.throws(() => attempt.next(f.selected), { message: "taskSave.busy" });
  assert.equal(attempt.confirm(clone(step), receipt(step), f.selected), false);
  const wrong = receipt(step); wrong.artifact.reference = clone(f.original.manifest.payload[0].artifact);
  assert.equal(attempt.confirm(step, wrong, f.selected), false);
  assert.equal(attempt.progress().reason, "invalid_confirmation");
  assert.equal(attempt.progress().confirmedArtifacts, 0); assert.equal(attempt.next(f.selected), null);
});

test("only the tail's exact allocated digest, owner, original title and length can confirm its publication", async () => {
  for (const change of [value => { value.artifact.reference.sha256 = "0".repeat(64); },
    value => { value.artifact.owner.principal_id = uuid(999); }, value => { value.artifact.title = "Updated collaboration task"; },
    value => { value.artifact.byte_length++; }]) {
    const f = fixture(), attempt = await prepare(f), step = attempt.next(f.selected), response = receipt(step); change(response);
    assert.equal(attempt.confirm(step, response, f.selected), false);
    assert.equal(attempt.progress().confirmedArtifacts, 0); assert.equal(attempt.next(f.selected), null);
  }
});

test("replacement confirmation compares the entire retained prefix and appended tail", async () => {
  for (const change of [value => { value.manifest.payload.shift(); },
    value => { value.manifest.payload[0].filename = "substituted.txt"; },
    value => { value.manifest.payload[0].artifact.artifact_id = uuid(999); },
    value => { value.manifest.payload.reverse(); }, value => { value.task.owner.principal_id = uuid(999); },
    value => { value.task.revision++; }]) {
    const f = fixture(), { attempt, next } = await published(f), response = taskResponse(next, f.original); change(response);
    assert.equal(attempt.confirm(next, response, f.selected), false);
    assert.equal(attempt.progress().confirmedArtifacts, 1); assert.equal(attempt.progress().taskConfirmed, false);
    assert.equal(attempt.next(f.selected), null);
  }
});

for (const field of ["generation", "revision", "contextEpoch"]) test(`append rejects stale ${field} across publication and replacement`, async () => {
  const f = fixture(), attempt = await prepare(f), step = attempt.next(f.selected), changed = { ...f.selected, [field]: f.selected[field] + 1 };
  assert.equal(attempt.confirm(step, receipt(step), changed), false); assert.equal(attempt.next(f.selected), null);
  const later = await published(f);
  assert.equal(later.attempt.confirm(later.next, taskResponse(later.next, f.original), changed), false);
  assert.equal(later.attempt.progress().confirmedArtifacts, 1);
});

for (const reason of ["unconfirmed", "conflict", "cancelled", "stale"]) test(`append ${reason} never replays or mistakes retained refs for a confirmed publication`, async () => {
  const f = fixture(), attempt = await prepare(f), step = attempt.next(f.selected); attempt.stop(reason);
  assert.equal(attempt.confirm(step, receipt(step), f.selected), false);
  assert.equal(attempt.progress().confirmedArtifacts, 0); assert.equal(attempt.next(f.selected), null);
  const later = await published(f); later.attempt.stop(reason);
  assert.equal(later.attempt.progress().confirmedArtifacts, 1); assert.equal(later.attempt.progress().taskConfirmed, false);
  assert.equal(later.attempt.confirm(later.next, taskResponse(later.next, f.original), f.selected), false);
  assert.equal(later.attempt.next(f.selected), null);
});
