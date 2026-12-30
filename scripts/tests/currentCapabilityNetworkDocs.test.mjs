import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { assertDocumentationReference, parseDocumentation } from "./helpers/documentation-navigation.mjs";
import { syncCourseDocs } from "../../frontend/scripts/sync-course-docs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = relative => readFile(path.join(root, relative), "utf8");
const network = async () => JSON.parse(await read("docs/current-capability-network.json"));
const archive = "capability-network-2026-12-07.json";
const december7 = async () => JSON.parse(await read("docs/" + archive));
const previousTag = "4a1d40bbf42a7aba7a2a13f66c32b4b7f7c1e14b";
const tag = "f840f72b021540b24aaecfc43bfb9ba3fe427800";
const fifthTag = "5167d6c97a8d080702b97ee1c1a962a01245931c";
const fourthTag = "da100393fe6a9cb7c013aad6e40ec62fb62e4750";
const review = "2026-12-29";
const localSample = "sha256:311c583d21272468f980936873ddb49904fb67fc482d6f333cf7f553bb16bb5a";
const reviewSample = "sha256:5bab4c8f653b98b1eade6484063dbfabdc47322c54d1c42e834dbec80aff5366";
const readingSample = "sha256:bf0422e132827fe3779e042c5574bf7d19fecb4d4dd5a3b06d5c827e6bf6d918";
const fifthSample = "sha256:d1ad2452972cbcc00f06b89710b54118dd418bc85c9ab7e3d52fbedcf7a1ab12";
const draftSample = "sha256:309ba418e2eca449364024e2e9c50e929e72ab70f2e6b281b87da276c1af34ca";
const draftIds = new Set(["WK11", "E100", "E120"]);
const locales = ["en", "zh-CN"];
const legacyDigests = {
  [`docs/${archive}`]: "073cf24b7e1b909b9213115e2abd3f1edeb86f92463082162ddb3a5b3697f978",
  "docs/platform-capability-tensor.json": "be421b345c1f7821fac5983c02cfbbd1281d7af471cc8cdc304fa4e6c4334258",
  "docs/functional-network.json": "bc16ef895c1f7b9f9d0b5d9195499d4efcba09466b3c85bdfcc04d20006ad30d",
};

test("recalibration preserves all three historical machine snapshots byte for byte", async () => {
  for (const [relative, digest] of Object.entries(legacyDigests)) {
    const bytes = await readFile(path.join(root, relative));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, relative);
  }
});

test("the archived network still describes the original 0.7.2 working tree", async () => {
  const { validateCurrentNetwork } = await import("../check-current-capability-network.mjs");
  const data = await december7();
  assert.deepEqual(validateCurrentNetwork(data), []);
  assert.equal(data.schema_version, 2);
  assert.equal(data.snapshot.date, "2026-12-07");
  assert.equal(data.snapshot.source_version, "0.7.2");
  assert.equal(data.snapshot.base_commit, "407ce4c4ed176b3f2dc4531bde5951b9b80bd0bc");
  assert.equal(data.snapshot.tree_state, "working-tree");
  assert.match(data.snapshot.scope, /working.tree|uncommitted/i);
  assert.match(data.snapshot.verification, /source|review/i);
  assert.equal(data.paradigm.scope, "project-local");
  assert.ok(data.paradigm.references.length > 0, "project-local paradigm retains its explicit design references");
});

test("the sixth review preserves earlier verified handoffs and the three archived topologies", async () => {
  const { checkCurrentCapabilityNetwork } = await import("../check-current-capability-network.mjs");
  const { data } = await checkCurrentCapabilityNetwork(root);
  const old = await december7();
  assert.equal(data.snapshot.date, review);
  assert.equal(data.snapshot.source_version, "0.9.0");
  assert.equal(data.snapshot.base_commit, tag);
  assert.equal(data.snapshot.tree_state, "working-tree");
  assert.match(data.snapshot.scope, /UI06/);
  assert.match(data.snapshot.scope, /WK11/);
  // Pin the Dec 24 topology from da10039:docs/current-capability-network.json.
  // This avoids storing another copy of its large evidence ledger in the course.
  const original = [
    data.cells.slice(0, 63).map(c => c.id),
    data.edges.slice(0, 99).map(({ id, from, to, status }) => [id, from, to, status]),
    data.chains.slice(0, 30).map(({ id, cells, edges }) => [id, cells, edges]),
  ];
  assert.equal(createHash("sha256").update(JSON.stringify(original)).digest("hex"),
    "55158b02038573f98bccf46b8b4a1d52cbabdebd1e6bcfc1b9bf0506a8a38fd7");
  const third = [
    data.cells.slice(0, 73).map(c => c.id),
    data.edges.slice(0, 119).map(({ id, from, to, status }) => [id, from, to, ["E100", "E101"].includes(id) ? "missing" : status]),
    data.chains.slice(0, 40).map(({ id, cells, edges }) => [id, cells, edges]),
  ];
  assert.equal(createHash("sha256").update(JSON.stringify(third)).digest("hex"),
    "a2037866d89bf288838bc49c83969a950d56e1759b84151f8832363b5e3f38bb");
  // Restore the four old statuses for the fourth-review hash in 5167d6c.
  // Check the actual new values independently.
  const changed = new Set(["E101", "E121", "E128", "E136"]);
  const fourth = [
    data.cells.slice(0, 89).map(c => c.id),
    data.edges.slice(0, 154).map(({ id, from, to, status }) => [id, from, to, changed.has(id) ? "missing" : status]),
    data.chains.slice(0, 59).map(({ id, cells, edges }) => [id, cells, edges]),
  ];
  assert.equal(createHash("sha256").update(JSON.stringify(fourth)).digest("hex"),
    "235c824f4a4c84abb759c95485540ac20a41fd88b032d705bda93f3ef877e982");
  for (const id of changed) assert.equal(data.edges.find(e => e.id === id)?.status, "explicit", id);
  assert.deepEqual(data.paradigm.references, old.paradigm.references);
  for (const cell of old.cells) assert.ok(data.cells.some(x => x.id === cell.id), cell.id);
  for (const { id, from, to } of old.edges)
    assert.ok(data.edges.some(x => x.id === id && x.from === from && x.to === to), id);
  for (const { id, edges } of old.chains)
    assert.deepEqual(data.chains.find(x => x.id === id)?.edges, edges, id);
  assert.deepEqual(old.edges.filter(e => e.status === "missing" &&
    data.edges.find(x => x.id === e.id).status !== "missing").map(e => e.id), ["E041", "E042"]);
});

