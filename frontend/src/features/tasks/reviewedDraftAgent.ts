import { runReviewedAction, type Receipt } from "../lese/reviewedAction";
import { reviewedDrafts, type bodyRevisionTask } from "./bodyRevisionCatalog";
import { loadDraftAgentModule } from "./draftAgentRuntime";

interface DraftControls {
  apply(): void;
  draftMatches(applied: boolean): boolean;
}

interface RevisionControls extends DraftControls {
  editorMatches(applied: boolean): boolean;
}

interface AssemblyControls extends DraftControls {
  listMatches(applied: boolean): boolean;
}

type Review = (typeof reviewedDrafts)[keyof typeof reviewedDrafts];

export async function runBodyRevision(signal: AbortSignal, controls: RevisionControls): Promise<Receipt<typeof bodyRevisionTask>> {
  return runReview(reviewedDrafts.revision, signal, controls, done => controls.editorMatches(done));
}

export async function runDocumentAssembly(mode: "combine" | "index", signal: AbortSignal,
  controls: AssemblyControls): Promise<Receipt<"assemble_text" | "index_text">> {
  if (mode !== "combine" && mode !== "index") throw new Error("taskDraft.invalid");
  return runReview(reviewedDrafts[mode], signal, controls, done => controls.listMatches(done));
}

function runReview<T extends Review>(review: T, signal: AbortSignal, controls: DraftControls,
  surfaceMatches: (applied: boolean) => boolean): Promise<Receipt<T["id"]>> {
  return runReviewedAction(review, signal, loadDraftAgentModule,
    { apply: () => controls.apply(), surfaceMatches, modelMatches: done => controls.draftMatches(done) });
}
