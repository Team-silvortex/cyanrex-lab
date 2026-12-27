import { useState } from "react";
import type { EditorAction } from "../personal/coordinator";
import { useRecordSession } from "../personal/useRecordSession";
import { createCollectionCoordinator, type CollectionDraft } from "./collection";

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
  const [prompt, setPrompt] = useState<Prompt>();
  const [temporary, setTemporary] = useState(false);
  const [generation, setGeneration] = useState(0);
  const { session, busy, problem, setProblem, idle, perform, reopen } = useRecordSession({
    create: createCollectionCoordinator, classify,
    dismiss: () => setPrompt(undefined), clear: () => setTemporary(false),
    // Only an ordinary, unsaved file tab can retain its live selection.
    page: prompt ? "clear" : "retain-unsaved",
  });

  return {
    session, prompt, busy, problem, temporary, reopen, generation,
    ask(next?: Prompt) {
      if (!idle()) return;
      setPrompt(next);
      if (!session.blocked) setProblem(undefined);
    },
    run(action: EditorAction<CollectionDraft>) {
      perform(action, () => {
        if (action.kind === "remove") setGeneration(value => value + 1);
      });
    },
    mismatch() { setProblem("mismatch"); },
    useTemporary() {
      if (!idle() || (session.stage !== "locked" && session.stage !== "blocked")) return;
      setTemporary(true);
      setProblem(undefined);
    },
  };
}
