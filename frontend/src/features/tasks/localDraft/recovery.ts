import { MAX_TASK_DRAFT_BYTES, parseTaskDraft, serializeTaskDraft, type TaskDraft } from "../taskDraft";

type Bytes = Uint8Array<ArrayBuffer>;
type Header = Readonly<{ salt: Bytes; iv: Bytes; revision: number; savedAt: number }>;
type Envelope = Header & Readonly<{ body: Bytes }>;
export type DraftSlot = Readonly<{ version: 1; saved: Envelope | null; pending: Envelope | null }>;
export type LocalDraftStore = {
  read(signal: AbortSignal): Promise<unknown>;
  /** Compare and replace in the same transaction. An absent next value deletes the slot. */
  replace(expected: DraftSlot | undefined, next: DraftSlot | undefined, signal: AbortSignal): Promise<void>;
};
type Edition = Readonly<{ draft: TaskDraft; revision: number; savedAt: number }>;
export type LocalDraft = Readonly<{ saved: Edition | null; pending: Edition | null }>;
type Access = { key: CryptoKey; slot: DraftSlot };

const sessions = new WeakMap<LocalDraft, Access>();
const encode = (text: string) => new TextEncoder().encode(text);
const fail = (key: string): never => { throw new Error("localDraft." + key); };
const validNumber = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
function equalBytes(a: Bytes, b: Bytes) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function fields(input: unknown, keys: string[]): input is Record<string, unknown> {
  if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(input);
  return Reflect.ownKeys(input).length === keys.length && keys.every(key => descriptors[key] && "value" in descriptors[key]);
}
function envelope(x: unknown): x is Envelope {
  return fields(x, ["salt", "iv", "revision", "savedAt", "body"])
    && validNumber(x.revision) && validNumber(x.savedAt) && x.savedAt <= 8.64e15
    && x.salt instanceof Uint8Array && x.salt.length === 16
    && x.iv instanceof Uint8Array && x.iv.length === 12
    && x.body instanceof Uint8Array && x.body.length > 16 && x.body.length <= MAX_TASK_DRAFT_BYTES + 16;
}

export function inspectSlot(raw: unknown): DraftSlot | undefined {
  if (raw === undefined) return;
  if (!fields(raw, ["version", "saved", "pending"]) || raw.version !== 1) return fail("invalid");
  const { saved, pending } = raw;
  if ((saved !== null && !envelope(saved)) || (pending !== null && !envelope(pending))
    || (!saved && !pending)
    || (pending && pending.revision !== (saved?.revision ?? 0) + 1)
    || (saved && pending && (!equalBytes(saved.salt, pending.salt) || equalBytes(saved.iv, pending.iv)))) return fail("invalid");
  return { version: 1, saved, pending };
}

function sameEnvelope(a: Envelope | null, b: Envelope | null) {
  if (!a || !b) return a === b;
  return a.revision === b.revision && a.savedAt === b.savedAt && equalBytes(a.salt, b.salt)
    && equalBytes(a.iv, b.iv) && equalBytes(a.body, b.body);
}
export function sameSlot(a?: DraftSlot, b?: DraftSlot) {
  if (!a || !b) return a === b;
  return sameEnvelope(a.saved, b.saved) && sameEnvelope(a.pending, b.pending);
}

function cryptoProvider() {
  const provider = globalThis.crypto;
  if (!provider?.subtle) return fail("unsupported");
  return provider;
}
const random = (length: number) => cryptoProvider().getRandomValues(new Uint8Array(length));
async function derive(phrase: string, salt: Bytes) {
  if (typeof phrase !== "string" || phrase.length > 1024 || Array.from(phrase.trim()).length < 12
    || /[\uD800-\uDFFF]/u.test(phrase)) return fail("phrase");
  const { subtle } = cryptoProvider();
  const bytes = encode(phrase);
  try {
    const material = await subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
      material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } catch { return fail("unsupported"); }
  finally { bytes.fill(0); }
}

function parameters(head: Header) {
  const additionalData = encode(JSON.stringify(["cyanrex.local-draft", 1, head.revision, head.savedAt]));
  return { name: "AES-GCM", iv: head.iv, additionalData, tagLength: 128 };
}
async function seal(bytes: Bytes, key: CryptoKey, salt: Bytes, revision: number): Promise<Envelope> {
  const head = { salt, iv: random(12), revision, savedAt: Date.now() };
  if (!validNumber(head.revision) || !validNumber(head.savedAt)) return fail("invalid");
  try {
    const encrypted = await cryptoProvider().subtle.encrypt(parameters(head), key, bytes);
    return { ...head, body: new Uint8Array(encrypted) };
  } catch { return fail("unsupported"); }
}

