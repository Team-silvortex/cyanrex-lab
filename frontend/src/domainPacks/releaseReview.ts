import { invalid, object } from "../features/tasks/payloadJson";
import type { DraftContent, PayloadConverter } from "../features/tasks/payloadConverter";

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

export const releaseReviewConverter: PayloadConverter = {
  id: "gewyvern", name: "gewyvern.release-gate", version: 1, maxInputBytes: 256 * 1024,
  titleKey: "taskDraft.payloadGewyvern", integerFields: ["schema_version"], project: releaseReview,
  slots: [{ id: "release-gate" }],
};
