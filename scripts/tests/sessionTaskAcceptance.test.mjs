import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const runner = "scripts/test-session-task-acceptance.sh";
const target = "session_task_acceptance_tdd";

test("owner acceptance stays internal", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(file), /SessionTaskAcceptance|accept_session_task_revision|read_session_task_acceptance/, file);
});

test("acceptance runner needs a disposable database and rejects arguments without disclosing them", () => {
  assertReviewSqlGuards(runner);
});

test("the runner checks the complete acceptance inventory before running each exact case once", async () => {
  const cases = await assertReviewSqlRunner(runner, target, "test-session-delegated-review.sh");
  for (const name of ["behavior::postgres_accept_only_approved_and_invited",
    "behavior::postgres_accept_exact_request_coordinates", "authority::postgres_accept_revoked_preserves_history",
    "faults::postgres_accept_deferred_opinion_change", "waits::postgres_accept_concurrent_invitations",
    "waits::postgres_accept_queued_behind_revocation", "waits::postgres_accept_expiry_after_write"])
    assert.ok(cases.includes(name), name);
});
