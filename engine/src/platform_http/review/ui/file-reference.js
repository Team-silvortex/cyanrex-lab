// Single-selection exchange with frontend/src/features/files/snapshot.ts.
// Neither input paths nor a transport address can be encoded in a reference.
import { sha256 } from "./vendor/sha256.js";

export const blockSize = 4 * 1024 * 1024;
export const conversationCardLimit = 16;
const maxSize = 64 * 1024 ** 3, snapshotLimit = 64 * 1024;
const encoder = new TextEncoder();
const digest = /^[0-9a-f]{64}$/;
const hidden = /[\x00-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/u;
export const valid = (condition, code = "invalid") => { if (!condition) throw Error(code); };
const clean = (s, max) => typeof s === "string" && s.length <= max && !hidden.test(s);
const label = (s, max) => clean(s, max) && !!s && s.trim() === s;
const validHash = s => typeof s === "string" && digest.test(s);
const hex = data => Array.from(data, n => n.toString(16).padStart(2, "0")).join("");
const binary = s => Uint8Array.from(s.match(/../g), b => parseInt(b, 16));

function reference({ name, bytes, chunksSha256, note, cover }) {
  valid(label(name,255) && !/[\\/]/.test(name) && name !== "." && name !== "..");
  valid(Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= maxSize && validHash(chunksSha256));
  valid(clean(note,512));
  valid(cover === undefined || (typeof cover === "string" && /^[a-z0-9+/]{15360}$/i.test(cover)));
  return { name, bytes, chunksSha256, note, ...(cover === undefined ? {} : {cover}) };
}

function encode(title, entries) {
  valid(label(title,96) && Array.isArray(entries) && entries.length >= 1 && entries.length <= 32);
  const text = JSON.stringify({ format:"cyanrex.references", version:1, title, entries:entries.map(reference) });
  valid(encoder.encode(text).length <= snapshotLimit);
  return text;
}

export function parseSnapshot(text) {
  valid(typeof text === "string" && text.length <= snapshotLimit);
  const doc = JSON.parse(text);
  valid(encode(doc.title,doc.entries) === text);
  return doc;
}

export function oneSnapshot(doc, index) {
  valid(Number.isInteger(index) && index >= 0 && index < doc.entries.length);
  const item = reference(doc.entries[index]);
  valid(item.name.length <= 128 && !/[:<>"|?*]|\.$/.test(item.name), "portable");
  return encode(doc.title, [item]);
}

export async function readSnapshot(file, signal) {
  signal.throwIfAborted();
  valid(/\.cyanrex$/i.test(file.name) && file.size > 0 && file.size <= snapshotLimit);
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  valid(data.byteLength === file.size);
  return parseSnapshot(new TextDecoder("utf-8", {fatal:true,ignoreBOM:true}).decode(data));
}

const count = entry => Math.ceil(entry.bytes / blockSize);
export const lengthAt = (entry, i) => Math.min(blockSize,entry.bytes - i * blockSize);

async function hash(data, signal) {
  signal.throwIfAborted();
  const result = await crypto.subtle.digest("SHA-256",data);
  signal.throwIfAborted();
  return new Uint8Array(result);
}

export async function checkManifest(entry, manifest, signal) {
  reference(entry);
  const chunks = manifest?.chunk_sha256;
  valid(validHash(manifest?.sha256) && Object.keys(manifest).length === 2 && Array.isArray(chunks)
    && chunks.length === count(entry) && chunks.every(validHash));
  const joined = new Uint8Array(32 * chunks.length);
  chunks.forEach((part,i) => joined.set(binary(part),i*32));
  const root = hex(await hash(joined, signal));
  valid(root === entry.chunksSha256 && (chunks.length > 1 || manifest.sha256 === (chunks[0] ?? root)), "mismatch");
}

export async function readBlock(file, entry, index, signal, expected) {
  signal.throwIfAborted();
  valid(file.size === entry.bytes && Number.isInteger(index) && index >= 0 && index < count(entry), "mismatch");
  const start = index * blockSize;
  const data = new Uint8Array(await file.slice(start,start + lengthAt(entry,index)).arrayBuffer());
  signal.throwIfAborted();
  valid(data.length === lengthAt(entry,index), "mismatch");
  const checksum = hex(await hash(data,signal));
  valid(expected === undefined || expected === checksum, "mismatch");
  return { data,checksum };
}

export async function inspectOriginal(entry, file, signal, progress) {
  signal.throwIfAborted();
  reference(entry);
  valid(file.size === entry.bytes, "mismatch");
  const whole = sha256.create(), chunks = [];
  try {
    for (let i=0; i<count(entry); ++i) {
      const {data,checksum} = await readBlock(file,entry,i,signal);
      signal.throwIfAborted();
      whole.update(data);
      chunks.push(checksum);
      progress?.(i*blockSize+data.length);
    }
    const manifest = { sha256:hex(whole.digest()),chunk_sha256:chunks };
    await checkManifest(entry,manifest,signal);
    return manifest;
  } finally { whole.destroy(); }
}

export async function verifyBlock(bytes,length,expected,signal) {
  signal.throwIfAborted();
  valid(bytes instanceof Uint8Array && bytes.length===length &&
    hex(await hash(bytes,signal))===expected,"mismatch");
}

// Output remains private until close. An error during close is unconfirmed.
// Never commit after cancellation, a bad digest, or loss of the final grant.
export async function receiveOriginal(entry, manifest, signal, output, request, verify, progress, beforeClose) {
  const whole = sha256.create();
  try {
    await checkManifest(entry,manifest,signal);
    for (let i=0; i<count(entry); ++i) {
      signal.throwIfAborted();
      const bytes = await request(i);
      signal.throwIfAborted();
      await verifyBlock(bytes,lengthAt(entry,i),manifest.chunk_sha256[i],signal);
      signal.throwIfAborted();
      whole.update(bytes);
      await output.write(bytes);
      signal.throwIfAborted();
      progress?.(i*blockSize+bytes.length);
    }
    valid(hex(whole.digest()) === manifest.sha256, "mismatch");
    signal.throwIfAborted();
    await verify();
    signal.throwIfAborted();
    beforeClose?.();
    try { await output.close(); } catch { throw Error("unconfirmed"); }
  } catch (error) {
    try { await output.abort(); } catch { throw Error("unconfirmed"); }
    throw error;
  } finally { whole.destroy(); }
}

export function confirmTransfer(target, destination) {
  let live=true;
  return (next, place) => {
    if (!live || next !== target || place !== destination) return false;
    live=false;
    return true;
  };
}