test("every legacy coordinate is accounted for without importing old maturity scores", async () => {
  const [data, old] = await Promise.all([network(), read("docs/platform-capability-tensor.json").then(JSON.parse)]);
  const oldIds = old.cells.map(cell => cell.id).sort();
  const mappings = data.legacy_coverage;
  assert.deepEqual(mappings.map(item => item.id).sort(), oldIds, "no dropped or invented legacy coordinates");
  assert.equal(new Set(mappings.map(item => item.id)).size, mappings.length);
  const currentIds = new Set(data.cells.map(cell => cell.id));
  for (const item of mappings) {
    assert.deepEqual(Object.keys(item).sort(), ["current", "disposition", "id"], `${item.id}: mapping is not copied scores/evidence`);
    assert.ok(["mapped", "historical-only"].includes(item.disposition), item.id);
    assert.equal(item.current.length > 0, item.disposition === "mapped", item.id);
    for (const id of item.current) assert.ok(currentIds.has(id), `${item.id}: ${id}`);
  }
});

test("both inventories report graph-derived counts and keep protected cuts visible", async () => {
  const [old, data] = await Promise.all([december7(), network()]);
  const endpoints = new Set(data.edges.flatMap(edge => [edge.from, edge.to]));
  for (const cell of data.cells) assert.ok(endpoints.has(cell.id), cell.id);
  const sizes = graph => [graph.cells.length, graph.edges.length, graph.chains.length,
    graph.edges.filter(e => e.status === "missing").length];
  const baseline = sizes(old);
  for (const locale of locales) {
    const guide = await read(`docs/${locale}/current-capability-network.md`);
    for (const [i, count] of sizes(data).entries())
      assert.ok(guide.includes(`| ${baseline[i]} | ${[63, 99, 30, 30][i]} | ${[73, 119, 40, 50][i]} | ${[89, 154, 59, 83][i]} | ${[99, 183, 76, 85][i]} | ${count} |`), locale);
    assert.ok(guide.includes(draftSample), locale);
    assert.ok(guide.includes(fifthSample), locale);
    assert.ok(guide.includes(localSample), locale);
    assert.ok(guide.includes(reviewSample), locale);
    assert.ok(guide.includes(readingSample), locale);
    assert.ok(guide.includes("ae5ff55ae66d3a8afea420bcb7db036f4c3ede14da4816149b809771384fef22"), locale);
    for (const id of ["E025", "E040", "E048", "E062", "E068", "E069", "E113"]) assert.ok(guide.includes(id), id);
    assert.ok(guide.includes("afdc236ec3c098fbeea829e6979778416c9d488aff33ce4a858c765a8900ceaa"));
    const book = await read(`docs/${locale}/next-architecture.md`);
    assert.ok(book.split("## ")[0].includes(data.snapshot.date), "the book header dates the latest network review");
    await assertDocumentationReference(`docs/${locale}/next-architecture.md`, `docs/${locale}/current-capability-network.md`);
  }
});

test("the 0.7.2 archive retains the original source-only scores", async () => {
  const data = await december7();
  for (const cell of data.cells) {
    assert.ok(Number.isInteger(cell.scores.V) && cell.scores.V >= 0 && cell.scores.V <= 1, `${cell.id}: source-only V`);
    assert.equal(cell.scores.O, null, `${cell.id}: deployment operations were not reassessed`);
  }
  for (const item of [...data.cells, ...data.edges]) {
    for (const evidence of item.evidence) {
      assert.ok(!["X", "F"].includes(evidence.kind), `${item.id}: no fresh external/deployment acceptance`);
      assert.ok(typeof evidence.scope === "string" && evidence.scope.trim(), `${item.id}: scoped evidence`);
    }
  }
});

