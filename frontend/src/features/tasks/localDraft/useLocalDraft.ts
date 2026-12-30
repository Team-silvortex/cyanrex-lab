import { useCallback, useState } from "react";
import type { LocalMessages } from "../../../i18n/locales/localDraft";
import { downloadLocalJson } from "../../../utils/downloadLocalJson";
import { useDraftWarning } from "../../editor/useDraftWarning";
import {
  addPayloadItem, createTaskDraft, createTextPayloadItem, MAX_TASK_DRAFT_BYTES, parseTaskDraft, serializeTaskDraft,
  snapshotTaskDraft, updatePayloadItem, updateTaskTitle, type TaskDraft,
} from "../taskDraft";
import { encodeTextHandoff } from "../taskTextHandoff";
import { useRecordSession } from "../../personal/useRecordSession";
import { indexedStore } from "./indexedStore";
import { createLocalDraftCoordinator, type LocalDraftState } from "./coordinator";

type Prompt = "first" | "lock" | "remove" | "handoff" | "export" | "export-saved" | "export-pending" | "replace" | "keep" | "use";
type Message = keyof LocalMessages;
const failures: readonly Message[] = ["conflict", "unknown", "unsupported", "locked", "unavailable", "quota",
  "invalid", "phrase", "pending", "empty", "changed", "unchanged", "mismatch", "tooLarge", "tooMany", "read"];
function failure(error: unknown): Message {
  const key = error instanceof Error && error.message.match(/^(?:localDraft|taskDraft)\.(\w+)$/)?.[1];
  return failures.find(value => value === key) ?? "unavailable";
}

function addText(draft: TaskDraft) {
  const id = "local-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), v => v.toString(16).padStart(8, "0")).join("");
  return addPayloadItem(draft, createTextPayloadItem(id));
}

