import assert from "node:assert/strict";
import test from "node:test";
import { adapters, api, file, invalid, json, prepare, reject, withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";

const { prepareLessonExport } = await withPayloadImports(() => import("../src/features/ebpf/lessonExport.ts"));
const lesson = "cyanrex.ebpf-lesson", limit = 256 * 1024;
const handout = await file("engine/tests/fixtures/ebpf-lesson.json");

test("a workbench snapshot round trips without implicit lesson or runtime context", () => {
  const { title, source, notes } = JSON.parse(handout);
  for (const value of [notes, "", "\r\n\t", "\u3000"]) {
    const result = prepareLessonExport(title, source, value);
    assert.equal(result.filename, api.exportTaskPayload(adapters.find(a => a.name === lesson), result.draft).filename);
    assert.deepEqual(JSON.parse(result.json), { format: lesson, version: 1, title, source,
      ...(value === notes ? { notes } : {}) });
    assert.deepEqual(prepare(lesson, 1, Buffer.from(result.json)), result.draft);
    assert.equal(result.draft.payload[0].text, source);
  }
  for (const args of [["", source, notes], [title, " ", ""], [title, source, "\u0000"], [title, source, " ".repeat(limit + 1)],
    [title, "a".repeat(limit + 1), notes], [title, source, "界".repeat(limit / 2)]]) {
    invalid(() => prepareLessonExport(...args));
  }
});

test("only the exact built-in card can start and re-export a lesson without losing draft contents", () => {
  const adapter = adapters.find(item => item.name === lesson);
  const example = api.taskPayloadExample(adapter, key => key);
  const draft = prepare(lesson, 1, example);
  assert.deepEqual(draft.payload.map(item => item.id), ["source", "notes"]);
  assert.equal(draft.title, "taskDraft.payloadEbpf");
  const edited = { ...draft, title: "课堂 🌿", payload: draft.payload.map(item => ({
    ...item, revision: 4, text: item.id === "source" ? "/* Edited */\r\n" : "讨论。\n",
  })) };
  assert.equal(api.canExportTaskPayload(adapter, edited), true);
  const snapshot = api.exportTaskPayload(adapter, edited);
  assert.equal(snapshot.filename, "cyanrex-ebpf-lesson.json");
  assert.deepEqual(JSON.parse(snapshot.json), { format: lesson, version: 1,
    title: edited.title, source: edited.payload[0].text, notes: edited.payload[1].text });
  for (const other of [adapters[0], adapters[1], { ...adapter }]) {
    assert.equal(api.canExportTaskPayload(other, edited), false);
    invalid(() => api.taskPayloadExample(other, key => key));
    invalid(() => api.exportTaskPayload(other, edited));
  }
  // An unrecognized descriptor must be rejected before processing any draft data.
  invalid(() => api.exportTaskPayload({ ...adapter }, { ...edited, title: "x".repeat(257) }));
  const [source, notes] = edited.payload;
  for (const payload of [[], [notes], [notes, source], [source, notes, { ...notes, id: "private" }],
    [{ ...source, language: "rust" }], [{ ...source, filename: "renamed.c" }], [{ ...source, id: "other" }]]) {
    const changed = { ...edited, payload };
    assert.equal(api.canExportTaskPayload(adapter, changed), false);
    invalid(() => api.exportTaskPayload(adapter, changed));
  }
  invalid(() => api.exportTaskPayload(adapter, { ...edited, payload: [source, { ...notes, text: "\n" }] }));
  const single = api.exportTaskPayload(adapter, { ...edited, payload: [source] });
  assert.equal("notes" in JSON.parse(single.json), false);
});

test("a teaching payload carries only reviewed text, never a lab identity, evidence, authority or execution options", () => {
  const input = JSON.parse(handout);
  for (const key of ["lab_id", "template_id", "permissions", "owner", "run", "backend", "attach", "evidence",
    "completed", "assessment", "filename", "language", "plugin", "__proto__"]) {
    reject(lesson, json({ ...input, [key]: "private" }));
  }
  for (const patch of [{ format: undefined }, { format: "cyanrex.ebpf_teaching" }, { version: "1" }, { version: 2 },
    { title: "　" }, { title: "中".repeat(86) }, { source: undefined }, { source: false }, { source: "\r\n" },
    { source: "x\0" }, { source: "\udfff" }, { notes: null }, { notes: "\u0085" }]) {
    reject(lesson, json({ ...input, ...patch }));
  }
  const text = handout.toString();
  for (const version of ["1.0", "1e0", "-1"]) reject(lesson, text.replace('"version": 1', '"version": ' + version));
  reject(lesson, text.replace('"source":', '"sour\\u0063e":"private","source":'));
  invalid(() => prepare(lesson, 2, handout));
});

test("a full-size lesson survives JSON escapes without increasing either decoded text budget", () => {
  const source = '"'.repeat(limit), notes = "é".repeat(limit / 2);
  const input = { ...JSON.parse(handout), source, notes };
  const draft = prepare(lesson, 1, json(input));
  assert.deepEqual(draft.payload.map(({ language, text }) => [language, text]), [["c", source], ["plaintext", notes]]);
  reject(lesson, json({ ...input, source: source + "x" }));
  reject(lesson, json({ ...input, notes: notes + "x" }));
  reject(lesson, json({ ...input, notes: " ".repeat(limit + 1) }));
  for (const omitted of [undefined, "　\t\r\n"]) {
    assert.deepEqual(prepare(lesson, 1, json({ ...input, notes: omitted })).payload, draft.payload.slice(0, 1));
  }
});