test("the sixth review counts distinct coverage and separates refusal from missing work", async () => {
  const { summarizeCurrentNetwork } = await import("../check-current-capability-network.mjs");
  const data = await network(), current = summarizeCurrentNetwork(data);
  assert.deepEqual(current.states, { implemented: 56, prepared: 16, planned: 31 });
  assert.deepEqual(current.verification, { 0: 31, 1: 2, 2: 70, 3: 0, unknown: 0 });
  assert.deepEqual(current.edges, { connected: 42, explicit: 67, missing: 85 });
  assert.deepEqual(current.gaps, { protected: 14, open: 65, separate: 6, unclassified: 0 });
  const byEndpoint = current.openByLeastReadyEndpoint;
  assert.deepEqual(byEndpoint.implemented, ["E053", "E122", "E182"]);
  assert.deepEqual(byEndpoint.prepared, ["E058", "E092"]);
  assert.equal(byEndpoint.planned.length, 60);
  assert.deepEqual(Object.values(byEndpoint).flat().sort(),
    data.edges.filter(edge => edge.gap_kind === "open").map(edge => edge.id).sort());
  assert.deepEqual(current.chains, { connected: 9, explicit: 28, protected: 10, open: 30, separate: 7, unclassified: 0 });
  assert.equal(current.usedCells, 96);
  assert.equal(current.usedEdges, 167);
  assert.deepEqual(current.uncoveredGaps, ["E013", "E024", "E029", "E030", "E046", "E053", "E087"]);
  const byKind = kind => data.edges.filter(e => e.gap_kind === kind).map(e => e.id);
  assert.deepEqual(byKind("separate"), ["E014", "E083", "E089", "E126", "E139", "E181"]);
  assert.deepEqual(byKind("protected"), ["E024", "E025", "E029", "E034", "E039", "E040", "E046",
    "E048", "E085", "E113", "E168", "E179", "E183", "E191"]);
  const added = data.cells.slice(89, 99);
  assert.deepEqual(added.map(c => c.id), ["WK15", "FL06", "FL07", "FL08", "FL09", "FL10", "OR07", "OR08", "WK16", "MS06"]);
  for (const cell of added) {
    const state = cell.id === "WK15" ? "prepared" : "implemented";
    assert.equal(cell.state, state, cell.id);
    assert.deepEqual(cell.scores, { D: 3, C: state === "implemented" ? 2 : 1, V: 2, O: null }, cell.id);
    assert.ok(data.chains.slice(59).some(p => p.cells.includes(cell.id)), cell.id);
  }
  for (const edge of data.edges.slice(154)) {
    assert.ok(data.chains.slice(59).some(p => p.edges.includes(edge.id)), edge.id);
    if (edge.status !== "missing") assert.ok(edge.evidence.some(p => p.kind === "R"), edge.id);
  }
});

test("owner delivery, review entry and file retrieval have separate decisions and independent evidence", async () => {
  const data = await network(), steps = new Map(data.edges.map(edge => [edge.id, edge]));
  const chain = id => data.chains.find(path => path.id === id).edges;
  const endpoint = id => {
    const { from, to, status } = steps.get(id);
    return [from, to, status];
  };
  assert.deepEqual(chain("owner-receipt"), ["E155", "E121", "E128", "E062", "E063", "E064"]);
  assert.deepEqual(endpoint("E083"), ["WK06", "WK07", "missing"]);
  assert.deepEqual(endpoint("E158"), ["WK06", "WK07", "explicit"]);
  assert.match(steps.get("E158").contract, /--review-config/);
  assert.deepEqual(chain("card-round-trip"), ["E157", "E159", "E161", "E163", "E160"]);
  assert.deepEqual(chain("conversation-file-delivery"), ["E158", "E162", "E164", "E165", "E166", "E167"]);
  assert.deepEqual(chain("recipient-check"), ["E169", "E166"]);
  assert.deepEqual(endpoint("E089"), ["FL04", "FL05", "missing"]);
  assert.deepEqual(endpoint("E166"), ["FL10", "FL05", "explicit"]);
  assert.deepEqual(endpoint("E168"), ["FL08", "FL05", "missing"]);
  for (const [id, file] of [["E019", "capacity.rs"], ["E128", "delivery.rs"], ["E158", "collaboration.mjs"],
    ["E161", "test-platform-browser-library.sh"], ["E166", "files.mjs"], ["E168", "reviewFiles.browser.mjs"]]) {
    assert.ok(steps.get(id).evidence.some(p => p.kind === "R" && p.path.endsWith("/" + file)), id);
  }
});

