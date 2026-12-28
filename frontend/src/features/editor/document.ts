export const MAX_EDITOR_IMPORT_BYTES = 256 * 1024;
// Picker hint only. An unrestricted chooser can request the camera on Android.
// The selected bytes still have to pass the same size and UTF-8 checks.
export const TEXT_FILE_ACCEPT = "text/*,.json,.yaml,.yml,.toml,.xml,.rs,.py,.c,.h,.cpp,.hpp,.ts,.js,.md,.sql,.sh";

type ModelChange = {
  readonly isUndoing: boolean;
  readonly isRedoing: boolean;
  readonly changes: readonly { range: { startLineNumber: number; endLineNumber: number }; text: string }[];
};
type BreakEdit = { offset: number; before: string; after: string };
const CRLF_TOKEN = "2";

// A uniform document needs no per-line history, even if its last break is deleted.
function uniformEndings(source: string, eol: string) {
  if (eol === "\n" && !source.includes("\r")) return (value: string) => value;
  const onlyCRLF = !/\r(?!\n)|(?:^|[^\r])\n/.test(source);
  if (eol === "\r\n" && onlyCRLF) return (value: string) => value;
  if (!source.includes("\n")) return (value: string) => value.replace(/\n/g, eol === "\r\n" ? "" : "\r");
  if (onlyCRLF) return (value: string) => value.replace(/\n/g, "\r\n");
  return null;
}

// One character per line break makes every edit index a line number.
function separators(source: string) {
  return source.match(/\r\n?|\n/g)!.map(s => s === "\r\n" ? CRLF_TOKEN : s).join("");
}

function splice(layout: string, { offset, before, after }: BreakEdit, undo = false) {
  return layout.slice(0, offset) + (undo ? before : after) + layout.slice(offset + (undo ? after : before).length);
}

// Copy runs that already match the model verbatim, including their intervening
// breaks. A mismatched read must go through the same rollback as a rejected edit.
function applyLineEndings(value: string, eol: string, layout: string): string | null {
  let result = "", start = 0, from = 0;
  for (let line = 0; line < layout.length; line++) {
    const at = value.indexOf(eol, from);
    if (at < 0) return null;
    let next = layout[line] === CRLF_TOKEN ? "\r\n" : layout[line];
    // A bare CR followed by an empty LF line must remain two breaks.
    if (at === from && next === "\n" && layout[line - 1] === "\r") next = "\n\n";
    from = at + eol.length;
    if (next !== eol) {
      result += value.slice(start, at) + next;
      start = from;
    }
  }
  return value.indexOf(eol, from) === -1 ? result + value.slice(start) : null;
}

// Limit the matching prefix to the edit position. Otherwise deleting the first
// of two empty lines can look exactly like deleting the second one.
function textareaRange(source: string, value: string, anchor: number) {
  const old = source.replace(/\r\n?/g, "\n");
  let left = 0, tail = old.length, right = value.length, offset = 0;
  while (left < anchor && left < tail && left < right && old[left] === value[left]) {
    if (old[left++] === "\n") offset++;
  }
  while (tail > left && right > left && old[tail - 1] === value[right - 1]) {
    tail--;
    right--;
  }
  function count(text: string, end: number) {
    let n = 0;
    for (let i = left; i < end; i++) if (text[i] === "\n") n++;
    return n;
  }
  return { offset, removed: count(old, tail), inserted: count(value, right) };
}

/** A textarea reports only LF and may group several edits into one undo.
 * Follow structural changes until the browser's line count is restored.
 * Only record separators after the parent has accepted the edit. */
export function textareaLineEndings(initial: string) {
  const direct = uniformEndings(initial, "\n");
  let layout = direct ? "" : separators(initial);
  const preferred = layout[0];
  const edits: BreakEdit[] = [];
  let applied = 0;
  return (source: string, value: string, action = "", anchor = Infinity) => {
    if (direct) return { text: direct(value), commit: undefined };
    const { offset, removed, inserted } = textareaRange(source, value, anchor);
    const undo = action === "historyUndo", redo = action === "historyRedo";
    let cursor = applied, next = layout;
    let change: BreakEdit | undefined;
    if (removed || inserted) {
      const count = layout.length - removed + inserted;
      // A paste can replace a different style without changing the line count.
      if (undo || redo) {
        do {
          const edit = edits[undo ? cursor - 1 : cursor];
          if (!edit) break;
          cursor += undo ? -1 : 1;
          next = splice(next, edit, undo);
        } while (next.length !== count);
      }
      if (cursor === applied || next.length !== count) {
        cursor = applied;
        const before = layout.slice(offset, offset + removed);
        const after = (layout[0] ?? preferred).repeat(inserted);
        change = { offset, before, after };
        next = splice(layout, change);
      }
    }
    return {
      text: applyLineEndings(value, "\n", next)!,
      commit() {
        if ((!undo && !redo) || change) edits.length = cursor;
        if (change) { edits.push(change); cursor++; }
        layout = next;
        applied = cursor;
      },
    };
  };
}

/** A single standalone edit without a mounted input or native undo history. */
export function editTextareaText(source: string, displayed: string): string {
  return textareaLineEndings(source)(source, displayed).text;
}

/** Monaco stores a single EOL convention, including in undo records. Keep
 * the changed separators keyed to the alternative version (which follows undo). */
export function modelLineEndings(source: string, eol: string) {
  const direct = uniformEndings(source, eol);
  if (direct) return direct;
  let layout = separators(source);
  const preferred = layout[0];
  const edits: (BreakEdit & { version: number })[] = [];
  let applied = 0;
  return (value: string, event: ModelChange, version: number) => {
    if (event.isUndoing) {
      while (applied && edits[applied - 1].version > version) {
        layout = splice(layout, edits[--applied], true);
      }
    } else if (event.isRedoing) {
      while (applied < edits.length && edits[applied].version <= version) {
        layout = splice(layout, edits[applied++]);
      }
    } else {
      edits.length = applied;
      // Monaco supplies ranges from the end to the start of the old document.
      for (const { range, text } of event.changes) {
        const removed = range.endLineNumber - range.startLineNumber;
        const inserted = text.match(/\r\n?|\n/g)?.length ?? 0;
        if (removed === inserted) continue;
        const start = range.startLineNumber - 1;
        const offset = start + Math.min(removed, inserted);
        const before = layout.slice(offset, start + removed);
        const after = preferred.repeat(Math.max(0, inserted - removed));
        const change = { version, offset, before, after };
        layout = splice(layout, change);
        edits.push(change);
        applied++;
      }
    }
    return applyLineEndings(value, eol, layout);
  };
}

/** Plain UTF-8 only. Never evaluate, upload or silently repair a file. */
export function decodeEditorBytes(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_EDITOR_IMPORT_BYTES) throw new Error("editor.tooLarge");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("editor.invalidText"); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error("editor.invalidText");
  return text;
}

export function safeEditorFilename(name: string): string {
  const basename = (name.split(/[/\\]/).at(-1) || "")
    .replace(/[<>:"|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "_")
    // The parent bounds UTF-16 length but rejects lone surrogates. Keep truncation code-point safe.
    .trim().slice(0, 128).replace(/[\uD800-\uDBFF]$/, "").replace(/[. ]+$/, "");
  if (!basename || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(basename)) return "untitled.txt";
  return basename;
}
