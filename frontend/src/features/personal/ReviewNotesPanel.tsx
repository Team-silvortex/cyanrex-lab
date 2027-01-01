import { useId, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Locale } from "../../i18n/localeRegistry";
import { localLeseMessages } from "../../i18n/locales/localLese";
import { reviewNoteMessages } from "../../i18n/locales/reviewNotes";
import type { Receipt, ReviewedControls } from "../lese/reviewedAction";
import { runFailure, useLocalRun } from "../lese/useLocalRun";
import { matchesReviewSource, type DocumentReviewFinding } from "./documentReview";
import { matchesExcerpt, ReviewExcerpt } from "./ReviewExcerpt";
import { requestDownload } from "./requestDownload";
import { buildReviewNotes, MAX_NOTE_TEXT, validNoteText } from "./reviewNotes";

export type NoteDraft = Readonly<{ picks: readonly DocumentReviewFinding[]; comment: string }>;
type Report = Receipt<"prepare_review_notes">;
type View =
  | { stage: "running" | "stopped" }
  | { stage: "failed"; message: string }
  | { stage: "verifying"; body: string }
  | { stage: "verified"; body: string; receipt: Report; notice?: string };
type Props = {
  id: string;
  panel: RefObject<HTMLDetailsElement | null>;
  locale: Locale;
  text: string;
  partial: boolean;
  draft: NoteDraft;
  change: (draft: NoteDraft) => void;
  clear: () => void;
  matches: () => boolean;
  locate: (item: DocumentReviewFinding, trigger: HTMLButtonElement) => boolean;
  leaveLocation: () => void;
  prepare: (signal: AbortSignal, controls: ReviewedControls) => Promise<Report>;
};