async function unseal(entry: Envelope | null, key: CryptoKey): Promise<Edition | null> {
  if (!entry) return null;
  let bytes: Bytes;
  try { bytes = new Uint8Array(await cryptoProvider().subtle.decrypt(parameters(entry), key, entry.body)); }
  catch { return fail("locked"); }
  try {
    const draft = parseTaskDraft(bytes);
    if (!equalBytes(encode(serializeTaskDraft(draft)), bytes)) return fail("invalid");
    return Object.freeze({ draft, revision: entry.revision, savedAt: entry.savedAt });
  } catch { return fail("invalid"); }
  finally { bytes.fill(0); }
}

function access(view: LocalDraft) {
  return sessions.get(view) ?? fail("locked");
}

function remember(key: CryptoKey, slot: DraftSlot, saved: Edition | null, pending: Edition | null): LocalDraft {
  const view = Object.freeze({ saved, pending });
  sessions.set(view, { key, slot });
  return view;
}

export async function openLocalDraft(store: LocalDraftStore, phrase: string, signal: AbortSignal): Promise<LocalDraft> {
  signal.throwIfAborted();
  const slot = inspectSlot(await store.read(signal));
  if (!slot) return fail("empty");
  const key = await derive(phrase, (slot.saved ?? slot.pending)!.salt);
  signal.throwIfAborted();
  const saved = await unseal(slot.saved, key);
  const pending = await unseal(slot.pending, key);
  signal.throwIfAborted();
  // Another tab may have changed or removed the draft while the passphrase was checked.
  const latest = inspectSlot(await store.read(signal));
  signal.throwIfAborted();
  if (!sameSlot(latest, slot)) return fail("changed");
  return remember(key, slot, saved, pending);
}

async function replaceAndCheck(store: LocalDraftStore, before: DraftSlot | undefined, after: DraftSlot | undefined,
  signal: AbortSignal) {
  signal.throwIfAborted();
  await store.replace(before, after, signal);
  // Only a fresh, exact read earns a receipt. Never retry a write or infer rollback.
  try {
    signal.throwIfAborted();
    const observed = inspectSlot(await store.read(signal));
    if (!sameSlot(observed, after)) fail("unknown");
    signal.throwIfAborted();
  } catch { return fail("unknown"); }
}

/** A fresh passphrase starts an empty slot only. Existing drafts require a successfully opened view. */
export async function saveLocalDraft(store: LocalDraftStore, draft: TaskDraft, owner: LocalDraft | string,
  signal: AbortSignal): Promise<LocalDraft> {
  signal.throwIfAborted();
  const previous = typeof owner === "string" ? undefined : access(owner);
  if (previous?.slot.pending) return fail("pending");
  const json = serializeTaskDraft(draft);
  if (typeof owner !== "string" && owner.saved && serializeTaskDraft(owner.saved.draft) === json) {
    const observed = inspectSlot(await store.read(signal));
    signal.throwIfAborted();
    if (!sameSlot(observed, previous?.slot)) return fail("conflict");
    return fail("unchanged");
  }
  const bytes = encode(json);
  try {
    const prior = previous?.slot.saved ?? null;
    const salt = prior?.salt ?? random(16);
    const key = typeof owner === "string" ? await derive(owner, salt) : access(owner).key;
    signal.throwIfAborted();
    const next = await seal(bytes, key, salt, (prior?.revision ?? 0) + 1);
    const staged: DraftSlot = { version: 1, saved: prior, pending: next };
    const confirmed: DraftSlot = { version: 1, saved: next, pending: null };
    // On interruption, the previously confirmed revision and this candidate stay distinct.
    await replaceAndCheck(store, previous?.slot, staged, signal);
    try { await replaceAndCheck(store, staged, confirmed, signal); }
    catch { return fail("unknown"); }
    const saved = Object.freeze({ draft: parseTaskDraft(bytes), revision: next.revision, savedAt: next.savedAt });
    return remember(key, confirmed, saved, null);
  } finally { bytes.fill(0); }
}

export async function resolvePendingDraft(store: LocalDraftStore, view: LocalDraft, choice: "use-pending" | "keep-saved",
  signal: AbortSignal): Promise<LocalDraft> {
  const { slot, key } = access(view);
  if (!slot.pending || (choice !== "use-pending" && choice !== "keep-saved")) return fail("invalid");
  const entry = choice === "use-pending" ? slot.pending : slot.saved;
  if (!entry) return fail("invalid");
  const next: DraftSlot = { version: 1, saved: entry, pending: null };
  await replaceAndCheck(store, slot, next, signal);
  return remember(key, next, choice === "use-pending" ? view.pending : view.saved, null);
}

export async function removeLocalDraft(store: LocalDraftStore, view: LocalDraft, signal: AbortSignal) {
  await replaceAndCheck(store, access(view).slot, undefined, signal);
  sessions.delete(view);
}
