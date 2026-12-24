#!/usr/bin/env node

// Project-local source/evidence inventory, never a runtime registry or a test runner.
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dimensions = ["D", "C", "V", "O"];
const kinds = ["D", "I", "R", "A", "X", "F"];
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uFFFD\uD800-\uDFFF]/u.test(value);
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const repoPath = value => text(value) && value === value.trim() && !/[\\:#?\r\n\t]/.test(value)
  && !path.posix.isAbsolute(value) && value.split("/").every(p => p && p !== "." && p !== "..");

export function validateCurrentNetwork(input) {
  const errors = [];
  const object = (value, where, required, optional = []) => {
    if (!record(value)) { errors.push(`${where} must be an object`); return {}; }
    for (const key of required) if (!Object.hasOwn(value, key)) errors.push(`${where}.${key} is required`);
    for (const key of Object.keys(value)) {
      if (![...required, ...optional].includes(key)) errors.push(`${where} unknown field ${key}`);
    }
    return value;
  };
  const string = (value, where) => { if (!text(value)) errors.push(`${where} must be nonempty Unicode text`); };
  const array = (value, where) => {
    if (!Array.isArray(value)) { errors.push(`${where} must be an array`); return []; }
    return value;
  };
  const oneOf = (value, values, where) => {
    if (!values.includes(value)) errors.push(`${where} must be one of ${values.join(", ")}`);
  };
  const label = (value, where) => {
    const item = object(value, where, ["en", "zh-CN"]);
    string(item.en, `${where}.en`); string(item["zh-CN"], `${where}.zh-CN`);
  };
  const unique = (values, where) => {
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value)) errors.push(`${where} duplicate ${String(value)}`);
      seen.add(value);
    }
    return seen;
  };
  const reference = (value, values, where) => {
    if (!values.has(value)) errors.push(`${where} unknown reference ${String(value)}`);
  };
  const references = (values, allowed, where, repeated = false) => {
    const items = array(values, where);
    if (!repeated) unique(items, where);
    for (const value of items) reference(value, allowed, where);
    return items;
  };
  const paths = (values, where) => {
    const items = array(values, where); unique(items, where);
    for (const value of items) if (!repoPath(value)) errors.push(`${where} unsafe repository path`);
    return items;
  };
  const entries = (values, where, keys) => {
    const map = new Map();
    for (const [i, raw] of array(values, where).entries()) {
      const value = object(raw, `${where}[${i}]`, keys);
      if (typeof value.id !== "string" || !/^[A-Za-z][A-Za-z0-9._:-]*$/.test(value.id)) {
        errors.push(`${where}[${i}].id must be a stable identifier`);
      }
      if (map.has(value.id)) errors.push(`${where} duplicate ${String(value.id)}`);
      map.set(value.id, value);
    }
    return map;
  };
  const evidence = (values, where) => array(values, where).map((raw, i) => {
    const item = object(raw, `${where}[${i}]`, ["kind", "path", "scope"], ["date", "revision", "environment"]);
    oneOf(item.kind, kinds, `${where}.kind`); string(item.scope, `${where}.scope`);
    if (!repoPath(item.path)) errors.push(`${where} unsafe evidence path`);
    if (Object.hasOwn(item, "revision")) string(item.revision, `${where}.revision`);
    if (["R", "A", "X", "F"].includes(item.kind)) {
      if (!date(item.date)) errors.push(`${where}.date requires a recorded execution date`);
      else if (date(snapshot.date) && item.date > snapshot.date) errors.push(`${where}.date is after snapshot`);
      if (!Object.hasOwn(item, "revision")) errors.push(`${where}.revision is required`);
      string(item.environment, `${where}.environment`);
    }
    return item;
  });

  const data = object(input, "network", ["schema_version", "snapshot", "paradigm", "facets", "cells", "edges", "chains", "legacy_coverage"]);
  if (data.schema_version !== 2) errors.push("schema_version must be 2");
  const snapshot = object(data.snapshot, "snapshot", ["date", "source_version", "base_commit", "tree_state", "scope", "verification"]);
  if (!date(snapshot.date)) errors.push("snapshot.date must be an exact date");
  if (typeof snapshot.source_version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(snapshot.source_version)) {
    errors.push("snapshot.source_version must be a product version");
  }
  if (typeof snapshot.base_commit !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(snapshot.base_commit)) {
    errors.push("snapshot.base_commit must be a full Git hash");
  }
  oneOf(snapshot.tree_state, ["commit", "working-tree"], "snapshot.tree_state");
  string(snapshot.scope, "snapshot.scope"); string(snapshot.verification, "snapshot.verification");
  const paradigm = object(data.paradigm, "paradigm", ["scope", "references", "rule"]);
  if (paradigm.scope !== "project-local") errors.push("paradigm.scope must be project-local");
  string(paradigm.rule, "paradigm.rule");
  const links = array(paradigm.references, "paradigm.references");
  if (!links.length) errors.push("paradigm.references must retain design provenance");
  unique(links, "paradigm.references");
  for (const link of links) {
    try { const url = new URL(link); if (url.protocol !== "https:") throw new Error(); }
    catch { errors.push("paradigm.references must use HTTPS URLs"); }
  }

  const rawFacets = object(data.facets, "facets", ["architecture", "planes", "actors"]);
  const facets = {};
  for (const key of ["architecture", "planes", "actors"]) {
    const items = array(rawFacets[key], `facets.${key}`);
    if (!items.length) errors.push(`facets.${key} must not be empty`);
    items.forEach(item => string(item, `facets.${key}`));
    facets[key] = unique(items, `facets.${key}`);
  }
  const cells = entries(data.cells, "cells", ["id", "label", "architecture", "plane", "actors", "state", "sources", "tests", "scores", "evidence", "authority", "persistence", "limits", "next_gate"]);
  if (!cells.size) errors.push("cells must not be empty");
  for (const [id, cell] of cells) {
    const where = `cells.${String(id)}`;
    label(cell.label, `${where}.label`);
    reference(cell.architecture, facets.architecture, `${where}.architecture`);
    reference(cell.plane, facets.planes, `${where}.plane`);
    const actors = references(cell.actors, facets.actors, `${where}.actors`);
    if (!actors.length) errors.push(`${where}.actors must not be empty`);
    oneOf(cell.state, ["implemented", "prepared", "planned"], `${where}.state`);
    const sources = paths(cell.sources, `${where}.sources`), tests = paths(cell.tests, `${where}.tests`);
    for (const key of ["authority", "persistence", "limits", "next_gate"]) string(cell[key], `${where}.${key}`);
    const scores = object(cell.scores, `${where}.scores`, dimensions);
    for (const key of dimensions) {
      if (scores[key] !== null && (!Number.isInteger(scores[key]) || scores[key] < 0 || scores[key] > 3)) {
        errors.push(`${where}.scores.${key} must be null or an integer 0..3`);
      }
    }
    const proof = evidence(cell.evidence, `${where}.evidence`);
    if (cell.state === "planned" && (scores.D > 1 || scores.C > 0 || scores.V > 0 || scores.O > 0)) {
      errors.push(`${where} planned capability cannot claim implementation, connection or execution`);
    }
    if (scores.D >= 2 && !sources.length) errors.push(`${where} implemented scores require sources`);
    if ((scores.D === 3 || scores.V >= 1) && !tests.length) errors.push(`${where} D=3 or V>=1 requires tests`);
    if ((scores.D >= 2 || scores.V >= 1) && !proof.some(p => p.kind === "I")) errors.push(`${where} requires source evidence`);
    // Older source-only snapshots have no revision per item. When pinned, a
    // historical run can remain in the ledger but cannot promote this source.
    const revisions = new Set(proof.filter(p => p.kind === "I" && p.revision).map(p => p.revision));
    const supports = (...kinds) => proof.some(p => kinds.includes(p.kind) && (!revisions.size || revisions.has(p.revision)));
    if (scores.V >= 2 && !supports("R", "X", "F")) errors.push(`${where} V>=2 requires execution evidence for this revision`);
    if (scores.V === 3 && !supports("X", "F")) errors.push(`${where} V=3 requires integration evidence for this revision`);
    if ((scores.C === 3 || scores.O === 3) && !supports("F")) errors.push(`${where} C/O=3 requires field evidence for this revision`);
  }
  const edges = entries(data.edges, "edges", ["id", "from", "to", "relation", "status", "authority", "contract", "failure", "evidence", "next_gate", "owner", "reviewer"]);
  for (const [id, edge] of edges) {
    const where = `edges.${String(id)}`;
    reference(edge.from, cells, `${where}.from`); reference(edge.to, cells, `${where}.to`);
    oneOf(edge.relation, ["hard", "soft", "research"], `${where}.relation`);
    oneOf(edge.status, ["connected", "explicit", "missing"], `${where}.status`);
    for (const key of ["authority", "contract", "failure", "next_gate"]) string(edge[key], `${where}.${key}`);
    for (const key of ["owner", "reviewer"]) if (edge[key] !== null) string(edge[key], `${where}.${key}`);
    const proof = evidence(edge.evidence, `${where}.evidence`);
    if (edge.status !== "missing" && (cells.get(edge.from)?.state === "planned" || cells.get(edge.to)?.state === "planned")) {
      errors.push(`${where} planned endpoint requires missing edge`);
    }
    if (edge.status !== "missing" && !proof.some(p => p.kind === "I")) errors.push(`${where} connected edge requires independent source evidence`);
  }
  const chains = entries(data.chains, "chains", ["id", "label", "cells", "edges"]);
  for (const [id, chain] of chains) {
    const where = `chains.${String(id)}`;
    label(chain.label, `${where}.label`);
    const nodes = references(chain.cells, cells, `${where}.cells`, true);
    const links = references(chain.edges, edges, `${where}.edges`, true);
    if (nodes.length < 2 || links.length !== nodes.length - 1) errors.push(`${where} edge count must equal cells minus one`);
    links.forEach((link, i) => {
      const edge = edges.get(link);
      if (edge && (edge.from !== nodes[i] || edge.to !== nodes[i + 1])) errors.push(`${where} edge must match adjacent cells`);
    });
  }
  const coverage = entries(data.legacy_coverage, "legacy_coverage", ["id", "disposition", "current"]);
  for (const [id, item] of coverage) {
    oneOf(item.disposition, ["mapped", "historical-only"], `legacy_coverage.${String(id)}.disposition`);
    const mapped = references(item.current, cells, `legacy_coverage.${String(id)}.current`);
    if (item.disposition === "mapped" && !mapped.length) errors.push(`legacy_coverage.${String(id)} mapped entry requires current coordinates`);
    if (item.disposition === "historical-only" && mapped.length) errors.push(`legacy_coverage.${String(id)} historical-only entry cannot imply mapping`);
  }
  return errors;
}

