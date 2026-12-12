import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");
const runner = "scripts/test-session-review-http.sh";
const target = "session_review_http_tdd";

test("two-person Review HTTP is opt-in, separate from the teaching app and retained host", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/openapi/openapi.json", "engine/src/bin/cyanrex-platform/main.rs",
    "engine/src/platform_http/workspace_router/mod.rs"])
    assert.doesNotMatch(await read(file), /ReviewHttpState|build_review_router|\/platform\/v1\/reviews/, file);
});

test("Review HTTP SQL runner rejects arguments and will not select the application database", () => {
  assertReviewSqlGuards(runner);
});

test("Review HTTP checks the entire inventory, runs each exact case once and stops on failure", async () => {
  const registration = await read(`engine/tests/${target}.rs`);
  assert.match(registration, /#\[path = "session_review_http\/flow\.rs"\]\s*mod flow;/);
  const cases = await assertReviewSqlRunner(runner, target, "test-session-task-acceptance.sh");
  for (const name of ["manual_approval", "ordered_inputs", "read_only_revocation", "participants",
    "exact_acceptance", "changes_requested", "unconfirmed_issue", "admission"])
    assert.ok(cases.includes("flow::postgres_review_http_" + name), name);
});
