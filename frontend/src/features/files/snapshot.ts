/** Plain, inert references. A local File is never part of the wire representation. */
export const MAX_SNAPSHOT_BYTES = 64 * 1024;
export const MAX_ENTRIES = 32;
export const MAX_ENTRY_BYTES = 64 * 1024 ** 3;
export const BLOCK_BYTES = 4 * 1024 ** 2;
export const COVER_WIDTH = 96;
export const COVER_HEIGHT = 60;
export const COVER_BYTES = COVER_WIDTH * COVER_HEIGHT * 2; // RGB565, big endian

export interface Reference {
  name: string;
  bytes: number;
  chunksSha256: string;
  note: string;
  cover?: string;
}

export type FileMetadata = Omit<Reference, "chunksSha256"> & { chunksSha256?: string };
export type Item = FileMetadata & { file?: File };
export interface Snapshot {
  format: "cyanrex.references";
  version: 1;
  title: string;
  entries: Reference[];
}

export type Progress = (bytesRead: number) => void;
const encoder = new TextEncoder();
const hidden = /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/u;
const raster = new RegExp("^[A-Za-z0-9+/]{" + COVER_BYTES / 3 * 4 + "}$");

function validSize(bytes: number) {
  return Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= MAX_ENTRY_BYTES;
}

function shortText(value: string, max: number) {
  return typeof value === "string" && !!value.trim() && value.trim() === value &&
    value.length <= max && !hidden.test(value);
}

export function validEntryName(name: string) {
  return shortText(name, 255) && name !== "." && name !== ".." && !/[\\/]/.test(name);
}

export function validEntryNote(note: string) {
  return typeof note === "string" && note.length <= 512 && !hidden.test(note);
}

export function checkName(name: string) {
  if (!validEntryName(name)) throw new Error("invalid");
}

/** Whitelist only the metadata, even if the caller still has a live file. */
export function fileMetadata(item: FileMetadata): FileMetadata {
  if (!item || typeof item !== "object") throw new Error("invalid");
  const { name, bytes, note, cover, chunksSha256 } = item;
  checkName(name);
  if (!validSize(bytes) || !validEntryNote(note) ||
      (chunksSha256 !== undefined && (typeof chunksSha256 !== "string" || !/^[0-9a-f]{64}$/.test(chunksSha256))) ||
      (cover !== undefined && (typeof cover !== "string" || !raster.test(cover)))) {
    throw new Error("invalid");
  }
  return { name, bytes, ...(chunksSha256 === undefined ? {} : { chunksSha256 }), note,
    ...(cover === undefined ? {} : { cover }) };
}

function publicFields(item: Item, estimating: boolean): Reference {
  const fields = fileMetadata(item);
  const chunksSha256 = fields.chunksSha256 ?? (estimating ? "0".repeat(64) : undefined);
  if (!chunksSha256) throw new Error("invalid");
  return { ...fields, chunksSha256 };
}

export function validCollectionTitle(title: string) {
  return shortText(title, 96);
}

export function checkList(title: string, items: readonly FileMetadata[]) {
  if (!validCollectionTitle(title) || !Array.isArray(items) || !items.length || items.length > MAX_ENTRIES) {
    throw new Error("invalid");
  }
}

function documentBytes(title: string, items: Item[], estimating: boolean) {
  checkList(title, items);
  const snapshot: Snapshot = {
    format: "cyanrex.references", version: 1, title,
    entries: Array.from(items, item => publicFields(item, estimating)),
  };
  return encoder.encode(JSON.stringify(snapshot));
}

export function estimateSnapshot(title: string, entries: Item[]) {
  return documentBytes(title, entries, true).byteLength;
}

export function encodeSnapshot(title: string, entries: Item[]) {
  const data = documentBytes(title, entries, false);
  if (data.byteLength > MAX_SNAPSHOT_BYTES) throw new Error("budget");
  return data;
}

