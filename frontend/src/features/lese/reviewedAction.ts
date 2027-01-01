import { AgentSession, createRegisteredAgentHost, createRegisteredApplication, createSemanticProvider,
  type ControlState } from "@leselang/bridge";
import { createWasmTransport } from "@leselang/bridge/wasm";
import { defineRegisteredTask, type SemanticDescriptionV2, type SemanticReportSegment } from "@leselang/bridge";

const ticket = { kind: "input", name: "ticket" } as const;
const failure = { kind: "string", value: "" } as const;
function field(phase: "objects_before" | "objects_after", control: string, name = "value"): SemanticReportSegment[] {
  return [{ kind: "field", name: phase }, { kind: "match", field: "identifier", value: control }, { kind: "field", name }];
}

// Every confirmation owns a single task and a single possible write target.
export function reviewedTask<T extends "revise_text" | "assemble_text" | "index_text" | "organize_files"
  | "review_document" | "prepare_review_notes">(
  id: T, button: string, title: string, surface: "editor" | "list" | "source" | "selection", summary: string,
  model: "draft" | "shelf" | "findings" | "notes" = "draft",
) {
  const check = surface + "_check";
  const modelCheck = model + "_check";
  const task = defineRegisteredTask({
    id, summary,
    inputs: [{ name: ticket.name, scalar_type: "string" }], execution: "named_text", failure,
    steps: [
      { kind: "read_control", control: button, binding: "reviewed" },
      { kind: "guard", conditions: [
        { kind: "equal", left: { kind: "field", binding: "reviewed", name: "value" }, right: ticket },
      ], failure },
      { kind: "click_control", control: button, binding: "applied" },
    ],
    result: { kind: "field", binding: "applied", name: "value" },
    verification: {
      kind: "javascript_task_run", max_fuel: 10000, require_verified: false,
      result: { kind: "observed", scalar_type: "string", path: field("objects_after", modelCheck) },
      predicates: [
        { id: "applied_once", left: { kind: "path", path: field("objects_before", button, "clicks") },
          relation: { kind: "increased_by", amount: 1 }, right: { kind: "path", path: field("objects_after", button, "clicks") } },
        { id: surface + "_matches", left: { kind: "path", path: field("objects_after", check) },
          relation: { kind: "equal" }, right: ticket },
        { id: model + "_matches", left: { kind: "path", path: field("objects_after", modelCheck) },
          relation: { kind: "equal" }, right: ticket },
      ],
    },
  });
  const catalog: SemanticDescriptionV2 = {
    version: 2,
    operations: [
      { operation: "gui.find", summary: "Locate the approved action.", effect: "read", completion: "value" },
      { operation: "gui.observe", summary: "Read the review ticket.", effect: "read", completion: "value" },
      { operation: "gui.click", summary: title + " once.", effect: "write", completion: "submission" },
    ],
    tasks: [task],
  };
  const window = { draft: "task-draft", shelf: "local-files", findings: "document-review", notes: "review-notes" }[model];
  return { id, button, title, check, modelCheck, window, catalog } as const;
}

export type ModuleLoader = (signal: AbortSignal) => Promise<WebAssembly.Module>;
export interface ReviewedControls {
  apply(): void;
  surfaceMatches(applied: boolean): boolean;
  modelMatches(applied: boolean): boolean;
}
export type Receipt<T extends string> = { task: T; status: "verified"; effects: number };

const nonce = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");

/** Only a one-use ticket crosses the bridge. The caller owns the reviewed data and both comparisons. */
export async function runReviewedAction<T extends ReturnType<typeof reviewedTask>>(review: T, signal: AbortSignal,
  load: ModuleLoader, controls: ReviewedControls): Promise<Receipt<T["id"]>> {
  signal.throwIfAborted();
  const module = await load(signal);
  signal.throwIfAborted();
  const error = review.modelCheck === "draft_check" ? "taskDraft" : "localReview";
  const ticket = nonce();
  let applied = false;
  function requirePending() {
    signal.throwIfAborted();
    if (applied || !controls.surfaceMatches(false) || !controls.modelMatches(false)) throw new Error(error + ".stale");
  }
  function check(title: string, matches: boolean): ControlState {
    return { role: "text_field", title, value: matches ? ticket : "", enabled: true, editable: false, clicks: 0 };
  }
  const application = createRegisteredApplication({
    [review.button]: {
      read: () => ({ role: "button", title: review.title, value: ticket,
        enabled: !applied && !signal.aborted, editable: false, clicks: Number(applied) }),
      click(context) {
        requirePending();
        context.commit(() => {
          requirePending();
          controls.apply();
          applied = true;
        });
      },
    },
    [review.check]: { read: () => check("Surface match", controls.surfaceMatches(applied)) },
    [review.modelCheck]: { read: () => check("Model match", controls.modelMatches(applied)) },
  });
  const host = createRegisteredAgentHost({
    window: review.window, epoch: nonce(), application, transport: createWasmTransport(module, { semantics: review.catalog }),
    executionReports: "v1", observations: { before: "objects_before", after: "objects_after" },
  });
  const session = new AgentSession({ host, provider: createSemanticProvider() });
  const cancel = () => { session.cancel(); host.close(); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    requirePending();
    const outcome = await session.submit("task " + review.id + ":" + ticket);
    signal.throwIfAborted();
    if (outcome.status !== "verified" || typeof outcome.report !== "string" || !applied
      || !controls.surfaceMatches(true) || !controls.modelMatches(true)) throw new Error(error + ".stale");
    const { effects } = JSON.parse(outcome.report);
    if (!Number.isSafeInteger(effects) || effects < 1) throw new Error(error + ".invalid");
    return { task: review.id, status: "verified", effects };
  } finally {
    signal.removeEventListener("abort", cancel);
    host.close();
  }
}
