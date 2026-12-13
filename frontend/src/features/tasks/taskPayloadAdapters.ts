import { addPayloadItem, createTaskDraft, serializeTaskDraft, updateTaskTitle, type TaskDraft } from "./taskDraft";
import { decodePayloadJson, invalid, object } from "./payloadJson";
import manifest from "./task-payload-catalog.json" with { type: "json" };

// The checked-in JSON is the Rust CLI's --list-json output for frontend-only builds.
// Only these implementations can handle input. File contents never select a plugin.
const converters = [
  { name: "cyanrex.meeting-minutes", version: 1, project: meetingMinutes },
  { name: "gewyvern.release-gate", version: 1, project: releaseReview },
];

function bindCatalog() {
  if (manifest.format !== "cyanrex.task-payload-catalog" || manifest.version !== 1
    || manifest.input !== "application/json" || manifest.output !== "cyanrex.task-draft"
    || manifest.outputVersion !== 1 || manifest.language !== "plaintext"
    || manifest.plugins.length !== converters.length) invalid();
  const remaining = new Set(converters);
  const ids = new Set<string>();
  return manifest.plugins.map(plugin => {
    const converter = converters.find(c => c.name === plugin.name && c.version === plugin.version);
    if (!converter || !remaining.delete(converter) || ids.has(plugin.id)
      || !Number.isSafeInteger(plugin.maxInputBytes) || plugin.maxInputBytes < 1
      || plugin.maxInputBytes > 256 * 1024) invalid();
    ids.add(plugin.id);
    const outputs = Object.freeze(plugin.outputs.map(output => Object.freeze({ ...output })));
    const schema = Object.freeze({ ...plugin, outputs });
    return { schema, project: converter.project };
  });
}

const builtins = bindCatalog();
export const TASK_PAYLOAD_ADAPTERS = Object.freeze(builtins.map(entry => entry.schema));
export type TaskPayloadAdapter = typeof TASK_PAYLOAD_ADAPTERS[number];
export const TASK_PAYLOAD_INPUT = manifest.input;

type DraftContent = { title: string; items: Map<string, string> };

function meetingMinutes(input: unknown): DraftContent {
  const { title, minutes, actions = "" } = object(input, ["title", "minutes"], ["actions"]);
  if (typeof title !== "string" || typeof minutes !== "string"
    || !/\P{White_Space}/u.test(minutes) || typeof actions !== "string") invalid();
  const items = new Map([["minutes", minutes]]);
  // Only omit allowed whitespace. Other controls must reach the common text validator.
  if (/[^\t\n\r\p{Z}]/u.test(actions)) items.set("actions", actions);
  return { title, items };
}

const stages = ["build_packages", "release_container_check", "three_module_stack_smoke",
  "debugger_cross_validation", "pathological_container_validation", "remote_linux_host_validation"];
const labels = [["incomplete", "needs_review"], ["local_only", "remote_missing"],
  ["partial", "followup_required"], ["watch", "timing_watch"],
  ["blocked_external", "apple_credentials_blocked"], ["full", "ready"]];

function releaseReview(input: unknown): DraftContent {
  const report = object(input, ["schema_version", "command", "name", "ok", "checks", "evidence_dir", "extra"], []);
  const { ok, checks } = report;
  if (report.schema_version !== 1 || report.command !== "release-gate" || typeof report.name !== "string"
    || typeof report.evidence_dir !== "string" || typeof ok !== "boolean" || !Array.isArray(checks)
    || checks.some(check => typeof check !== "string")) invalid();
  const extra = object(report.extra, ["gate_posture", "ship_signal", "stages", "remote"]);
  const flags = object(extra.stages, stages);
  const pair = labels.find(([p, s]) => p === extra.gate_posture && s === extra.ship_signal);
  if (!pair) invalid();
  const [posture, signal] = pair;
  let count = 0;
  for (const stage of stages) {
    const check = stage === "build_packages" ? "build_packages_in_container" : stage;
    if (flags[stage] !== checks.includes(check)) invalid();
    if (flags[stage]) count++;
  }
  if (extra.remote !== null) object(extra.remote);
  if (flags.remote_linux_host_validation !== (extra.remote !== null)) invalid();
  // A reused build may be absent. All four local checks and the remote check are still required.
  if (signal === "ready" && (!ok || stages.some(key => key !== "build_packages" && !flags[key]))) invalid();
  const summary = "Gewyvern release-gate v1\nUnverified report for human review.\n\n"
    + "ok = " + ok + "\ngate_posture = " + posture + "\nship_signal = " + signal
    + "\nstages reported = " + count + "/6\n\nReview the original evidence separately. This summary grants no approval.";
  return { title: "Gewyvern release review", items: new Map([["release-gate", summary]]) };
}

export function prepareTaskPayload(name: string, version: number, bytes: Uint8Array): TaskDraft {
  const [adapter, duplicate] = builtins.filter(({ schema }) => schema.name === name && schema.version === version);
  if (!adapter || duplicate || !(bytes instanceof Uint8Array)) invalid();
  if (bytes.byteLength > adapter.schema.maxInputBytes) throw new Error("taskDraft.tooLarge");
  try {
    const { title, items } = adapter.project(decodePayloadJson(bytes, ["schema_version"]));
    if (!/\P{White_Space}/u.test(title)) invalid();
    let draft = updateTaskTitle(createTaskDraft(), title);
    for (const { id, filename, optional } of adapter.schema.outputs) {
      const text = items.get(id);
      if (text === undefined && optional) continue;
      if (text === undefined) invalid();
      items.delete(id);
      draft = addPayloadItem(draft, { id, filename, text, revision: 1, kind: "text", language: "plaintext" });
    }
    if (items.size) invalid();
    serializeTaskDraft(draft);
    return draft;
  } catch {
    // JSON syntax errors can contain excerpts of the original private input.
    return invalid();
  }
}
