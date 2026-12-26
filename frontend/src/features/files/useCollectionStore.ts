import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { RecordAction, RecordState } from "../personal/coordinator";
import { createCollectionCoordinator, type CollectionDraft } from "./collection";

type Session = RecordState<CollectionDraft>;
type Action = RecordAction<CollectionDraft>;
type Prompt = "create" | "save" | "manage" | "remove" | "lock" | "reopen" | "keep" | "use";
const errors = ["unknown", "conflict", "empty", "phrase", "locked", "quota", "invalid", "unchanged"] as const;
type Failure = typeof errors[number] | "unavailable" | "mismatch";

function classify(error: unknown): Failure {
  const code = error instanceof Error && error.message.match(/^localDraft\.(\w+)$/)?.[1];
  if (code === "changed") return "empty";
  return errors.find(key => key === code) ?? "unavailable";
}

export type CollectionSession = ReturnType<typeof useCollectionStore>;

export function useCollectionStore() {
  const [coordinator] = useState(() => createCollectionCoordinator());
  const [session, setSession] = useState(coordinator.current);
  const [prompt, setPrompt] = useState<Prompt>();
  const [temporary, setTemporary] = useState(false);
  const [problem, setProblem] = useState<Failure>();
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const active = useRef<symbol | undefined>(undefined);

  const run = useCallback(async (expected: Session, action: Action) => {
    if (active.current || expected !== coordinator.current || expected.blocked) return;
    const token = active.current = Symbol();
    setBusy(true);
    setProblem(undefined);
    try {
      const next = await coordinator.perform(expected, action);
      if (active.current !== token) return;
      if (action.kind === "remove") setGeneration(value => value + 1);
      setSession(next);
      setPrompt(undefined);
    } catch (error) {
      if (active.current !== token) return;
      setSession(coordinator.current);
      if (coordinator.current.blocked) setPrompt(undefined);
      setProblem(classify(error));
    } finally {
      if (active.current === token) {
        active.current = undefined;
        setBusy(false);
      }
    }
  }, [coordinator]);

  const reset = useCallback(() => {
    active.current = undefined;
    const checking = coordinator.lock();
    setSession(checking);
    setProblem(undefined);
    setPrompt(undefined);
    setTemporary(false);
    setBusy(false);
    return checking;
  }, [coordinator]);

  const reopen = useCallback(() => {
    if (!active.current) void run(reset(), { kind: "inspect" });
  }, [reset, run]);

  useEffect(() => {
    reopen();
    return () => {
      active.current = undefined;
      coordinator.lock();
    };
  }, [coordinator, reopen]);

  useEffect(() => {
    // An ordinary unsaved file tab still owns its live selection. A protected view,
    // a passphrase prompt or an in-flight write must never survive in the page cache.
    const hide = () => {
      if (!active.current && !prompt && !session.view && session.stage === "editing" && !session.blocked) return;
      flushSync(() => { reset(); });
    };
    const show = (event: PageTransitionEvent) => {
      if (event.persisted && coordinator.current.stage === "checking") reopen();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [coordinator, prompt, reopen, reset, session]);

  return {
    session, prompt, busy, problem, temporary, reopen, generation,
    ask(next?: Prompt) {
      if (active.current) return;
      setPrompt(next);
      if (!session.blocked) setProblem(undefined);
    },
    run(action: Action) { void run(session, action); },
    mismatch() { setProblem("mismatch"); },
    useTemporary() {
      if (active.current || (session.stage !== "locked" && session.stage !== "blocked")) return;
      setTemporary(true);
      setProblem(undefined);
    },
  };
}
