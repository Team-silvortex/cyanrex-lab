import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { assertDocumentationReference, parseDocumentation } from "./helpers/documentation-navigation.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = relative => readFile(path.join(root, relative), "utf8");
const network = async () => JSON.parse(await read("docs/current-capability-network.json"));
const archive = "capability-network-2026-12-07.json";
const december7 = async () => JSON.parse(await read("docs/" + archive));
const tag = "4a1d40bbf42a7aba7a2a13f66c32b4b7f7c1e14b";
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

test("the 0.8.4 review retains every former coordinate, directed edge and chain", async () => {
  const { checkCurrentCapabilityNetwork } = await import("../check-current-capability-network.mjs");
  const { data } = await checkCurrentCapabilityNetwork(root);
  const old = await december7();
  assert.equal(data.snapshot.date, "2026-12-24");
  assert.equal(data.snapshot.source_version, "0.8.4");
  assert.equal(data.snapshot.base_commit, tag);
  assert.equal(data.snapshot.tree_state, "working-tree");
  assert.match(data.snapshot.scope, /UI06/);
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
    for (const [i, count] of sizes(data).entries()) assert.ok(guide.includes(`| ${baseline[i]} | ${count} |`), locale);
    for (const id of ["E025", "E040", "E048", "E062", "E068", "E069"]) assert.ok(guide.includes(id), id);
    assert.ok(guide.includes(data.cells.find(c => c.id === "UI06").evidence[0].revision.split(":")[1]));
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

test("execution credit is tied to the reviewed tree, with no joint or field acceptance", async () => {
  const data = await network();
  const local = data.cells.find(c => c.id === "UI06").evidence[0].revision;
  assert.match(local, /^worktree-sha256:[a-f0-9]{64}$/);
  for (const item of [...data.cells, ...data.edges]) {
    const overlay = item.id === "UI06" || item.from === "UI06" || item.to === "UI06";
    for (const proof of item.evidence) {
      assert.ok(["D", "I", "R", "A"].includes(proof.kind), item.id);
      assert.ok(proof.scope.trim(), item.id);
      if (proof.kind !== "D") assert.equal(proof.revision, overlay ? local : tag, item.id);
      if (["R", "A"].includes(proof.kind)) {
        assert.equal(proof.date, data.snapshot.date, item.id);
        if (overlay) assert.match(proof.environment, /local/i);
        else assert.match(proof.environment, /51533273827|51533273863/, item.id);
      }
      if (proof.kind === "A") assert.equal(item.id, "OP04");
    }
    if (item.scores) {
      assert.equal(item.scores.O, null, item.id);
      assert.equal(item.scores.V === 2, item.evidence.some(e => e.kind === "R"), item.id);
    }
  }
});

test("the new inventory includes current content identity file federation agent and operating families", async () => {
  const data = await network();
  for (const prefix of ["UI", "TA", "ID", "WK", "DM", "RN", "FL", "FD", "AI", "OP", "TM", "MS", "EV"]) {
    assert.ok(data.cells.some(cell => cell.id.startsWith(prefix)), `${prefix}: current family missing`);
  }
  const planes = new Set(data.facets.planes);
  for (const plane of ["teaching-app", "local-draft", "private-host", "operator-tool", "internal-preparation", "external-proposal", "review-router"]) {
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
    assert.equal(cells.get(id).scores.C, 1, id);
    assert.equal(cells.get(id).scores.V, 2, id);
  }
  for (const id of ["FD03", "FD04", "FD07", "AI04", "AI05", "DM03", "DM04"])
    assert.equal(cells.get(id).state, "implemented", id);
  for (const id of ["WK08", "FD05", "FD06", "AI03", "AI06", "DM02", "UI07", "MS04", "ID05"]) {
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
  const { renderCurrentNetworkRows, renderCurrentNetworkChains } = await import("../check-current-capability-network.mjs");
  const start = "<!-- current-network:start -->", end = "<!-- current-network:end -->";
  for (const locale of locales) {
    const relative = `docs/${locale}/current-capability-network.md`;
    const source = await read(relative);
    assert.match(source, /2026-12-07/);
    assert.match(source, /0\.7\.2/);
    for (const fragment of ["2026-12-24", "0.8.4", tag, "51521069090", "51533273827", "51533273863",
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

test("the standard course generator mirrors the new graph and bilingual views without a second authored copy", async () => {
  for (const relative of [archive, "current-capability-network.json", ...locales.map(locale => `${locale}/current-capability-network.md`)]) {
    assert.equal(await read(`frontend/public/course/${relative}`), await read(`docs/${relative}`), relative);
  }
  const generator = await read("frontend/scripts/sync-course-docs.mjs");
  assert.match(generator, /await cp\(source, destination, \{ recursive: true, force: true \}\)/);
});
