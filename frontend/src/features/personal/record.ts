type Bytes = Uint8Array<ArrayBuffer>;
type Header = Readonly<{ salt: Bytes; iv: Bytes; revision: number; savedAt: number }>;
type Envelope = Header & Readonly<{ body: Bytes }>;
export type RevisionSlot = Readonly<{ version: 1; saved: Envelope | null; pending: Envelope | null }>;
export type RecordStore = {
  read(signal: AbortSignal): Promise<unknown>;
  /** Compare and replace in the same transaction. An absent next value deletes the slot. */
  replace(expected: RevisionSlot | undefined, next: RevisionSlot | undefined, signal: AbortSignal): Promise<void>;
};
export type Edition<T> = Readonly<{ draft: T; revision: number; savedAt: number }>;
export type RecordView<T> = Readonly<{ saved: Edition<T> | null; pending: Edition<T> | null }>;
export type RecordCodec<T> = Readonly<{
  domain: string;
  maxBytes: number;
  serialize: (value: T) => string;
  parse: (bytes: Uint8Array) => T;
}>;
type Access = { key: CryptoKey; slot: RevisionSlot };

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
function envelope(x: unknown, limit: number): x is Envelope {
  return fields(x, ["salt", "iv", "revision", "savedAt", "body"])
    && validNumber(x.revision) && validNumber(x.savedAt) && x.savedAt <= 8.64e15
    && x.salt instanceof Uint8Array && x.salt.length === 16
    && x.iv instanceof Uint8Array && x.iv.length === 12
    && x.body instanceof Uint8Array && x.body.length > 16 && x.body.length <= limit + 16;
}