test("restoring a group credential is distinct from account recovery and cross-group discussion", async () => {
  const data = await network(), steps = new Map(data.edges.map(e => [e.id, e]));
  const route = id => data.chains.find(c => c.id === id).edges;
  assert.deepEqual(route("membership-post"), ["E170", "E171", "E177"]);
  assert.deepEqual(route("attributed-post"), ["E170", "E172", "E173"]);
  assert.deepEqual(route("archive-succession"), ["E120", "E174", "E136", "E176"]);
  assert.deepEqual(route("independent-discussions"), ["E171", "E180", "E182"]);
  assert.deepEqual(route("bilateral-authority"), ["E181", "E182"]);
  assert.ok(steps.get("E174").evidence.some(e => e.kind === "R" && e.environment.includes("--with-draft")));
  for (const id of ["E122", "E129", "E130", "E131", "E132", "E137", "E138", "E182"]) {
    assert.equal(steps.get(id).gap_kind, "open", id);
    assert.deepEqual(steps.get(id).evidence.map(p => p.kind), ["D"], id);
  }
  for (const c of data.cells.filter(c => ["MS04", "ID08", "OR05", "OR06", "OR07", "OR08", "WK16"].includes(c.id))) {
    assert.equal(c.plane, "group-host", c.id);
    assert.ok(c.evidence.some(p => p.kind === "R" && p.environment.includes("loopback")), c.id);
  }
});

test("execution credit is tied to the reviewed tree, with no joint or field acceptance", async () => {
  const data = await network();
  const localIds = new Set(), localPaths = new Set();
  const reviewIds = new Set(), reviewPaths = new Set();
  for (const item of [...data.cells, ...data.edges]) {
    const sources = new Set(item.evidence.filter(p => p.kind === "I").map(p => p.revision));
    for (const proof of item.evidence) {
      assert.ok(["D", "I", "R", "A"].includes(proof.kind), item.id);
      assert.ok(proof.scope.trim(), item.id);
      if (proof.kind === "D") continue;
      assert.ok([tag, localSample, reviewSample].includes(proof.revision), item.id);
      if (proof.revision === reviewSample) {
        reviewIds.add(item.id);
        reviewPaths.add(proof.path);
        assert.equal(proof.kind, proof.path.startsWith("engine/src/") ? "I" : "R", item.id);
      }
      if (proof.revision === localSample) {
        localIds.add(item.id);
        localPaths.add(proof.path);
      }
      if (proof.kind === "I") continue;
      assert.ok(sources.has(proof.revision), item.id);
      assert.equal(proof.date, proof.revision === tag ? "2026-12-28" : review, item.id);
      if (proof.revision !== tag) {
        assert.match(proof.environment, /^Local working tree · Linux x86_64/);
        assert.doesNotMatch(proof.environment, /GitHub/);
        if (proof.revision === reviewSample && proof.path.endsWith("collaboration.mjs"))
          assert.match(proof.environment, /Chrome 159.*PostgreSQL 16.*loopback/);
        if (proof.path.endsWith(".browser.mjs")) assert.match(proof.environment, /Chrome 159/);
        if (proof.path.startsWith("scripts/tests/work") && proof.path.endsWith(".browser.mjs"))
          assert.match(proof.environment, /Node 24\.21\.0.*--with-draft/);
        if (proof.path === "scripts/test-platform-browser-library.sh")
          assert.match(proof.environment, /PostgreSQL 16 .*optional combined library gate/);
      } else if (["OP04", "E093"].includes(item.id)) {
        assert.match(proof.environment, /52286717416 \/ 161700012929/, item.id);
      } else if (proof.environment.startsWith("Local v0.9.0 validation")) {
        assert.match(proof.environment, /Linux x86_64 · Chrome 159/, item.id);
        assert.match(proof.path, /^(?:scripts\/tests\/(?:workGroup|reviewFiles)|frontend\/tests\/)/);
      } else {
        assert.match(proof.environment, /52286717516 \/ 161699892(406|288|013|393)/, item.id);
      }
      if (proof.kind === "A") assert.equal(item.id, "OP04");
    }
    if (item.scores) {
      assert.equal(item.scores.O, null, item.id);
      assert.equal(item.scores.V === 2, item.evidence.some(e => e.kind === "R"), item.id);
    }
  }
  assert.equal(localPaths.size, 19);
  assert.deepEqual(reviewIds, new Set(["MS03", "E067"]));
  assert.deepEqual(reviewPaths, new Set([
    "engine/src/platform_http/review/ui.rs",
    ...["-flow.js", "-labels.js", "-thread-view.js", "-dates.js", "-views.js", "-live.js", "-context.js", ".js", ".html", ".css"]
      .map(part => "engine/src/platform_http/review/ui/receipt" + part),
    "scripts/tests/reviewLiveFlow.test.mjs", "scripts/tests/reviewCenter.browser.mjs",
    "scripts/tests/reviewThreadDates.test.mjs", "scripts/tests/reviewThreadDates.browser.mjs",
    "scripts/tests/platformCollaborationHost.test.mjs",
    ...["collaboration.mjs", "editions.mjs", "failure.mjs", "reference.mjs", "files.rs"]
      .map(file => "engine/tests/platform_browser_collaboration/" + file),
    "scripts/tests/reviewThreadContext.browser.mjs", "scripts/tests/helpers/reviewMessagePair.mjs",
    "scripts/tests/reviewReceiptModules.test.mjs",
  ]));
  for (const path of reviewPaths) assert.ok(!localPaths.has(path), path);
  const center = data.cells.find(c => c.id === "MS03");
  assert.deepEqual(center.actors, ["human", "owner", "reviewer"]);
  assert.deepEqual(center.scores, { D: 3, C: 2, V: 2, O: null });
  for (const item of [center, data.edges.find(e => e.id === "E067")]) {
    const sample = item.evidence.filter(p => p.revision === reviewSample);
    assert.ok(sample.some(p => p.path.endsWith("receipt-dates.js") && /explicit/.test(p.scope)));
    assert.ok(sample.some(p => p.path.endsWith("reviewThreadDates.browser.mjs") && /unsent/.test(p.scope)));
    assert.ok(sample.some(p => p.path.endsWith("editions.mjs") && /fourth edition/.test(p.scope)));
    assert.ok(sample.some(p => p.path.endsWith("receipt-context.js") && /private reference outside/.test(p.scope)));
    assert.ok(sample.some(p => p.path.endsWith("reviewThreadContext.browser.mjs") && /63 loaded/.test(p.scope)));
    assert.ok(sample.some(p => p.path.endsWith("/reference.mjs") && /Chrome 159.*PostgreSQL 16.*loopback/.test(p.environment)));
  }
  assert.deepEqual(localIds, new Set([
    "MS04", "FL07", "MS06", "MS07", "UI10", "E161", "E163", "E167", "E180", "E187", "E188", "E189", "E190",
  ]));
  const reading = data.cells.find(c => c.id === "UI10").evidence;
  assert.match(reading.find(p => p.path === "scripts/tests/workGroupReading.browser.mjs").scope, /32 bodies.*150%.*byline and ID/);
  assert.match(reading.find(p => p.path === "scripts/bench-group-reading.mjs").scope, /512 bodies.*accessibility tree/);
  for (const id of ["E100", "E120"]) {
    assert.ok(data.edges.find(e => e.id === id).evidence.filter(p => p.kind !== "D").every(p => p.revision === tag));
  }
});

