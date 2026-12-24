import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { validateCurrentNetwork, checkCurrentCapabilityNetwork, renderCurrentNetworkRows,
  renderCurrentNetworkChains } from "../check-current-capability-network.mjs";

function fixture() {
  const cell = (id, state) => ({ id, label: { en: id, "zh-CN": id }, architecture: "work",
    plane: "private-host", actors: ["human"], state, sources: ["src/work.rs"],
    tests: state === "planned" ? [] : ["tests/work.rs"], scores: state === "planned"
      ? { D: 1, C: 0, V: 0, O: null } : { D: 3, C: 2, V: 1, O: null },
    evidence: [{ kind: state === "planned" ? "D" : "I", path: "src/work.rs", scope: "Source review only" }],
    authority: "Current Session", persistence: "Owner store", limits: "No shared grant",
    next_gate: "Test two independently authorized participants" });
  return { schema_version: 2,
    snapshot: { date: "2026-12-07", source_version: "0.7.2", base_commit: "a".repeat(40),
      tree_state: "working-tree", scope: "Source review", verification: "No execution credit" },
    paradigm: { scope: "project-local", references: ["https://chatgpt.com/space/page_example"], rule: "No global average" },
    facets: { architecture: ["work"], planes: ["private-host"], actors: ["human"] },
    cells: [cell("A", "implemented"), cell("B", "planned")],
    edges: [{ id: "E", from: "A", to: "B", relation: "hard", status: "missing",
      authority: "Workspace owner", contract: "Version-bound review", failure: "Unknown is not retry",
      evidence: [], next_gate: "Explicit grant", owner: null, reviewer: null }],
    chains: [{ id: "CH", label: { en: "Review", "zh-CN": "审阅" }, cells: ["A", "B"], edges: ["E"] }],
    legacy_coverage: [{ id: "OLD", disposition: "mapped", current: ["A"] }] };
}
const errors = (change) => { const data = fixture(); change(data); return validateCurrentNetwork(data).join("\n"); };

test("current network accepts source-scoped sparse facets and unknown operational maturity", () => {
  assert.deepEqual(validateCurrentNetwork(fixture()), []);
});

test("current network reports malformed nested data rather than throwing", () => {
  for (const value of [null, 7, [], {}, { cells: [null], edges: [null], chains: [null] }]) {
    assert.ok(validateCurrentNetwork(value).length);
  }
  for (const [field, value] of [["snapshot", null], ["facets", []], ["cells", [null]],
    ["edges", [null]], ["chains", [null]], ["legacy_coverage", [null]]]) {
    assert.ok(errors(data => { data[field] = value; }));
  }
  assert.match(errors(data => { data.snapshot.date = "2026-02-30"; }), /snapshot.date/);
  assert.match(errors(data => { data.cells[0].label.en = "bad\ud800"; }), /label.en/);
  assert.match(errors(data => { data.paradigm.scope = "product-runtime"; }), /project-local/);
  assert.match(errors(data => { data.snapshot.unreviewed = true; }), /unknown/);
});

test("current network rejects duplicate IDs, unknown facets and incomplete maturity vectors", () => {
  assert.match(errors(data => { data.cells.push(data.cells[0]); }), /duplicate.*A/);
  assert.match(errors(data => { data.facets.actors.push("human"); }), /duplicate/);
  assert.match(errors(data => { data.cells[0].plane = "lan-production"; }), /unknown.*lan-production/);
  assert.match(errors(data => { data.cells[0].actors = ["model-god"]; }), /unknown.*model-god/);
  assert.match(errors(data => { delete data.cells[0].scores.O; }), /scores.O/);
  for (const score of [-1, 4, 1.5, "2", NaN]) {
    assert.match(errors(data => { data.cells[0].scores.D = score; }), /scores.D/);
  }
});

test("current network never credits planned connections or substitutes endpoint scores for edge evidence", () => {
  assert.match(errors(data => { data.cells[1].scores.C = 1; }), /planned/);
  assert.match(errors(data => { data.edges[0].status = "connected"; }), /planned.*missing/);
  assert.match(errors(data => {
    data.edges[0].to = "A"; data.edges[0].status = "explicit";
  }), /edge.*evidence/);
  assert.match(errors(data => { data.cells[0].tests = []; }), /tests/);
  assert.match(errors(data => { data.cells[0].evidence = []; }), /evidence/);
});

test("current network requires scoped dated execution and independent deployment evidence", () => {
  assert.match(errors(data => { data.cells[0].scores.V = 2; }), /execution evidence/);
  assert.match(errors(data => { data.cells[0].scores.C = 3; }), /field evidence/);
  assert.match(errors(data => { data.cells[0].scores.O = 3; }), /field evidence/);
  assert.match(errors(data => { data.cells[0].evidence[0].kind = "R"; }), /date|revision|environment/);
  const data = fixture();
  data.cells[0].evidence.push({ kind: "R", path: "docs/run.md", scope: "Named local regression only",
    date: "2026-12-07", revision: "a".repeat(40), environment: "Isolated fixture" });
  data.cells[0].scores.V = 2;
  assert.deepEqual(validateCurrentNetwork(data), []);
  data.cells[0].scores.V = 3;
  assert.match(validateCurrentNetwork(data).join("\n"), /integration evidence/);
});

