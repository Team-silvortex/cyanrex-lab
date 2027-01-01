import { useRouter } from "next/router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { useConfirmedAction } from "../../components/useConfirmedAction";
import type { ReviewBodyHandle } from "../editor/EditorWorkspace";
import { matchesBodyRevision } from "./bodyRevision";
import { matchesAssembly, type AssemblyMode } from "./documentAssembly";
import type { runBodyRevision, runDocumentAssembly } from "./reviewedDraftAgent";
import type { TaskDraft, TextPayloadItem } from "./taskDraft";

type Context = {
  draft: TaskDraft;
  selected?: TextPayloadItem;
  generation: number;
  selection: number;
  safety: ReturnType<typeof useConfirmedAction>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  isCurrent: (expected: TaskDraft) => boolean;
  readGrantedDraft: () => TaskDraft;
  appendAssembly: (next: TaskDraft, signal: AbortSignal) => void;
};
export type ModelChange = {
  mode: "model"; value: string; instruction: string; lifetime: AbortSignal;
  live: () => boolean; consume: () => void;
};
type Plan =
  | { kind: "body"; item: TextPayloadItem; restore: boolean; model?: ModelChange }
  | { kind: "assembly"; item: TextPayloadItem; mode: AssemblyMode; next: TaskDraft; list: HTMLUListElement };
type Confirmation = Omit<Parameters<Context["safety"]["request"]>[0], "lifetime" | "trustedOnly">;
type Report = Awaited<ReturnType<typeof runBodyRevision | typeof runDocumentAssembly>>;
type Destination = { kind: Plan["kind"]; selection: number; output?: TextPayloadItem };
type View = Destination & {
  draft: TaskDraft;
  state: "running" | "verifying" | "verified" | "stopped" | "retained" | "failed" | "restored";
  report?: Report; message?: string;
};
type Run = {
  scope: AbortController;
  pending: boolean;
  start: () => Promise<void>;
  current: () => boolean;
  before: TaskDraft; after?: TaskDraft;
  destination: Destination;
};
export type DraftReviews = ReturnType<typeof useReviewedDraftRun>;

function listMatches(list: HTMLUListElement, draft: TaskDraft, selected: string) {
  if (!list.isConnected) return false;
  const rows = list.querySelectorAll<HTMLButtonElement>("button[data-payload-id]");
  return rows.length === draft.payload.length && draft.payload.every((item, i) => {
    const row = rows[i];
    return !row.disabled && row.dataset.payloadId === item.id
      && row.querySelector(".task-payload-filename")?.textContent === item.filename
      && row.getAttribute("aria-pressed") === String(item.id === selected);
  });
}

