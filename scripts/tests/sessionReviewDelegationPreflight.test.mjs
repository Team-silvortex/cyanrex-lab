import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const script = "scripts/test-session-review-delegation-preflight.sh";
const target = "session_review_delegation_preflight_tdd";

test("Session reviewer preflight stays outside live routes and issuance", async () => {
  const source = await read("engine/src/services/auth_service/durable_source/review_delegation_preflight.rs");
  assert.match(source, /pub async fn preflight_session_review_delegation\b/);
  assert.doesNotMatch(source, /\b(?:issue_in_transaction|revoke_owned_in_transaction|install_empty_namespace)\s*\(/);
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(file), /SessionReviewDelegationPreflight|preflight_session_review_delegation|review[-_]delegation[-_]preflight/, file);
});

test("CI selects every opt-in Session reviewer preflight SQL test exactly once", async () => {
  const cases = await assertReviewSqlRunner(script, target, "test-session-review-delegation-metadata.sh");
  assert.ok(cases.includes("authority::postgres_preflight_expiry_during_task_wait"));
  assert.ok(cases.includes("authority::postgres_preflight_session_expiry_during_artifact_wait"));
});

test("preflight runner requires explicit disposable PostgreSQL and refuses arguments", () => {
  assertReviewSqlGuards(script);
});