function inspect(raw: unknown, limit: number): RevisionSlot | undefined {
  if (raw === undefined) return;
  if (!fields(raw, ["version", "saved", "pending"]) || raw.version !== 1) return fail("invalid");
  const { saved, pending } = raw;
  if ((saved !== null && !envelope(saved, limit)) || (pending !== null && !envelope(pending, limit))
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
export function sameSlot(a?: RevisionSlot, b?: RevisionSlot) {
  if (!a || !b) return a === b;
  return sameEnvelope(a.saved, b.saved) && sameEnvelope(a.pending, b.pending);
}

function cryptoProvider() {
  const provider = globalThis.crypto;
  if (!provider?.subtle) return fail("unsupported");
  return provider;
}
const random = (length: number) => cryptoProvider().getRandomValues(new Uint8Array(length));
async function derive(phrase: string, salt: Bytes, signal: AbortSignal) {
  signal.throwIfAborted();
  if (typeof phrase !== "string" || phrase.length > 1024 || Array.from(phrase.trim()).length < 12
    || /[\uD800-\uDFFF]/u.test(phrase)) return fail("phrase");
  const { subtle } = cryptoProvider();
  const bytes = encode(phrase);
  try {
    const material = await subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    signal.throwIfAborted();
    return await subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
      material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } catch { signal.throwIfAborted(); return fail("unsupported"); }
  finally { bytes.fill(0); }
}

/** Each content type has its own encryption context and independent live handles. */
export function createRecord<T>(codec: RecordCodec<T>) {
  const sessions = new WeakMap<RecordView<T>, Access>();
  const inspectSlot = (raw: unknown) => inspect(raw, codec.maxBytes);

  // Stores and browser primitives can finish after a lock. Check before handing
  // their results to the next stage, even for a store that cannot abort a read.
  async function readSlot(store: RecordStore, signal: AbortSignal) {
    signal.throwIfAborted();
    const raw = await store.read(signal);
    signal.throwIfAborted();
    return inspectSlot(raw);
  }

  async function hasRecord(store: RecordStore, signal: AbortSignal) {
    return (await readSlot(store, signal)) !== undefined;
  }

  function parameters(head: Header) {
    const additionalData = encode(JSON.stringify([codec.domain, 1, head.revision, head.savedAt]));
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

  async function unseal(entry: Envelope | null, key: CryptoKey, signal: AbortSignal): Promise<Edition<T> | null> {
    signal.throwIfAborted();
    if (!entry) return null;
    let bytes: Bytes;
    try { bytes = new Uint8Array(await cryptoProvider().subtle.decrypt(parameters(entry), key, entry.body)); }
    catch { signal.throwIfAborted(); return fail("locked"); }
    try {
      signal.throwIfAborted();
      const draft = codec.parse(bytes);
      if (!equalBytes(encode(codec.serialize(draft)), bytes)) return fail("invalid");
      return Object.freeze({ draft, revision: entry.revision, savedAt: entry.savedAt });
    } catch { signal.throwIfAborted(); return fail("invalid"); }
    finally { bytes.fill(0); }
  }

  function access(view: RecordView<T>) {
    return sessions.get(view) ?? fail("locked");
  }

  function remember(key: CryptoKey, slot: RevisionSlot, saved: Edition<T> | null, pending: Edition<T> | null): RecordView<T> {
    const view = Object.freeze({ saved, pending });
    sessions.set(view, { key, slot });
    return view;
  }

  async function open(store: RecordStore, phrase: string, signal: AbortSignal): Promise<RecordView<T>> {
    const slot = await readSlot(store, signal);
    if (!slot) return fail("empty");
    const key = await derive(phrase, (slot.saved ?? slot.pending)!.salt, signal);
    signal.throwIfAborted();
    const saved = await unseal(slot.saved, key, signal);
    const pending = await unseal(slot.pending, key, signal);
    signal.throwIfAborted();
    // Another tab may have changed or removed the draft while the passphrase was checked.
    const latest = await readSlot(store, signal);
    signal.throwIfAborted();
    if (!sameSlot(latest, slot)) return fail("changed");
    return remember(key, slot, saved, pending);
  }

  async function replaceAndCheck(store: RecordStore, before: RevisionSlot | undefined, after: RevisionSlot | undefined,
    signal: AbortSignal) {
    signal.throwIfAborted();
    await store.replace(before, after, signal);
    // Only a fresh, exact read earns a receipt. Never retry a write or infer rollback.
    try {
      signal.throwIfAborted();
      const observed = await readSlot(store, signal);
      if (!sameSlot(observed, after)) fail("unknown");
      signal.throwIfAborted();
    } catch { return fail("unknown"); }
  }

  /** A fresh passphrase starts an empty slot only. Existing drafts require a successfully opened view. */
  async function save(store: RecordStore, draft: T, owner: RecordView<T> | string,
    signal: AbortSignal): Promise<RecordView<T>> {
    signal.throwIfAborted();
    const previous = typeof owner === "string" ? undefined : access(owner);
    if (previous?.slot.pending) return fail("pending");
    const json = codec.serialize(draft);
    if (typeof owner !== "string" && owner.saved && codec.serialize(owner.saved.draft) === json) {
      const observed = await readSlot(store, signal);
      signal.throwIfAborted();
      if (!sameSlot(observed, previous?.slot)) return fail("conflict");
      return fail("unchanged");
    }
    const bytes = encode(json);
    try {
      const prior = previous?.slot.saved ?? null;
      const salt = prior?.salt ?? random(16);
      const key = typeof owner === "string" ? await derive(owner, salt, signal) : access(owner).key;
      signal.throwIfAborted();
      const next = await seal(bytes, key, salt, (prior?.revision ?? 0) + 1);
      const staged: RevisionSlot = { version: 1, saved: prior, pending: next };
      const confirmed: RevisionSlot = { version: 1, saved: next, pending: null };
      // On interruption, the previously confirmed revision and this candidate stay distinct.
      await replaceAndCheck(store, previous?.slot, staged, signal);
      try { await replaceAndCheck(store, staged, confirmed, signal); }
      catch { return fail("unknown"); }
      const saved = Object.freeze({ draft: codec.parse(bytes), revision: next.revision, savedAt: next.savedAt });
      return remember(key, confirmed, saved, null);
    } finally { bytes.fill(0); }
  }

  async function resolvePending(store: RecordStore, view: RecordView<T>, choice: "use-pending" | "keep-saved",
    signal: AbortSignal): Promise<RecordView<T>> {
    const { slot, key } = access(view);
    if (!slot.pending || (choice !== "use-pending" && choice !== "keep-saved")) return fail("invalid");
    const entry = choice === "use-pending" ? slot.pending : slot.saved;
    if (!entry) return fail("invalid");
    const next: RevisionSlot = { version: 1, saved: entry, pending: null };
    await replaceAndCheck(store, slot, next, signal);
    return remember(key, next, choice === "use-pending" ? view.pending : view.saved, null);
  }

  /** Recheck a reviewed edition without changing the encrypted slot or creating a revision. */
  async function verify(store: RecordStore, view: RecordView<T>, signal: AbortSignal) {
    signal.throwIfAborted();
    const { slot } = access(view);
    if (slot.pending || !slot.saved) return fail("pending");
    const observed = await readSlot(store, signal);
    signal.throwIfAborted();
    if (!sameSlot(observed, slot)) return fail("conflict");
    return view;
  }

  async function remove(store: RecordStore, view: RecordView<T>, signal: AbortSignal) {
    await replaceAndCheck(store, access(view).slot, undefined, signal);
    sessions.delete(view);
  }

  return Object.freeze({ inspectSlot, hasRecord, open, save, resolvePending, verify, remove });
}
