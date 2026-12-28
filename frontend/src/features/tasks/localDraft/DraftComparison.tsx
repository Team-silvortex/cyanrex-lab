import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import WorkspaceIcon from "../../../components/WorkspaceIcon";
import type { LocalMessages } from "../../../i18n/locales/localDraft";
import type { TaskDraft, TextPayloadItem } from "../taskDraft";
import { changedPassages, compareDrafts, firstDifference, readingPages, type ItemChange, type TextRange } from "./compareDrafts";

type Labels = { left: string; right: string; m: LocalMessages };
const number = (message: string, n: number) => message.replace("{n}", String(n));
const only = (m: LocalMessages, label: string) => m.onlyIn.replace("{side}", label);

function visibleSpaces(text: string) {
  return text.replace(/ /g, "·").replace(/\t/g, "⇥").replace(/\r\n?|\n/g, end =>
    (end.includes("\r") ? "␍" : "") + (end.includes("\n") ? "↵" : "") + "\n");
}

function blank(text?: string) {
  return !!text && /^[ \t\r\n]+$/.test(text);
}

function Pages({ index, total, go, m, side, label }: {
  index: number; total: number; go: (index: number) => void; m: LocalMessages; side?: string; label?: string;
}) {
  if (total < 2) return null;
  const prefix = side ? "personal-" + side + "-" : "personal-";
  return <div className="comparison-pages" role="group" aria-label={label}>
    <button type="button" data-testid={prefix + "previous"} aria-disabled={!index}
      onClick={() => index && go(index - 1)}>{side ? m.previousPage : m.previousChange}</button>
    <span role="status">{index + 1} / {total}</span>
    <button type="button" data-testid={prefix + "next"} aria-disabled={index === total - 1}
      onClick={() => index + 1 < total && go(index + 1)}>{side ? m.nextPage : m.nextChange}</button>
  </div>;
}

function Reading({ label, side, position, item, part, focus, marks, m }: {
  label: string; side: "before" | "after"; position: number; item: TextPayloadItem;
  part?: { text: string; line: number }; marks: boolean; m: LocalMessages;
  focus?: TextRange;
}) {
  const text = part?.text ?? "";
  const { initial, pages } = useMemo(() => readingPages(text, focus), [text, focus]);
  const [index, go] = useState(initial);
  const highlight = useRef<HTMLElement>(null);
  const page = pages[index];
  const line = part && number(m.lineFrom, part.line + page.skipped);
  const range = page.range?.from === 0 && page.range.to === page.text.length ? undefined : page.range;
  const display = (text: string) => marks ? visibleSpaces(text) : text.replace(/\r(?!\n)/g, "\n");
  useLayoutEffect(() => {
    // Move only the text inside its own pane, never the dialog or keyboard focus.
    const mark = highlight.current, pane = mark?.parentElement;
    if (!mark || !pane || pane.scrollHeight <= pane.clientHeight) return;
    pane.scrollTop += mark.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3;
  }, [index, marks]);
  return <div className="comparison-side" data-side={side}>
    <strong>{label} · {position} · <bdi>{item.filename}</bdi></strong>
    <p><bdi>{item.language}</bdi> · {number(m.itemRevision, item.revision)}{line && " · " + line}</p>
    {part && (page.text ?
      <pre key={index} tabIndex={0} role="region" dir="auto" data-testid={"personal-" + side + "-text"}
        aria-label={label + " · " + item.filename + " · " + line}>
        {range ? <>{display(page.text.slice(0, range.from))}<mark ref={highlight}>{
          display(page.text.slice(range.from, range.to))
        }</mark>{display(page.text.slice(range.to))}</> : display(page.text)}
      </pre>
      : <p>{m.emptyText}</p>)}
    <Pages side={side} label={label} index={index} total={pages.length} go={go} m={m} />
  </div>;
}

