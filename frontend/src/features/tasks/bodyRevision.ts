import {
  MAX_TEXT_BYTES, snapshotTaskDraft, updatePayloadItem, type TaskDraft, type TextPayloadItem,
} from "./taskDraft";
import { firstDifference, type TextRange } from "./localDraft/compareDrafts";

export type LocalChange = { mode: "replace"; find: string; value: string } | { mode: "append"; value: string };
type Proposal = LocalChange | { mode: "model" | "restore"; value: string };

function propose(source: string, proposal: Proposal) {
  const { value, mode } = proposal;
  if (value.length > MAX_TEXT_BYTES) throw new Error("taskDraft.tooLarge");
  if (mode === "restore" || mode === "model") return { text: value };
  if (mode === "append") {
    if (!value.trim()) throw new Error("bodyRevision.invalid");
    const eol = source.match(/\r\n?|\n/)?.[0] ?? "\n";
    const gap = source === "" || source === "\ufeff" || /(?:\r\n|\r(?!\n)|\n){2}$/.test(source) ? ""
      : /[\r\n]$/.test(source) ? eol : eol + eol;
    return { text: source + gap + value.replace(/\r\n?|\n/g, eol) };
  }
  if (mode !== "replace" || !proposal.find || /[\r\n\uD800-\uDFFF]/u.test(proposal.find)) {
    throw new Error("bodyRevision.invalid");
  }
  // Count non-overlapping literal matches first. Never build an unbounded expansion
  // or interpret replacement metacharacters such as $& or $' as instructions.
  const { find } = proposal;
  let count = 0;
  for (let index = source.indexOf(find); index >= 0; index = source.indexOf(find, index + find.length)) count++;
  if (!count) throw new Error("bodyRevision.noMatch");
  if (source.length + count * (value.length - find.length) > MAX_TEXT_BYTES) throw new Error("taskDraft.tooLarge");
  return { text: source.replaceAll(find, () => value), count };
}

// Surround just the first change, never color the whole span between unrelated edits.
function reviewFocus(before: string, after: string) {
  const ranges = firstDifference(before, after);
  const segments = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;
  const point = (text: string, { from, to }: TextRange) => {
    const grapheme = segments?.segment(text).containing(from);
    // Insertions and deletions have a zero-width peer. Don't split a displayed character.
    if (!grapheme || (from === to && from === grapheme.index)) return { from, to: from };
    return { from: grapheme.index, to: grapheme.index + grapheme.segment.length };
  };
  let line = 1;
  for (let i = 0; i < ranges.before.from; i++) {
    if (before[i] === "\n" || (before[i] === "\r" && before[i + 1] !== "\n")) line++;
  }
  return { line, before: point(before, ranges.before), after: point(after, ranges.after) };
}

export function prepareBodyRevision(draft: TaskDraft, selected: TextPayloadItem, proposal: Proposal) {
  const index = draft.payload.indexOf(selected);
  if (index < 0) throw new Error("taskDraft.stale");
  const { text, count } = propose(selected.text, proposal);
  if (text === selected.text) throw new Error("bodyRevision.unchanged");
  if (!text.trim() && proposal.mode !== "restore") throw new Error("bodyRevision.invalid");
  // Validate UTF-8, the next revision and portable size before asking for consent.
  const next = snapshotTaskDraft(updatePayloadItem(draft, selected.id, selected.revision, { text }));
  return { item: next.payload[index], count, focus: reviewFocus(selected.text, text) };
}

/** A real controlled edit keeps every sibling by reference, even if the title is empty. */
export function matchesBodyRevision(before: TaskDraft, current: TaskDraft, expected: TextPayloadItem) {
  return before.title === current.title && before.payload.length === current.payload.length
    && before.payload.some(item => item.id === expected.id && item.revision + 1 === expected.revision)
    && before.payload.every((previous, index) => {
      const item = current.payload[index];
      return previous.id !== expected.id ? item === previous
        : item.id === expected.id && item.kind === expected.kind && item.revision === expected.revision
          && item.filename === expected.filename && item.language === expected.language && item.text === expected.text;
    });
}
