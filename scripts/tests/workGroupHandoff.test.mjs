import assert from "node:assert/strict";
import test from "node:test";
import * as handoff from "../../engine/src/bin/cyanrex-platform/session_ui/task-save/taskTextHandoff.js";
import { textCopies } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/handoff.js";

const copies = textCopies(handoff);
const note = { kind: "text", filename: "minutes.txt", language: "text", text: "纪要 👋\r\n" };
const item = { revision: 7, filename: note.filename, bytes: new TextEncoder().encode(note.text).length };

test("a group copy uses the same text format as the local draft, independent of the host path", async () => {
  const raw = await handoff.encodeTextHandoff(7, note);
  const copy = await copies.readFile(new Blob([raw]));
  assert.equal(await copies.verify(copy, item), raw);
  for (const change of [{ revision: 6 }, { filename: "other.txt" }, { bytes: note.text.length }]) {
    await assert.rejects(copies.verify(copy, { ...item, ...change }));
  }
  for (const change of [{ unknown: true }, { text: "新词 👋\r\n" }, { checksum: "0".repeat(64) }]) {
    await assert.rejects(copies.verify({ ...copy, ...change }, item));
  }
});

test("copy import rejects oversized files before reading and preserves canonical UTF-8 checks", async () => {
  let reads = 0;
  for (const size of [0, handoff.MAX_HANDOFF_BYTES + 1]) {
    await assert.rejects(copies.readFile({ size, arrayBuffer() { reads++; } }));
  }
  assert.equal(reads, 0);
  const raw = await handoff.encodeTextHandoff(7, note);
  const file = new Blob([raw]);
  await assert.rejects(copies.readFile({ size: file.size + 1, arrayBuffer: () => file.arrayBuffer() }));
  await assert.rejects(copies.readFile(new Blob([raw + " "])));
  await assert.rejects(copies.readFile(new Blob([Uint8Array.of(0xff)])));
});
