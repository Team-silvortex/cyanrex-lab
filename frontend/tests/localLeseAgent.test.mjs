import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AgentSession, defineSemanticCatalog, prepareSemanticCatalog } from "@leselang/bridge";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const [{ localActions, runLocalAction }] = await withFeatureImports(() => Promise.all([
  import("../src/features/lese/localActions.ts"),
]));
const runtime = await WebAssembly.compile(await readFile(new URL("../public/lese/registered.wasm", import.meta.url)));
const { exports: wasm } = new WebAssembly.Instance(runtime, { lese: { exchange: () => 0, is_live: () => 0 } });
const length = wasm.lese_describe();
const base = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.lese_output_ptr(), length));
const jspi = typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function";

const actions = [
  ["organize_files", "apply_order", "list", "shelf", "local-files"],
  ["review_document", "show_findings", "source", "findings", "document-review"],
  ["prepare_review_notes", "show_notes", "selection", "notes", "review-notes"],
];

for (const [id, button, surface, model, window] of actions) {
  test(id + " admits only a ticket and one action, with separate surface and model checks", () => {
    assert.equal(localActions[id].button, button);
    assert.equal(localActions[id].window, window);
    const catalog = prepareSemanticCatalog(defineSemanticCatalog(base, localActions[id].catalog), { executionReports: "v1" });
    assert.deepEqual(catalog.tasks.map(task => task.id), [id]);
    const run = catalog.prepare(id, { ticket: "sample" });
    assert.deepEqual({ ...run.plan.arguments }, { ticket: "sample" });
    assert.deepEqual(run.checks, ["applied_once", surface + "_matches", model + "_matches"]);
    for (const key of ["text", "filename", "query", "note"]) {
      assert.throws(() => catalog.prepare(id, { ticket: "sample", [key]: "hidden" }));
    }
    const steps = localActions[id].catalog.tasks[0].steps;
    assert.equal(steps.filter(step => step.operation === "gui.click").length, 1);
    assert.equal(steps.filter(step => step.operation === "gui.set_text").length, 0);
  });

  test(id + " checks both observations and never resubmits a failed or canceled action", async t => {
    const submit = t.mock.method(AgentSession.prototype, "submit");
    const loader = t.mock.fn(async () => runtime);
    const owner = new AbortController();
    const applied = t.mock.fn();
    const matches = done => applied.mock.callCount() === Number(done);
    const controls = { apply: applied, surfaceMatches: matches, modelMatches: matches };
    await assert.rejects(runLocalAction(id, AbortSignal.abort(), loader, controls), { name: "AbortError" });
    assert.equal(loader.mock.callCount(), 0);
    if (!jspi) {
      await assert.rejects(runLocalAction(id, owner.signal, loader, controls), /wasm_jspi_unavailable/);
      assert.equal(loader.mock.callCount(), 0);
      assert.equal(submit.mock.callCount(), 0);
      assert.equal(applied.mock.callCount(), 0);
      return;
    }
    const report = await runLocalAction(id, owner.signal, loader, controls);
    assert.deepEqual(report, { task: id, status: "verified", effects: 6 });
    assert.equal(applied.mock.callCount(), 1);
    assert.equal(submit.mock.callCount(), 1);
    const submission = submit.mock.calls[0];
    const message = submission.arguments[0];
    assert.match(message, new RegExp("^task " + id + ":[a-f0-9]{32}$"));
    const ticket = message.split(":")[1];
    const { objects_before, objects_after, result } = JSON.parse((await submission.result).report);
    assert.equal(result.value, ticket);
    for (const snapshot of [objects_before, objects_after]) {
      assert.deepEqual(snapshot.map(item => item.identifier).sort(), [button, surface + "_check", model + "_check"].sort());
      assert.ok(snapshot.every(item => item.value === ticket));
    }

    for (const key of ["surfaceMatches", "modelMatches"]) {
      for (const after of [false, true]) {
        const write = t.mock.fn();
        const current = done => write.mock.callCount() === Number(done);
        await assert.rejects(runLocalAction(id, owner.signal, loader, {
          apply: write, surfaceMatches: current, modelMatches: current, [key]: done => done !== after,
        }), /stale/);
        assert.equal(write.mock.callCount(), Number(after));
      }
    }
    const stale = t.mock.fn(() => { throw new Error("write rejected"); });
    await assert.rejects(runLocalAction(id, owner.signal, loader, {
      apply: stale, surfaceMatches: () => true, modelMatches: () => true,
    }));
    assert.equal(stale.mock.callCount(), 1);
    const cancel = t.mock.fn(() => owner.abort());
    await assert.rejects(runLocalAction(id, owner.signal, loader, {
      apply: cancel, surfaceMatches: () => true, modelMatches: () => true,
    }), { name: "AbortError" });
    assert.equal(cancel.mock.callCount(), 1);
    const tickets = submit.mock.calls.map(call => call.arguments[0]);
    assert.equal(tickets.length, new Set(tickets).size);
  });
}

test("no unregistered action reaches the runtime or a page control", async t => {
  assert.deepEqual(Object.keys(localActions).sort(), actions.map(([id]) => id).sort());
  const loader = t.mock.fn(), apply = t.mock.fn();
  for (const key of ["constructor", "__proto__", "prepare_draft", "apply_revision", "export", "download_notes", ""]) {
    await assert.rejects(runLocalAction(key, new AbortController().signal, loader, { apply }), /invalid/);
  }
  assert.equal(loader.mock.callCount(), 0);
  assert.equal(apply.mock.callCount(), 0);
});