export async function checkCurrentCapabilityNetwork(repository = root) {
  const data = JSON.parse(await readFile(path.join(repository, "docs/current-capability-network.json"), "utf8"));
  const errors = validateCurrentNetwork(data);
  if (errors.length) throw new Error(errors.join("\n"));
  const original = JSON.parse(await readFile(path.join(repository, "docs/platform-capability-tensor.json"), "utf8"));
  const previous = new Set(original.cells.map(cell => cell.id));
  const mapped = new Set(data.legacy_coverage.map(cell => cell.id));
  if (previous.size !== mapped.size || [...previous].some(id => !mapped.has(id))) {
    throw new Error("legacy coverage must retain every exact historical cell and no invented cell");
  }
  const references = new Set();
  for (const cell of data.cells) {
    [...cell.sources, ...cell.tests, ...cell.evidence.map(item => item.path)].forEach(item => references.add(item));
  }
  data.edges.flatMap(edge => edge.evidence).forEach(item => references.add(item.path));
  const actualRoot = await realpath(repository);
  for (const reference of references) {
    const actual = await realpath(path.join(actualRoot, reference));
    const relative = path.relative(actualRoot, actual);
    if (relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative)) {
      throw new Error("network reference resolves outside repository");
    }
    if (!(await stat(actual)).isFile()) throw new Error("network reference must resolve to a regular file");
  }
  return { data, counts: { cells: data.cells.length, edges: data.edges.length, chains: data.chains.length,
    missingEdges: data.edges.filter(edge => edge.status === "missing").length,
    historicalCells: data.legacy_coverage.length, files: references.size } };
}

