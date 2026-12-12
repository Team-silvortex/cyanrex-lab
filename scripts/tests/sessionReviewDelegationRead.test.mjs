import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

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

async function ignoredTests(path, prefix = "") {
  const source = await read(path);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, file, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(path.slice(0, path.lastIndexOf("/") + 1) + file, prefix + name + "::"));
  return cases;
}

test("CI selects every opt-in reviewer read SQL case exactly once", async () => {
  const runner = await read(script);
  const cases = await ignoredTests(`engine/tests/${target}.rs`);
  const selected = [...runner.matchAll(/^  ((?:\w+::)*postgres_\w+)\b/gm)].map(([, name]) => name);
  for (const name of ["authority::postgres_read_foreign_corrupt_record_is_filtered",
    "behavior::postgres_read_exact_catalog_only", "waits::postgres_read_holds_authority_through_content_wait",
    "waits::postgres_read_waits_for_revocation", "waits::postgres_read_expires_during_task_wait",
    "waits::postgres_read_session_expires_during_artifact_wait"])
    assert.ok(cases.includes(name), name);
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  assert.ok(runner.includes(`--locked --test ${target}`));
  for (const pattern of [/set -euo pipefail/, /--ignored --list/, /grep -Fx/, /--ignored --exact --nocapture/])
    assert.match(runner, pattern);
  assert.doesNotMatch(runner, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  assert.ok((await read(".github/workflows/ci.yml")).includes(`test-session-review-delegation-issue.sh && bash ${script}`));
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(script.slice("scripts/".length)), file);
});

test("reviewer read runner requires a disposable database and rejects arguments without reflecting private values", () => {
  for (const args of [[], ["PRIVATE_ARGUMENT"]]) {
    const env = { PATH: process.env.PATH, DATABASE_URL: "postgres://PRIVATE_APPLICATION" };
    if (args.length) env.CYANREX_TEST_DATABASE_URL = "postgres://PRIVATE_DISPOSABLE";
    const run = spawnSync("bash", [new URL(script, root).pathname, ...args], { env, encoding: "utf8", timeout: 5000 });
    assert.ifError(run.error);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, args.length ? /Usage:/ : /CYANREX_TEST_DATABASE_URL/);
    assert.doesNotMatch(run.stdout + run.stderr, /PRIVATE_/);
  }
});
