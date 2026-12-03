// Selection guards complement the real browser/SQL behavior; they are not acceptance evidence.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const cases = [
  "postgres_platform_browser_task_reference_removal_plain_middle_and_only_preserve_artifacts",
  "postgres_platform_browser_task_reference_removal_plain_revoked_session_preserves_task_and_artifacts",
];

test("reference-removal SQL/browser runner requires exact existing opt-in selectors", async () => {
  const runner = await read("scripts/test-platform-browser-task-reference-removal.sh");
  const behavior = await read("engine/tests/platform_browser_task_reference_removal/behavior.rs");
  for (const name of cases) {
    assert.ok(runner.includes(`behavior::${name}`));
    assert.match(behavior, new RegExp(`async fn ${name}\\s*\\(`));
  }
  for (const value of ["CYANREX_TEST_DATABASE_URL:?", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "--locked --test platform_browser_task_reference_removal_tdd", "--ignored --list", "grep -Fx", "--ignored --exact"])
    assert.ok(runner.includes(value), value);
  const commands = runner.split("\n").filter(line => !line.trim().startsWith("#")).join("\n");
  assert.doesNotMatch(commands, /--include-ignored|\|\| true|sleep|retry|npm install|apt-get|DATABASE_URL:-/);
});

test("reference-removal real evidence retains original metadata-only grants and immutable resource oracles", async () => {
  const target = await read("engine/tests/platform_browser_task_reference_removal_tdd.rs");
  assert.ok(target.includes('platform_browser_task_metadata/fixture.rs'));
  const behavior = await read("engine/tests/platform_browser_task_reference_removal/behavior.rs");
  for (const value of ["exact_profile(f).await", "immutable_rows(f).await", "p.files()", "artifact_rows(f).await",
    "exact_session(f, &digest).await", "revoke(f, &digest).await", "storage::assert_task", "browser.phase(\"reviewed\")"])
    assert.ok(behavior.includes(value), value);
  const storage = await read("engine/tests/platform_browser_task_reference_removal/storage.rs");
  for (const value of ["assert_head_event", "metadata.nlink()", "metadata.mode()", "Sha256::digest"])
    assert.ok(storage.includes(value), value);
  const browser = await read("engine/tests/platform_browser_task_reference_removal/browser.mjs");
  for (const value of ["createCdpResponses", "#remove-task-text", "#cancel-save-metadata", "#confirm-save-metadata",
    "#edit-task", 'cookie.httpOnly, true', 'cookie.sameSite, "Strict"']) assert.ok(browser.includes(value), value);
  assert.doesNotMatch(browser, /route\(|\.fulfill\(|addCookies\(|window\.fetch\s*=|ignoreHTTPSErrors:\s*true|dispatchEvent\(/);
  assert.doesNotMatch(behavior, /pg_terminate_backend|ALTER ROLE|GRANT|lock_timeout|statement_timeout/);
});

test("CI keeps all existing browser selectors and includes reference-removal exactly once", async () => {
  const ci = await read(".github/workflows/ci.yml"), bootstrap = await read("scripts/test-platform-browser-ci.sh");
  assert.ok(ci.includes("bash scripts/test-platform-browser-ci.sh"));
  for (const name of ["session", "tasks", "task-metadata", "task-create", "task-body", "task-first-body", "task-append-body",
    "task-reference-removal"])
    assert.equal(bootstrap.split(`bash scripts/test-platform-browser-${name}.sh`).length - 1, 1, name);
});
