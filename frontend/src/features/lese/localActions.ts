import { reviewedTask, runReviewedAction, type ModuleLoader, type Receipt, type ReviewedControls } from "./reviewedAction";

export const localActions = {
  organize_files: reviewedTask("organize_files", "apply_order", "Reorder local list", "list",
    "Apply one approved permutation. Compare the visible list and its in-memory shelf.", "shelf"),
  review_document: reviewedTask("review_document", "show_findings", "Review current text", "source",
    "Show matching lines in the current text. Check source and findings without editing.", "findings"),
  prepare_review_notes: reviewedTask("prepare_review_notes", "show_notes", "Preview review notes", "selection",
    "Check the selected excerpts and show a plain-text preview without downloading or editing.", "notes"),
} as const;

export async function runLocalAction<T extends keyof typeof localActions>(task: T, signal: AbortSignal,
  load: ModuleLoader, controls: ReviewedControls): Promise<Receipt<T>> {
  if (task !== "organize_files" && task !== "review_document" && task !== "prepare_review_notes") {
    throw new Error("localReview.invalid");
  }
  signal.throwIfAborted();
  // Leave the preview and manual controls usable even when the browser has
  // disabled Wasm entirely. Don't request or decode a module it cannot run.
  const wasm: typeof WebAssembly & { Suspending?: unknown; promising?: unknown } = globalThis.WebAssembly;
  if (typeof wasm?.compile !== "function" || typeof wasm.Suspending !== "function" || typeof wasm.promising !== "function") {
    throw new Error("wasm_jspi_unavailable");
  }
  const receipt = await runReviewedAction(localActions[task], signal, load, controls);
  if (receipt.task !== task) throw new Error("localReview.invalid");
  return { task, effects: receipt.effects, status: receipt.status };
}