test("Lese handoff and the selected contract regressions use the tag jobs that exercised them", async () => {
  const data = await network();
  const items = new Map([...data.cells, ...data.edges].map(x => [x.id, x]));
  for (const id of ["UI02", "UI06", "E094", "E095"]) {
    const proof = items.get(id).evidence.find(e => e.kind === "R");
    assert.equal(proof.path, "frontend/tests/leseTaskHost.browser.mjs", id);
    assert.match(proof.environment, /161699892288/);
  }
  for (const [id, file] of [["ID01", "collaboration_contract_tdd.rs"], ["DM01", "task_catalog_tdd.rs"],
    ["WK03", "session_review_tdd.rs"], ["AI01", "aiAgentSettings.test.mjs"]]) {
    const cell = items.get(id);
    const proof = cell.evidence.find(e => e.kind === "R");
    assert.equal(cell.scores.V, 2);
    assert.ok(proof.path.endsWith("/" + file) && cell.tests.includes(proof.path), id);
    assert.ok(proof.environment.includes(id === "AI01" ? "161699892288" : "161699892406"), id);
  }
  const artifact = items.get("OP04").evidence.find(e => e.kind === "A");
  assert.match(artifact.scope, /cyanrex-lab-v0\.9\.0.*18046132745.*783390631.*a50ee42cd5dab715aa87f06ad1e9ff72b98d4286974ef226ecfc73b42421bb27/);
});

test("local draft recovery does not promote membership, autonomy or personal delegation", async () => {
  const data = await network();
  const additions = ["WK11", "ID06", "OR01", "OR02", "OR03", "OR04", "AI07", "MS05", "UI08", "UI09"];
  const cells = new Map(data.cells.map(c => [c.id, c]));
  const edges = data.edges.slice(101, 119);
  const paths = data.chains.slice(30, 40);
  assert.deepEqual(data.cells.slice(63, 73).map(c => c.id).sort(), [...additions].sort());
  for (const id of additions.slice(1)) {
    const cell = cells.get(id);
    assert.equal(cell.state, "planned", id);
    assert.deepEqual(cell.scores, { D: 1, C: 0, V: 0, O: null }, id);
    assert.deepEqual(cell.evidence.map(e => e.kind), ["D"], id);
    assert.ok(paths.some(c => c.cells.includes(id)), id);
  }
  assert.deepEqual(cells.get("ID06").actors, ["human", "semantic-agent", "organization"]);
  for (const edge of edges) {
    assert.equal(edge.status, "missing", edge.id);
    assert.deepEqual(edge.evidence.map(e => e.kind), ["D"], edge.id);
    assert.ok(paths.some(c => c.edges.includes(edge.id)), edge.id);
  }
  const link = id => data.edges.find(e => e.id === id);
  for (const [id, from, to] of [["E101", "WK11", "WK01"], ["E109", "ID06", "AI07"],
    ["E111", "ID06", "MS05"], ["E113", "MS05", "AI07"], ["E114", "UI06", "UI08"]]) {
    assert.deepEqual([link(id).from, link(id).to, link(id).status], [from, to, id === "E101" ? "explicit" : "missing"]);
  }
  for (const locale of locales) {
    const book = await read(`docs/${locale}/next-architecture.md`);
    for (const id of additions) assert.ok(book.includes(id), `${locale}: ${id}`);
  }
});

