import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const script = "scripts/test-session-delegated-review.sh";
const target = "session_delegated_review_tdd";

test("the invitation and opinion commands remain outside live application routes", async () => {
  for (const path of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(path), /SessionDelegatedReview|issue_session_review_invitation|delegated[-_]review/, path);
});

test("CI runs every opt-in delegated Review SQL case exactly once after shared reads", async () => {
  const cases = await assertReviewSqlRunner(script, target, "test-session-review-delegation-read.sh");
  for (const name of ["behavior::postgres_review_manual_approval_is_not_acceptance",
    "behavior::postgres_review_read_only_and_foreign_access", "resources::postgres_review_corrupt_or_copied_opinion",
    "faults::postgres_review_deferred_other_opinion", "waits::postgres_review_concurrent_submissions",
    "waits::postgres_review_session_expires_after_write", "waits::postgres_review_delegation_expires_after_write"])
    assert.ok(cases.includes(name), name);
});

test("delegated Review runner refuses implicit databases and extra arguments without echoing either", () => {
  assertReviewSqlGuards(script);
});
