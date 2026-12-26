// Source guards supplement the executable pure/Chrome/SQL first-text contracts.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const directory = "engine/src/bin/cyanrex-platform/session_ui";
const read = file => readFile(new URL(file, root), "utf8");

test("first text is an explicit local action behind the original body capability and fresh read editor", async () => {
  const html = await read(`${directory}/index.html`), editor = await read(`${directory}/task-edit.js`);
  assert.match(html, /id="add-first-task-text"[^>]*data-i18n="bodyAddFirst"[^>]*hidden[^>]*disabled/);
  for (const value of ['byId("add-first-task-text")', "prepareFirstBodySave", "firstBodyAvailable",
    '"notes.txt", language: "plaintext"', 'texts.push("")']) assert.ok(editor.includes(value), value);
  assert.match(editor, /filename:\s*count\s*\?\s*`notes-\$\{count \+ 1\}\.txt`\s*:\s*"notes\.txt"/);
  assert.match(editor, /firstBodyAvailable\s*=\s*\(\)\s*=>\s*bodyEnabled/);
  assert.ok(editor.includes("baseline.manifest.payload.length === 0"));
  assert.ok(editor.includes("draft?.items.length === 0"));
  assert.equal([...editor.matchAll(/platformRequest\(/g)].length, 1, "reuse one bounded transport, no new fallback");
  assert.doesNotMatch(editor, /localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|\/api\//);
  assert.equal([...(await read(`${directory}.rs`)).matchAll(/\.route\(/g)].length, 13);
});

test("first-text UI labels remain complete in every existing language", async () => {
  const { labels } = await import(new URL(`${directory}/labels.js`, root));
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    assert.deepEqual(Object.keys(labels[locale]).sort(), Object.keys(labels.en).sort());
    assert.ok(labels[locale].bodyAddFirst?.trim(), locale);
  }
});

test("first-text pure and browser paths stay outside normal AppState, public SDK and startup defaults", async () => {
  const bridge = await read(`${directory}/body-contract.js`);
  assert.ok(bridge.includes("prepareFirstBodySave"));
  assert.ok(bridge.includes("prepareTaskBoundContentSave"));
  for (const file of ["engine/src/main.rs", "engine/src/application.rs", "sdk-js/src/index.ts"])
    assert.doesNotMatch(await read(file), /prepareFirstBodySave|add-first-task-text/);
  const bootstrap = await read("scripts/test-platform-browser-ci.sh");
  for (const name of ["test-platform-task-first-body-browser.sh", "test-platform-browser-task-first-body.sh"])
    assert.ok(bootstrap.includes(`bash scripts/${name}`), name);
});

test("first-text real cases require original SQL waits and exact independent selections, not mocked persistence", async () => {
  const mocked = await read("scripts/tests/platformTaskFirstBody.browser.mjs");
  assert.equal([...mocked.matchAll(/^test\(/gm)].length, 12);
  const runner = await read("scripts/test-platform-browser-task-first-body.sh");
  for (const value of ["CYANREX_TEST_DATABASE_URL:?", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "--locked --test platform_browser_task_first_body_tdd", "--ignored --list", "grep -Fx", "--ignored --exact",
    "behavior::postgres_platform_browser_task_first_body_plain_confirms_artifact_then_empty_task_replacement",
    "behavior::postgres_platform_browser_task_first_body_plain_revoked_put_retains_artifact_and_empty_task",
    "delivery::postgres_platform_browser_task_delivery_checks_original_after_lost_reply"])
    assert.ok(runner.includes(value), value);
  assert.doesNotMatch(runner, /initdb|pg_ctl|\bGRANT\b|\bDATABASE_URL=|\|\|\s*true/);
  const behavior = await read("engine/tests/platform_browser_task_first_body/behavior.rs");
  for (const value of ["waits::task_gate", "waits::queue_session_after_first", "waits::platform_wait",
    "assert_ne!(first, replacement)", 'browser.phase("artifact_confirmed_put_pending")',
    "next.revoke", "storage::assert_artifact", "storage::assert_task", "body_storage::exact_profile",
    "no_connections", "p.finish()"])
    assert.ok(behavior.includes(value), value);
  const browser = await read("engine/tests/platform_browser_task_first_body/browser.mjs");
  assert.match(browser, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(browser, /\.route\(|route\.fulfill|addCookies\(|ignoreHTTPSErrors:\s*true|ignore-certificate-errors/);
});

test("delivery runs both isolated UI checks and the real host recovery with unchanged transport boundaries", async () => {
  const bootstrap = await read("scripts/test-platform-browser-ci.sh");
  assert.match(bootstrap, /^node --test scripts\/tests\/platformTaskDelivery\.browser\.mjs$/m);
  assert.match(bootstrap, /^bash scripts\/test-platform-browser-task-first-body\.sh$/m);
  const dir = "engine/tests/platform_browser_task_first_body";
  const browser = await read(dir + "/delivery.mjs");
  assert.match(browser, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(browser, /\.route\(|route\.fulfill|addCookies\(|ignoreHTTPSErrors:\s*true|ignore-certificate-errors/);
  const recovery = await read(dir + "/delivery.rs");
  for (const action of ["body_storage::exact_profile", "storage::assert_artifact", "storage::assert_task_named",
    "revoke(f, first_session)", "replace_session_content_task", "exact_session(f, second_session)", "no_connections", "p.finish()"])
    assert.ok(recovery.includes(action), action);
});