export default function ReviewNotesPanel({
  id: panelId, panel, locale, text, partial, draft, change, clear, matches, locate, leaveLocation, prepare,
}: Props) {
  const n = reviewNoteMessages[locale];
  const m = localLeseMessages[locale];
  const [view, setView] = useState<View>();
  const [confirming, setConfirming] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const preview = useRef<HTMLPreElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const invalid = !validNoteText(draft.comment);
  const pending = view?.stage === "running" || view?.stage === "verifying";
  const body = view && "body" in view ? view.body : undefined;
  const live = useRef({ draft, body });
  const owner = useLocalRun(() => setView(undefined));
  useLayoutEffect(() => { live.current = { draft, body }; });
  useLayoutEffect(() => {
    // Changing a comment back to its previous spelling is still a new review.
    owner.retire();
    setView(undefined);
    setConfirming(false);
  }, [draft, owner.retire]);
  useLayoutEffect(() => {
    if ((view?.stage === "failed" || view?.stage === "verified") && document.activeElement === start.current) {
      status.current?.focus({ preventScroll: true });
      status.current?.scrollIntoView({ block: view.stage === "verified" ? "start" : "nearest" });
    }
  }, [view]);

  const label = (item: DocumentReviewFinding) => n.line.replace("{n}", String(item.line));
  function sameSelection() {
    const rows = list.current;
    return panel.current?.isConnected && panel.current.open && !composing.current && input.current?.value === draft.comment
      && live.current.draft === draft && !!rows && rows.children.length === draft.picks.length && matches()
      && draft.picks.every((item, i) => {
        const row = rows.children[i];
        return row.querySelector("span")?.textContent === label(item) && matchesExcerpt(row, item);
      });
  }
  function samePreview(value: string) {
    return sameSelection() && live.current.body === value && preview.current?.textContent === value;
  }
  function stop() {
    if (!owner.active()) return;
    owner.retire();
    setView({ stage: "stopped" });
  }
  async function organize(event: MouseEvent<HTMLButtonElement>) {
    if (!event.nativeEvent.isTrusted || composing.current || invalid || !draft.picks.length) return;
    if (owner.active()) return stop();
    const signal = owner.begin();
    if (!signal) return;
    let output: string | undefined;
    flushSync(() => { setView({ stage: "running" }); setConfirming(false); });
    try {
      const receipt = await prepare(signal, {
        surfaceMatches: applied => !signal.aborted && !!sameSelection()
          && (applied ? !!output && preview.current?.textContent === output : !preview.current),
        modelMatches: applied => !signal.aborted && live.current.draft === draft
          && (applied ? !!output && live.current.body === output : live.current.body === undefined),
        apply() {
          const body = buildReviewNotes(text, draft.picks, draft.comment, partial, n);
          output = body;
          flushSync(() => setView({ stage: "verifying", body }));
        },
      });
      if (signal.aborted) return;
      if (!output || !samePreview(output)) throw new Error("localReview.stale");
      setView({ stage: "verified", body: output, receipt });
    } catch (error) {
      if (!signal.aborted) setView({ stage: "failed", message: m[runFailure(error)] });
    } finally { if (!signal.aborted) owner.retire(); }
  }

  // A verified preview is never an instruction to download. The user's
  // separate click checks both the visible text and the still-open source.
  function download(event: MouseEvent<HTMLButtonElement>) {
    if (!event.nativeEvent.isTrusted || view?.stage !== "verified" || owner.active()) return;
    if (!samePreview(view.body)) return setView({ stage: "failed", message: m.stale });
    try {
      requestDownload(new File([view.body], "cyanrex-review.txt", { type: "text/plain;charset=utf-8" }));
      setView({ ...view, notice: n.downloadStarted });
    } catch { setView({ ...view, notice: n.downloadFailed }); }
  }
  function revisit(item: DocumentReviewFinding, trigger: HTMLButtonElement) {
    // The current search may have moved on. Use the original range of this
    // particular selection, after checking it against the still-open text.
    if (sameSelection() && matchesReviewSource(text, [item]) && locate(item, trigger)) return;
    owner.retire();
    leaveLocation();
    setView({ stage: "failed", message: m.stale });
  }
  function remove(index: number) {
    const picks = draft.picks.filter((_, i) => i !== index);
    flushSync(() => { leaveLocation(); change({ ...draft, picks }); });
    const next = list.current?.children[Math.min(index, picks.length - 1)];
    (next?.querySelector<HTMLButtonElement>("[data-testid=lese-notes-remove]") ?? input.current)?.focus();
  }
  const message = !view ? "" : view.stage === "verified" ? n.preview : view.stage === "verifying" ? m.verifying
    : view.stage === "running" ? m.busy : view.stage === "failed" ? view.message : m.stopped;
  return <details id={panelId} ref={panel} className="review-notes" data-testid="lese-notes"
    onToggle={event => {
      if (event.currentTarget === event.target && !event.currentTarget.open) {
        stop(); leaveLocation(); setConfirming(false);
      }
    }}>
    <summary data-testid="lese-notes-summary" onClick={() => { if (panel.current?.open) stop(); }}>
      {n.title} · <span aria-live="polite">{n.count.replace("{n}", String(draft.picks.length))}</span>
    </summary>
    <div className="review-notes-content">
      <small className="meta">{n.hint}</small>
      <ol ref={list}>{draft.picks.map((item, i) =>
        <li key={item.line + "-" + item.start + "-" + item.end}>
          <button type="button" className="button-secondary review-jump" data-testid="lese-notes-locate"
            onClick={event => revisit(item, event.currentTarget)}>
            <span>{label(item)}</span><span>{m.locate} ›</span>
            <ReviewExcerpt item={item} testId="lese-notes-row" />
          </button>
          <button type="button" className="button-secondary" data-testid="lese-notes-remove"
            aria-label={n.remove.replace("{n}", String(item.line))} onClick={() => remove(i)}>{n.removeLabel}</button>
        </li>)}</ol>
      {!draft.picks.length && <small>{n.empty}</small>}
      <label className="field-label">
        {n.comment} · {n.optional}
        <textarea rows={2} ref={input} autoComplete="off" spellCheck={false} dir="auto" data-testid="lese-notes-comment"
          aria-invalid={invalid} aria-describedby={id} value={draft.comment}
          onCompositionStart={() => { composing.current = true; owner.retire(); setView(undefined); }}
          onCompositionEnd={() => { composing.current = false; }} onBlur={() => { composing.current = false; }}
          onChange={event => change({ ...draft, comment: event.currentTarget.value })} />
      </label>
      <small id={id} className="meta">{draft.comment.length} / {MAX_NOTE_TEXT}
        {invalid && <strong role="alert"> {n.invalid}</strong>}
      </small>
      <div className="review-actions">
        <button type="button" className="button-primary primary" ref={start}
          data-testid={pending ? "lese-notes-stop" : "lese-notes-prepare"}
          onClick={organize} disabled={invalid || !draft.picks.length}>{pending ? m.stop : n.prepare}</button>
        {!pending && <button type="button" className="button-secondary" data-testid="lese-notes-clear"
          onClick={() => setConfirming(!confirming)}>{confirming ? m.cancel : n.clear}</button>}
        {confirming && <button type="button" className="button-secondary" data-testid="lese-notes-confirm-clear"
          onClick={clear}>{n.confirmClear}</button>}
      </div>
      <p ref={status} tabIndex={-1} role="status" data-state={view?.stage ?? "idle"} data-testid="lese-notes-status">{message}</p>
      {body !== undefined && <pre hidden={view?.stage !== "verified"} dir="auto" tabIndex={0} ref={preview}
        aria-label={n.preview} data-testid="lese-notes-preview">{body}</pre>}
      {view?.stage === "verified" && <>
        <small className="meta">{n.downloadHint}</small>
        <button type="button" className="button-secondary" data-testid="lese-notes-download" onClick={download}>{n.download}</button>
        {view.notice && <p role="status">{view.notice}</p>}
        <details className="local-run-report"><summary>{m.report}</summary>
          <pre data-testid="lese-notes-report">{JSON.stringify(view.receipt, null, 2)}</pre>
        </details>
      </>}
    </div>
  </details>;
}
