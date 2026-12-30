import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileMessages } from "../src/i18n/locales/localFiles.ts";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import {
  BLOCK_BYTES, MAX_ENTRY_BYTES, MAX_SNAPSHOT_BYTES, MAX_ENTRIES, COVER_BYTES,
  parseSnapshot, encodeSnapshot, estimateSnapshot, prepareSnapshot,
  openSnapshot, linkOriginal, fingerprint, addOriginals, renameEntry,
} from "../src/features/files/snapshot.ts";

const file = (data = "abcd", name = "my notes.txt") => new File([data], name);
const sha = data => createHash("sha256").update(data).digest();
const digest = sha(sha("abcd")).toString("hex");
const entry = { name: "my notes.txt", bytes: 4, chunksSha256: digest, note: "" };
const sample = { format: "cyanrex.references", version: 1, title: "草图", entries: [entry] };
const pack = data => new TextEncoder().encode(JSON.stringify(data));
const signal = () => new AbortController().signal;
const check = (reason = "invalid") => ({ message: reason });
const cover = Buffer.alloc(COVER_BYTES, 0xff).toString("base64");
const original = { ...entry, file: file() };

test("one portable document includes just the approved ordered fields and fixed raster", async () => {
  assert.equal(MAX_SNAPSHOT_BYTES, 65536);
  assert.equal(MAX_ENTRY_BYTES, 64 * 1024 ** 3);
  assert.equal(MAX_ENTRIES, 32);
  const records = addOriginals([], [file("private content", "图表.csv"), file()]);
  const first = { ...records[0], note: "📎 A", cover, path: "private path", credential: "private bearer" };
  const ready = await prepareSnapshot("草图", [records[1], first], signal());
  assert.equal(ready.data.length, estimateSnapshot("草图", [records[1], first]));
  assert.doesNotMatch(new TextDecoder().decode(ready.data), /private/);
  const received = parseSnapshot(ready.data);
  assert.deepEqual(received, { ...sample, entries: [entry,
    { name: "图表.csv", bytes: 15, chunksSha256: sha(sha("private content")).toString("hex"), note: "📎 A", cover }] });
  assert.deepEqual(encodeSnapshot(received.title, received.entries), ready.data);
  assert.deepEqual(await openSnapshot(file(ready.data, "bundle.cyanrex"), signal()), received);
  assert.equal(ready.entries[0].file, records[1].file);
  assert.ok(received.entries.every(item => !("file" in item)));
  const forwarded = await prepareSnapshot("活动", received.entries, signal());
  assert.deepEqual(parseSnapshot(forwarded.data).entries, received.entries);
});

test("import is bounded by the whole UTF-8 envelope, rejects invalid or ambiguous records", () => {
  const wrong = [
    [], null, true, { ...sample, title: "" }, { ...sample, title: " " },
    { ...sample, api: "data" }, { ...sample, entries: [] }, { ...sample, version: 2 },
    { ...sample, entries: Array(MAX_ENTRIES + 1).fill(entry) },
    { ...sample, title: "\udfff" }, { ...sample, title: "line\nline" },
    ...[null, { bytes: -1 }, { bytes: MAX_ENTRY_BYTES + 1 }, { bytes: 1.1 }, { bytes: "2" },
      { note: "a".repeat(513) }, { note: "\u0000" }, { note: "a\u202ec" }, { name: "\u2028" },
      { name: "../x" }, { name: "c:\\x" }, { name: ".." }, { name: " " }, { name: " a" },
      { name: "a".repeat(256) }, { url: "https://example.invalid/" }, { file: {} },
      { chunksSha256: "0".repeat(63) }, { chunksSha256: digest.toUpperCase() }, { chunksSha256: null },
      { cover: null }, { cover: "data:image/svg+xml;base64,AAAA" }, { cover: "A".repeat(cover.length - 1) + "=" },
    ].map(patch => ({ ...sample, entries: [patch && { ...entry, ...patch }] })),
  ];
  for (const data of wrong) assert.throws(() => parseSnapshot(pack(data)), check());
  const json = JSON.stringify(sample);
  for (const extra of ["\ufeff" + json, json.replace("{", '{"version":9,'), " " + json, json + "\n"]) {
    assert.throws(() => parseSnapshot(Buffer.from(extra)), check());
  }
  const bad = pack(sample);
  bad[bad.indexOf(0xe8)] = 255;
  assert.throws(() => parseSnapshot(bad), check());
  assert.throws(() => parseSnapshot(new Uint8Array(65537)), check("budget"));
  assert.throws(() => encodeSnapshot("草图", [{ name: "a", bytes: 0, note: "" }]), check());
});