// One reviewed write may own this draft. Stopping after a write must never offer an automatic replay.
export function useReviewedDraftRun({ draft, selected, generation, selection, safety, t, isCurrent, readGrantedDraft, appendAssembly }: Context) {
  const { events } = useRouter();
  const editorRef = useRef<ReviewBodyHandle>(null);
  const page = useRef<AbortController | null>(null);
  const active = useRef<Run | null>(null);
  const [result, setResult] = useState<View | null>(null);
  // A selection change invalidates the verification, not the item that was already appended.
  // Keep only its identity until reviewed. Importing the same IDs starts a different draft.
  const [pendingItem, setPendingItem] = useState<{ id: string; generation: number } | null>(null);
  const retained = pendingItem?.generation === generation ? draft.payload.find(item => item.id === pendingItem.id) : undefined;
  const [undo, setUndo] = useState<{ draft: TaskDraft; selection: number; text: string } | null>(null);
  const previous = undo?.draft === draft && undo.selection === selection ? undo : null;
  const view = result?.draft === draft && result.selection === selection ? result : null;
  const retire = useCallback(() => {
    const owner = active.current;
    active.current = null;
    owner?.scope.abort();
  }, []);
  const stop = () => {
    const owner = active.current;
    if (!owner) return;
    retire();
    setResult({ ...owner.destination, draft: owner.after ?? owner.before, state: owner.after ? "retained" : "stopped" });
  };
  useLayoutEffect(() => {
    const enter = () => { page.current ??= new AbortController(); };
    const retirePage = () => {
      page.current?.abort(); page.current = null;
      retire();
    };
    const leave = () => { retirePage(); setResult(null); setUndo(null); };
    enter();
    events.on("routeChangeStart", leave);
    events.on("routeChangeComplete", enter);
    events.on("routeChangeError", enter);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", enter);
    return () => {
      events.off("routeChangeStart", leave);
      events.off("routeChangeComplete", enter);
      events.off("routeChangeError", enter);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", enter);
      retirePage();
    };
  }, [events, retire]);
  useLayoutEffect(() => {
    // Replacing the editor surface also retires an in-flight write, including A → B → A.
    const run = active.current;
    if (run && (!run.current() || (!run.pending && safety.busy))) stop();
    if (result && !view) setResult(null);
    if (pendingItem && !retained) setPendingItem(null);
    if (undo && !previous) setUndo(null);
  });
  useEffect(() => {
    // A confirmed dialog still locks the editor until it actually closes.
    const run = active.current;
    if (safety.busy || !run?.pending) return;
    run.pending = false;
    void run.start();
  }, [safety.busy, view]);

  function present(plan: Plan, confirmation: Confirmation): string {
    const editor = editorRef.current;
    const lifetime = page.current?.signal;
    if (!selected || !lifetime || lifetime.aborted || active.current || !isCurrent(draft) || safety.isBusy()) {
      return "bodyRevision.stale";
    }
    if (plan.kind === "assembly" && retained) return "taskDraft.stale";
    if (!editor?.matches(selected)) return "bodyRevision.unavailable";
    if (plan.kind === "assembly" && !listMatches(plan.list, draft, selected.id)) return "taskDraft.stale";
    const { item, kind } = plan;
    const model = plan.kind === "body" ? plan.model : undefined;
    const current = (expected: TaskDraft) => !lifetime.aborted && isCurrent(expected)
      && (!model || expected !== draft || model.live())
      && editorRef.current?.owner === editor.owner && (plan.kind === "body" || plan.list.isConnected);
    safety.request({
      ...confirmation, trustedOnly: true, lifetime: model ? AbortSignal.any([lifetime, model.lifetime]) : lifetime,
    }, signal => {
      if (signal.aborted || active.current || !current(draft)) throw new Error(t("bodyRevision.stale"));
      const run: Run = {
        scope: new AbortController(), pending: true, before: draft, destination: { kind, selection },
        current: () => active.current === run && current(run.after ?? draft),
        async start() {
          const surfaceMatches = (done: boolean) => run.current() && done === !!run.after
            && !!editorRef.current?.matches(done && plan.kind === "body" ? item : selected!)
            && (plan.kind === "body" || listMatches(plan.list, done ? plan.next : draft, selected!.id));
          const draftMatches = (done: boolean) => run.current() && done === !!run.after
            && readGrantedDraft() === (run.after ?? draft) && (!done || (plan.kind === "body"
              ? matchesBodyRevision(draft, run.after!, item) : matchesAssembly(draft, run.after!, item)));
          const apply = () => flushSync(() => {
            if (!surfaceMatches(false) || !draftMatches(false)) throw new Error("taskDraft.stale");
            if (plan.kind === "body") editor.replace(selected!, item.text);
            else appendAssembly(plan.next, run.scope.signal);
            // Bind the exact committed draft before React publishes the change.
            run.after = readGrantedDraft();
            if (plan.kind === "assembly") {
              run.destination.output = item;
              setPendingItem({ id: item.id, generation });
            }
            model?.consume();
            setResult({ ...run.destination, draft: run.after, state: "verifying" });
          });
          try {
            const { runBodyRevision, runDocumentAssembly } = await import("./reviewedDraftAgent");
            const report = plan.kind === "body"
              ? await runBodyRevision(run.scope.signal, { apply, editorMatches: surfaceMatches, draftMatches })
              : await runDocumentAssembly(plan.mode, run.scope.signal, { apply, listMatches: surfaceMatches, draftMatches });
            if (!surfaceMatches(true) || !draftMatches(true)) throw new Error("taskDraft.stale");
            if (plan.kind === "assembly") setPendingItem(null);
            const restored = plan.kind === "body" && plan.restore;
            setResult({ ...run.destination, draft: run.after!, report, state: restored ? "restored" : "verified" });
            if (plan.kind === "body" && !restored) setUndo({ draft: run.after!, selection, text: selected!.text });
          } catch (cause) {
            if (active.current === run) {
              const unsupported = cause instanceof Error && cause.message === "wasm_jspi_unavailable";
              setResult({ ...run.destination, draft: run.after ?? draft, state: run.after ? "retained" : "failed",
                message: !run.after && unsupported ? "draftAgent.unsupported" : undefined });
            }
          } finally {
            if (active.current === run) retire();
          }
        },
      };
      active.current = run;
      setResult({ ...run.destination, draft, state: "running" });
    });
    return "";
  }

  function controls(kind: Plan["kind"]) {
    const own = view?.kind === kind ? view : null;
    return {
      view: own ? { state: own.state, report: own.report, message: own.message, output: own.output }
        : kind === "assembly" && retained ? { state: "retained" as const, output: retained, report: undefined, message: undefined } : null,
      running: own?.state === "running" || own?.state === "verifying",
      stop: () => { if (active.current?.destination.kind === kind) stop(); },
      next: () => {
        if (active.current) return;
        if (kind === "assembly") setPendingItem(null);
        setResult(old => old?.kind === kind ? null : old);
      },
    };
  }
  return { editorRef, present, controls, previous, draft, selected, t };
}
