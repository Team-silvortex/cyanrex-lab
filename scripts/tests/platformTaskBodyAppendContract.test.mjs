import assert from "node:assert/strict";
import test from "node:test";
import { prepareBodyAppend, prepareBodySave, prepareFirstBodySave, decodeSaveReceipt } from "../../engine/src/bin/cyanrex-platform/session_ui/body-contract.js";
import { allocations, artifactResponse, baseline, clone, guard, reference, taskResponse, uuid } from "../../frontend/tests/helpers/taskContentSaveFixtures.mjs";

const invalid = { message: "taskSave.invalid" };
function fixture(texts = ["Original\r\n合作 😀\r\n"]) {
  const payload = texts.map((text, index) => ({ kind: "text", filename: `note-${index}.txt`, language: "plaintext",
    artifact: reference({ artifact_id: uuid(1000 + index), revision_id: uuid(2000 + index) }, text) }));
  const original = baseline(payload);
  return { snapshot: { schema_version: 1, ...original, contents: payload.map((value, index) => ({ artifact: clone(value.artifact), text: texts[index] })) },
    edits: { title: "A renamed task", items: [...payload.map((value, index) => ({ filename: value.filename, language: value.language, text: texts[index] })),
      { filename: "new.txt", language: "future-notes+v9", text: "" }] },
    guard: guard({ revision: original.task.revision }), allocations: allocations(1) };
}
const prepare = f => prepareBodyAppend(f.snapshot, f.edits, f.guard, f.allocations);
const decoded = value => decodeSaveReceipt(JSON.stringify(value));

test("append bridge retains the complete checked prefix and publishes exactly the new tail", async () => {
  const f = fixture(["first\r\n", "second"]), attempt = await prepare(f), step = attempt.next(f.guard);
  assert.equal(step.index, 0); assert.equal(step.body.text, "");
  assert.deepEqual(step.body.expected, { task: f.snapshot.task, manifest: f.snapshot.manifest });
  const response = artifactResponse({ body: { ...step.body, title: f.snapshot.task.title } });
  assert.equal(attempt.confirm(step, decoded(response), f.guard), true);
  const next = attempt.next(f.guard);
  assert.deepEqual(next.body.manifest.payload.slice(0, -1), f.snapshot.manifest.payload);
  assert.equal(next.body.manifest.title, f.edits.title); assert.equal(next.body.manifest.payload.length, 3);
  assert.equal(attempt.confirm(next, decoded(taskResponse(next, f.snapshot)), f.guard), true);
  assert.equal(attempt.progress().confirmedArtifacts, 1); assert.equal(attempt.progress().taskConfirmed, true);
});

test("append does not widen first-body or fixed-slot contracts", async () => {
  const f = fixture();
  await assert.rejects(prepareBodySave(f.snapshot, f.edits, f.guard, f.allocations), invalid);
  await assert.rejects(prepareFirstBodySave(f.snapshot, f.edits, f.guard, f.allocations), invalid);
  await assert.rejects(prepare(fixture([])), invalid);
  for (const change of [f => { f.edits.items.pop(); }, f => { f.edits.items.push(clone(f.edits.items.at(-1))); },
    f => { f.allocations = allocations(2); }]) {
    const f = fixture(); change(f); await assert.rejects(prepare(f), invalid);
  }
});

test("prefix text must exactly equal the checked local snapshot even if its digest claim was changed consistently", async () => {
  const f = fixture(); f.edits.items[0].text = "substitution";
  const pin = reference({ artifact_id: uuid(1000), revision_id: uuid(2000) }, "substitution");
  f.snapshot.manifest.payload[0].artifact = clone(pin); f.snapshot.task.input_refs[0] = clone(pin);
  f.snapshot.contents[0].artifact = clone(pin);
  await assert.rejects(prepare(f), invalid);
});

test("prefix labels, order and CRLF bytes cannot be edited during an append", async () => {
  for (const change of [f => { f.edits.items[0].filename = "changed.txt"; },
    f => { f.edits.items[0].language = "markdown"; }, f => { f.edits.items[0].text += "x"; },
    f => { f.edits.items[0].text = f.edits.items[0].text.replaceAll("\r\n", "\n"); },
    f => { [f.edits.items[0], f.edits.items[1]] = [f.edits.items[1], f.edits.items[0]]; }]) {
    const f = fixture(["first\r\n", "second"]); change(f); await assert.rejects(prepare(f), invalid);
  }
});

test("a complete manual Draft read is required, never a receipt, metadata row or partial old contents", async () => {
  for (const change of [f => { delete f.snapshot.contents; }, f => { f.snapshot.contents = []; },
    f => { f.snapshot.contents[0].artifact.artifact_id = uuid(999); }, f => { f.snapshot.task.status = "ready"; },
    f => { f.snapshot.task.definition = {}; }, f => { f.snapshot.task.owner.authority_id = uuid(999); },
    f => { f.snapshot.extra = true; }, f => { f.edits.items[0].artifact = f.snapshot.manifest.payload[0].artifact; }]) {
    const f = fixture(); change(f); await assert.rejects(prepare(f), invalid);
  }
});

test("bridge captures original local text and every append input before hashing yields", async () => {
  const f = fixture(), expected = clone(f), pending = prepare(f);
  f.snapshot.contents[0].text = "outside"; f.snapshot.task.title = "outside";
  f.edits.items[0].text = "outside"; f.edits.items.at(-1).text = "outside"; f.edits.title = "outside";
  f.allocations[0].artifact_id = uuid(999); f.guard.generation++;
  const attempt = await pending, step = attempt.next(expected.guard);
  assert.deepEqual(step.body.expected, { task: expected.snapshot.task, manifest: expected.snapshot.manifest });
  assert.equal(step.body.text, expected.edits.items.at(-1).text);
  assert.equal(step.body.artifact_id, expected.allocations[0].artifact_id);
});

test("append bridge rejects getters, sparse lists, supplied IDs and custom hooks without executing them", async () => {
  let touched = 0;
  for (const select of [f => f.snapshot.contents[0], f => f.edits.items[0], f => f.edits.items.at(-1)]) {
    const f = fixture(), object = select(f);
    Object.defineProperty(object, "text", { enumerable: true, get() { touched++; throw Error("getter"); } });
    await assert.rejects(prepare(f), invalid);
  }
  for (const change of [f => { delete f.edits.items[0]; }, f => { f.edits.items.at(-1).id = "caller"; },
    f => { f.edits.items[Symbol.iterator] = () => { touched++; return [][Symbol.iterator](); }; },
    f => { f.snapshot.contents.toJSON = () => { touched++; return []; }; }]) {
    const f = fixture(); change(f); await assert.rejects(prepare(f), invalid);
  }
  assert.equal(touched, 0);
});