test("exactly 64 KiB can be handed off, a single extra byte fails before any source is read", async () => {
  const entries = Array.from({ length: 12 }, (_, index) => ({ ...entry, ...(index < 4 ? { cover } : {}) }));
  let left = 65536 - estimateSnapshot("草图", entries);
  assert.ok(left > 0 && left < 500 * entries.length);
  for (const item of entries) {
    const size = Math.min(left, 500);
    item.note = "x".repeat(size);
    left -= size;
  }
  assert.equal(encodeSnapshot("草图", entries).length, MAX_SNAPSHOT_BYTES);
  assert.deepEqual(parseSnapshot(encodeSnapshot("草图", entries)).entries, entries);
  entries[0].note += "x";
  assert.throws(() => encodeSnapshot("草图", entries), check("budget"));
  let reads = 0;
  const unready = { ...entries[0], chunksSha256: undefined, file: { size: 4, slice() { reads++; } } };
  await assert.rejects(prepareSnapshot("草图", [unready, ...entries.slice(1)], signal()), check("budget"));
  await assert.rejects(openSnapshot({ name: "test.cyanrex", size: 65537, arrayBuffer() { reads++; } }, signal()), check("budget"));
  assert.equal(reads, 0);
});

test("adding references does no I/O, validates the entire batch, and preserves independent names", () => {
  let reads = 0;
  const large = { name: "clip.mkv", size: MAX_ENTRY_BYTES, slice() { reads++; } };
  const items = addOriginals([], [large]);
  assert.equal(items[0].bytes, large.size);
  assert.equal(reads, 0);
  for (const size of [NaN, -1, 0.5, MAX_ENTRY_BYTES + 1, undefined]) {
    assert.throws(() => addOriginals(items, [file(), { ...large, size }]), check("size"));
  }
  assert.throws(() => addOriginals(items, Array(32).fill(file())), check("count"));
  assert.throws(() => addOriginals(items, [file("hi", "\u202etest")]), check("invalid"));
  assert.equal(items.length, 1);
  assert.equal(renameEntry(items[0], "Demo.mp4").name, "Demo.mp4");
  assert.equal(items[0].name, "clip.mkv");
  assert.throws(() => renameEntry(items[0], "../leak"), check());
});

test("ordered block identities, including empty files and partial last blocks, stay sequential", async () => {
  assert.equal(BLOCK_BYTES, 4194304);
  assert.equal(await fingerprint(file(""), signal()), sha("").toString("hex"));
  const buf = Buffer.alloc(BLOCK_BYTES * 2 + 1, 42);
  buf[0] = 1;
  const reads = [], progress = [];
  let current = 0;
  const tracked = {
    size: buf.length, slice(start, end) {
      assert.equal(++current, 1);
      reads.push([start, end]);
      return { async arrayBuffer() { current--; return buf.slice(start, end).buffer.slice(start, end); } };
    },
  };
  assert.equal(await fingerprint(tracked, signal(), n => progress.push(n)),
    sha(Buffer.concat([sha(buf.subarray(0, BLOCK_BYTES)), sha(buf.subarray(BLOCK_BYTES, BLOCK_BYTES * 2)),
      sha(buf.subarray(BLOCK_BYTES * 2))])).toString("hex"));
  assert.deepEqual(reads, [[0, BLOCK_BYTES], [BLOCK_BYTES, 2 * BLOCK_BYTES], [2 * BLOCK_BYTES, buf.length]]);
  assert.deepEqual(progress, [BLOCK_BYTES, 2 * BLOCK_BYTES, buf.length]);
});

