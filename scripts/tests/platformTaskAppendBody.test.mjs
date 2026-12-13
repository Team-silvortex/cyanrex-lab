// Wiring inventories supplement real pure, Chrome and SQL append behavior.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url), directory = "engine/src/bin/cyanrex-platform/session_ui";
const read = path => readFile(new URL(path, root), "utf8");
function section(source, start, end) {
  const first = source.indexOf(start), last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, `${start} before ${end}`); return source.slice(first, last);
}

test("append keeps fresh-read/body/manual-Draft/count gates and blocks mixed prefix edits in controls and handler", async () => {
  const editor = await read(`${directory}/task-edit.js`);
  const available = section(editor, "const appendBodyAvailable =", "const prefixUnchanged =");
  for (const value of ["bodyEnabled", "editing", "!creating", "!quarantined", 'baseline.task.status === "draft"',
    "baseline.manifest.payload.length > 0", "baseline.manifest.payload.length < 32",
    "draft?.items.length === baseline.manifest.payload.length"]) assert.ok(available.includes(value), value);
  const unchanged = section(editor, "const prefixUnchanged =", "const appending =");
  for (const value of ["baseline.manifest.payload.every", "draft.items[index]?.filename === binding.filename",
    "draft.items[index]?.language === binding.language", "texts[index] === baseline.contents[index]?.text"])
    assert.ok(unchanged.includes(value), value);
  const controls = section(editor, "function controls()", "function emptyDom()");
  assert.ok(controls.includes("!prefixUnchanged()"));
  const handler = section(editor, 'addFirst.addEventListener("click"', 'create.addEventListener("click"');
  for (const value of ["busy", "!isActive()", "terminal()", "!firstBodyAvailable()", "!appendBodyAvailable()",
    "!prefixUnchanged()", "draft.items.push(", 'texts.push("")', "renderDraft(count)"])
    assert.ok(handler.includes(value), value);
  assert.doesNotMatch(handler, /fetch\(|platformRequest\(|\.run\(/);
});

test("retained prefix is read-only in fields and protected from synthetic input updates", async () => {
  const editor = await read(`${directory}/task-edit.js`);
  const retained = section(editor, "const retainedSlot =", "const bodyGuard =");
  for (const value of ["appending()", "item.selectedIndex >= 0", "item.selectedIndex < baseline.manifest.payload.length"])
    assert.ok(retained.includes(value), value);
  for (const name of ["filename", "language", "text"])
    assert.ok(editor.includes(`${name}.readOnly = terminal() || retainedSlot()`), name);
  const input = section(editor, "function inputChanged()", 'item.addEventListener("change"');
  assert.ok(input.includes("selected && !retainedSlot()"));
  assert.ok(input.includes("item.selectedIndex < 0 || retainedSlot()"));
  assert.ok(editor.includes("selected.edits.items.slice(-1)"));
  assert.ok(editor.includes("selected.appending ? prepareBodyAppend"));
});

test("append reuses one transport and the original thirteen assets without growing public/startup surfaces", async () => {
  const bridge = await read(`${directory}/body-contract.js`), editor = await read(`${directory}/task-edit.js`);
  for (const value of ["prepareBodyAppend", "prepareTaskBoundTextAppend", "baseline.manifest.payload.length < 1",
    "baseline.manifest.payload.length >= 32", "items.length !== baseline.manifest.payload.length + 1",
    "payload[index].text !== snapshot.contents[index].text"]) assert.ok(bridge.includes(value), value);
  assert.equal([...editor.matchAll(/platformRequest\(/g)].length, 1);
  assert.equal([...(await read(`${directory}.rs`)).matchAll(/\.route\(/g)].length, 13);
  assert.doesNotMatch(editor, /localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|\/api\//);
  for (const file of ["engine/src/main.rs", "engine/src/application.rs", "sdk-js/src/index.ts"])
    assert.doesNotMatch(await read(file), /prepareBodyAppend|prepareTaskBoundTextAppend|bodyAddText/);
  const runner = await read("scripts/test-platform-task-append-body-browser.sh");
  assert.ok(runner.includes("node --test scripts/tests/platformTaskAppendBody.browser.mjs"));
  assert.equal([...(await read("scripts/tests/platformTaskAppendBody.browser.mjs")).matchAll(/^test\(/gm)].length, 12);
});

test("all six dictionaries explain first text, one appended tail and separate Artifact/Task confirmation", async () => {
  const { labels } = await import(new URL(`${directory}/labels.js`, root));
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    assert.deepEqual(Object.keys(labels[locale]).sort(), Object.keys(labels.en).sort());
    for (const key of ["bodyAddFirst", "bodyAddText", "bodyAppendConfirmDescription"])
      assert.ok(labels[locale][key]?.trim(), `${locale}: ${key}`);
  }
});
