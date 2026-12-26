import { sameSlot, type RevisionSlot, type RecordStore } from "./record";

const STORE = "revisions";
const SLOT = "personal";
type Change = { expected?: RevisionSlot; next?: RevisionSlot };

type Inspector = (raw: unknown) => RevisionSlot | undefined;

/** The database contains one encrypted slot and no user credentials. */
async function access(database: string, inspectSlot: Inspector, signal: AbortSignal, change?: Change): Promise<RevisionSlot | undefined> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction | undefined;
    let result: RevisionSlot | undefined;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (error) reject(error);
      else resolve(result);
    };
    const stop = (error: Error) => {
      if (settled) return;
      if (transaction) {
        try { transaction.abort(); }
        catch {
          // A write may already be committing. It must be checked after reopening.
          if (change) return finish(new Error("localDraft.unknown"));
        }
      }
      finish(error);
    };
    const cancel = () => stop(new DOMException("Aborted", "AbortError"));
    const unavailable = () => stop(new Error("localDraft.unavailable"));
    const timer = setTimeout(unavailable, 15000);
    signal.addEventListener("abort", cancel, { once: true });
    let request: IDBOpenDBRequest;
    try { request = indexedDB.open(database, 1); }
    catch { unavailable(); return; }

    request.onblocked = request.onerror = unavailable;
    request.onupgradeneeded = () => {
      if (settled) { request.transaction?.abort(); return; }
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      try {
        if (settled) return;
        // The cursor read and conditional mutation must share one readwrite transaction.
        const tx = db.transaction(STORE, change ? "readwrite" : "readonly", { durability: "strict" });
        transaction = tx;
        tx.onabort = () => finish(new Error(tx.error?.name === "QuotaExceededError"
          ? "localDraft.quota" : "localDraft.unavailable"));
        tx.oncomplete = () => finish();
        const store = tx.objectStore(STORE);
        const read = store.openCursor(SLOT);
        read.onsuccess = () => {
          if (settled) return;
          try {
            if (read.result) {
              result = inspectSlot(read.result.value);
              if (!result) throw new Error("localDraft.invalid");
            }
            if (!change) return;
            if (!sameSlot(result, change.expected)) return stop(new Error("localDraft.conflict"));
            if (change.next === undefined) store.delete(SLOT);
            else store.put(inspectSlot(change.next), SLOT);
          } catch (error) {
            if (error instanceof Error && error.message === "localDraft.invalid") stop(error);
            else unavailable();
          }
        };
      } catch { unavailable(); }
      finally { db.close(); }
    };
  });
}

export function createIndexedStore(database: string, inspectSlot: Inspector): RecordStore {
  return {
    read: signal => access(database, inspectSlot, signal),
    async replace(expected, next, signal) { await access(database, inspectSlot, signal, { expected, next }); },
  };
}