test("current network verifies chain adjacency and complete explicit historical mapping", () => {
  assert.match(errors(data => { data.chains[0].cells.reverse(); }), /adjacent/);
  assert.match(errors(data => { data.chains[0].edges = []; }), /edge count/);
  assert.match(errors(data => { data.edges[0].from = "other"; }), /unknown/);
  assert.match(errors(data => { data.legacy_coverage[0].current = []; }), /mapped/);
  assert.match(errors(data => { data.legacy_coverage[0].current = ["missing"]; }), /unknown/);
  assert.match(errors(data => { data.legacy_coverage[0].disposition = "deleted"; }), /disposition/);
});

test("a pinned source cannot borrow regression credit from another revision or a later observation", () => {
  const data = fixture();
  const cell = data.cells[0];
  cell.evidence[0].revision = data.snapshot.base_commit;
  cell.scores.V = 2;
  const run = { kind: "R", path: "tests/work.rs", scope: "Test fixture only", date: data.snapshot.date,
    environment: "Local fixture", revision: "worktree-sha256:" + "a".repeat(64) };
  cell.evidence.push(run);
  assert.match(validateCurrentNetwork(data).join("\n"), /revision/);
  run.revision = data.snapshot.base_commit;
  assert.deepEqual(validateCurrentNetwork(data), []);
  run.date = "2026-12-08";
  assert.match(validateCurrentNetwork(data).join("\n"), /after snapshot/);
  run.date = data.snapshot.date;
  run.kind = "A";
  assert.match(validateCurrentNetwork(data).join("\n"), /execution evidence/);
});

test("the bilingual chain view separates composed hops, first cuts and fully wired paths", () => {
  const data = fixture();
  data.chains[0].label.en = "Check | <tag>";
  data.edges.push({ ...data.edges[0], id: "Start", to: "A", status: "explicit",
    evidence: [{ kind: "I", path: "src/work.rs", scope: "Manual handoff" }] });
  data.chains[0].cells.unshift("A");
  data.chains[0].edges.unshift("Start");
  assert.deepEqual(validateCurrentNetwork(data), []);
  const view = renderCurrentNetworkChains(data);
  assert.match(view, /Check &#124; &lt;tag&gt;.*Start.*E.*First gap.*E/);
  assert.match(renderCurrentNetworkChains(data, "zh-CN"), /首个断点.*E/);
  data.chains[0].edges.pop();
  data.chains[0].cells.pop();
  assert.match(renderCurrentNetworkChains(data), /Explicit/);
  data.edges[1].status = "connected";
  assert.match(renderCurrentNetworkChains(data, "zh-CN"), /已接通/);
});

test("current network rejects unsafe repository paths and unknown evidence kinds", () => {
  for (const value of ["../secret", "/tmp/private", "src/../secret", "a\\b", "src/a#b", "a\nsecret"]) {
    assert.match(errors(data => { data.cells[0].sources = [value]; }), /path/);
  }
  assert.match(errors(data => { data.cells[0].evidence[0].kind = "total-success"; }), /kind/);
});

test("current network reading tables retain unknown values and escape untrusted labels", () => {
  const data = fixture();
  data.cells[0].label.en = "Draft | <tag> [link]\nnext";
  const view = renderCurrentNetworkRows(data);
  assert.ok(view.includes("Draft &#124; &lt;tag&gt; \\[link\\] next"));
  assert.ok(view.includes("3/2/1/?"));
  assert.ok(renderCurrentNetworkRows(data, "zh-CN").includes("已实现"));
  assert.ok(!view.includes("<tag>"));
});

test("current network checks real files, exact old coverage and symlink confinement without writes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cyanrex-current-network-"));
  try {
    for (const entry of ["docs", "src", "tests"]) await mkdir(path.join(directory, entry));
    for (const entry of ["src/work.rs", "tests/work.rs"]) await writeFile(path.join(directory, entry), "fixture\n");
    const data = fixture();
    await writeFile(path.join(directory, "docs/current-capability-network.json"), JSON.stringify(data));
    await writeFile(path.join(directory, "docs/platform-capability-tensor.json"), JSON.stringify({ cells: [{ id: "OLD" }] }));
    const result = await checkCurrentCapabilityNetwork(directory);
    assert.equal(result.counts.cells, 2);
    assert.equal(result.counts.missingEdges, 1);
    await writeFile(path.join(directory, "docs/platform-capability-tensor.json"), JSON.stringify({ cells: [{ id: "OTHER" }] }));
    await assert.rejects(checkCurrentCapabilityNetwork(directory), /legacy coverage/);
    await writeFile(path.join(directory, "docs/platform-capability-tensor.json"), JSON.stringify({ cells: [{ id: "OLD" }] }));
    await rm(path.join(directory, "src/work.rs"));
    await symlink(path.join(directory, "tests"), path.join(directory, "src/work.rs"));
    await assert.rejects(checkCurrentCapabilityNetwork(directory), /regular file/);
    await rm(path.join(directory, "src/work.rs"));
    await symlink("/etc/passwd", path.join(directory, "src/work.rs"));
    await assert.rejects(checkCurrentCapabilityNetwork(directory), /outside/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
