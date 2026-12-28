import type { TaskDraft, TextPayloadItem } from "../taskDraft";

export type ItemChange = {
  kind: "added" | "removed" | "body" | "details";
  before?: TextPayloadItem;
  after?: TextPayloadItem;
  from?: number;
  to?: number;
};

/** Only compare validated drafts. IDs align rows for reading, never prove authorship or recency. */
export function compareDrafts(before: TaskDraft, after: TaskDraft) {
  const changes: ItemChange[] = [];
  const incoming = new Map(after.payload.map((item, index) => [item.id, index]));
  before.payload.forEach((item, index) => {
    const from = index + 1;
    const match = incoming.get(item.id);
    if (match === undefined) {
      changes.push({ kind: "removed", before: item, from });
      return;
    }
    incoming.delete(item.id);
    const next = after.payload[match];
    const body = item.text !== next.text;
    if (body || index !== match || item.filename !== next.filename ||
        item.language !== next.language || item.revision !== next.revision) {
      changes.push({ kind: body ? "body" : "details", before: item, after: next, from, to: match + 1 });
    }
  });
  for (const index of incoming.values()) {
    changes.push({ kind: "added", after: after.payload[index], to: index + 1 });
  }
  return { changes, titleChanged: before.title !== after.title };
}

type Part = { line: number; text: string };
type Passage = { before: Part; after: Part };

// Keep the terminator with its line. A final newline, CRLF and an empty body are distinct.
function lines(text: string) {
  return text.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g) ?? [];
}

const PAGE_SIZE = 8192;
const PAGE_BREAKS = 1024;
export type TextRange = { from: number; to: number };
type Page = { skipped: number; text: string; range?: TextRange };

function splitsPair(text: string, at: number) {
  const unit = text.charCodeAt(at);
  return (unit >= 0xdc00 && unit <= 0xdfff) || (unit === 10 && text[at - 1] === "\r");
}

/** Exclude the shared prefix and suffix. Unchanged text may remain between edits. */
export function firstDifference(before: string, after: string) {
  const limit = Math.min(before.length, after.length);
  let first = 0, tail = 0;
  while (first < limit && before[first] === after[first]) first++;
  if (splitsPair(before, first) || splitsPair(after, first)) first--;
  while (tail < limit - first && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  if (splitsPair(before, before.length - tail) || splitsPair(after, after.length - tail)) tail--;
  return { before: { from: first, to: before.length - tail }, after: { from: first, to: after.length - tail } };
}

/** Index only the open passage. Bound both long lines and the cost of laying out
 * thousands of line markers. Toggling whitespace never changes page boundaries. */
export function readingPages(text: string, focus?: TextRange) {
  const pages: Page[] = [];
  const multiline = text.includes("\n") || text.includes("\r");
  let start = 0, lines = 0, initial = 0;
  do {
    const skipped = lines;
    let end = Math.min(text.length, start + PAGE_SIZE);
    if (splitsPair(text, end)) end--;
    for (let i = start; multiline && i < end; i++) {
      if (text[i] === "\n" || (text[i] === "\r" && text[i + 1] !== "\n")) {
        lines++;
        if (lines - skipped === PAGE_BREAKS) {
          end = i + 1;
          break;
        }
      }
    }
    const page: Page = { skipped, text: text.slice(start, end) };
    // An insertion at the very end has a zero-width peer on the last page.
    if (focus && focus.from >= start && (focus.from < end || end === text.length)) {
      initial = pages.length;
      page.range = { from: focus.from - start, to: Math.min(focus.to, end) - start };
    }
    pages.push(page);
    start = end;
  } while (start < text.length);
  return { pages, initial };
}

/** Run only for the requested item. Bound the alignment table to 2 MiB even on a long paste. */
export function changedPassages(before: string, after: string) {
  const passages: Passage[] = [];
  if (before === after) return { passages, grouped: false };
  const a = lines(before), b = lines(after);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }

  const rows = endA - start, cols = endB - start;
  const cells = (rows + 1) * (cols + 1);
  const grouped = cells > 1024 * 1024;
  let fromA = start, fromB = start;
  function record(i: number, j: number) {
    if (fromA === i && fromB === j) return;
    passages.push({
      before: { line: fromA + 1, text: a.slice(fromA, i).join("") },
      after: { line: fromB + 1, text: b.slice(fromB, j).join("") },
    });
  }
  if (!grouped && rows && cols) {
    // Longest common subsequence of the remaining lines. The shorter side has < 1024 lines.
    const lengths = new Uint16Array(cells);
    // Intern complete lines once. Re-comparing long common prefixes in every cell stalls the UI.
    const codes = new Map<string, number>();
    const keys = (input: string[], count: number) => {
      const ids = new Uint32Array(count);
      for (let i = 0; i < count; i++) {
        const line = input[start + i];
        const code = codes.get(line) ?? codes.size + 1;
        codes.set(line, code);
        ids[i] = code;
      }
      return ids;
    };
    const first = keys(a, rows), second = keys(b, cols);
    const stride = cols + 1;
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        const at = i * stride + j;
        lengths[at] = first[i] === second[j] ? lengths[at + stride + 1] + 1
          : Math.max(lengths[at + 1], lengths[at + stride]);
      }
    }
    let i = 0, j = 0;
    while (i < rows && j < cols) {
      const at = i * stride + j;
      if (first[i] === second[j]) {
        record(start + i, start + j);
        i++;
        j++;
        fromA = start + i;
        fromB = start + j;
      } else if (lengths[at + stride] >= lengths[at + 1]) i++;
      else j++;
    }
  }
  // Oversized pairs show the complete intervening range, including any common lines inside.
  record(endA, endB);
  return { passages, grouped };
}
