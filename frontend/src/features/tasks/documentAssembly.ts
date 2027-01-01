import { safeEditorFilename } from "../editor/document";
import {
  addPayloadItem, MAX_TASK_PAYLOAD_ITEMS, MAX_TEXT_BYTES, snapshotTaskDraft, type TaskDraft, type TextPayloadItem,
} from "./taskDraft";

export type AssemblyMode = "combine" | "index";
const encoder = new TextEncoder();

function validName(name: string) {
  return typeof name === "string" && name.length > 4 && name.length <= 128 && /\.txt$/i.test(name)
    && !/[\u2028\u2029\uD800-\uDFFF]/u.test(name) && safeEditorFilename(name) === name;
}

type Named = Pick<TextPayloadItem, "filename">;
function nameTaken(entries: readonly Named[], name: string, except?: Named) {
  const key = name.toLowerCase();
  return entries.some(item => item !== except && item.filename.toLowerCase() === key);
}

/** The ordering controls and the output use the same disambiguation, including unselected namesakes. */
export function assemblyHeading(entries: readonly Named[], source: Named) {
  const suffix = nameTaken(entries, source.filename, source) ? " [#" + (entries.indexOf(source) + 1) + "]" : "";
  return source.filename + suffix;
}

/** Only the UI's short default gets a suffix. Never rewrite a supplied name. */
export function availableAssemblyName(draft: TaskDraft, preferred: string): string {
  let name = preferred;
  for (let n = 2; nameTaken(draft.payload, name); n++) name = preferred.slice(0, -4) + "-" + n + preferred.slice(-4);
  return name;
}

function selectedItems(draft: TaskDraft, ids: readonly string[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_TASK_PAYLOAD_ITEMS) throw new Error("assembly.select");
  const sources: TextPayloadItem[] = [];
  for (let index = 0; index < ids.length; index++) {
    const id = Object.getOwnPropertyDescriptor(ids, index)?.value;
    if (typeof id !== "string" || !id) throw new Error("assembly.select");
    const source = draft.payload.find(item => item.id === id);
    if (!source) throw new Error("taskDraft.stale");
    if (sources.includes(source)) throw new Error("assembly.select");
    // A portable filename may contain Unicode line separators. Headings must stay on one line.
    if (/[\u2028\u2029]/.test(source.filename)) throw new Error("taskDraft.invalid");
    sources.push(source);
  }
  return Object.freeze(sources);
}

function render(draft: TaskDraft, sources: readonly TextPayloadItem[], mode: AssemblyMode) {
  const parts: string[] = [];
  let bytes = 0;
  function append(part: string) {
    bytes += encoder.encode(part).byteLength;
    if (bytes > MAX_TEXT_BYTES) throw new Error("taskDraft.tooLarge");
    parts.push(part);
  }
  for (const [index, source] of sources.entries()) {
    if (index) append(mode === "combine" ? "\n\n" : "\n");
    append((index + 1) + ". " + assemblyHeading(draft.payload, source));
    if (mode === "combine") {
      append("\n");
      // Strip only the first BOM from an embedded body. Preserve all whitespace and mixed endings.
      append(source.text.replace(/^\ufeff/, ""));
    }
  }
  return parts.join("");
}

export function prepareAssembly(draft: TaskDraft, ids: readonly string[], mode: AssemblyMode, id: string, name: string) {
  if (mode !== "combine" && mode !== "index") throw new Error("taskDraft.invalid");
  const current = snapshotTaskDraft(draft);
  if (current.payload.length >= MAX_TASK_PAYLOAD_ITEMS) throw new Error("taskDraft.tooMany");
  const sources = selectedItems(current, ids);
  if (!validName(name)) throw new Error("assembly.nameInvalid");
  if (nameTaken(current.payload, name)) throw new Error("assembly.nameTaken");
  const text = render(current, sources, mode);
  const next = snapshotTaskDraft(addPayloadItem(current, {
    id, revision: 1, kind: "text", filename: name, language: "plaintext", text,
  }));
  return { draft: next, item: next.payload[current.payload.length], sources };
}

/** Re-read the controlled draft. A replacement with identical serialized data is not the reviewed append. */
export function matchesAssembly(before: TaskDraft, actual: TaskDraft, item: TextPayloadItem): boolean {
  try {
    const original = snapshotTaskDraft(before), current = snapshotTaskDraft(actual);
    const added = current.payload[original.payload.length];
    return original.payload.length > 0 && current.title === original.title
      && current.payload.length === original.payload.length + 1
      && original.payload.every((source, index) => current.payload[index] === source)
      && item.kind === "text" && item.revision === 1 && item.language === "plaintext"
      && validName(item.filename) && !nameTaken(original.payload, item.filename)
      && added.id === item.id && added.revision === item.revision && added.kind === item.kind
      && added.filename === item.filename && added.language === item.language && added.text === item.text;
  } catch { return false; }
}
