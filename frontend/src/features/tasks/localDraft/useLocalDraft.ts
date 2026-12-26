import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { LocalMessages } from "../../../i18n/locales/localDraft";
import { downloadLocalJson } from "../../../utils/downloadLocalJson";
import { editTextareaText } from "../../editor/document";
import { useDraftWarning } from "../../editor/useDraftWarning";
import {
  addPayloadItem, createTaskDraft, createTextPayloadItem, MAX_TASK_DRAFT_BYTES, parseTaskDraft, serializeTaskDraft,
  snapshotTaskDraft, updatePayloadItem, updateTaskTitle, type TaskDraft,
} from "../taskDraft";
import { encodeTextHandoff } from "../taskTextHandoff";
import { indexedStore } from "./indexedStore";
import { createLocalDraftCoordinator, type LocalDraftState } from "./coordinator";

type Prompt = "first" | "lock" | "remove" | "handoff" | "export" | "export-saved" | "export-pending" | "replace" | "keep" | "use";
type Message = keyof LocalMessages;
const failures: readonly Message[] = ["conflict", "unknown", "unsupported", "locked", "unavailable", "quota",
  "invalid", "phrase", "pending", "empty", "changed", "unchanged", "mismatch", "tooLarge", "tooMany"];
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
  const [coordinator] = useState(() => createLocalDraftCoordinator(indexedStore));
  const [session, setSession] = useState(coordinator.current);
  const { stage, view, blocked } = session;
  const [draft, setDraft] = useState(createTaskDraft);
  const [itemID, setItemID] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Message>();
  const [prompt, setPrompt] = useState<Prompt>();
  const [incoming, setIncoming] = useState<TaskDraft>();
  const operation = useRef<AbortController | null>(null);
  const current = draft.payload.find(item => item.id === itemID) ?? draft.payload[0];
  const handoffItem = stage === "editing" && !dirty && !blocked && view?.saved && !view.pending
    ? view.saved.draft.payload.find(item => item.id === current?.id) : undefined;
  const edition = prompt === "handoff" || prompt === "keep" || prompt === "remove" || prompt === "export-saved" ? view?.saved
    : prompt === "use" || prompt === "export-pending" ? view?.pending : null;
  useDraftWarning(dirty, messages.leave);

  const close = useCallback(() => {
    setIncoming(undefined);
    setPrompt(undefined);
    setProblem(undefined);
  }, []);
  const run = useCallback(async <T,>(work: () => Promise<T>, done: (result: T) => void,
    onError?: (key: Message) => void) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await work();
      if (!controller.signal.aborted) {
        setSession(coordinator.current);
        close();
        done(result);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const key = failure(error);
        setSession(coordinator.current);
        if (coordinator.current.blocked) close();
        else setProblem(key);
        onError?.(key);
      }
    } finally {
      if (operation.current === controller) { operation.current = null; setBusy(false); }
    }
  }, [close, coordinator]);

  const clear = useCallback(() => {
    close();
    setDraft(createTaskDraft());
    setDirty(false);
    setItemID(undefined);
  }, [close]);
  const check = useCallback(() => {
    if (operation.current) return;
    clear();
    const start = coordinator.lock();
    setSession(start);
    void run(() => coordinator.perform(start, { kind: "inspect" }), () => {});
  }, [clear, coordinator, run]);
  useEffect(() => {
    const abort = () => {
      operation.current?.abort();
      operation.current = null;
      coordinator.lock();
    };
    const hide = () => {
      document.documentElement.hidden = true;
      abort();
      // Remove editor and passphrase fields before the browser can freeze this page.
      flushSync(() => {
        clear();
        setBusy(false);
        setSession(coordinator.current);
      });
    };
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      check();
      document.documentElement.hidden = false;
    };
    check();
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      abort();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [check, clear, coordinator]);

  function apply(next: LocalDraftState, preserveSelection = false) {
    setDraft(next.view?.saved?.draft ?? createTaskDraft());
    if (!preserveSelection) setItemID(undefined);
    setDirty(false);
  }
  function unlock(passphrase: string) {
    if (stage === "locked") void run(() => coordinator.perform(session, { kind: "unlock", phrase: passphrase }), apply);
  }
  function edit(change: () => TaskDraft) {
    if (operation.current || stage !== "editing" || prompt) return;
    try {
      // Keep edits exportable, even when the entire portable JSON reaches its limit first.
      const next = snapshotTaskDraft(change());
      setDraft(next);
      setDirty(true);
      setProblem(undefined);
      return next;
    } catch (error) { setProblem(failure(error)); }
  }
  function body(displayed: string) {
    // A textarea exposes LF, including when the imported file uses CRLF.
    // Repeated input events with the same display value are not edits.
    const prior = current?.text ?? "";
    const text = editTextareaText(prior, displayed);
    if (prior === text) return;
    edit(() => {
      const source = current ? draft : addText(draft);
      const item = current ?? source.payload[0];
      return updatePayloadItem(source, item.id, item.revision, { text });
    });
  }
  function select(id: string) {
    // Keep the reviewed item stable even if a queued selection event arrives behind a modal.
    if (operation.current || prompt || stage !== "editing") return;
    if (draft.payload.some(item => item.id === id)) setItemID(id);
  }
  function add() {
    const next = edit(() => addText(draft));
    if (next) setItemID(next.payload.at(-1)?.id);
  }
  function load(file?: File) {
    if (!file || operation.current || stage !== "editing" || prompt) return;
    void run(async () => {
      if (file.size > MAX_TASK_DRAFT_BYTES) throw new Error("taskDraft.tooLarge");
      return snapshotTaskDraft(parseTaskDraft(new Uint8Array(await file.arrayBuffer())));
    }, next => { setIncoming(next); setPrompt("replace"); });
  }
  function ask(next: Prompt) {
    if (operation.current || prompt) return;
    if (next === "handoff" && !handoffItem) return;
    if (next === "remove" && (!view?.saved || dirty || blocked)) return;
    if (next === "lock" && !dirty) { check(); return; }
    setProblem(undefined);
    setPrompt(next);
  }
  const save = useCallback(() => {
    if (operation.current || stage !== "editing" || prompt || !dirty || blocked) return;
    if (!view) { setProblem(undefined); setPrompt("first"); return; }
    void run(() => coordinator.perform(session, { kind: "save", draft }), next => apply(next, true), key => {
      if (key === "unchanged") {
        // The saved contents were just rechecked. Keep the existing receipt.
        setDirty(false);
        setProblem(undefined);
      }
    });
  }, [stage, prompt, dirty, blocked, view, run, draft, coordinator, session]);

  function confirm(key = "", repeat = "") {
    if (operation.current) return;
    switch (prompt) {
      case "first":
        if (view || blocked || !dirty) return;
        if (key !== repeat) { setProblem("mismatch"); return; }
        void run(() => coordinator.perform(session, { kind: "create", draft, phrase: key }), next => apply(next, true));
        break;
      case "handoff":
        if (!edition || !handoffItem) return;
        void run(async () => {
          const copy = await encodeTextHandoff(edition.revision, handoffItem);
          await coordinator.perform(session, { kind: "verify" });
          return copy;
        }, copy => downloadLocalJson(`cyanrex-handoff-r${edition.revision}.json`, copy));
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
          setDraft(incoming);
          setItemID(undefined);
          setDirty(true);
          close();
        }
        break;
      case "lock": check(); break;
      case "remove":
        if (view?.saved && !dirty && !blocked) void run(() => coordinator.perform(session, { kind: "remove" }), clear);
        break;
      case "keep":
      case "use":
        if (view?.pending && !blocked) void run(() => coordinator.perform(session, {
          kind: "resolve", choice: prompt === "keep" ? "keep-saved" : "use-pending",
        }), apply);
        break;
    }
  }
  return {
    stage, view, draft, current, handoffItem, busy, dirty, blocked, incoming, edition,
    prompt: prompt === "export-saved" || prompt === "export-pending" ? "export" as const : prompt,
    error: problem ? messages[problem] : blocked && !prompt ? messages[blocked] : undefined,
    title: (value: string) => { if (value !== draft.title) edit(() => updateTaskTitle(draft, value)); },
    body, add, select, save, load, unlock, check, confirm, close, ask,
  };
}
export type LocalEditor = ReturnType<typeof useLocalDraft>;
