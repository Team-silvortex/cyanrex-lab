// Source/runner inventories supplement the separate pure, mock Chrome and SQL cases.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url), ui = "engine/src/bin/cyanrex-platform/session_ui";
const read = path => readFile(new URL(path, root), "utf8");

test("single-reference removal is an explicit existing-dialog action, not Artifact deletion", async () => {
  const html = await read(`${ui}/index.html`), editor = await read(`${ui}/task-edit.js`);
  assert.match(html, /<button\b[^>]*\bid="remove-task-text"[^>]*\btype="button"[^>]*\bdata-i18n="referenceRemove"[^>]*>/);
  assert.equal((html.match(/id="save-metadata-dialog"/g) ?? []).length, 1);
  for (const name of ["prepareTextReferenceRemoval", "parseTextReferenceRemoved"])
    assert.ok(editor.includes(name), `${name} is used by the production editor`);
  assert.equal((editor.match(/platformRequest\(/g) ?? []).length, 1, "reuse the existing mounted write transport");
  assert.doesNotMatch(editor, /localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|\/api\//);
  assert.equal(((await read(`${ui}.rs`)).match(/\.route\(/g) ?? []).length, 13, "no new public route or asset");
});

test("reference-removal runner is explicit and the existing CI browser bootstrap selects it once", async () => {
  const runner = await read("scripts/test-platform-task-reference-removal-browser.sh");
  for (const value of ["set -euo pipefail", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "node --test scripts/tests/platformTaskReferenceRemoval.browser.mjs"]) assert.ok(runner.includes(value), value);
  assert.doesNotMatch(runner, /--test-name-pattern|--test-skip-pattern|\|\|\s*true|retry|sudo|DATABASE_URL=/);
  const bootstrap = await read("scripts/test-platform-browser-ci.sh");
  assert.equal((bootstrap.match(/^bash scripts\/test-platform-task-reference-removal-browser\.sh$/gm) ?? []).length, 1);
  const browser = await read("scripts/tests/platformTaskReferenceRemoval.browser.mjs");
  assert.ok((browser.match(/^test\(/gm) ?? []).length >= 10, "retain the independent browser behavior cases");
  assert.match(browser, /platformTaskBody\/browserFixture\.mjs/);
  assert.match(browser, /PageTransitionEvent/);
  assert.match(browser, /Object\.defineProperty\(response, "status"/);
  assert.doesNotMatch(browser, /test\.skip|test\.only|ignoreHTTPSErrors|document\.cookie|actual BFCache/);
});

test("all six dictionaries distinguish removing one Task reference from immutable Artifact deletion", async () => {
  const { labels } = await import(new URL(`${ui}/labels.js`, root));
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    assert.deepEqual(Object.keys(labels[locale]).sort(), Object.keys(labels.en).sort());
    for (const key of ["referenceRemove", "referenceRemoveTitle", "referenceRemoveDescription", "referenceRemoved"])
      assert.ok(labels[locale][key]?.trim(), `${locale}: ${key}`);
  }
});
