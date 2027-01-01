import { useId, useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import type { Locale } from "../../i18n/localeRegistry";
import { localLeseMessages, type LocalLeseMessages } from "../../i18n/locales/localLese";
import { reviewNoteMessages } from "../../i18n/locales/reviewNotes";
import type { Receipt, ReviewedControls } from "../lese/reviewedAction";
import { runFailure, useLocalRun } from "../lese/useLocalRun";
import { MAX_NOTE_PICKS, sameExcerpt, validNoteExcerpt } from "./reviewNotes";
import { matchesExcerpt, ReviewExcerpt } from "./ReviewExcerpt";
import ReviewNotesPanel, { type NoteDraft } from "./ReviewNotesPanel";
import {
  MAX_REVIEW_FINDINGS, MAX_REVIEW_QUERY, reviewDocument, validReviewQuery, type DocumentReview, type DocumentReviewFinding,
} from "./documentReview";

type Report = Receipt<"review_document">;
export type ReviewTask = "review_document" | "prepare_review_notes";
type ReviewRunner = <T extends ReviewTask>(task: T, signal: AbortSignal, controls: ReviewedControls) => Promise<Receipt<T>>;
type View =
  | { stage: "running" }
  | { stage: "stopped" }
  | { stage: "failed"; message: string }
  | { stage: "verifying"; page: number; result: DocumentReview }
  | { stage: "verified"; page: number; result: DocumentReview; receipt: Report };
type Props = {
  locale: Locale;
  text: string;
  partial?: boolean;
  matches: () => boolean;
  locate: (finding: DocumentReviewFinding, trigger: HTMLButtonElement) => boolean;
  clearMark?: () => void;
  editorHandback?: boolean;
  run: ReviewRunner;
};

function lineLabel(m: LocalLeseMessages, item: DocumentReviewFinding) {
  return m.line.replace("{n}", String(item.line)) + " · " + m[item.kind];
}

function matchesFindings(list: HTMLOListElement | null, expected: DocumentReview | undefined, m: LocalLeseMessages) {
  if (!expected) return !list;
  return !!list?.isConnected && list.children.length === expected.findings.length && expected.findings.every((item, i) => {
    const button = list.children[i].querySelector("button");
    return button?.dataset.line === String(item.line) && button.querySelector("span")?.textContent === lineLabel(m, item)
      && matchesExcerpt(button, item);
  });
}

/** A query owns its result page. Only deliberate picks belong to the longer-lived open document. */
export default function DocumentReviewPanel({ locale, text, partial, matches, locate, clearMark, editorHandback, run }: Props) {
  const m = localLeseMessages[locale];
  const n = reviewNoteMessages[locale];
  const description = useId();
  const notesId = useId();
  const notesPanel = useRef<HTMLDetailsElement>(null);
  const [query, setQuery] = useState("");
  const [lastHit, setLastHit] = useState<HTMLButtonElement>();
  const [view, setView] = useState<View>();
  const [picking, setPicking] = useState(false);
  // An existing draft can be temporarily empty while the user replaces its
  // last excerpt or rewrites a comment. Keep the focused text area mounted.
  const [draft, setDraft] = useState<NoteDraft>();
  const picks = draft?.picks ?? [];
  const section = useRef<HTMLElement>(null);
  const pickToggle = useRef<HTMLButtonElement>(null);
  const full = picks.length >= MAX_NOTE_PICKS;
  const composing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const statusLine = useRef<HTMLParagraphElement>(null);
  const initiator = useRef<EventTarget | null>(null);
  const rows = useRef<HTMLOListElement>(null);
  const owner = useLocalRun(() => { setView(undefined); discard(); });
  const pending = view?.stage === "running" || view?.stage === "verifying";
  const result = view && "result" in view ? view.result : undefined;
  const invalid = !validReviewQuery(query);
  const page = view && "page" in view ? view.page : 0;
  const offset = page * MAX_REVIEW_FINDINGS;
  const live = useRef({ result, query, text });
  useLayoutEffect(() => { live.current = { result, query, text }; });
  useLayoutEffect(() => {
    owner.retire();
    setView(undefined);
    discard();
  }, [text, m, owner.retire]);

  // IME confirmation belongs to the input method. Suppress only a stray
  // line-break edit, leaving composition and pasted multiline text intact.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    function singleLine(event: Event) {
      const { inputType } = event as InputEvent;
      if (inputType === "insertLineBreak" || inputType === "insertParagraph") event.preventDefault();
    }
    field.addEventListener("beforeinput", singleLine);
    return () => field.removeEventListener("beforeinput", singleLine);
  }, []);

  // The old page buttons disappear during verification. Return keyboard users
  // to the new count, unless they moved on while the runtime was loading.
  useLayoutEffect(() => {
    if (view?.stage !== "verified" && view?.stage !== "failed") return;
    const focused = document.activeElement;
    if (!initiator.current || (focused !== initiator.current && focused !== document.body)) return;
    initiator.current = null;
    statusLine.current?.focus({ preventScroll: true });
    statusLine.current?.scrollIntoView({ block: "nearest" });
    rows.current?.firstElementChild?.scrollIntoView({ block: "nearest" });
  }, [view]);

  function clear() {
    owner.retire(); setView(undefined); leaveLocation();
  }
  function leaveLocation() {
    setLastHit(undefined); clearMark?.();
  }
  function goToSource(item: DocumentReviewFinding, trigger: HTMLButtonElement) {
    if (!locate(item, trigger)) return false;
    if (editorHandback) setLastHit(trigger);
    return true;
  }
  function current() {
    return !composing.current && !!input.current?.isConnected && input.current.value === query
      && live.current.query === query && live.current.text === text && matches();
  }
  function discard() {
    leaveLocation();
    setPicking(false);
    setDraft(undefined);
  }
  function showNotes() {
    const panel = notesPanel.current;
    if (!panel) return;
    panel.open = true;
    const summary = panel.querySelector("summary");
    summary?.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start" });
  }
  function pick(finding: DocumentReviewFinding, include: boolean) {
    if (!picking || view?.stage !== "verified" || !current() || !matchesFindings(rows.current, result, m)) {
      leaveLocation();
      setView({ stage: "failed", message: m.stale });
      return;
    }
    const other = picks.filter(item => !sameExcerpt(item, finding));
    if (include && (full || other.length !== picks.length || !validNoteExcerpt(finding))) return;
    if (!include) leaveLocation();
    setDraft({ comment: draft?.comment ?? "", picks: include ? [...other, finding] : other });
  }
  async function start(event: SyntheticEvent, requestedPage = 0) {
    if (!event.nativeEvent.isTrusted || composing.current || invalid) return;
    if (owner.active()) {
      owner.retire(); setView({ stage: "stopped" });
      return;
    }
    const signal = owner.begin();
    if (!signal) return;
    initiator.current = event.currentTarget;
    let proposed: DocumentReview | undefined;
    flushSync(() => { leaveLocation(); setView({ stage: "running" }); });
    try {
      if (!current()) throw new Error("localReview.stale");
      const receipt = await run("review_document", signal, {
        surfaceMatches: applied => !signal.aborted && current() && matchesFindings(rows.current, applied ? proposed : undefined, m),
        modelMatches: applied => !signal.aborted && live.current.text === text && live.current.query === query
          && (applied ? !!proposed && live.current.result === proposed : live.current.result === undefined),
        apply() {
          const review = reviewDocument(text, query, requestedPage);
          proposed = review;
          flushSync(() => setView({ stage: "verifying", page: requestedPage, result: review }));
        },
      });
      if (signal.aborted) return;
      if (!proposed || !current() || !matchesFindings(rows.current, proposed, m)) throw new Error("localReview.stale");
      setView({ stage: "verified", page: requestedPage, result: proposed, receipt });
    } catch (error) {
      if (!signal.aborted) setView({ stage: "failed", message: m[runFailure(error)] });
    } finally { if (!signal.aborted) owner.retire(); }
  }
  function visit(finding: DocumentReviewFinding, trigger: HTMLButtonElement) {
    if (view?.stage !== "verified" || !current() || !matchesFindings(rows.current, result, m) || !goToSource(finding, trigger)) {
      leaveLocation();
      setView({ stage: "failed", message: m.stale });
    }
  }
  const status = !view ? "" : view.stage === "failed" ? view.message
    : view.stage === "running" ? m.busy : view.stage === "verifying" ? m.verifying : view.stage === "stopped" ? m.stopped
    : m.lines.replace("{n}", String(view.result.lines)) + " · "
      + (view.result.total ? m.matches.replace("{n}", String(view.result.total)) : m.none)
      + (view.result.total > MAX_REVIEW_FINDINGS ? ` · ${offset + 1}–${offset + view.result.findings.length} / ${view.result.total}` : "");
  return <section ref={section} className="document-review" aria-label={m.review}>
    {lastHit &&
      <button type="button" className="button-secondary" data-testid="lese-review-back" onClick={() => {
        flushSync(() => setLastHit(undefined));
        if (lastHit.isConnected && section.current?.contains(lastHit)) {
          lastHit.focus({ preventScroll: true });
          lastHit.scrollIntoView({ block: "center" });
        }
      }}>{m.back}</button>}
    <p className="meta">{m.reviewHint}</p>
    {partial && <p className="review-boundary" data-testid="lese-review-partial">{m.partial}</p>}
    <label className="field-label">{m.query}
      <textarea rows={1} ref={input} data-testid="lese-review-query" autoComplete="off" dir="auto" spellCheck={false}
        aria-describedby={description} value={query} aria-invalid={invalid} enterKeyHint="search"
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat && !owner.active()) void start(event);
        }}
        onCompositionStart={() => { composing.current = true; clear(); }}
        onCompositionEnd={() => { composing.current = false; }} onBlur={() => { composing.current = false; }}
        onChange={event => { clear(); setQuery(event.currentTarget.value); }} />
    </label>
    <small id={description} className="meta">{m.queryHint}
      {invalid && <strong role="alert"> {m.invalidQuery}
        {query.length > MAX_REVIEW_QUERY && ` (${query.length}/${MAX_REVIEW_QUERY})`}
      </strong>}
    </small>
    <div className="review-actions">
      <button type="button" className="button-primary primary" data-testid={pending ? "lese-review-stop" : "lese-review-run"}
        onClick={start} disabled={invalid}>{pending ? m.stop : m.run}</button>
      {view && !pending && <button type="button" className="button-secondary" data-testid="lese-review-clear"
        onClick={() => { clear(); input.current?.focus(); }}>{m.clear}</button>}
      {(picking || (view?.stage === "verified" && view.result.total > 0)) && <button ref={pickToggle} type="button"
        className="button-secondary" data-testid="lese-notes-select" aria-pressed={picking}
        onClick={() => setPicking(!picking)}>{picking ? n.done : n.picker}</button>}
    </div>
    {picking && !draft && <small className="meta">{n.empty}</small>}
    {draft && <ReviewNotesPanel id={notesId} panel={notesPanel} locale={locale}
      text={text} partial={!!partial} draft={draft} change={setDraft}
      matches={matches} locate={goToSource} leaveLocation={leaveLocation}
      prepare={(signal, controls) => run("prepare_review_notes", signal, controls)}
      clear={() => {
        flushSync(discard);
        (pickToggle.current ?? input.current)?.focus();
      }} />}
    {picking && full && <small role="status">{n.limit}</small>}
    <p role="status" ref={statusLine} tabIndex={-1} data-testid="lese-review-status" data-state={view?.stage ?? "idle"}>{status}</p>
    {result && <div hidden={view?.stage !== "verified"}>
      {result.total > MAX_REVIEW_FINDINGS && <div className="review-actions review-pages">
        <small>{m.limited}</small>
        {page > 0 && <button type="button" className="button-secondary" data-testid="lese-review-previous"
          onClick={event => start(event, page - 1)}>{m.previousPage}</button>}
        {offset + result.findings.length < result.total && <button type="button" className="button-secondary"
          data-testid="lese-review-next" onClick={event => start(event, page + 1)}>{m.nextPage}</button>}
      </div>}
      <ol ref={rows} className="review-findings">{result.findings.map(finding =>
        <li key={finding.line} className={picking ? "review-pick" : undefined}>
          <button type="button" data-testid="lese-review-finding" data-line={finding.line} className="button-secondary"
            onClick={event => visit(finding, event.currentTarget)}>
            <span>{lineLabel(m, finding)}</span><span>{m.locate} ›</span>
            <ReviewExcerpt item={finding} />
          </button>
          {picking && (validNoteExcerpt(finding) ? <label className="review-check">
            <input type="checkbox" data-testid="lese-notes-pick" aria-label={n.pick.replace("{n}", String(finding.line))}
              checked={picks.some(item => sameExcerpt(item, finding))}
              disabled={full && !picks.some(item => sameExcerpt(item, finding))}
              onChange={event => { if (event.nativeEvent.isTrusted) pick(finding, event.currentTarget.checked); }} />
          </label> : <small className="meta">{n.blocked}</small>)}
        </li>)}</ol>
      {picking && picks.length > 0 && result.findings.length > 0 &&
        <button type="button" className="button-secondary review-notes-jump" aria-controls={notesId}
          data-testid="lese-notes-jump" onClick={showNotes}>
          <span aria-hidden="true">↑ </span>{n.title} · {n.count.replace("{n}", String(picks.length))}
        </button>}
    </div>}
    {view?.stage === "verified" && <details className="local-run-report"><summary>{m.report}</summary>
      <pre data-testid="lese-review-report">{JSON.stringify(view.receipt, null, 2)}</pre>
    </details>}
  </section>;
}
