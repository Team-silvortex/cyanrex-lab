import type { TaskDraft } from "../taskDraft";
import { createCoordinator, type RecordState } from "../../personal/coordinator";
import { draftRecord, type LocalDraftStore } from "./recovery";

export type LocalDraftState = RecordState<TaskDraft>;

export function createLocalDraftCoordinator(store: LocalDraftStore) {
  return createCoordinator(store, draftRecord);
}
