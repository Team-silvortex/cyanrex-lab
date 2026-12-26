import { createCoordinator } from "../personal/coordinator";
import { createIndexedStore } from "../personal/indexedStore";
import { createRecord } from "../personal/record";
import { checkList, fileMetadata, type FileMetadata } from "./snapshot";

export type CollectionDraft = Readonly<{ title: string; entries: readonly Readonly<FileMetadata>[] }>;

// A full private list can include all 32 covers and unverified entries.
// Its encoding never substitutes placeholder fingerprints or consumes the 64 KiB handoff budget.
const maximum = 640 * 1024;
const format = "cyanrex.local-files";

export function serializeCollection({ title, entries }: CollectionDraft) {
  checkList(title, entries);
  const encoded = JSON.stringify({ format, version: 1, title, entries: Array.from(entries, fileMetadata) });
  if (new TextEncoder().encode(encoded).length > maximum) throw new Error("invalid");
  return encoded;
}

export function parseCollection(bytes: Uint8Array): CollectionDraft {
  if (bytes.length > maximum) throw new Error("invalid");
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const { title, entries } = JSON.parse(text) as CollectionDraft;
  if (serializeCollection({ title, entries }) !== text) throw new Error("invalid");
  return Object.freeze({ title, entries: Object.freeze(entries.map(item => Object.freeze(item))) });
}

export const collectionRecord = createRecord<CollectionDraft>({
  domain: format, maxBytes: maximum, serialize: serializeCollection, parse: parseCollection,
});
const collectionStore = createIndexedStore("cyanrex.personal-files", collectionRecord.inspectSlot);

export function createCollectionCoordinator(store = collectionStore) {
  return createCoordinator(store, collectionRecord);
}