test("relinking a renamed copy demands content as well as size, not the display name", async () => {
  const attached = await linkOriginal(entry, file("abcd", "renamed.txt"), signal());
  assert.equal(attached.name, entry.name);
  assert.equal(attached.file.name, "renamed.txt");
  await assert.rejects(linkOriginal(entry, file("dbca"), signal()), check("mismatch"));
  await assert.rejects(linkOriginal(entry, { size: 3 }, signal()), check("mismatch"));
  await assert.rejects(linkOriginal(entry, file("abcd", "report\u202egpj.txt"), signal()), check("invalid"));
  assert.equal(entry.file, undefined);
  const changed = { ...original, file: file("dbca") };
  await assert.rejects(linkOriginal(changed, changed.file, signal()), check("mismatch"));
  await assert.rejects(fingerprint({ size: 10, slice: () => new Blob(["a"]) }, signal()), check("read"));
});

test("snapshot read failures identify only the original that failed, never an interrupted read", async () => {
  const first = { ...original, chunksSha256: undefined };
  const failed = [];
  const broken = { ...first, file: { name: first.name, size: 4, slice: () => new Blob(["a"]) } };
  const report = item => failed.push(item);
  await assert.rejects(prepareSnapshot("Notes", [first, broken], signal(), undefined, report), check("read"));
  assert.equal(failed.length, 1);
  assert.equal(failed[0], broken);
  assert.equal(first.chunksSha256, undefined);
  const cancel = new AbortController();
  const late = { ...first, file: { name: first.name, size: 4, slice() {
    cancel.abort();
    throw new DOMException("private", "NotReadableError");
  } } };
  await assert.rejects(prepareSnapshot("Notes", [late], cancel.signal, undefined, report), { name: "AbortError" });
  assert.deepEqual(failed, [broken]);
});

test("cancellation before and during an outstanding read never accepts a late digest or progress", async () => {
  const control = new AbortController();
  const progress = [];
  let resolve, reads = 0;
  const source = { name: "selected.txt", size: 4, slice() {
    reads++;
    return { arrayBuffer: () => new Promise(done => { resolve = done; }) };
  } };
  const pending = prepareSnapshot("草图", [{ ...original, chunksSha256: undefined, file: source }], control.signal,
    n => progress.push(n));
  control.abort();
  resolve(new ArrayBuffer(4));
  await assert.rejects(pending, { name: "AbortError" });
  await assert.rejects(fingerprint(source, control.signal), { name: "AbortError" });
  assert.equal(reads, 1);
  assert.deepEqual(progress, []);
});

test("every independent file shelf locale includes all local confirmation and error messages", () => {
  assert.deepEqual(Object.keys(fileMessages).sort(), [...interfaceLocales].sort());
  const keys = Object.keys(fileMessages.en).sort();
  assert.equal(keys.length, 81);
  const corrections = ["missingTitle", "invalidTitle", "missingName", "invalidName", "invalidNote"];
  for (const key of corrections) assert.ok(keys.includes(key), key);
  for (const code of interfaceLocales) {
    assert.deepEqual(Object.keys(fileMessages[code]).sort(), keys);
    const warnings = [...corrections, "invalid"].map(key => fileMessages[code][key]);
    assert.equal(new Set(warnings).size, warnings.length, code + " needs distinct corrections for each field");
    assert.match(fileMessages[code].handoffHint, /\.cyanrex\b/u, code + ".handoffHint");
    for (const key of keys) {
      const text = fileMessages[code][key];
      assert.ok(text.trim(), code + "." + key);
      if (code !== "en") assert.notEqual(text, fileMessages.en[key], code + "." + key);
    }
  }
});