const escape = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/\|/g, "&#124;").replace(/[\r\n]+/g, " ")
  .replace(/[\\`\[\]]/g, "\\$&");

export function renderCurrentNetworkRows(data, locale = "en") {
  const chinese = locale === "zh-CN";
  const states = chinese ? { implemented: "已实现", prepared: "显式准备", planned: "待实现" }
    : { implemented: "implemented", prepared: "prepared", planned: "planned" };
  const headers = chinese ? "| 坐标 | 功能 | 运行路径 | 状态 | D/C/V/O |"
    : "| Coordinate | Capability | Plane | State | D/C/V/O |";
  return [headers, "|---|---|---|---|---|", ...data.cells.map(cell => {
    const scores = dimensions.map(key => cell.scores[key] ?? "?").join("/");
    return `| ${escape(cell.id)} | ${escape(cell.label[locale] ?? cell.label.en)} | ${escape(cell.plane)} | ${states[cell.state]} | ${scores} |`;
  })].join("\n");
}

export function renderCurrentNetworkChains(data, locale = "en") {
  const edges = new Map(data.edges.map(edge => [edge.id, edge]));
  const zh = locale === "zh-CN";
  const header = zh ? "| 代表链 | 按顺序经过的边 | 接通情况 |" : "| Path | Edges in order | Connectivity |";
  return [header, "|---|---|---|", ...data.chains.map(chain => {
    const steps = chain.edges.map(id => edges.get(id));
    const gap = steps.find(edge => edge.status === "missing");
    const composed = steps.some(edge => edge.status === "explicit");
    const result = gap ? `${zh ? "首个断点" : "First gap"} ${gap.id} (${gap.from} → ${gap.to})`
      : composed ? (zh ? "需显式组合" : "Explicit composition") : (zh ? "已接通" : "Connected");
    const path = steps.map(edge => edge.id + ({ connected: "", explicit: "⁺", missing: "×" })[edge.status]).join(" → ");
    return `| ${escape(chain.label[locale] ?? chain.label.en)} | ${escape(path)} | ${escape(result)} |`;
  })].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const views = new Map([["--markdown", renderCurrentNetworkRows], ["--chains", renderCurrentNetworkChains]]);
  const view = args.length === 2 && ["en", "zh-CN"].includes(args[1]) && views.get(args[0]);
  if (args.length && !view) { console.error("Usage: node scripts/check-current-capability-network.mjs [--markdown|--chains en|zh-CN]"); process.exitCode = 1; }
  else {
    try { const { data, counts } = await checkCurrentCapabilityNetwork(); console.log(view ? view(data, args[1]) : JSON.stringify({
      ...counts, verification: "Structure and existing paths only; no referenced tests executed or deployment accepted" }, null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