test("the personal editor has an independent entry and a reviewed, manual file path", async () => {
  const data = await network();
  const draft = data.cells.find(c => c.id === "WK11");
  assert.equal(draft.plane, "local-draft");
  assert.equal(draft.state, "implemented");
  assert.deepEqual(draft.actors, ["human"]);
  assert.deepEqual(draft.scores, { D: 3, C: 2, V: 2, O: null });
  assert.equal(new Set([...draft.sources, ...draft.tests]).size, 25);
  assert.ok(draft.sources.includes("frontend/src/features/tasks/localDraft/coordinator.ts"));
  assert.ok(draft.tests.includes("frontend/tests/personalEntry.browser.mjs"));
  const byId = new Map([...data.cells, ...data.edges].map(row => [row.id, row]));
  for (const id of draftIds) {
    const row = byId.get(id);
    assert.ok(row.evidence.some(p => p.kind === "I" && draft.sources.includes(p.path)), id);
    assert.ok(row.evidence.some(p => p.kind === "R" && p.path === "frontend/tests/personalEntry.browser.mjs"), id);
  }
  for (const [id, from, status] of [["E100", "UI03", "explicit"], ["E120", "UI01", "connected"]]) {
    const edge = byId.get(id);
    assert.deepEqual([edge.from, edge.to, edge.status], [from, "WK11", status]);
  }
  const path = id => data.chains.find(c => c.id === id).edges;
  assert.deepEqual(path("personal-offline-restart"), ["E120"]);
  assert.deepEqual(path("file-to-personal-restart"), ["E009", "E100"]);
  assert.deepEqual(path("local-restart-to-share").map(id => byId.get(id).status),
    ["connected", "explicit", "explicit", "explicit"]);
  for (const id of ["E014", "E083", "E122"]) assert.equal(byId.get(id).status, "missing");
});

test("only four bounded capabilities from the fourth design block gain local evidence", async () => {
  const data = await network();
  const additions = ["OP05", "ID07", "ID08", "ID09", "ID10", "WK12", "WK13", "WK14", "OR05", "OR06",
    "CT01", "CT02", "CT03", "CT04", "CT05", "CT06"];
  const paths = data.chains.slice(40, 59);
  assert.deepEqual(data.cells.slice(73, 89).map(c => c.id), additions);
  for (const cell of data.cells.slice(73, 89)) {
    assert.ok(paths.some(p => p.cells.includes(cell.id)), cell.id);
    if (["ID08", "WK12", "OR05", "OR06"].includes(cell.id)) {
      assert.equal(cell.state, "implemented");
      assert.deepEqual(cell.scores, { D: 3, C: 2, V: 2, O: null });
      continue;
    }
    assert.equal(cell.state, "planned", cell.id);
    assert.deepEqual(cell.scores, { D: 1, C: 0, V: 0, O: null }, cell.id);
    assert.deepEqual(cell.tests, []);
    assert.deepEqual(cell.evidence.map(e => e.kind), ["D"], cell.id);
  }
  for (const edge of data.edges.slice(120, 154)) {
    if (["E121", "E128", "E136"].includes(edge.id)) {
      assert.equal(edge.status, "explicit");
      assert.ok(edge.evidence.some(p => p.kind === "R"), edge.id);
    } else {
      assert.equal(edge.status, "missing", edge.id);
      assert.deepEqual(edge.evidence.map(e => e.kind), ["D"], edge.id);
    }
    assert.ok(paths.some(p => p.edges.includes(edge.id)), edge.id);
  }
  for (const locale of locales) {
    const book = await read(`docs/${locale}/next-architecture.md`);
    for (const id of additions) assert.ok(book.includes(id), `${locale}: ${id}`);
  }
});

test("the design keeps both recovery choices, group authority and decryption independent", async () => {
  const data = await network();
  const path = id => data.chains.find(c => c.id === id).cells;
  assert.deepEqual(path("owner-recovery"), ["ID08", "ID09", "ID08", "ID06"]);
  assert.deepEqual(path("helper-recovery"), ["ID08", "ID10", "ID08", "ID06"]);
  assert.deepEqual(path("group-offline"), ["OP05", "ID08", "ID06", "OR01", "OR02", "ID05", "MS04", "MS05", "OR05"]);
  assert.deepEqual(path("private-loss"), ["WK11", "WK13", "WK14"]);
  assert.deepEqual(path("archive-access"), ["WK01", "OR05", "WK14"]);
  assert.deepEqual(path("self-hosted-backup"), ["ID08", "CT01", "CT03", "CT04", "WK14"]);
  assert.deepEqual(path("pro-entitlement"), ["ID07", "CT02", "CT03", "CT04"]);
  assert.deepEqual(path("pro-work-proof"), ["ID08", "CT02", "CT03", "CT05"]);
  assert.deepEqual(path("admin-twin"), ["OR02", "OR05", "CT03", "CT04"]);
  assert.deepEqual(path("admin-exit"), ["OR05", "OR06", "CT03"]);
  assert.deepEqual(path("delegated-sync"), ["ID06", "AI07", "UI09", "CT03", "CT05"]);
  // Even proposed provider connections must not imply an identity or membership grant.
  const seen = new Set(["ID07"]);
  for (const id of seen) for (const edge of data.edges) if (edge.from === id) seen.add(edge.to);
  for (const id of seen) assert.ok(id === "ID07" || id === "WK14" || id.startsWith("CT"), id);
  assert.deepEqual(data.edges.filter(e => e.from === "ID07").map(e => e.to), ["CT02"]);
  for (const target of ["CT04", "CT05"])
    assert.deepEqual(data.edges.filter(e => e.to === target).map(e => e.from), ["CT03"]);
});

