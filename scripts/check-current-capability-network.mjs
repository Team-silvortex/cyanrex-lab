#!/usr/bin/env node

// Project-local source/evidence inventory, never a runtime registry or a test runner.
import { readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dimensions = ["D", "C", "V", "O"];
const kinds = ["D", "I", "R", "A", "X", "F"];
const gapKinds = ["open", "separate", "protected"];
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
  const entries = (values, where, keys, optional = []) => {
    const map = new Map();
    for (const [i, raw] of array(values, where).entries()) {
      const value = object(raw, `${where}[${i}]`, keys, optional);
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
  const edges = entries(data.edges, "edges", ["id", "from", "to", "relation", "status", "authority", "contract", "failure", "evidence", "next_gate", "owner", "reviewer"], ["gap_kind"]);
  // Older schema-2 inventories predate this distinction. Never silently turn
  // their unknowns into a backlog, or accept a half-classified review.
  const classified = [...edges.values()].some(edge => Object.hasOwn(edge, "gap_kind"));
  for (const [id, edge] of edges) {
    const where = `edges.${String(id)}`;
    reference(edge.from, cells, `${where}.from`); reference(edge.to, cells, `${where}.to`);
    oneOf(edge.relation, ["hard", "soft", "research"], `${where}.relation`);
    oneOf(edge.status, ["connected", "explicit", "missing"], `${where}.status`);
    if (edge.status === "missing" && classified) oneOf(edge.gap_kind, gapKinds, `${where}.gap_kind`);
    if (edge.status !== "missing" && Object.hasOwn(edge, "gap_kind")) errors.push(`${where}.gap_kind requires a missing edge`);
    for (const key of ["authority", "contract", "failure", "next_gate"]) string(edge[key], `${where}.${key}`);
    for (const key of ["owner", "reviewer"]) if (edge[key] !== null) string(edge[key], `${where}.${key}`);
    const proof = evidence(edge.evidence, `${where}.evidence`);
    const revisions = new Set(proof.filter(p => p.kind === "I" && p.revision).map(p => p.revision));
    for (const p of proof) {
      if (["R", "X", "F"].includes(p.kind) && !revisions.has(p.revision)) {
        errors.push(`${where} execution requires edge source evidence for this revision`);
      }
    }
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

// Each chain is counted once by its first gap, even when it revisits an edge.
// Distinct coverage is a different question from path outcomes.
function traceChain(chain, edges) {
  const steps = chain.edges.map(id => edges.get(id));
  const gap = steps.find(edge => edge.status === "missing");
  const outcome = gap ? gap.gap_kind ?? "unclassified"
    : steps.some(edge => edge.status === "explicit") ? "explicit" : "connected";
  return { steps, gap, outcome };
}

// A shared revision can support each piece of a route without a single
// end-to-end run. Never substitute a tag, an artifact or another local sample
// for the exact implementation + execution pair on a coordinate or an edge.
export function chainRegressionCoverage(data) {
  const base = data.snapshot.base_commit;
  const index = rows => new Map(rows.map(row => {
    const sources = new Set(row.evidence.filter(e => e.kind === "I" && e.revision).map(e => e.revision));
    const runs = row.evidence.filter(e => ["R", "X", "F"].includes(e.kind) && sources.has(e.revision));
    return [row.id, new Set(runs.map(e => e.revision))];
  }));
  const cells = index(data.cells), edges = index(data.edges);
  const blocked = new Set(data.edges.filter(e => e.status === "missing").map(e => e.id));
  return data.chains.map(({ id, cells: nodes, edges: steps }) => {
    if (steps.some(key => blocked.has(key))) return { id, kind: "blocked", revisions: [] };
    const sets = [...nodes.map(key => cells.get(key)), ...steps.map(key => edges.get(key))];
    if (sets.some(set => !set.size)) return { id, kind: "incomplete", revisions: [] };
    const revisions = [...sets[0]].filter(rev => sets.every(set => set.has(rev))).sort();
    const onBase = revisions.includes(base), local = revisions.some(rev => /^sha256:[\da-f]{64}$/.test(rev));
    const kind = onBase ? (local ? "both" : "base") : local ? "sample" : revisions.length ? "other" : "mixed";
    return { id, kind, revisions };
  });
}

export function summarizeCurrentNetwork(data) {
  const edges = new Map(data.edges.map(edge => [edge.id, edge]));
  const used = new Set(data.chains.flatMap(chain => chain.edges));
  const gaps = data.edges.filter(edge => edge.status === "missing");
  // Only open gaps are candidates for this comparison. The endpoint states
  // describe what can be inspected today, never an implied grant or a route.
  const state = new Map(data.cells.map(cell => [cell.id, cell.state]));
  const openByLeastReadyEndpoint = { implemented: [], prepared: [], planned: [] };
  for (const { id, from, to, gap_kind } of gaps) {
    if (gap_kind !== "open") continue;
    const pair = [state.get(from), state.get(to)];
    const least = pair.includes("planned") ? "planned" : pair.includes("prepared") ? "prepared" : "implemented";
    openByLeastReadyEndpoint[least].push(id);
  }
  const outcomes = data.chains.map(chain => traceChain(chain, edges).outcome);
  const count = (rows, field, keys) => Object.fromEntries(keys.map(key =>
    [key, rows.filter(row => field(row) === key).length]));
  const types = [...gapKinds, "unclassified"];
  return {
    states: count(data.cells, cell => cell.state, ["implemented", "prepared", "planned"]),
    verification: count(data.cells, cell => cell.scores.V ?? "unknown", [0, 1, 2, 3, "unknown"]),
    edges: count(data.edges, edge => edge.status, ["connected", "explicit", "missing"]),
    gaps: count(gaps, edge => edge.gap_kind ?? "unclassified", types),
    openByLeastReadyEndpoint,
    chains: count(outcomes, value => value, ["connected", "explicit", ...types]),
    regressions: count(chainRegressionCoverage(data), item => item.kind,
      ["base", "sample", "both", "other", "mixed", "incomplete", "blocked"]),
    usedCells: new Set(data.chains.flatMap(chain => chain.cells)).size,
    usedEdges: used.size,
    uncoveredGaps: gaps.filter(edge => !used.has(edge.id)).map(edge => edge.id),
  };
}

export function renderCurrentNetworkSummary(data, locale = "en") {
  const { states: s, verification: v, edges: e, gaps: g, chains: c, usedCells, usedEdges, uncoveredGaps,
    openByLeastReadyEndpoint: by, regressions: r } = summarizeCurrentNetwork(data);
  const zh = locale === "zh-CN";
  const lines = zh ? [
    "| 统计对象 | 按实际范围解读 |", "|---|---|",
    `| ${data.cells.length} 个坐标 | ${s.implemented} 有入口，${s.prepared} 已准备，${s.planned} 待实现 |`,
    `| 验证级别 | V3 ${v[3]}，V2 ${v[2]}，V1 ${v[1]}，V0 ${v[0]}，未评 ${v.unknown} |`,
    `| ${data.edges.length} 条边 | ${e.connected} 已接通，${e.explicit} 需显式组合，${e.missing} 未接通 |`,
    `| 未接通的原因 | ${g.open} 待验证，${g.separate} 另有入口，${g.protected} 保护边界${g.unclassified ? "，" + g.unclassified + " 未分类" : ""} |`,
    ...(g.open ? [`| 待验证边的两端 | ${by.implemented.length} 条两端都有入口，${by.prepared.length} 条两端都有实现但入口不全，${by.planned.length} 条至少一端仍在设计 |`] : []),
    `| ${data.chains.length} 条代表链 | ${c.connected} 已接通，${c.explicit} 需显式组合。按首个断点分，${c.open} 待验证，${c.separate} 另有入口，${c.protected} 保护边界${c.unclassified ? "，" + c.unclassified + " 未分类" : ""} |`,
    `| 无断点链的分段回归 | 仅基线 ${r.base}，仅本地样本 ${r.sample}，两者各自覆盖 ${r.both}，其他版本 ${r.other}，版本混用 ${r.mixed}，证据不全 ${r.incomplete} |`,
    `| 代表链去重 | 经过 ${usedCells} 个坐标、${usedEdges} 条边。另有 ${uncoveredGaps.length} 条未接通的边在链外 |`,
  ] : [
    "| Scope | Interpretation |", "|---|---|",
    `| ${data.cells.length} coordinates | ${s.implemented} implemented, ${s.prepared} prepared, ${s.planned} planned |`,
    `| Verification | V3 ${v[3]}, V2 ${v[2]}, V1 ${v[1]}, V0 ${v[0]}, unassessed ${v.unknown} |`,
    `| ${data.edges.length} edges | ${e.connected} connected, ${e.explicit} explicit, ${e.missing} missing |`,
    `| Missing edges | ${g.open} open, ${g.separate} separate entry, ${g.protected} protected${g.unclassified ? ", " + g.unclassified + " unclassified" : ""} |`,
    ...(g.open ? [`| Open edges by endpoint | ${by.implemented.length} with both implemented, ${by.prepared.length} with at least one prepared and neither planned, ${by.planned.length} with at least one planned |`] : []),
    `| ${data.chains.length} paths | ${c.connected} connected, ${c.explicit} explicit. By first gap, ${c.open} open, ${c.separate} separate entry, ${c.protected} protected${c.unclassified ? ", " + c.unclassified + " unclassified" : ""} |`,
    `| Per-step regressions on paths without gaps | Base only ${r.base}, local sample only ${r.sample}, both independently ${r.both}, other revision ${r.other}, mixed revisions ${r.mixed}, incomplete ${r.incomplete} |`,
    `| Distinct coverage | ${usedCells} coordinates and ${usedEdges} edges. ${uncoveredGaps.length} missing edges outside these paths |`,
  ];
  return lines.join("\n");
}

// Opt in to checking this checkout against a particular local sample. Later
// edits need not erase a valid historical observation from a published graph.
export async function verifyLocalSamples(repository = root) {
  const { data } = await checkCurrentCapabilityNetwork(repository);
  const samples = new Map();
  for (const item of [...data.cells, ...data.edges]) {
    for (const { revision, path: file } of item.evidence) {
      if (!revision?.startsWith("sha256:")) continue;
      if (!samples.has(revision)) samples.set(revision, new Set());
      samples.get(revision).add(file);
    }
  }
  const verified = [];
  for (const [revision, paths] of samples) {
    const digest = createHash("sha256");
    for (const file of [...paths].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
      const bytes = await readFile(path.join(repository, file));
      digest.update(`${createHash("sha256").update(bytes).digest("hex")}  ${file}\n`);
    }
    const actual = "sha256:" + digest.digest("hex");
    if (actual !== revision) throw new Error(`Local sample mismatch: expected ${revision}, observed ${actual}`);
    verified.push({ revision, files: paths.size });
  }
  return verified;
}

export function renderCurrentNetworkChains(data, locale = "en") {
  const edges = new Map(data.edges.map(edge => [edge.id, edge]));
  const zh = locale === "zh-CN";
  const header = zh ? "| 代表链 | 按顺序经过的边 | 接通情况 | 分段回归 |"
    : "| Path | Edges in order | Connectivity | Per-step regressions |";
  const coverage = chainRegressionCoverage(data);
  const labels = zh ? { base: "基线", sample: "本地样本", both: "各自覆盖", other: "其他版本",
    mixed: "版本混用", incomplete: "证据不全", blocked: "—" }
    : { base: "Base", sample: "Local sample", both: "Both independently", other: "Other revision",
      mixed: "Mixed revisions", incomplete: "Incomplete", blocked: "—" };
  return [header, "|---|---|---|---|", ...data.chains.map((chain, i) => {
    const { steps, gap, outcome } = traceChain(chain, edges);
    const reasons = zh ? { open: "待验证", protected: "保护边界", separate: "另有入口" }
      : { open: "open", protected: "protected", separate: "separate entry" };
    const reason = gap?.gap_kind ? " · " + reasons[gap.gap_kind] : "";
    const result = gap ? `${zh ? "首个断点" : "First gap"} ${gap.id} (${gap.from} → ${gap.to})${reason}`
      : outcome === "explicit" ? (zh ? "需显式组合" : "Explicit composition") : (zh ? "已接通" : "Connected");
    const path = steps.map(edge => edge.id + ({ connected: "", explicit: "⁺", missing: "×" })[edge.status]).join(" → ");
    return `| ${escape(chain.label[locale] ?? chain.label.en)} | ${escape(path)} | ${escape(result)} | ${labels[coverage[i].kind]} |`;
  })].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const views = new Map([["--markdown", renderCurrentNetworkRows], ["--chains", renderCurrentNetworkChains], ["--summary", renderCurrentNetworkSummary]]);
  const view = args.length === 2 && ["en", "zh-CN"].includes(args[1]) && views.get(args[0]);
  if (args.length === 1 && args[0] === "--verify-local") {
    try { console.log(JSON.stringify(await verifyLocalSamples(), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  } else if (args.length && !view) { console.error("Usage: node scripts/check-current-capability-network.mjs [--verify-local | --markdown|--chains|--summary en|zh-CN]"); process.exitCode = 1; }
  else {
    try { const { data, counts } = await checkCurrentCapabilityNetwork(); console.log(view ? view(data, args[1]) : JSON.stringify({
      ...counts, verification: "Structure and existing paths only; no referenced tests executed or deployment accepted" }, null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
