import { MAX_TASK_DRAFT_BYTES, parseTaskDraft, serializeTaskDraft, type TaskDraft } from "../taskDraft";
import { createRecord, type RecordView } from "../../personal/record";

export { sameSlot, type RevisionSlot as DraftSlot, type RecordStore as LocalDraftStore } from "../../personal/record";
export type LocalDraft = RecordView<TaskDraft>;

// Stay compatible with the encrypted slot and authenticated headers shipped in 0.8.6.
export const draftRecord = createRecord<TaskDraft>({
  domain: "cyanrex.local-draft", maxBytes: MAX_TASK_DRAFT_BYTES, serialize: serializeTaskDraft, parse: parseTaskDraft,
});

export const {
  inspectSlot, open: openLocalDraft, save: saveLocalDraft, resolvePending: resolvePendingDraft, remove: removeLocalDraft,
} = draftRecord;
