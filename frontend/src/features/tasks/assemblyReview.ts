import { prepareAssembly, type AssemblyMode } from "./documentAssembly";
import type { DraftReviews } from "./useReviewedDraftRun";

const errors = new Set(["assembly.select", "assembly.nameInvalid", "assembly.nameTaken",
  "taskDraft.invalid", "taskDraft.stale", "taskDraft.tooLarge", "taskDraft.tooMany"]);
export type AssemblyControls = ReturnType<typeof assemblyReview>;

export function assemblyReview({ draft, t, controls, present }: DraftReviews, createId: () => string) {
  function preview(ids: readonly string[], mode: AssemblyMode, name: string, list: HTMLUListElement | null) {
    if (!list) return "taskDraft.stale";
    let prepared;
    try { prepared = prepareAssembly(draft, ids, mode, createId(), name); }
    catch (error) { return error instanceof Error && errors.has(error.message) ? error.message : "taskDraft.invalid"; }
    const { draft: next, item, sources } = prepared;
    const combine = mode === "combine";
    const label = t("assembly.result") + " · " + t("assembly.selected", { count: sources.length });
    return present({ kind: "assembly", item, mode, next, list }, {
      action: t(combine ? "assembly.confirmCombine" : "assembly.confirmIndex"),
      description: t(combine ? "assembly.reviewCombine" : "assembly.reviewIndex"),
      dangerous: false, targets: [item.filename],
      textPreviews: [{ label, text: item.text }],
      // The index describes names only. Don't include bodies even inside collapsed sections.
      comparison: combine ? {
        label: t("bodyRevision.compare"),
        previews: sources.map(source => ({
          label: "#" + (draft.payload.indexOf(source) + 1) + " · " + source.filename
            + " · " + t("bodyRevision.revision", { revision: source.revision }),
          text: source.text,
        })),
      } : undefined,
    });
  }
  return { ...controls("assembly"), preview };
}
