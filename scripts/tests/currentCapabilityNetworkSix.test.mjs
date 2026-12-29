import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import * as network from "../check-current-capability-network.mjs";

const read = file => readFile(new URL("../../" + file, import.meta.url), "utf8");
const data = JSON.parse(await read("docs/current-capability-network.json"));
const cells = new Map(data.cells.map(c => [c.id, c]));
const edges = new Map(data.edges.map(e => [e.id, e]));
const base = "f840f72b021540b24aaecfc43bfb9ba3fe427800";
const sample = "sha256:" + "1".repeat(64);
const proof = revision => [{ kind: "I", revision }, { kind: "R", revision }];

test("the sixth review preserves the fifth topology except for the two recorded changes", () => {
  assert.equal(data.snapshot.date, "2026-12-29");
  assert.equal(data.snapshot.base_commit, base);
  assert.equal(data.snapshot.source_version, "0.9.0");
  // Reconstruct the Dec 27 topology in the released tree, including the old gap classes.
  const fifth = [
    data.cells.slice(0, 99).map(c => c.id),
    data.edges.slice(0, 183).map(({ id, from, to, status, gap_kind }) =>
      [id, from, to, id === "E180" ? "missing" : status,
        ["E180", "E181"].includes(id) ? "open" : gap_kind ?? null]),
    data.chains.slice(0, 76).map(({ id, cells, edges }) => [id, cells, edges]),
  ];
  assert.equal(createHash("sha256").update(JSON.stringify(fifth)).digest("hex"),
    "833557ad78eb00052d20f07c1fea3d209f4741561405f85ac7ac4db3e222fc86");
  assert.deepEqual(data.cells.slice(99).map(c => c.id), ["OR09", "MS07", "UI10", "UI11"]);
  for (const cell of data.cells.slice(99).concat(cells.get("MS06"))) {
    assert.equal(cell.state, "implemented");
    assert.deepEqual(cell.scores, { D: 3, C: 2, V: 2, O: null });
    assert.equal(cell.plane, cell.id === "UI11" ? "local-draft" : "group-host");
    for (const p of cell.evidence) {
      if (p.kind === "I") assert.ok(cell.sources.includes(p.path), p.path);
      if (p.kind === "R") assert.ok(cell.tests.includes(p.path), p.path);
    }
  }
  for (const step of data.edges.slice(183)) {
    assert.ok(data.chains.slice(76).some(c => c.edges.includes(step.id)), step.id);
    assert.ok(step.evidence.some(p => p.kind === "R"), step.id);
  }
});

test("two owners can consent to one quotation without enabling workspace grants, delegated sharing or files", () => {
  assert.equal(cells.get("FD04").state, "implemented");
  assert.equal(cells.get("FD05").state, "planned");
  for (const e of data.edges.filter(e => [e.from, e.to].includes("FD05"))) assert.equal(e.status, "missing");
  for (const [id, from, to] of [
    ["E180", "MS04", "MS06"], ["E184", "FD04", "OR09"], ["E185", "OR07", "OR09"],
    ["E186", "OR09", "MS06"], ["E187", "MS06", "MS04"], ["E188", "MS06", "MS07"],
  ]) {
    const e = edges.get(id);
    assert.deepEqual([e.from, e.to, e.status], [from, to, "explicit"], id);
    assert.ok(e.evidence.some(p => p.revision === base && p.kind === "R" &&
      p.path.endsWith("/workGroupPeer.browser.mjs")), id);
  }
  for (const [id, from, to, kind] of [["E181", "FD05", "MS06", "separate"],
    ["E182", "MS06", "FL07", "open"], ["E191", "OR08", "MS06", "protected"]]) {
    const e = edges.get(id);
    assert.deepEqual([e.from, e.to, e.status, e.gap_kind], [from, to, "missing", kind], id);
  }
  assert.equal(edges.get("E182").evidence.some(p => p.kind === "R"), false);
  assert.match(edges.get("E182").next_gate, /two (independent |physical )*Linux machines/i);
  assert.ok(data.chains.some(c => c.edges.join() === "E184,E186,E187"));
  assert.ok(data.chains.some(c => c.edges.join() === "E185,E186,E188"));
});

