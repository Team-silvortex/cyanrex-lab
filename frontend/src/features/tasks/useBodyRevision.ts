import { prepareBodyRevision, type LocalChange } from "./bodyRevision";
import { hasUnmatchedSourceNumber } from "./textJob";
import type { DraftReviews, ModelChange } from "./useReviewedDraftRun";

type Proposal = LocalChange | ModelChange | { mode: "restore"; value: string };
export type BodyRevisionControls = ReturnType<typeof useBodyRevision>["controls"];

// The preview owns the text, the live editor owns the write. Neither is a Lese argument.
export function useBodyRevision({ draft, selected, previous, controls, present, t }: DraftReviews) {
  const body = controls("body");
  function review(proposal: Proposal): string {
    if (!selected) return "bodyRevision.stale";
    let change;
    try { change = prepareBodyRevision(draft, selected, proposal); }
    catch (cause) {
      return cause instanceof Error && ["taskDraft.tooLarge", "bodyRevision.noMatch", "bodyRevision.unchanged"].includes(cause.message)
        ? cause.message : "bodyRevision.invalid";
    }
    const { item, count, focus } = change;
    const model = proposal.mode === "model" ? proposal : undefined;
    const restore = proposal.mode === "restore";
    const location = t("bodyRevision.firstChange", { line: focus.line });
    const original = { label: t("bodyRevision.original") + " · " + location, text: selected.text, focus: focus.before };
    return present({ kind: "body", item, model, restore }, {
      action: t(restore ? "bodyRevision.restore" : "bodyRevision.revise"),
      description: t(restore ? "bodyRevision.restoredWarning" : model ? "bodyRevision.modelWarning" : "bodyRevision.warning"),
      targets: [selected.filename],
      details: [{ label: t("bodyRevision.original"), value: t("bodyRevision.revision", { revision: selected.revision }) },
        ...(count ? [{ label: t("bodyRevision.replace"), value: t("bodyRevision.matches", { count }) }] : [])],
      textPreviews: [{ label: t("bodyRevision.proposed") + " · " + location, text: item.text, focus: focus.after }],
      comparison: {
        label: t(model ? "textJob.compare" : "bodyRevision.compare"),
        previews: model ? [{ label: t("textJob.instruction"), text: model.instruction }, original] : [original],
        note: model && hasUnmatchedSourceNumber(selected.text, item.text) ? t("textJob.numberHint") : undefined,
      },
    });
  }
  return {
    reviewModel: (change: ModelChange) => review(change),
    controls: {
      ...body, preview: (change: LocalChange) => review(change),
      restore: previous && !body.running ? () => review({ mode: "restore", value: previous.text }) : undefined,
    },
  };
}