test("the new inventory includes current content identity file federation agent and operating families", async () => {
  const data = await network();
  for (const prefix of ["UI", "TA", "ID", "WK", "DM", "RN", "FL", "FD", "AI", "OP", "TM", "MS", "EV", "OR", "CT"]) {
    assert.ok(data.cells.some(cell => cell.id.startsWith(prefix)), `${prefix}: current family missing`);
  }
  const planes = new Set(data.facets.planes);
  for (const plane of ["teaching-app", "local-draft", "private-host", "operator-tool", "internal-preparation", "external-proposal", "review-router", "group-host", "local-library"]) {
    assert.ok(planes.has(plane), `${plane}: independently declared execution plane`);
  }
});

test("three actual application paths have separate chains rather than implied authority cutover", async () => {
  const data = await network();
  const cells = new Map(data.cells.map(cell => [cell.id, cell]));
  const chains = new Map(data.chains.map(chain => [chain.id, chain]));
  for (const [id, plane] of [["teaching-loop", "teaching-app"], ["local-draft-loop", "local-draft"], ["private-host-save", "private-host"]]) {
    const chain = chains.get(id);
    assert.ok(chain?.cells.some(cell => cells.get(cell)?.plane === plane), `${id}: separate ${plane} representative chain`);
  }
  assert.ok(data.edges.some(edge => edge.status === "missing"), "missing connections remain first-class edges");
});