test("reading a local message is separate from checking with its origin or publishing it", () => {
  const search = cells.get("UI10");
  assert.ok(search.evidence.some(p => p.kind === "R" && p.path.endsWith("/workGroupReading.browser.mjs")));
  assert.ok(search.evidence.every(p => p.revision.startsWith("sha256:")));
  assert.deepEqual(data.edges.filter(e => e.to === "UI10").map(e => [e.from, e.status]),
    [["MS04", "explicit"], ["MS07", "explicit"]]);
  assert.equal(data.edges.some(e => e.from === "UI10" && e.status !== "missing"), false);
  const review = cells.get("UI11");
  assert.ok(review.tests.includes("frontend/tests/localDraftPreview.browser.mjs"));
  assert.ok(review.evidence.every(p => p.revision === base));
  assert.ok(data.chains.some(c => c.cells.join() === "UI03,UI11,WK11"));
  assert.ok(data.chains.some(c => c.cells.join() === "WK11,UI11,WK11"));
  for (const edge of data.edges.filter(e => [e.from, e.to].includes("UI11")))
    assert.equal(edge.status, "explicit");
});

test("the project uses a single meaning of FD04 pairing and FD05 workspace grants", async () => {
  for (const locale of ["en", "zh-CN"]) for (const name of ["work-groups", "development-order"]) {
    const file = "docs/" + locale + "/" + name + ".md";
    const text = await read(file);
    assert.match(text, /FD04/, file);
    assert.doesNotMatch(text, /FD05 (?:two-node pairing|pairing|节点配对|配对)/, file);
  }
  for (const file of ["scripts/tests/helpers/groupPair.mjs", "scripts/tests/workGroupPeer.browser.mjs",
    "engine/src/services/work_groups/exchange/contact.rs", "engine/src/services/work_groups/exchange/tls.rs"])
    assert.doesNotMatch(await read(file), /FD05/, file);
});

test("a route requires matching implementation and execution for every step on one common revision", () => {
  const graph = {
    snapshot: { base_commit: base },
    cells: [{ id: "a", evidence: proof(base) }, { id: "b", evidence: proof(base) }],
    edges: [{ id: "e", status: "explicit", evidence: proof(base) }],
    chains: [{ id: "route", cells: ["a", "b"], edges: ["e"] }],
  };
  const coverage = () => network.chainRegressionCoverage(graph)[0];
  assert.deepEqual(coverage(), { id: "route", kind: "base", revisions: [base] });
  for (const row of [...graph.cells, ...graph.edges]) row.evidence.push(...proof(sample));
  assert.deepEqual(coverage(), { id: "route", kind: "both", revisions: [base, sample] });
  graph.edges[0].evidence = proof(sample);
  assert.equal(coverage().kind, "sample");
  graph.cells[1].evidence = proof(base);
  assert.deepEqual(coverage(), { id: "route", kind: "mixed", revisions: [] });
  graph.cells[1].evidence = proof("sha256:" + "2".repeat(64));
  assert.equal(coverage().kind, "mixed", "two different working trees are not the same revision");
  graph.cells[1].evidence = [{ kind: "I", revision: base }, { kind: "R", revision: sample },
    { kind: "A", revision: base }, { kind: "D" }, ...proof(undefined)];
  assert.equal(coverage().kind, "incomplete", "source, artifact and unpinned runs do not suffice");
  graph.cells[1].evidence = proof(sample);
  graph.edges[0].status = "missing";
  for (const gap of ["protected", "separate", "open", undefined]) {
    graph.edges[0].gap_kind = gap;
    assert.deepEqual(coverage(), { id: "route", kind: "blocked", revisions: [] },
      "a passing refusal test never enables the route");
  }
});

