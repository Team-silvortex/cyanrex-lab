import { isTaskPayloadLanguage } from "./taskPayloadLanguage";

export const MAX_TASK_PAYLOAD_ITEMS = 32;
export const MAX_TASK_TITLE_BYTES = 256;
export const MAX_TASK_DRAFT_BYTES = 8 * 1024 * 1024;
export const MAX_TEXT_BYTES = 256 * 1024;
const encoder = new TextEncoder();

/** Local content IDs and revisions are editing guards, never server identities or permissions. */
export type TextPayloadItem = Readonly<{
  id: string;
  revision: number;
  kind: "text";
  filename: string;
  language: string;
  text: string;
}>;
/** Portable, local-only draft. This is not a TaskSnapshot or an ArtifactRef envelope. */
export type TaskDraft = Readonly<{
  format: "cyanrex.task-draft";
  version: 1;
  title: string;
  payload: readonly TextPayloadItem[];
}>;
type PayloadPatch = Partial<Pick<TextPayloadItem, "filename" | "language" | "text">>;
type ErrorKey = "invalid" | "stale" | "tooLarge" | "tooMany";
const fail = (key: ErrorKey = "invalid"): never => { throw new Error(`taskDraft.${key}`); };
const draftKeys = ["format", "version", "title", "payload"];
const itemKeys = ["id", "revision", "kind", "filename", "language", "text"];
const patchKeys = ["filename", "language", "text"];

function record(value: unknown, allowed: readonly string[], partial = false): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return fail();
  const keys = Reflect.ownKeys(value);
  if ((!partial && keys.length !== allowed.length)
    || keys.some(key => typeof key !== "string" || !allowed.includes(key))) return fail();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  // JSON has data properties only: helpers must not execute getters or custom toJSON methods.
  if (Object.values(descriptors).some(descriptor => !("value" in descriptor))) return fail();
  return value as Record<string, unknown>;
}

function localId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) return fail();
  return value;
}

function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) return fail();
  return value;
}

function checkedBytes(value: string, maxBytes: number, multiline: boolean): number {
  // Unicode mode matches lone surrogates, but not valid supplementary code points.
  if (/[\uD800-\uDFFF]/u.test(value)
    || (multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/
      : /[\u0000-\u001f\u007f-\u009f]/).test(value)) return fail();
  if (value.length > maxBytes) return fail("tooLarge");
  const bytes = encoder.encode(value).byteLength;
  if (bytes > maxBytes) return fail("tooLarge");
  return bytes;
}

function text(value: unknown, maxBytes: number): string {
  if (typeof value !== "string") return fail();
  checkedBytes(value, maxBytes, false);
  return value;
}

// Only our own frozen, scalar-only copies have trusted sizes. Never retain text or JSON here.
const ownedSizes = new WeakMap<object, { body: number; portable?: number }>();

function bodyBytes(next: string, previous?: TextPayloadItem): number {
  const bytes = previous && ownedSizes.get(previous)?.body;
  if (!previous || bytes === undefined) return checkedBytes(next, MAX_TEXT_BYTES, true);
  const old = previous.text;
  if (old === next) return bytes;

  // Compare exact strings in blocks. Only the changed span and partial boundary blocks
  // need Unicode checks and encoding, regardless of where in the document typing occurs.
  const block = 2048;
  let start = 0, oldEnd = old.length, nextEnd = next.length;
  while (start + block <= Math.min(oldEnd, nextEnd)
    && old.slice(start, start + block) === next.slice(start, start + block)) start += block;
  while (start + block <= Math.min(oldEnd, nextEnd)
    && old.slice(oldEnd - block, oldEnd) === next.slice(nextEnd - block, nextEnd)) {
    oldEnd -= block;
    nextEnd -= block;
  }
  // A matching edge can stop inside a surrogate pair. Include the entire pair in
  // the comparison span so both retained edges consist of complete Unicode scalars.
  const before = old.charCodeAt(start - 1), after = old.charCodeAt(oldEnd);
  if (before >= 0xd800 && before <= 0xdbff) start--;
  if (after >= 0xdc00 && after <= 0xdfff) { oldEnd++; nextEnd++; }
  if ((!start && oldEnd === old.length) || oldEnd - start > next.length) {
    return checkedBytes(next, MAX_TEXT_BYTES, true);
  }
  const retained = bytes - encoder.encode(old.slice(start, oldEnd)).byteLength;
  return retained + checkedBytes(next.slice(start, nextEnd), MAX_TEXT_BYTES - retained, true);
}

