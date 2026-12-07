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
const locales = ["en", "zh-CN"];
const legacyDigests = {
  "docs/platform-capability-tensor.json": "be421b345c1f7821fac5983c02cfbbd1281d7af471cc8cdc304fa4e6c4334258",
  "docs/functional-network.json": "bc16ef895c1f7b9f9d0b5d9195499d4efcba09466b3c85bdfcc04d20006ad30d",
};

test("recalibration preserves both dated machine snapshots byte for byte", async () => {
  for (const [relative, digest] of Object.entries(legacyDigests)) {
    const bytes = await readFile(path.join(root, relative));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, relative);
  }
});

test("current network identifies a reviewed 0.7.2 working tree rather than a released deployment", async () => {
  const { checkCurrentCapabilityNetwork } = await import("../check-current-capability-network.mjs");
  await checkCurrentCapabilityNetwork(root);
  const data = await network();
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

test("source review cannot promote historical runs into current verification or operational acceptance", async () => {
  const data = await network();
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

test("the new inventory includes current content identity file federation agent and operating families", async () => {
  const data = await network();
  for (const prefix of ["UI", "TA", "ID", "WK", "DM", "RN", "FL", "FD", "AI", "OP", "TM"]) {
    assert.ok(data.cells.some(cell => cell.id.startsWith(prefix)), `${prefix}: current family missing`);
  }
  const planes = new Set(data.facets.planes);
  for (const plane of ["teaching-app", "local-draft", "private-host", "operator-tool", "internal-preparation", "external-proposal"]) {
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

test("federation hints local keys proof pairing grants and transport do not collapse into trusted federation", async () => {
  const data = await network();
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

test("bilingual current reading views link the machine graph historical context and each other", async () => {
  const data = await network();
  const { renderCurrentNetworkRows } = await import("../check-current-capability-network.mjs");
  const start = "<!-- current-network:start -->", end = "<!-- current-network:end -->";
  for (const locale of locales) {
    const relative = `docs/${locale}/current-capability-network.md`;
    const source = await read(relative);
    assert.match(source, /2026-12-07/);
    assert.match(source, /0\.7\.2/);
    assert.ok(parseDocumentation(source).links.includes("../current-capability-network.json"), `${locale}: machine graph link`);
    await assertDocumentationReference(relative, `docs/${locale}/capability-maturity.md`);
    await assertDocumentationReference(relative, `docs/${locale}/platform-network.md`);
    await assertDocumentationReference(relative, `docs/${locale === "en" ? "zh-CN" : "en"}/current-capability-network.md`);
    assert.equal(source.split(start).length, 2, `${locale}: exactly one reading-view start marker`);
    assert.equal(source.split(end).length, 2, `${locale}: exactly one reading-view end marker`);
    assert.ok(source.indexOf(start) < source.indexOf(end), `${locale}: ordered reading-view markers`);
    const actual = source.slice(source.indexOf(start) + start.length, source.indexOf(end)).trim();
    assert.equal(actual, renderCurrentNetworkRows(data, locale), `${locale}: current machine coordinates and scores`);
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
  for (const relative of ["current-capability-network.json", ...locales.map(locale => `${locale}/current-capability-network.md`)]) {
    assert.equal(await read(`frontend/public/course/${relative}`), await read(`docs/${relative}`), relative);
  }
  const generator = await read("frontend/scripts/sync-course-docs.mjs");
  assert.match(generator, /await cp\(source, destination, \{ recursive: true, force: true \}\)/);
});
