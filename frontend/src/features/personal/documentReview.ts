export const MAX_REVIEW_FINDINGS = 40;
export const MAX_REVIEW_QUERY = 100;
export const MAX_REVIEW_TEXT = 524288;

export type DocumentReviewFinding = Readonly<{
  line: number;
  start: number;
  end: number;
  context: string;
  contextOffset: number;
  kind: "marker" | "unchecked" | "literal";
}>;

export type DocumentReview = Readonly<{
  lines: number;
  total: number;
  findings: readonly DocumentReviewFinding[];
}>;

const unchecked = /^\ufeff?[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[ \](?=[ \t]|$)/;
const markers = [
  // Keep TODO uppercase. In Spanish "todo" is an everyday word.
  /(?<![\p{L}\p{N}\p{M}_])(?:TODO|FIXME|TBD|TBC)(?![\p{L}\p{N}\p{M}_])/u,
  /(?<![\p{L}\p{N}\p{M}_])(?:pending confirmation|to be confirmed|to be determined)(?![\p{L}\p{N}\p{M}_])/iu,
  /(?<![\p{L}\p{N}\p{M}_])(?:por confirmar|por definir|pendiente de confirmar|pendiente de confirmación)(?![\p{L}\p{N}\p{M}_])/iu,
  /待确认|待確認|待办|待辦|待定|待补充|待補充|待填写|待填寫|要確認|未定|要対応/u,
  // A suffix such as 미정 can also be part of a person's name.
  /(?<![\p{L}\p{N}\p{M}_])(?:확인 필요|미정|확인 대기)(?![\p{L}\p{N}\p{M}_])/u,
];

type Hit = Pick<DocumentReviewFinding, "kind" | "start" | "end">;
function matchLine(value: string, literal: string): Hit | undefined {
  if (literal) {
    const start = value.indexOf(literal);
    if (start >= 0) return { start, end: start + literal.length, kind: "literal" };
    return;
  }
  const task = unchecked.exec(value);
  if (task) return { start: task[0].length - 3, end: task[0].length, kind: "unchecked" };
  let cue: RegExpExecArray | null = null;
  for (const pattern of markers) {
    const match = pattern.exec(value);
    if (match && (!cue || match.index < cue.index)) cue = match;
  }
  if (cue) return { start: cue.index, end: cue.index + cue[0].length, kind: "marker" };
}

function excerpt(value: string, hit: Hit) {
  let start = Math.max(0, hit.start - 28);
  let end = Math.min(value.length, hit.end + 28);
  // Leave complete surrogate pairs at either cut, without expanding the whole line.
  if (start > 0 && /[\uDC00-\uDFFF]/.test(value[start])) start--;
  if (end < value.length && /[\uDC00-\uDFFF]/.test(value[end])) end++;
  return {
    context: (start ? "…" : "") + value.slice(start, end) + (end < value.length ? "…" : ""),
    contextOffset: hit.start - start + Number(start > 0),
  };
}

export function validReviewQuery(query: string) {
  return query.length <= MAX_REVIEW_QUERY && !/[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029\uD800-\uDFFF]/u.test(query);
}

/** Check selections from different searches without keeping the search terms or expanding other lines. */
export function matchesReviewSource(text: string, picks: readonly DocumentReviewFinding[]) {
  if (typeof text !== "string" || text.length > MAX_REVIEW_TEXT || /[\uD800-\uDFFF]/u.test(text)) return false;
  const breaks = /\r\n?|\n/g;
  let line = 1;
  for (const pick of [...picks].sort((a, b) => a.line - b.line)) {
    if (!Number.isSafeInteger(pick.line) || pick.line < line || !Number.isSafeInteger(pick.start)
      || !Number.isSafeInteger(pick.end) || pick.start >= pick.end) return false;
    while (line < pick.line) {
      if (!breaks.test(text)) return false;
      line++;
    }
    const offset = breaks.lastIndex;
    const end = breaks.exec(text)?.index ?? text.length;
    breaks.lastIndex = offset;
    if (pick.start < offset || pick.end > end) return false;
    const literal = pick.kind === "literal" ? text.slice(pick.start, pick.end) : "";
    if (literal && (!validReviewQuery(literal) || !literal.trim())) return false;
    const value = text.slice(offset, end);
    const hit = matchLine(value, literal);
    if (!hit || hit.kind !== pick.kind || offset + hit.start !== pick.start || offset + hit.end !== pick.end) return false;
    const expected = excerpt(value, hit);
    if (expected.context !== pick.context || expected.contextOffset !== pick.contextOffset) return false;
  }
  return true;
}

/** Lines start at 1. Ranges are half-open UTF-16 offsets in the unchanged input.
 * A page is zero-based. Keep only one bounded window of evidence per explicit request. */
export function reviewDocument(text: string, query = "", page = 0): DocumentReview {
  if (typeof text !== "string" || typeof query !== "string") throw new TypeError("documentReview.invalid");
  if (text.length > MAX_REVIEW_TEXT || /[\uD800-\uDFFF]/u.test(text)) throw new RangeError("documentReview.text");
  if (!validReviewQuery(query)) throw new RangeError("documentReview.query");
  if (!Number.isSafeInteger(page) || page < 0 || page > MAX_REVIEW_TEXT / MAX_REVIEW_FINDINGS) {
    throw new RangeError("documentReview.page");
  }
  const skip = page * MAX_REVIEW_FINDINGS;
  const literal = query.trim() ? query : "";
  const findings: DocumentReviewFinding[] = [];
  let lines = 0, total = 0, offset = 0;
  // Keep the trailing empty line, without allocating a split array for newline-heavy input.
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== "\r" && text[i] !== "\n") continue;
    lines++;
    if (i > offset) {
      const value = text.slice(offset, i);
      const hit = matchLine(value, literal);
      if (hit && ++total > skip && findings.length < MAX_REVIEW_FINDINGS) {
        findings.push(Object.freeze({
          line: lines, start: offset + hit.start, end: offset + hit.end, kind: hit.kind, ...excerpt(value, hit),
        }));
      }
    }
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    offset = i + 1;
  }
  if (page && !findings.length) throw new RangeError("documentReview.page");
  return Object.freeze({ lines, total, findings: Object.freeze(findings) });
}
