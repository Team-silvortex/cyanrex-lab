import { addPayloadItem, snapshotTaskDraft, type TaskDraft } from "./taskDraft";
import { decodePayloadJson, invalid, object } from "./payloadJson";

export const MAX_RESULT_FILE = 512 * 1024;
const encoder = new TextEncoder();
const bodyBytes = 64 * 1024;

function checked(value: unknown, bytes: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > bytes || encoder.encode(value).byteLength > bytes
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(value)) invalid();
  return value;
}

// Only a single, explicitly chosen body crosses this boundary. Never copy a full TaskDraft.
export function createTextRequest(instruction: string, text: string) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  return Object.freeze({ format: "cyanrex.text-request", version: 1, id,
    instruction: checked(instruction, 4096), text: checked(text, bodyBytes) });
}

/** Correlation prevents mixups, not forgery. Always show the complete untrusted text before accepting it. */
export function readTextResult(bytes: Uint8Array, expectedId: string) {
  if (bytes.byteLength > MAX_RESULT_FILE || !/^[0-9a-f]{32}$/.test(expectedId)) invalid();
  const result = object(decodePayloadJson(bytes, ["version"]), ["format", "version", "id", "text"], []);
  if (result.format !== "cyanrex.text-result" || result.version !== 1 || result.id !== expectedId) invalid();
  return checked(result.text, bodyBytes);
}

// A literal review hint only. Preserve separators between digits and ignore repetition.
export function hasUnmatchedSourceNumber(source: string, result: string): boolean {
  // Keep 6 月 3 日 and 6 月 6 日 distinct even though both dates use the same digits.
  const fragments = /\p{Nd}+(?:(?:[.,:/，．：／٫٬‐‑–－-]|\p{Zs}*[年月년월]\p{Zs}*)\p{Nd}+)*/gu;
  const originals = source.match(fragments);
  if (!originals) return false;
  const returned = new Set(result.match(fragments));
  return originals.some(value => !returned.has(value));
}

export function appendTextResult(draft: TaskDraft, text: string, id: string) {
  const names = new Set(draft.payload.map(item => item.filename.toLowerCase()));
  let filename = "model-result.txt";
  for (let n = 2; names.has(filename); n++) filename = "model-result-" + n + ".txt";
  const next = addPayloadItem(draft, { id, revision: 1, kind: "text", filename,
    language: "plaintext", text: checked(text, bodyBytes) });
  return snapshotTaskDraft(next);
}