export function parseSnapshot(data: Uint8Array): Snapshot {
  if (data.byteLength > MAX_SNAPSHOT_BYTES) throw new Error("budget");
  try {
    const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    const doc = JSON.parse(json) as Snapshot;
    // One canonical encoding rules out extra fields, duplicate keys, lossy numbers and alternate versions.
    const canonical = encodeSnapshot(doc.title, doc.entries);
    if (data.length !== canonical.length || !data.every((byte, index) => canonical[index] === byte)) {
      throw new Error();
    }
    return doc;
  } catch { throw new Error("invalid"); }
}

export async function openSnapshot(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(file.size) || file.size < 1 || !/\.cyanrex$/i.test(file.name)) throw new Error("invalid");
  if (file.size > MAX_SNAPSHOT_BYTES) throw new Error("budget");
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== file.size) throw new Error("read");
  return parseSnapshot(new Uint8Array(bytes));
}

export function addOriginals(items: Item[], files: File[]): Item[] {
  if (items.length + files.length > MAX_ENTRIES) throw new Error("count");
  return [...items, ...files.map(file => {
    checkName(file.name);
    if (!validSize(file.size)) throw new Error("size");
    return { name: file.name, bytes: file.size, note: "", file };
  })];
}

export function renameEntry(item: Item, name: string): Item {
  checkName(name);
  return { ...item, name };
}

async function sha256(data: ArrayBuffer, signal: AbortSignal) {
  const result = await crypto.subtle.digest("SHA-256", data);
  signal.throwIfAborted();
  return new Uint8Array(result);
}

/** SHA-256 of consecutive 32-byte block digests, not a whole-file SHA-256.
 * The count and final block length follow from the separately checked size. */
export async function fingerprint(file: File, signal: AbortSignal, progress?: Progress) {
  signal.throwIfAborted();
  if (!validSize(file.size)) throw new Error("size");
  const count = Math.ceil(file.size / BLOCK_BYTES);
  const digests = new Uint8Array(count * 32);
  for (let index = 0; index < count; index++) {
    signal.throwIfAborted();
    const start = index * BLOCK_BYTES;
    const end = Math.min(start + BLOCK_BYTES, file.size);
    const block = await file.slice(start, end).arrayBuffer();
    signal.throwIfAborted();
    if (block.byteLength !== end - start) throw new Error("read");
    digests.set(await sha256(block, signal), index * 32);
    progress?.(end);
  }
  signal.throwIfAborted();
  const root = await sha256(digests.buffer, signal);
  return Array.from(root, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function linkOriginal(item: Item, file: File, signal: AbortSignal, progress?: Progress): Promise<Item> {
  signal.throwIfAborted();
  if (item.bytes !== file.size) throw new Error("mismatch");
  checkName(file.name);
  const chunksSha256 = await fingerprint(file, signal, progress);
  signal.throwIfAborted();
  if (item.chunksSha256 !== undefined && item.chunksSha256 !== chunksSha256) throw new Error("mismatch");
  return { ...item, file, chunksSha256 };
}

export function pendingBytes(items: Item[]) {
  return items.reduce((sum, item) => sum + (item.chunksSha256 ? 0 : item.bytes), 0);
}

export async function prepareSnapshot(
  title: string, items: Item[], signal: AbortSignal, progress?: Progress, onFailure?: (item: Item) => void,
) {
  signal.throwIfAborted();
  if (estimateSnapshot(title, items) > MAX_SNAPSHOT_BYTES) throw new Error("budget");
  const entries: Item[] = [];
  let done = 0;
  for (const item of items) {
    if (item.chunksSha256 !== undefined) entries.push(item);
    else {
      try {
        if (!item.file) throw new Error("read");
        entries.push(await linkOriginal(item, item.file, signal, n => progress?.(done + n)));
      } catch (error) {
        signal.throwIfAborted();
        onFailure?.(item);
        throw error;
      }
      signal.throwIfAborted();
      done += item.bytes;
    }
  }
  return { data: encodeSnapshot(title, entries), entries };
}