test("local Lese semantics SDK tool callers and signed compute workers retain distinct coordinates", async () => {
  const cells = new Map((await network()).cells.map(cell => [cell.id, cell]));
  const local = cells.get("UI02"), sdk = cells.get("AI02"), runner = cells.get("RN03"), autonomous = cells.get("AI03");
  assert.ok(local && sdk && runner && autonomous);
  assert.equal(local.plane, "local-draft");
  assert.match(local.sources.join("\n"), /lese/i);
  assert.ok(local.actors.includes("semantic-agent"));
  assert.match(sdk.sources.join("\n"), /sdk-js\/src\/agents\//);
  assert.match(runner.sources.join("\n"), /runner_agent|runner_job/);
  assert.ok(runner.actors.includes("compute-worker"));
  assert.ok(sdk.actors.includes("ai-tool-caller"));
  assert.equal(autonomous.state, "planned", "format adapters are not autonomous AI authority");
});

test("the archive records proof, pairing, grants and transport as future work", async () => {
  const data = await december7();
  const cells = new Map(data.cells.map(cell => [cell.id, cell]));
  assert.match(cells.get("FD01").sources.join("\n"), /federation_discovery|federation_mdns/);
  assert.match(cells.get("FD02").sources.join("\n"), /federation_identity/);
  for (const id of ["FD03", "FD04", "FD05", "FD06"]) {
    assert.equal(cells.get(id).state, "planned", `${id}: future trust boundary`);
    const incoming = data.edges.filter(edge => edge.to === id);
    assert.ok(incoming.length > 0, `${id}: explicit missing edge`);
    assert.ok(incoming.every(edge => edge.status === "missing"), `${id}: no implied proof or business connection`);
  }
});

test("bounded review, replication, mappings and BYOK have their own paths and stop at authority changes", async () => {
  const data = await network();
  const cells = new Map(data.cells.map(c => [c.id, c]));
  const edge = id => data.edges.find(e => e.id === id);
  for (const id of ["WK07", "WK09", "WK10", "MS01", "MS02", "MS03", "FD08"]) {
    assert.equal(cells.get(id).scores.C, id === "FD08" ? 1 : 2, id);
    assert.equal(cells.get(id).scores.V, 2, id);
  }
  for (const id of ["FD03", "FD04", "FD07", "AI04", "AI05", "DM03", "DM04", "MS04", "MS06", "FL05"])
    assert.equal(cells.get(id).state, "implemented", id);
  for (const id of ["WK08", "FD05", "FD06", "AI03", "AI06", "DM02", "UI07", "ID05"]) {
    assert.equal(cells.get(id).state, "planned", id);
    assert.ok(data.edges.some(e => e.status === "missing" && e.to === id), id);
  }
  for (const id of ["E014", "E024", "E025", "E026", "E040", "E043", "E045", "E053", "E083"])
    assert.equal(edge(id).status, "missing", id);
  for (const id of ["E062", "E063", "E064", "E068", "E069", "E080", "E081"])
    assert.equal(edge(id).status, "explicit", id);
  for (const id of ["E041", "E042"]) assert.equal(edge(id).status, "connected", id);
  for (const id of ["E074", "E076"]) {
    assert.ok(edge(id).evidence.some(p => p.kind === "I" && p.path.endsWith("/useTaskDraftController.ts")),
      `${id}: the confirmation and draft commit need their own implementation reference`);
  }
  assert.ok(edge("E076").evidence.some(p => p.kind === "I" && p.path.endsWith("/taskTextPlugin.ts")));
  assert.ok(cells.get("OP04").evidence.some(e => e.kind === "A"));
});

test("bilingual current reading views link the machine graph historical context and each other", async () => {
  const data = await network();
  const { renderCurrentNetworkRows, renderCurrentNetworkChains, renderCurrentNetworkSummary } = await import("../check-current-capability-network.mjs");
  const start = "<!-- current-network:start -->", end = "<!-- current-network:end -->";
  for (const locale of locales) {
    const relative = `docs/${locale}/current-capability-network.md`;
    const source = await read(relative);
    assert.match(source, /2026-12-07/);
    assert.match(source, /0\.7\.2/);
    for (const fragment of ["2026-12-24", "0.8.4", previousTag, "51521069090", "51533273827", "51533273863",
      review, "0.9.0", tag, "52286717214", "52286717516", "52286717416", "18046132745",
      "2026-12-27", "0.8.8", fifthTag, "52055989663", "52067854432", "52067854414", "17959069016",
      "2026-12-26", "0.8.5", fourthTag, "51559736171", "51874399234", "51874399169", "17883602285",
      "E04", "E05", "E11", "E014", "E083", "UI06", "WK10", "FD08"]) assert.ok(source.includes(fragment), fragment);
    assert.ok(parseDocumentation(source).links.includes("../" + archive));
    assert.ok(parseDocumentation(source).links.includes("../current-capability-network.json"), `${locale}: machine graph link`);
    await assertDocumentationReference(relative, `docs/${locale}/capability-maturity.md`);
    await assertDocumentationReference(relative, `docs/${locale}/platform-network.md`);
    await assertDocumentationReference(relative, `docs/${locale === "en" ? "zh-CN" : "en"}/current-capability-network.md`);
    assert.equal(source.split(start).length, 2, `${locale}: exactly one reading-view start marker`);
    assert.equal(source.split(end).length, 2, `${locale}: exactly one reading-view end marker`);
    assert.ok(source.indexOf(start) < source.indexOf(end), `${locale}: ordered reading-view markers`);
    const actual = source.slice(source.indexOf(start) + start.length, source.indexOf(end)).trim();
    assert.equal(actual, renderCurrentNetworkRows(data, locale), `${locale}: current machine coordinates and scores`);
    const summary = source.split("<!-- current-summary:start -->");
    assert.equal(summary.length, 2);
    const sections = summary[1].split("<!-- current-summary:end -->");
    assert.equal(sections.length, 2);
    assert.equal(sections[0].trim(), renderCurrentNetworkSummary(data, locale));
    const split = source.split("<!-- current-chains:start -->");
    assert.equal(split.length, 2);
    const [rows, ...rest] = split[1].split("<!-- current-chains:end -->");
    assert.equal(rest.length, 1);
    assert.equal(rows.trim(), renderCurrentNetworkChains(data, locale));
    // Representative chains overlap and do not visit every missing edge.
    const covered = new Set(data.chains.flatMap(chain => chain.edges));
    const otherGaps = data.edges.filter(e => e.status === "missing" && !covered.has(e.id));
    assert.deepEqual([...rest[0].matchAll(/^\| (E\d+) \|/gm)].map(match => match[1]),
      otherGaps.map(e => e.id), `${locale}: missing edges outside the path table`);
  }
});

test("entry reference and historical-map navigation reaches the current recalibration in both languages", async () => {
  for (const locale of locales) {
    const target = `docs/${locale}/current-capability-network.md`;
    for (const entry of ["README", "reference-index", "platform-network", "capability-maturity"]) {
      await assertDocumentationReference(`docs/${locale}/${entry}.md`, target);
    }
  }
});

test("the standard course generator mirrors the new graph and bilingual views without a second authored copy", async t => {
  const staging = await mkdtemp(path.join(await realpath(tmpdir()), "cyanrex-network-course-"));
  t.after(() => rm(staging, { recursive: true, force: true }));
  const destination = path.join(staging, "course"), source = path.join(root, "docs");
  const graph = "current-capability-network.json";
  const paths = [archive, graph, ...locales.map(locale => `${locale}/current-capability-network.md`)];
  await syncCourseDocs(source, destination);
  for (const relative of paths) {
    const expected = await read(`docs/${relative}`);
    assert.equal(await read(`frontend/public/course/${relative}`), expected, relative);
    assert.equal(await readFile(path.join(destination, relative), "utf8"), expected, relative);
  }
  await unlink(path.join(destination, graph));
  await syncCourseDocs(source, destination);
  assert.equal(await readFile(path.join(destination, graph), "utf8"), await read("docs/" + graph));
});