function validateItem(value: unknown, previous?: TextPayloadItem): TextPayloadItem {
  if (value && typeof value === "object" && ownedSizes.has(value)) return value as TextPayloadItem;
  const input = record(value, itemKeys);
  const id = localId(input.id), version = revision(input.revision);
  const source = { language: input.language, filename: input.filename };
  if (input.kind !== "text" || !isTaskPayloadLanguage(source.language)) return fail();
  if (typeof source.filename !== "string" || source.filename.length < 1 || source.filename.length > 128
    || source.filename === "." || source.filename === ".." || /[/\\]/.test(source.filename)) return fail();
  const filename = text(source.filename, 128 * 4);
  const body = input.text;
  if (typeof body !== "string") return fail();
  const bytes = bodyBytes(body, previous);
  const item = Object.freeze({ id, revision: version, kind: "text", filename,
    language: source.language, text: body });
  ownedSizes.set(item, { body: bytes });
  return item;
}

function validateDraft(value: unknown): TaskDraft {
  const source = record(value, draftKeys);
  if (source.format !== "cyanrex.task-draft" || source.version !== 1 || !Array.isArray(source.payload)) return fail();
  if (source.payload.length > MAX_TASK_PAYLOAD_ITEMS) return fail("tooMany");
  const entries = Object.getOwnPropertyDescriptors(source.payload);
  if (Object.getPrototypeOf(source.payload) !== Array.prototype
    || Reflect.ownKeys(source.payload).length !== source.payload.length + 1) return fail();
  const title = text(source.title, MAX_TASK_TITLE_BYTES);
  const seen = new Set<string>();
  const payload: TextPayloadItem[] = [];
  for (let index = 0; index < source.payload.length; index++) {
    // Indexed data descriptors exclude holes, accessors and a caller's custom iterator.
    const entry = entries[String(index)];
    if (!entry || !("value" in entry)) return fail();
    const item = validateItem(entry.value);
    if (seen.has(item.id)) return fail();
    seen.add(item.id); payload.push(item);
  }
  return Object.freeze({ format: "cyanrex.task-draft", version: 1, title, payload: Object.freeze(payload) });
}

export function createTaskDraft(): TaskDraft {
  return validateDraft({ format: "cyanrex.task-draft", version: 1, title: "", payload: [] });
}

export function createTextPayloadItem(id: string): TextPayloadItem {
  return validateItem({ id, revision: 1, kind: "text", filename: "untitled.txt", language: "plaintext", text: "" });
}

export function updateTaskTitle(draft: TaskDraft, title: string): TaskDraft {
  return validateDraft({ ...validateDraft(draft), title });
}

export function addPayloadItem(draft: TaskDraft, item: TextPayloadItem): TaskDraft {
  const current = validateDraft(draft);
  return validateDraft({ ...current, payload: [...current.payload, item] });
}

function target(draft: TaskDraft, id: string, expectedRevision: number): number {
  localId(id); revision(expectedRevision);
  const index = draft.payload.findIndex(item => item.id === id);
  if (index < 0) return fail();
  if (draft.payload[index].revision !== expectedRevision) return fail("stale");
  return index;
}

export function updatePayloadItem(
  draft: TaskDraft, id: string, expectedRevision: number, patch: PayloadPatch,
): TaskDraft {
  const current = validateDraft(draft), index = target(current, id, expectedRevision);
  const changes = record(patch, patchKeys, true);
  if (expectedRevision === Number.MAX_SAFE_INTEGER) return fail();
  return validateDraft({ ...current, payload: current.payload.map((item, position) => position === index
    ? validateItem({ ...item, ...changes, revision: expectedRevision + 1 }, item) : item) });
}

export function removePayloadItem(draft: TaskDraft, id: string, expectedRevision: number): TaskDraft {
  const current = validateDraft(draft), index = target(current, id, expectedRevision);
  return validateDraft({ ...current, payload: current.payload.filter((_, position) => position !== index) });
}

/** Freeze caller data before asynchronous work, with the same byte limit as portable JSON. */
export function snapshotTaskDraft(draft: TaskDraft): TaskDraft {
  const current = validateDraft(draft);
  // The empty array includes both brackets. Only item JSON and commas are missing.
  let bytes = encoder.encode(JSON.stringify({ ...current, payload: [] })).byteLength;
  for (const [index, item] of current.payload.entries()) {
    const sizes = ownedSizes.get(item);
    if (!sizes) return fail();
    sizes.portable ??= encoder.encode(JSON.stringify(item)).byteLength;
    bytes += sizes.portable + (index === 0 ? 0 : 1);
    if (bytes > MAX_TASK_DRAFT_BYTES) return fail("tooLarge");
  }
  return current;
}

export function serializeTaskDraft(draft: TaskDraft): string {
  const serialized = JSON.stringify(validateDraft(draft));
  // At the file boundary measure the actual output, including escapes and metadata.
  if (encoder.encode(serialized).byteLength > MAX_TASK_DRAFT_BYTES) return fail("tooLarge");
  return serialized;
}

export function parseTaskDraft(bytes: Uint8Array): TaskDraft {
  if (!(bytes instanceof Uint8Array)) return fail();
  if (bytes.byteLength > MAX_TASK_DRAFT_BYTES) return fail("tooLarge");
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return fail(); }
  return validateDraft(value);
}
