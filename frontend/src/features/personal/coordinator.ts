import type { createRecord, RecordStore, RecordView } from "./record";

export type RecordState<T> = Readonly<{
  stage: "checking" | "blocked" | "locked" | "editing" | "recovery";
  view: RecordView<T> | null;
  blocked?: "conflict" | "unknown";
}>;

// Page requests. The session owns inspection on reopen and verification before delivery.
export type EditorAction<T> =
  | { kind: "unlock"; phrase: string }
  | { kind: "create"; draft: T; phrase: string }
  | { kind: "save"; draft: T }
  | { kind: "resolve"; choice: "keep-saved" | "use-pending" }
  | { kind: "remove" };

// Internal calls only. No account, product credential, target workspace or executable payload.
export type RecordAction<T> = EditorAction<T> | { kind: "inspect" } | { kind: "verify" };
export type RecordCoordinator<T> = ReturnType<typeof createCoordinator<T>>;

/**
 * One coordinator per open personal editor. Only this closure retains the store's live handle.
 * Matching a screen snapshot prevents a delayed action from crossing a lock or revision change.
 * The store still checks the exact encrypted record in the write transaction across tabs.
 */
export function createCoordinator<T>(store: RecordStore, record: ReturnType<typeof createRecord<T>>) {
  const empty = (stage: RecordState<T>["stage"]): RecordState<T> => Object.freeze({ stage, view: null });
  let current = empty("checking");
  let handle: RecordView<T> | undefined;
  let active: AbortController | undefined;

  function lock() {
    const previous = active;
    active = undefined;
    handle = undefined;
    current = empty("checking");
    previous?.abort();
    return current;
  }

  async function execute(stage: RecordState<T>["stage"], action: RecordAction<T>,
    signal: AbortSignal): Promise<RecordView<T> | "locked" | "editing"> {
    switch (action.kind) {
      case "inspect":
        if (stage === "checking") return (await record.hasRecord(store, signal)) ? "locked" : "editing";
        break;
      case "unlock":
        if (stage === "locked") return record.open(store, action.phrase, signal);
        break;
      case "create":
        if (stage === "editing" && !handle && typeof action.phrase === "string") {
          return record.save(store, action.draft, action.phrase, signal);
        }
        break;
      case "save":
        if (stage === "editing" && handle) return record.save(store, action.draft, handle, signal);
        break;
      case "resolve":
        if (stage === "recovery" && handle) return record.resolvePending(store, handle, action.choice, signal);
        break;
      case "verify":
        if (stage === "editing" && handle) return record.verify(store, handle, signal);
        break;
      case "remove":
        if (stage === "editing" && handle) {
          await record.remove(store, handle, signal);
          return "editing";
        }
        break;
    }
    throw new Error("localDraft.locked");
  }

  async function perform(expected: RecordState<T>, action: RecordAction<T>): Promise<RecordState<T>> {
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