/** The personal page never borrows the identity, membership or grants of an application session. */
export function useLocalDraft(messages: LocalMessages) {
  const [draft, setDraft] = useState(createTaskDraft);
  const [generation, setGeneration] = useState(0);
  const [itemID, setItemID] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>();
  const [incoming, setIncoming] = useState<TaskDraft>();
  function dismiss() {
    setIncoming(undefined);
    setPrompt(undefined);
  }
  function clear() {
    setGeneration(value => value + 1);
    setDraft(createTaskDraft());
    setDirty(false);
    setItemID(undefined);
  }
  const { session, busy, problem, setProblem, idle, perform, readLocal, copySaved, reopen: check } = useRecordSession({
    create: () => createLocalDraftCoordinator(indexedStore), classify: failure, dismiss, clear, page: "hide-document",
  });
  const { stage, view, blocked } = session;
  const current = draft.payload.find(item => item.id === itemID) ?? draft.payload[0];
  const handoffItem = stage === "editing" && !dirty && !blocked && view?.saved && !view.pending
    ? view.saved.draft.payload.find(item => item.id === current?.id) : undefined;
  const edition = prompt === "handoff" || prompt === "keep" || prompt === "remove" || prompt === "export-saved" ? view?.saved
    : prompt === "use" || prompt === "export-pending" ? view?.pending : null;
  useDraftWarning(dirty, messages.leave);

  function close() {
    dismiss();
    setProblem(undefined);
  }

  function apply(next: LocalDraftState, preserveSelection = false) {
    setDraft(next.view?.saved?.draft ?? createTaskDraft());
    if (!preserveSelection) setItemID(undefined);
    setDirty(false);
  }
  function unlock(passphrase: string) {
    if (stage === "locked") perform({ kind: "unlock", phrase: passphrase }, apply);
  }
  function edit(change: () => TaskDraft) {
    if (!idle() || stage !== "editing" || prompt) return;
    try {
      // Keep edits exportable, even when the entire portable JSON reaches its limit first.
      const next = snapshotTaskDraft(change());
      setDraft(next);
      setDirty(true);
      setProblem(undefined);
      return next;
    } catch (error) { setProblem(failure(error)); }
  }
  function body(text: string) {
    // Repeated input events with the same display value are not edits.
    if ((current?.text ?? "") === text) return true;
    return !!edit(() => {
      const source = current ? draft : addText(draft);
      const item = current ?? source.payload[0];
      return updatePayloadItem(source, item.id, item.revision, { text });
    });
  }
  function select(id: string) {
    // Keep the reviewed item stable even if a queued selection event arrives behind a modal.
    if (!idle() || prompt || stage !== "editing") return;
    if (draft.payload.some(item => item.id === id)) setItemID(id);
  }
  function add() {
    const next = edit(() => addText(draft));
    if (next) setItemID(next.payload.at(-1)?.id);
  }
  function load(file?: File) {
    if (!file || !idle() || stage !== "editing" || prompt) return;
    readLocal(async () => {
      if (file.size > MAX_TASK_DRAFT_BYTES) throw new Error("taskDraft.tooLarge");
      try { return await file.arrayBuffer(); }
      catch { throw new Error("localDraft.read"); }
    }, bytes => {
      setIncoming(snapshotTaskDraft(parseTaskDraft(new Uint8Array(bytes))));
      setPrompt("replace");
    });
  }
  function ask(next: Prompt) {
    if (!idle() || prompt) return;
    if (next === "handoff" && !handoffItem) return;
    if (next === "remove" && (!view?.saved || dirty || blocked)) return;
    if (next === "lock" && !dirty) { check(); return; }
    setProblem(undefined);
    setPrompt(next);
  }
  const save = useCallback((onFailure?: () => void) => {
    if (!idle() || stage !== "editing" || prompt || !dirty || blocked) return;
    if (!view) { setProblem(undefined); setPrompt("first"); return; }
    perform({ kind: "save", draft }, next => apply(next, true), key => {
      if (key === "unchanged") {
        // The saved contents were just rechecked. Keep the existing receipt.
        setDirty(false);
        setProblem(undefined);
      } else onFailure?.();
    });
  }, [stage, prompt, dirty, blocked, view, idle, draft, perform, setProblem]);

  function confirm(key = "", repeat = "") {
    if (!idle()) return;
    switch (prompt) {
      case "first":
        if (view || blocked || !dirty) return;
        if (key !== repeat) { setProblem("mismatch"); return; }
        perform({ kind: "create", draft, phrase: key }, next => apply(next, true));
        break;
      case "handoff":
        if (!edition || !handoffItem) return;
        copySaved(() => encodeTextHandoff(edition.revision, handoffItem),
          copy => downloadLocalJson(`cyanrex-handoff-r${edition.revision}.json`, copy));
        break;
      case "export-saved":
      case "export-pending":
      case "export":
        if (prompt !== "export" && !edition) return;
        try {
          downloadLocalJson(edition ? `cyanrex-task-draft-r${edition.revision}.json` : "cyanrex-task-draft.json",
            serializeTaskDraft(edition?.draft ?? draft));
          close();
        }
        catch (error) { setProblem(failure(error)); }
        break;
      case "replace":
        if (incoming) {
          setGeneration(value => value + 1);
          setDraft(incoming);
          setItemID(undefined);
          setDirty(true);
          close();
        }
        break;
      case "lock": check(); break;
      case "remove":
        if (view?.saved && !dirty && !blocked) perform({ kind: "remove" }, clear);
        break;
      case "keep":
      case "use":
        if (view?.pending && !blocked) perform({
          kind: "resolve", choice: prompt === "keep" ? "keep-saved" : "use-pending",
        }, apply);
        break;
    }
  }
  return {
    stage, view, draft, generation, current, handoffItem, busy, dirty, blocked, incoming, edition,
    prompt: prompt === "export-saved" || prompt === "export-pending" ? "export" as const : prompt,
    sizeWarning: stage === "editing" && !prompt && problem === "tooLarge",
    error: problem ? messages[problem] : blocked && !prompt ? messages[blocked] : undefined,
    title: (value: string) => value === draft.title || !!edit(() => updateTaskTitle(draft, value)),
    body, add, select, save, load, unlock, check, confirm, close, ask,
  };
}
export type LocalEditor = ReturnType<typeof useLocalDraft>;
