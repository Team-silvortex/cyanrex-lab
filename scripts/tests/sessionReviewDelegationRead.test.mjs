import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assertReviewSqlGuards, assertReviewSqlRunner } from "./helpers/review-sql.mjs";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const script = "scripts/test-session-review-delegation-read.sh";
const target = "session_review_delegation_read_tdd";

test("Session reviewer reads stay internal and never export the full Artifact history", async () => {
  const source = await read("engine/src/services/auth_service/durable_source/review_delegation_read.rs");
  assert.match(source, /pub async fn read_session_review_delegation\b/);
  const work = source.match(/((?:#\[derive\([^\]]+\)\]\s*)*)pub struct SessionReviewWork\s*\{([^}]+)\}/);
  assert.ok(work);
  assert.doesNotMatch(work[1], /Debug|Clone|Serialize|Deserialize/);
  assert.doesNotMatch(work[2], /\b(?:pub|ArtifactRevision|ArtifactContent|StoredReviewDelegation|ReviewParticipantRef)\b/);
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(file), /SessionReviewWork|read_session_review_delegation|review[-_]delegation[-_]read/, file);
});

test("CI selects every opt-in reviewer read SQL case exactly once", async () => {
  const cases = await assertReviewSqlRunner(script, target, "test-session-review-delegation-issue.sh");
  for (const name of ["authority::postgres_read_foreign_corrupt_record_is_filtered",
    "behavior::postgres_read_exact_catalog_only", "waits::postgres_read_holds_authority_through_content_wait",
    "waits::postgres_read_waits_for_revocation", "waits::postgres_read_expires_during_task_wait",
    "waits::postgres_read_session_expires_during_artifact_wait"])
    assert.ok(cases.includes(name), name);
});

test("reviewer read runner requires a disposable database and rejects arguments without reflecting private values", () => {
  assertReviewSqlGuards(script);
});
