import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { AgentSession, defineSemanticCatalog, prepareSemanticCatalog } from "@leselang/bridge";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const bytes = await readFile(new URL("../public/lese/registered.wasm", import.meta.url));
const { exports: wasm } = new WebAssembly.Instance(new WebAssembly.Module(bytes),
  { lese: { is_live: () => 0, exchange: () => 0 } });
const length = wasm.lese_describe();
const base = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.lese_output_ptr(), length));
const { bodyRevisionCatalog, reviewedDrafts } = await withFeatureImports(() => import("../src/features/tasks/bodyRevisionCatalog.ts"));
const cases = [
  ["revise_text", bodyRevisionCatalog, "apply_revision", "editor"],
  ["assemble_text", reviewedDrafts.combine.catalog, "append_assembly", "list"],
  ["index_text", reviewedDrafts.index.catalog, "append_index", "list"],
];

for (const [task, semantics, button, surface] of cases) {
  test(task + " admits only its own ticket and verifies one click and two independent observations", () => {
    const catalog = prepareSemanticCatalog(defineSemanticCatalog(base, semantics), { executionReports: "v1" });
    assert.deepEqual(catalog.tasks.map(entry => entry.id), [task]);
    const ticket = "fixture";
    const run = catalog.prepare(task, { ticket });
    assert.deepEqual({ ...run.plan.arguments }, { ticket });
    assert.throws(() => catalog.prepare(task, { ticket, filename: "minutes.md" }));
    const calls = structuredClone(semantics.tasks[0].steps.filter(step => step.kind === "call"));
    const target = { kind: "literal", value: { kind: "string", value: button } };
    assert.deepEqual(calls.filter(step => step.operation === "gui.find").map(step => step.arguments[0].value),
      [target, target]);
    assert.equal(calls.filter(step => step.operation === "gui.click").length, 1);
    assert.deepEqual(run.checks, ["applied_once", surface + "_matches", "draft_matches"]);
    const report = {
      schema_version: 1, kind: "javascript_task_run", profile: catalog.profile,
      effects: run.expectedEffects, fuel_remaining: 0, result: { type: "string", value: ticket },
      objects_before: [{ identifier: button, clicks: 0 }],
      objects_after: [{ identifier: button, clicks: 1 }, { identifier: surface + "_check", value: ticket },
        { identifier: "draft_check", value: ticket }],
    };
    assert.equal(run.verify(report), true);
    for (const [index, change] of [[0, { clicks: 0 }], [0, { clicks: 2 }], [1, { value: "" }], [2, { value: "" }]]) {
      const stale = structuredClone(report);
      Object.assign(stale.objects_after[index], change);
      assert.equal(run.verify(stale), false);
    }
  });
}

// Node needs an import attribute for the bundler's JSON pin. No request leaves the test process.
const resolver = registerHooks({ resolve(specifier, context, next) {
  const resolved = next(specifier, context);
  return resolved.url.endsWith("/vendor/lese/pin.json") ? { ...resolved, importAttributes: { type: "json" } } : resolved;
} });
let agents;
try {
  agents = await withFeatureImports(() => Promise.all([
    import("../src/features/tasks/bodyRevisionAgent.ts"), import("../src/features/tasks/reviewedDraftAgent.ts"),
  ]));
} finally { resolver.deregister(); }
const [{ runBodyRevision }, { runDocumentAssembly }] = agents;

function localModule(t) {
  return t.mock.method(globalThis, "fetch", async path => {
    assert.equal(path, "/lese/registered.wasm");
    return new Response(bytes);
  });
}

test("an unknown mode or an already cancelled review does not load the module or write", async t => {
  const loads = localModule(t);
  const controls = { apply: t.mock.fn(), listMatches: () => true, draftMatches: () => true };
  for (const mode of ["revise_text", "revision", ""]) {
    await assert.rejects(runDocumentAssembly(mode, new AbortController().signal, controls), /taskDraft.invalid/);
  }
  await assert.rejects(runDocumentAssembly("index", AbortSignal.abort(), controls), { name: "AbortError" });
  assert.equal(loads.mock.callCount(), 0);
  assert.equal(controls.apply.mock.callCount(), 0);
});

const jspi = typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function";
for (const [mode, task] of [["revise", "revise_text"], ["combine", "assemble_text"], ["index", "index_text"]]) {
  const run = mode === "revise" ? runBodyRevision : runDocumentAssembly.bind(null, mode);
  const surface = mode === "revise" ? "editorMatches" : "listMatches";
  test(task + (jspi ? " writes once in local Wasm and rejects stale observations" : " refuses unsupported JSPI"), async t => {
    localModule(t);
    const apply = t.mock.fn();
    const matches = done => apply.mock.callCount() === Number(done);
    const result = run(new AbortController().signal, { apply, [surface]: matches, draftMatches: matches });
    if (!jspi) {
      await assert.rejects(result, /wasm_jspi_unavailable/);
      assert.equal(apply.mock.callCount(), 0);
      return;
    }
    // Six bridge calls include the observations. Only one calls the local writer.
    assert.deepEqual(await result, { task, status: "verified", effects: 6 });
    assert.equal(apply.mock.callCount(), 1);
    for (const check of [surface, "draftMatches"]) {
      for (const staleAfter of [false, true]) {
        const write = t.mock.fn();
        const current = done => write.mock.callCount() === Number(done);
        await assert.rejects(run(new AbortController().signal, { apply: write, [surface]: current, draftMatches: current,
          [check]: done => done !== staleAfter }), /taskDraft.stale/);
        assert.equal(write.mock.callCount(), Number(staleAfter));
      }
    }
    const owner = new AbortController();
    const stop = t.mock.fn(() => owner.abort());
    await assert.rejects(run(owner.signal, { apply: stop, [surface]: () => true, draftMatches: () => true }),
      { name: "AbortError" });
    assert.equal(stop.mock.callCount(), 1);
  });
}

test("failed writes are never retried and fresh confirmations only submit distinct tickets", async t => {
  localModule(t);
  const submit = t.mock.method(AgentSession.prototype, "submit");
  const apply = t.mock.fn(() => { throw new Error("write interrupted"); });
  const controls = { apply, listMatches: () => true, draftMatches: () => true };
  for (let attempt = 1; attempt <= 2; attempt++) {
    await assert.rejects(runDocumentAssembly("combine", new AbortController().signal, controls),
      jspi ? /taskDraft.stale/ : /wasm_jspi_unavailable/);
    assert.equal(apply.mock.callCount(), jspi ? attempt : 0);
    assert.equal(submit.mock.callCount(), jspi ? attempt : 0);
  }
  const messages = submit.mock.calls.map(call => call.arguments[0]);
  assert.ok(messages.every(message => /^task assemble_text:[0-9a-f]{32}$/.test(message)));
  assert.equal(new Set(messages).size, messages.length);
});
