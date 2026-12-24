import { MAX_TASK_PAYLOAD_ITEMS, MAX_TASK_TITLE_BYTES } from "./taskDraft";

// Static guidance is visible before consent. Keep the bridge and control references out of this module.
export const draftAgentTask = Object.freeze({
  id: "prepare_draft",
  summary: [
    `Stop before editing if the draft already has ${MAX_TASK_PAYLOAD_ITEMS} items.`,
    `Set the local draft title to the supplied single line (up to ${MAX_TASK_TITLE_BYTES} UTF-8 bytes) and append one blank text item.`,
    "Check the title, item count and IDs against both the page and draft model.",
    "If a change cannot be verified, stop and let the user inspect the draft before trying again.",
  ].join(" "),
});