function Passages({ change, left, right, m }: Labels & { change: ItemChange }) {
  const { before, after } = change;
  const [index, go] = useState(0);
  const [override, toggle] = useState<boolean>();
  const { passages, grouped } = useMemo(() => change.kind === "body" && before && after
    ? changedPassages(before.text, after.text) : { grouped: false, passages: [] }, [change, before, after]);
  const passage = passages[index];
  const focus = useMemo(() => passage && firstDifference(passage.before.text, passage.after.text), [passage]);
  const marks = override ?? (passage
    ? blank(passage.before.text) || blank(passage.after.text) ||
      passage.before.text.replace(/[ \t\r\n]+/g, "") === passage.after.text.replace(/[ \t\r\n]+/g, "")
    : change.kind !== "details" && blank((before ?? after)?.text));
  return <div className="comparison-reading">
    {grouped && <p>{m.groupedChanges}</p>}
    <Pages index={index} total={passages.length} go={go} m={m} label={m.compare} />
    {change.kind === "details" ? <p>{m.sameBody}</p> : <label>
      <input type="checkbox" data-testid="personal-whitespace" checked={marks} onChange={event => toggle(event.target.checked)} />
      {m.visibleSpaces}
    </label>}
    {before && <Reading key={"before" + index} side="before" label={left} position={change.from!} item={before} focus={focus?.before}
      part={change.kind === "removed" ? { line: 1, text: before.text } : passage?.before} marks={marks} m={m} />}
    {after && <Reading key={"after" + index} side="after" label={right} position={change.to!} item={after} focus={focus?.after}
      part={change.kind === "added" ? { line: 1, text: after.text } : passage?.after} marks={marks} m={m} />}
  </div>;
}

/** No session or write callbacks. Closing the review discards the selected passage. */
export default function DraftComparison({ before, after, left, right, m, showTitles = true }: Labels & {
  before: TaskDraft; after: TaskDraft; showTitles?: boolean;
}) {
  const { changes, titleChanged } = useMemo(() => compareDrafts(before, after), [before, after]);
  const id = useId();
  const [open, expand] = useState(false);
  const [selected, select] = useState(0);
  const switched = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // Closing a tall passage above the selected row can move it out of the dialog.
    switched.current?.scrollIntoView({ block: "nearest" });
    switched.current = null;
  }, [selected]);
  const removed = changes.filter(c => c.kind === "removed").length;
  const added = changes.filter(c => c.kind === "added").length;
  const changed = changes.length - added - removed;
  const labels = { body: m.bodyChanged, details: m.detailsChanged, removed: only(m, left), added: only(m, right) };
  return <div className="draft-comparison">
    {showTitles && <div className="comparison-titles">
      {([before, after] as const).map((draft, i) => <div key={i}>
        <p>{i ? right : left} · {number(m.itemCount, draft.payload.length)}</p>
        <strong><bdi>{draft.title || m.title}</bdi></strong>
      </div>)}
    </div>}
    <p className="comparison-counts" id={id + "-counts"}>
      {titleChanged && <span>{m.titleChanged}</span>}
      {changed > 0 && <span>{m.changedItems} <strong>{changed}</strong></span>}
      {removed > 0 && <span>{labels.removed} <strong>{removed}</strong></span>}
      {added > 0 && <span>{labels.added} <strong>{added}</strong></span>}
      {!titleChanged && !changes.length && m.sameDraft}
    </p>
    {changes.length > 0 && <>
      <button type="button" className="comparison-toggle" data-testid="personal-compare"
        aria-expanded={open} aria-controls={id} aria-describedby={id + "-counts"} onClick={() => expand(!open)}>
        {m.compare}<WorkspaceIcon name="next" size={16} />
      </button>
      <div id={id} hidden={!open}>
        {open && <>
          <p>{m.matchHint}</p>
          <ul>{changes.map((change, i) => <li key={i}>
            <button type="button" data-testid="personal-change" aria-expanded={selected === i}
              onClick={event => { switched.current = event.currentTarget; select(selected === i ? -1 : i); }}>
              <WorkspaceIcon name="next" size={16} />
              <span>{labels[change.kind]} · {change.from ?? change.to} · <bdi>{(change.before ?? change.after)?.filename}</bdi></span>
            </button>
            {selected === i && <Passages change={change} left={left} right={right} m={m} />}
          </li>)}</ul>
        </>}
      </div>
    </>}
  </div>;
}
