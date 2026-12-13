// These source guards supplement strict raw contracts and explicit mocked Chrome tests.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const directory = "engine/src/bin/cyanrex-platform/session_ui";
const read = file => readFile(new URL(file, root), "utf8");

test("empty Task creation reuses the closed shell and the existing terminal editor lifecycle", async () => {
  const editor = await read(`${directory}/task-edit.js`), reader = await read(`${directory}/tasks.js`);
  for (const value of ["prepareEmptyTaskCreate", "parseEmptyTaskCreated", 'byId("new-task")',
    "creating", "createContext", "onCreateStart", "onCreated", 'localLabel("confirm-save-metadata"',
    'label("createLeaveUnknown")', 'observe("created", "createSaved")']) assert.ok(editor.includes(value), value);
  assert.ok(editor.includes('emptyCreate ? "/platform/v1/tasks"'));
  assert.ok(editor.includes('response.status === 201'));
  assert.ok(editor.includes('crypto.randomUUID()'));
  assert.ok(editor.includes('byId("cancel-save-metadata").focus()'));
  for (const value of ["onCreateStart()", "onCreated(value)", "entries = [", 'observe("created", "createSaved")'])
    assert.ok(reader.includes(value), value);
  for (const value of ["let knownWorkspace = null, knownOwner = null", "workspace: knownWorkspace || scope, owner: knownOwner",
    "remember(value.task)", "knownWorkspace = null; knownOwner = null"])
    assert.ok(reader.includes(value), value);
  assert.doesNotMatch(editor + reader, /localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|console\.|setInterval|location\.|\/api\//);
  const shell = await read(`${directory}.rs`);
  assert.equal([...shell.matchAll(/\.route\(/g)].length, 13);
  const html = await read(`${directory}/index.html`);
  assert.match(html, /id="new-task"[^>]*data-i18n="createStart"[^>]*disabled/);
});

test("creation has six-language deliberate and unknown-outcome labels without changing public API", async () => {
  const { labels } = await import(new URL(`${directory}/labels.js`, root));
  const keys = ["createStart", "createReview", "createConfirmTitle", "createConfirmDescription", "createConfirm",
    "createDraft", "createPending", "createSaved", "createLeaveUnknown"];
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    assert.deepEqual(Object.keys(labels[locale]).sort(), Object.keys(labels.en).sort());
    for (const key of keys) assert.ok(labels[locale][key]?.trim(), `${locale}:${key}`);
  }
  for (const file of ["engine/src/main.rs", "engine/src/application.rs", "sdk-js/src/index.ts"])
    assert.doesNotMatch(await read(file), /prepareEmptyTaskCreate|parseEmptyTaskCreated|createTaskReader/);
});

test("creation keeps mocked Chrome and the exact natural-Cookie SQL selector separate in CI", async () => {
  const mocked = await read("scripts/tests/platformTaskCreate.browser.mjs");
  assert.equal([...mocked.matchAll(/^test\(/gm)].length, 14);
  const runner = await read("scripts/test-platform-browser-task-create.sh");
  for (const value of ["CYANREX_TEST_DATABASE_URL:?", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "behavior::postgres_platform_browser_task_create_plain_empty_draft_reopen_and_revocation",
    "--locked --test platform_browser_task_create_tdd", "--ignored --list", "grep -Fx", "--ignored --exact"])
    assert.ok(runner.includes(value), value);
  assert.doesNotMatch(runner, /initdb|pg_ctl|\bGRANT\b|start\.sh|\bDATABASE_URL=/);
  const actual = await read("engine/tests/platform_browser_task_create/browser.mjs");
  assert.match(actual, /ignoreHTTPSErrors: false/);
  assert.match(actual, /createCdpResponses\(await context\.newCDPSession\(page\)\)/);
  assert.doesNotMatch(actual, /\.route\(|route\.fulfill|addCookies\(|ignoreHTTPSErrors:\s*true|ignore-certificate-errors/);
  const behavior = await read("engine/tests/platform_browser_task_create/behavior.rs");
  for (const value of ["p.assert_created", "p.assert_absent", "immutable_rows(f)", "task_rows(f)",
    "revoke(f, &digest)", "p.files()", "safe_threads", "no_connections(f)", "p.finish()"])
    assert.ok(behavior.includes(value), value);
  const bootstrap = await read("scripts/test-platform-browser-ci.sh");
  for (const name of ["test-platform-task-create-browser.sh", "test-platform-browser-task-create.sh"])
    assert.ok(bootstrap.includes(`bash scripts/${name}`), name);
});
