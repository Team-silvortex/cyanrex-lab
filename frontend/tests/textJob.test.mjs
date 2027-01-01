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

test("the review hint compares whole numeric fragments, including internal punctuation", () => {
  const source = "The agreed deadline is 03 June. A contributor suggested 06 June. "
    + "The change requires an editor signature. No editor has signed.";
  assert.equal(jobs.hasUnmatchedSourceNumber(source, "03 June stands until an editor signs."), true);
  assert.equal(jobs.hasUnmatchedSourceNumber(source, "06 June is pending. Keep 03 June."), false);
  for (const [original, changed] of [
    ["06", "106"], ["06", "6"], ["14:30", "this afternoon"], ["14:30", "14 and 30"],
    ["03/06/27", "03-06-27"], ["03", "03/06/27"], ["06", "2027-06-03"], ["250", "250.75"],
    ["1,250.75", "1250.75"], ["７：０５", "７:０５"], ["٤٫٢", "٤ ٢"], ["६", "६०"],
    ["原定 6 月 3 日，提议改为 6 月 6 日。", "交稿仍定在 6 月 3 日。"],
    ["当初は6月3日、変更案は6月6日", "6月3日"], ["6월 3일 또는 6월 6일", "6월 3일"],
  ]) assert.equal(jobs.hasUnmatchedSourceNumber(original, changed), true);
});

test("repetitions, extra numbers and non-decimal characters do not trigger a review hint", () => {
  assert.equal(jobs.hasUnmatchedSourceNumber("Notes Ⅲ", "Version 3"), false);
  assert.equal(jobs.hasUnmatchedSourceNumber("14:30, repeated 14:30.", "2 guests at 14:30!"), false);
  assert.equal(jobs.hasUnmatchedSourceNumber("７：０５, ٤٫٢, 03-06-27", "٤٫٢, 03-06-27, ７：０５."), false);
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
