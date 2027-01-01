import { reviewedTask } from "../lese/reviewedAction";

export const bodyRevisionTask = "revise_text";

export const reviewedDrafts = {
  revision: reviewedTask(bodyRevisionTask, "apply_revision", "Apply revision", "editor",
    "Apply the reviewed text once to the selected local item. Check the editor and draft independently."),
  combine: reviewedTask("assemble_text", "append_assembly", "Append assembly", "list",
    "Append the reviewed combined text as one local item. Check the list and draft independently."),
  index: reviewedTask("index_text", "append_index", "Append filename index", "list",
    "Append the reviewed filename-only index as one local item. Check the list and draft independently."),
} as const;
export const bodyRevisionCatalog = reviewedDrafts.revision.catalog;