test("published, uncommitted, missing and refusal-only coverage stay visible in both path tables", () => {
  const coverage = network.chainRegressionCoverage(data);
  const byKind = kind => coverage.filter(row => row.kind === kind).map(row => row.id);
  const summary = network.summarizeCurrentNetwork(data);
  assert.deepEqual(summary.regressions,
    { base: 32, sample: 2, both: 1, other: 0, mixed: 0, incomplete: 2, blocked: 47 });
  assert.deepEqual(byKind("incomplete"), ["teaching-loop", "desktop-pairing"]);
  assert.deepEqual(byKind("sample"), ["receipt-to-copy", "discussion-reading"]);
  assert.deepEqual(byKind("both"), ["quoted-minutes"]);
  for (const id of ["bilateral-authority", "independent-discussions", "no-forwarded-mandate"])
    assert.ok(byKind("blocked").includes(id), id);
  for (const [locale, labels] of [["en", ["Base", "Local sample", "Both independently", "Incomplete"]],
    ["zh-CN", ["基线", "本地样本", "各自覆盖", "证据不全"]]]) {
    const rows = network.renderCurrentNetworkChains(data, locale).split("\n").slice(2);
    assert.equal(rows.length, coverage.length);
    for (const [i, { kind, id }] of coverage.entries()) {
      const column = rows[i].split("|").at(-2).trim();
      assert.equal(column, kind === "blocked" ? "—" : labels[["base", "sample", "both", "incomplete"].indexOf(kind)], id);
    }
    assert.match(network.renderCurrentNetworkSummary(data, locale), locale === "en"
      ? /Base only 32, local sample only 2, both independently 1/ : /仅基线 32，仅本地样本 2，两者各自覆盖 1/);
  }
});

test("regression coverage does not combine distinct physical samples, artifacts or missing steps", () => {
  const other = "2".repeat(40);
  const graph = {
    snapshot: { base_commit: base },
    cells: [{ id: "a", evidence: proof(other) }, { id: "b", evidence: proof(other) }],
    edges: [{ id: "a", status: "explicit", evidence: proof(other) }, { id: "b", status: "connected", evidence: proof(other) }],
    chains: [{ id: "loop", cells: ["a", "b", "a"], edges: ["a", "b"] }],
  };
  const result = () => network.chainRegressionCoverage(graph)[0];
  assert.deepEqual(result(), { id: "loop", kind: "other", revisions: [other] });
  graph.edges[0].evidence[1].kind = "A";
  assert.equal(result().kind, "incomplete");
  graph.edges[0].evidence = proof(base);
  assert.equal(result().kind, "mixed");
  for (const row of [...graph.edges, ...graph.cells]) row.evidence.push(...proof(base));
  assert.deepEqual(result(), { id: "loop", kind: "base", revisions: [base] });
});

test("the seven new bounded regressions have concrete tests and leave host acceptance outstanding", () => {
  const changes = {
    TA02: "classroom_tdd.rs", TA03: "teaching_task_adapter_tdd.rs", RN02: "timestamp_tests.rs",
    FD02: "federation_identity_tdd.rs", OP01: "ssh_deploy_tdd.rs", OP02: "routes_tdd.rs", EV01: "review_store_tdd.rs",
  };
  for (const [id, file] of Object.entries(changes)) {
    const cell = cells.get(id);
    assert.equal(cell.scores.V, 2, id);
    assert.ok(cell.evidence.some(e => e.kind === "R" && e.revision === base &&
      e.path.endsWith("/" + file) && cell.tests.includes(e.path)), id);
  }
  assert.deepEqual(data.cells.filter(c => c.scores.V === 1).map(c => c.id), ["RN01", "FD01"]);
  assert.equal(edges.get("E058").gap_kind, "open");
  for (const id of ["E055", "E056", "E057"])
    assert.ok(edges.get(id).evidence.some(e => e.kind === "R" && e.environment.includes("PostgreSQL 16")), id);
});
