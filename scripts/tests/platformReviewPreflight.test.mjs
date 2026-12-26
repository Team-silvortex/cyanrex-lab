import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");
const runner = "scripts/test-platform-review-preflight.sh";
const target = "platform_review_preflight_tdd";
const cases = ["empty_and_text", "selectors", "participants", "ledger", "original_storage", "wire"]
  .map(name => "flow::postgres_platform_review_preflight_" + name)
  .concat("waits::postgres_platform_review_preflight_recheck")
  .concat(["approval", "read_only", "binding", "capacity"].map(name => "workflow::postgres_platform_review_workflow_" + name))
  .concat(["pages", "visibility", "wire", "recheck"].map(name => "inbox::postgres_platform_review_inbox_" + name))
  .concat(["decisions", "wire"].map(name => "outbox::postgres_platform_review_outbox_" + name))
  .concat(["decisions", "visibility", "wire"].map(name => "roster::postgres_platform_review_roster_" + name))
  .concat("roster::postgres_platform_collaboration_binds_private_workspace_and_named_audience")
  .concat(["timeline", "roster", "wire"].map(name => "activity::postgres_platform_review_activity_" + name))
  .concat(["persistence", "roster", "wire"].map(name => "threads::postgres_platform_review_threads_" + name))
  .concat(["persistence", "isolation", "wire"].map(name => "messages::postgres_platform_review_messages_" + name))
  .concat(["history", "roster"].map(name => "conversations::postgres_platform_review_conversations_" + name))
  .concat("sync::postgres_platform_review_replica_source")
  .concat("gewyvern::postgres_platform_review_gewyvern_report");

test("retained review preflight stays opt-in and runs once in the disposable SQL chain", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/openapi/openapi.json", "engine/src/bin/cyanrex-platform/main.rs",
    "engine/src/platform_http/workspace_router/mod.rs"])
    assert.doesNotMatch(await read(file), /build_platform_review_(?:preflight_)?router|\/platform\/v1\/reviews\//, file);
});

test("review preflight requires an explicit test database and rejects arguments", () => {
  assertReviewSqlGuards(runner, "Set an explicit disposable PostgreSQL URL with role and database creation privileges");
});

test("all thirty-four review cases including the Gewyvern report require explicit SQL selection", async () => {
  const registration = await read("engine/tests/" + target + ".rs");
  const registered = [];
  for (const module of ["flow", "waits", "workflow", "inbox", "outbox", "roster", "activity", "threads", "messages", "conversations", "sync", "gewyvern"]) {
    const file = "platform_review_preflight/" + module + ".rs";
    assert.ok(registration.includes(`#[path = "${file}"]\nmod ${module};`));
    const rust = await read("engine/tests/" + file);
    for (const [, name] of rust.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g))
      registered.push(module + "::" + name);
  }
  assert.deepEqual(registered.sort(), [...cases].sort());
});

test("preflight verifies the whole inventory before SQL and exits at the first error", async () => {
  assert.deepEqual(await assertReviewSqlRunner(runner, target, "test-session-review-http.sh"), cases);
});
