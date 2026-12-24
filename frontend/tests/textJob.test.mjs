import test from "node:test";
import assert from "node:assert/strict";
import { json, invalid, withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";

const [jobs, draft] = await withPayloadImports(() => Promise.all([
  import("../src/features/tasks/textJob.ts"), import("../src/features/tasks/taskDraft.ts"),
]));
const id = "c3".repeat(16);
const reply = { format: "cyanrex.text-result", version: 1, id, text: "Line 1\r\n第二行 <i>text</i>\n" };

test("a request carries only the chosen text, instruction and a fresh non-authoritative id", () => {
  const text = "Sample line.\r\n私有文本 🪶";
  const job = jobs.createTextRequest("Summarize", text);
  assert.deepEqual(job, { format: "cyanrex.text-request", version: 1, id: job.id, instruction: "Summarize", text });
  assert.match(job.id, /^[a-f0-9]{32}$/);
  assert.notEqual(jobs.createTextRequest(job.instruction, text).id, job.id);
  assert.ok(Object.isFrozen(job));
  assert.equal(jobs.createTextRequest("a".repeat(4096), "🪶".repeat(16384)).text.length, 32768);
  for (const [prompt, source] of [["", "x"], ["\r\n", "x"], ["x", " "], ["x", "\udc00"], ["x", "a\u0000"],
    ["a".repeat(4097), "x"], ["文".repeat(1366), "x"], ["x", "a".repeat(65537)], ["x", "🪶".repeat(16385)]]) {
    invalid(() => jobs.createTextRequest(prompt, source));
  }
});

test("results have a closed envelope and cannot carry a path, a command, unreviewed fields or a new target", () => {
  assert.equal(jobs.readTextResult(json(reply), id), reply.text);
  assert.equal(jobs.readTextResult(json({ ...reply, text: "x".repeat(65536) }), id).length, 65536);
  for (const patch of [{ format: "cyanrex.text-request" }, { version: 2 }, { id: "f".repeat(32) }, { text: [] },
    { text: "\t" }, { text: "\u007f" }, { text: "\ud800" }, { text: "大".repeat(21846) }, { url: "private" },
    { model: "other" }, { language: "c" }, { filename: "anything.txt" }, { tools: [] }, { allow: true }]) {
    invalid(() => jobs.readTextResult(json({ ...reply, ...patch }), id));
  }
  for (const bad of [json(reply).toString().replace('"text":', '"\\u0074ext":"different","text":'),
    json(reply).toString().replace(':1,', ':1.0,')]) invalid(() => jobs.readTextResult(Buffer.from(bad), id));
  invalid(() => jobs.readTextResult(Buffer.from([255]), id));
  invalid(() => jobs.readTextResult(Buffer.alloc(jobs.MAX_RESULT_FILE + 1, 32), id));
});

test("one new plain text output preserves title, original ids, content, revisions and existing files", () => {
  const item = draft.createTextPayloadItem("old");
  const first = { ...item, revision: 8, filename: "Model-Result.txt", language: "rust", text: "Original" };
  const base = draft.addPayloadItem(draft.updateTaskTitle(draft.createTaskDraft(), "Original title"), first);
  const one = jobs.appendTextResult(base, reply.text, "new");
  assert.deepEqual(one, { ...base, payload: [first, { ...item, id: "new", filename: "model-result-2.txt", text: reply.text }] });
  const two = jobs.appendTextResult(one, reply.text, "more");
  assert.equal(two.payload[2].filename, "model-result-3.txt");
  assert.equal(base.payload.length, 1);
  assert.deepEqual(draft.parseTaskDraft(Buffer.from(draft.serializeTaskDraft(two))), two);
  invalid(() => jobs.appendTextResult(base, reply.text, "old"));
  const full = { ...base, payload: Array.from({ length: 32 }, (_, i) => ({ ...first, id: String(i) })) };
  assert.throws(() => jobs.appendTextResult(full, reply.text, "more"), /tooMany/);
});
