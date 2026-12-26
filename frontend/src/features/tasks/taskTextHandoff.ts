import { snapshotTaskDraft, type TextPayloadItem } from "./taskDraft";

// A bounded plaintext copy for manual handoff. A checksum detects accidental edits only.
// Never take a destination, account, original item ID or permissions from a copy.
export const MAX_HANDOFF_BYTES = 2 * 1024 * 1024;
type Handoff = Readonly<{ revision: number; filename: string; language: string; text: string }>;
const invalid = (): never => { throw new Error("taskDraft.invalid"); };
const encoder = new TextEncoder();

function checked(revision: number, item: Pick<TextPayloadItem, "filename" | "language" | "text">): Handoff {
  if (!Number.isSafeInteger(revision) || revision < 1) return invalid();
  const { filename, language, text } = item;
  snapshotTaskDraft({ format: "cyanrex.task-draft", version: 1, title: "",
    payload: [{ kind: "text", id: "slot-0", revision: 1, filename, language, text }] });
  return Object.freeze({ revision, filename, language, text });
}

async function encode(copy: Handoff) {
  const value = { format: "cyanrex.text-handoff", version: 1, ...copy };
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(value)));
  const checksum = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  return JSON.stringify({ ...value, checksum });
}

export async function encodeTextHandoff(revision: number, item: TextPayloadItem): Promise<string> {
  if (item.kind !== "text") return invalid();
  return encode(checked(revision, item));
}

export async function decodeTextHandoff(raw: string): Promise<Handoff> {
  try {
    if (typeof raw !== "string" || raw.length > MAX_HANDOFF_BYTES || encoder.encode(raw).length > MAX_HANDOFF_BYTES) return invalid();
    const value = JSON.parse(raw);
    const copy = checked(value.revision, value);
    // Canonical spelling also rules out duplicate keys, ignored fields and rounded revision tokens.
    if (raw !== await encode(copy)) return invalid();
    return copy;
  } catch { return invalid(); }
}
