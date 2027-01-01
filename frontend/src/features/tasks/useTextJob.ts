import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useConfirmedAction } from "../../components/useConfirmedAction";
import { downloadLocalJson } from "../../utils/downloadLocalJson";
import { readPayloadFile } from "./readPayloadFile";
import type { TextPayloadItem } from "./taskDraft";
import type { useBodyRevision } from "./useBodyRevision";
import { createTextRequest, hasUnmatchedSourceNumber, MAX_RESULT_FILE, readTextResult } from "./textJob";

type Context = {
  selected?: TextPayloadItem;
  generation: number;
  revision: number;
  safety: ReturnType<typeof useConfirmedAction>;
  t: (key: string) => string;
  isCurrent: () => boolean;
  reviewModel: ReturnType<typeof useBodyRevision>["reviewModel"];
  prepare: (text: string) => { filename: string; append: (signal: AbortSignal) => string };
};

type TextRequest = ReturnType<typeof createTextRequest>;
type Ticket = { job: TextRequest; lifetime: AbortController; reading: boolean; valid: () => boolean };
type View = {
  generation: number; revision: number; selectedId?: string;
  pending?: string; reading?: boolean; error?: string;
};
export type TextJobControls = ReturnType<typeof useTextJob>;

/** In-memory handoff. Never store the request on a server or trust a result as an instruction. */
export function useTextJob({ selected, generation, revision, safety, t, isCurrent, prepare, reviewModel }: Context) {
  const { events } = useRouter();
  const outstanding = useRef<Ticket | null>(null);
  const scope = useRef<AbortController | null>(null);
  const [view, setView] = useState<View | null>(null);
  const selectedId = selected?.id;
  const owner = { generation, revision, selectedId };
  // Never mount the old picker or request ID in the new draft, even before effects have run.
  const current = view?.generation === generation && view.revision === revision && view.selectedId === selectedId
    ? view : null;
  const pending = current?.pending ?? "";
  const retire = useCallback(() => {
    const ticket = outstanding.current;
    outstanding.current = null;
    ticket?.lifetime.abort();
  }, []);
  const clear = useCallback(() => {
    retire(); setView(null);
  }, [retire]);
  useEffect(() => {
    const enter = () => { scope.current ??= new AbortController(); };
    const leave = () => {
      scope.current?.abort(); scope.current = null;
      clear();
    };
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
      scope.current?.abort(); scope.current = null;
      retire();
    };
  }, [clear, events, retire]);

  // Editing and then undoing still retires the original handoff. Do not compare filenames or bodies.
  useEffect(() => {
    if (!outstanding.current || outstanding.current.valid()) return;
    retire();
    setView(previous => previous?.generation === generation
      ? { generation, revision, selectedId, error: "textJob.changed" } : null);
  }, [generation, revision, selectedId, retire]);

  const requestPreviews = (job: TextRequest, filename: string) => [
    { label: t("textJob.instruction"), text: job.instruction },
    { label: filename, text: job.text },
  ];
  const request = (instruction: string) => {
    const lifetime = scope.current?.signal;
    if (!lifetime || lifetime.aborted || !selected || outstanding.current || safety.isBusy() || !isCurrent()) return;
    setView(null);
    try {
      const job = createTextRequest(instruction, selected.text);
      safety.request({
        lifetime, action: t("textJob.download"), description: t("textJob.review"), dangerous: false,
        textPreviews: requestPreviews(job, selected.filename),
      }, signal => {
        if (lifetime.aborted || signal.aborted || outstanding.current || !isCurrent()) throw new Error(t("taskDraft.stale"));
        downloadLocalJson(`cyanrex-request-${job.id}.json`, JSON.stringify(job));
        outstanding.current = { job, lifetime: new AbortController(), reading: false, valid: isCurrent };
        setView({ ...owner, pending: job.id });
      });
    } catch { setView({ ...owner, error: "textJob.invalid" }); }
  };

  const accept = async (file: File | undefined, onAppended: (id: string) => void, revise = false) => {
    const ticket = outstanding.current;
    if (!file || !ticket || ticket.job.id !== pending || ticket.reading || !ticket.valid() || safety.isBusy()) return;
    const lifetime = ticket.lifetime.signal;
    const live = () => !lifetime.aborted && outstanding.current === ticket && ticket.valid();
    ticket.reading = true;
    setView({ ...owner, pending, reading: true });
    let error = "";
    try {
      const bytes = await readPayloadFile(file, MAX_RESULT_FILE, lifetime);
      if (!live() || safety.isBusy()) return;
      const text = readTextResult(bytes, ticket.job.id);
      if (revise) {
        // Stop before committing and the user can still review this same file.
        // A successful write has advanced the draft, so only compare ticket identity here.
        error = reviewModel({ mode: "model", value: text, instruction: ticket.job.instruction, lifetime, live, consume() {
          if (outstanding.current === ticket) clear();
        } });
        return;
      }
      const { filename, append } = prepare(text);
      safety.request({
        lifetime, action: t("textJob.append"), description: t("textJob.verify"), dangerous: false,
        targets: [selected!.filename], textPreviews: [{ label: filename, text }],
        comparison: {
          label: t("textJob.compare"), previews: requestPreviews(ticket.job, selected!.filename),
          note: hasUnmatchedSourceNumber(ticket.job.text, text) ? t("textJob.numberHint") : undefined,
        },
      }, signal => {
        if (!live() || signal.aborted) throw new Error(t("taskDraft.stale"));
        const addedId = append(signal);
        outstanding.current = null;
        setView(null);
        onAppended(addedId);
      });
    } catch (cause) {
      error = cause instanceof Error && ["taskDraft.tooMany", "taskDraft.tooLarge"].includes(cause.message)
        ? cause.message : "textJob.badResult";
    } finally {
      ticket.reading = false;
      if (live()) setView({ ...owner, pending, error });
    }
  };
  return { request, accept, clear, error: current?.error ?? "", pending, reading: current?.reading ?? false };
}
