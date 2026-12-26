import type { TaskDraft } from "../taskDraft";
import {
  inspectSlot, openLocalDraft, removeLocalDraft, resolvePendingDraft, saveLocalDraft,
  type LocalDraft, type LocalDraftStore,
} from "./recovery";

export type LocalDraftState = Readonly<{
  stage: "checking" | "blocked" | "locked" | "editing" | "recovery";
  view: LocalDraft | null;
  blocked?: "conflict" | "unknown";
}>;

// Internal calls only. No account, product credential, target workspace or executable payload.
type Action =
  | { kind: "inspect" }
  | { kind: "unlock"; phrase: string }
  | { kind: "create"; draft: TaskDraft; phrase: string }
  | { kind: "save"; draft: TaskDraft }
  | { kind: "resolve"; choice: "keep-saved" | "use-pending" }
  | { kind: "remove" };

const empty = (stage: LocalDraftState["stage"]): LocalDraftState => Object.freeze({ stage, view: null });

/**
 * One coordinator per open personal editor. Only this closure retains the store's live handle.
 * Matching a screen snapshot prevents a delayed action from crossing a lock or revision change.
 * The store still checks the exact encrypted record in the write transaction across tabs.
 */
export function createLocalDraftCoordinator(store: LocalDraftStore) {
  let current = empty("checking");
  let handle: LocalDraft | undefined;
  let active: AbortController | undefined;

  function lock() {
    const previous = active;
    active = undefined;
    handle = undefined;
    current = empty("checking");
    previous?.abort();
    return current;
  }

  async function execute(stage: LocalDraftState["stage"], action: Action,
    signal: AbortSignal): Promise<LocalDraft | "locked" | "editing"> {
    switch (action.kind) {
      case "inspect":
        if (stage === "checking") return inspectSlot(await store.read(signal)) ? "locked" : "editing";
        break;
      case "unlock":
        if (stage === "locked") return openLocalDraft(store, action.phrase, signal);
        break;
      case "create":
        if (stage === "editing" && !handle && typeof action.phrase === "string") {
          return saveLocalDraft(store, action.draft, action.phrase, signal);
        }
        break;
      case "save":
        if (stage === "editing" && handle) return saveLocalDraft(store, action.draft, handle, signal);
        break;
      case "resolve":
        if (stage === "recovery" && handle) return resolvePendingDraft(store, handle, action.choice, signal);
        break;
      case "remove":
        if (stage === "editing" && handle) {
          await removeLocalDraft(store, handle, signal);
          return "editing";
        }
        break;
    }
    throw new Error("localDraft.locked");
  }

  async function perform(expected: LocalDraftState, action: Action): Promise<LocalDraftState> {
    if (active || expected !== current || current.blocked) throw new Error("localDraft.changed");
    const operation = new AbortController();
    active = operation;
    try {
      const result = await execute(expected.stage, action, operation.signal);
      operation.signal.throwIfAborted();
      if (typeof result === "string") {
        handle = undefined;
        current = empty(result);
      } else {
        handle = result;
        // A copy can be rendered or exported. It is not registered with the store as an open handle.
        const view = Object.freeze({ saved: result.saved, pending: result.pending });
        current = Object.freeze({ stage: view.pending ? "recovery" : "editing", view });
      }
      return current;
    } catch (error) {
      operation.signal.throwIfAborted();
      const reason = error instanceof Error ? error.message : "";
      if (reason === "localDraft.conflict" || reason === "localDraft.unknown") {
        handle = undefined;
        current = Object.freeze({ ...expected, blocked: reason === "localDraft.conflict" ? "conflict" : "unknown" });
      } else if (expected.stage === "checking" ||
          (expected.stage === "locked" && reason !== "localDraft.locked" && reason !== "localDraft.phrase")) {
        current = empty("blocked");
      }
      throw error;
    } finally {
      if (active === operation) active = undefined;
    }
  }

  return Object.freeze({ get current() { return current; }, lock, perform });
}
