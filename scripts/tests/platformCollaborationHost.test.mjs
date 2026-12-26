import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL("../../" + file, import.meta.url), "utf8");
const browser = "engine/tests/platform_browser_collaboration/";

test("the platform browser job runs both invitation faults and the independent native collaboration gate", async () => {
  const ci = await read("scripts/test-platform-browser-ci.sh");
  for (const command of ["node --test scripts/tests/platformTaskInvitation.browser.mjs",
    "bash scripts/test-platform-browser-collaboration.sh"]) {
    assert.equal(ci.split("\n").filter(line => line === command).length, 1, command);
  }
  const runner = await read("scripts/test-platform-browser-collaboration.sh");
  for (const flag of ["CYANREX_TEST_DATABASE_URL:?", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "source scripts/lib/review-sql.sh", "run_review_sql_tests platform_browser_collaboration_tdd"]) {
    assert.ok(runner.includes(flag), flag);
  }
  const cases = [...(await read(browser + "mod.rs")).matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)]
    .map(([, name]) => "platform_browser_collaboration::" + name);
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_handoff_three_sessions"));
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_refuses_mismatched_provisioning_before_bind"));
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_tls_rechecks_role_on_live_requests"));
  assert.deepEqual([...runner.matchAll(/platform_browser_collaboration::\w+/g)].map(([name]) => name).sort(), cases.sort());
  assert.doesNotMatch(runner, /\|\|\s*true|\bDATABASE_URL=|initdb|pg_ctl|\bGRANT\b/);
});

test("collaboration enters through real login and verifies each stage outside the browser", async () => {
  const js = await read(browser + "collaboration.mjs");
  const rust = await read(browser + "mod.rs");
  for (const phase of ["delivered", "discussed", "reviewed", "decided", "reopened", "superseded", "accepted_new", "withdrawn", "complete"]) {
    assert.ok(js.includes('phase: "' + phase + '"'));
    assert.ok(rust.includes('browser.phase("' + phase + '")'));
  }
  for (const value of ['"#login"', '"#delivery-send"', '"#invite-confirm"', '"#confirm-revoke"', '"#message-send"',
    '"#confirm-submit"', '"#confirm-accept"', '"#check-acceptance"', 'ignoreHTTPSErrors: false', 'browser.newContext('])
    assert.ok(js.includes(value), value);
  assert.doesNotMatch(js, /\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\./);
  assert.ok(rust.includes("provision::counts(") && rust.includes("storage_helpers::no_connections("));
  assert.ok(rust.includes("safe_threads(") && rust.includes('p.spawn_with("--review-config"'));
});

test("both host guides route operators and collaborators to the opt-in path", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const guide = await read("docs/" + locale + "/platform-loopback-host.md");
    const workflow = await read("docs/" + locale + "/review-http.md");
    for (const value of ["--review-config /absolute/private/reviews.json", "workspace_config",
      "session_binding", "thread_oids", "test-platform-browser-collaboration.sh", "review-http.md"])
      assert.ok(guide.includes(value), locale + " host " + value);
    for (const value of ["--review-config", "platform-loopback-host.md", "/platform/reviews/receipt",
      "/platform/v1/reviews/audience", "owner_id", "reviewer_id"])
      assert.ok(workflow.includes(value), locale + " workflow " + value);
  }
});
