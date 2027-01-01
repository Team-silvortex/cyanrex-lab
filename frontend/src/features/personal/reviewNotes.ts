import { matchesReviewSource, type DocumentReviewFinding } from "./documentReview";

export const MAX_NOTE_PICKS = 12;
export const MAX_NOTE_TEXT = 500;

type NoteLabels = { title: string; scope: string; partial: string; comment: string; line: string };

export function sameExcerpt(a: DocumentReviewFinding, b: DocumentReviewFinding): boolean {
  return a.line === b.line && a.context === b.context;
}

// Keep tabs, LF and joining characters used in ordinary writing and emoji.
const hidden = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u2028\u2029\u2060-\u206f\ufeff\ud800-\udfff\p{Bidi_Control}]/u;

export function validNoteText(s: string): boolean {
  return typeof s === "string" && s.length <= MAX_NOTE_TEXT && !hidden.test(s);
}

export function validNoteExcerpt(finding: DocumentReviewFinding): boolean {
  if (!finding || typeof finding.context !== "string") return false;
  const { line, start, contextOffset, context } = finding;
  // A single BOM is allowed only at the start of the original document.
  const value = line === 1 && start === contextOffset && context.startsWith("\ufeff") ? context.slice(1) : context;
  return value.length > 0 && !value.includes("\n") && !hidden.test(value);
}

export function buildReviewNotes(
  text: string, picks: readonly DocumentReviewFinding[], note: string, partial: boolean, labels: NoteLabels,
): string {
  if (!Array.isArray(picks) || !picks.length || picks.length > MAX_NOTE_PICKS
    || !validNoteText(note) || typeof partial !== "boolean") throw new RangeError("reviewNotes.invalid");
  for (const [i, pick] of picks.entries()) {
    if (!validNoteExcerpt(pick) || picks.slice(0, i).some(previous => sameExcerpt(previous, pick))) {
      throw new RangeError("reviewNotes.selection");
    }
  }
  if (!matchesReviewSource(text, picks)) throw new RangeError("reviewNotes.source");

  const lines = [labels.title, labels.scope];
  if (partial) lines.push(labels.partial);
  if (note.trim()) lines.push("", labels.comment, note);
  for (const pick of picks) lines.push("", labels.line.replace("{n}", String(pick.line)), "> " + pick.context);
  return lines.join("\n") + "\n";
}
