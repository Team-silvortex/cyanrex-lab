import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const code = source => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

test("reviewer ledger is standalone trusted metadata without runtime authority consumers", async () => {
  assert.match(await read("engine/src/services/mod.rs"), /pub mod review_delegation_store;/);
  const path = "engine/src/services/review_delegation_store/";
  const files = await readdir(new URL(path, root));
  const sources = (await Promise.all(files.filter(file => file.endsWith(".rs") && !file.endsWith("_tests.rs")).map(file => read(path + file)))).map(code).join("\n");
  for (const name of ["ReviewDelegationStore", "StoredReviewDelegation", "ReviewDelegationState", "ReviewDelegationId", "TaskReviewDelegationIntent"])
    assert.ok(sources.includes(name), name);
  assert.doesNotMatch(sources, /FileGrantId|FileRecipientGrant|ReviewDraft|require_private_subject|begin_private_work|reqwest|std::(?:fs|net|env)|UtcTimestamp::now/);
  for (const file of ["engine/src/state.rs", "engine/src/application.rs", "engine/src/services/auth_service/durable_source/review_commands.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(code(await read(file)), /ReviewDelegationStore|StoredReviewDelegation|issue_session_review_delegation/, file);
  const mutation = code(await read(path + "mutation.rs"));
  assert.doesNotMatch(mutation, /\.begin\(|\.acquire\(|\.commit\(|SET LOCAL|SET TRANSACTION|SET CONSTRAINTS/);
});

async function ignoredCases(file, prefix = "") {
  const source = await read(file);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\][\s\S]*?async fn (postgres_\w+)\(/g)].map(match => `${prefix}${match[1]}`);
  const directory = file.slice(0, file.lastIndexOf("/") + 1);
  for (const match of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*(?:pub\([^)]*\)\s+|pub\s+)?mod\s+(\w+)\s*;/g))
    cases.push(...await ignoredCases(directory + match[1], `${prefix}${match[2]}::`));
  return cases;
}

test("reviewer ledger runner and CI select every wired opt-in SQL test exactly", async () => {
  const cases = await ignoredCases("engine/tests/review_delegation_store_tdd.rs");
  assert.ok(cases.length >= 8, "include lifecycle, concurrency, schema and real SQL faults");
  const runner = await read("scripts/test-review-delegation-store.sh");
  const allSelected = [...runner.matchAll(/\b[\w:]+::postgres_\w+/g)].map(match => match[0]);
  const selected = allSelected.filter(name => !name.startsWith("services::"));
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  for (const pattern of [/CYANREX_TEST_DATABASE_URL:\?/, /--ignored --list/, /grep -Fx/, /--ignored --exact --nocapture/, /--test review_delegation_store_tdd/])
    assert.match(runner, pattern);
  assert.ok((await read(".github/workflows/ci.yml")).includes("bash scripts/test-review-delegation-store.sh"));
  const libraryCase = "services::review_delegation_store::writer_context_tests::postgres_review_delegation_borrowed_writers_reject_snapshot_isolation_without_coercion";
  assert.deepEqual(allSelected.filter(name => name.startsWith("services::")), [libraryCase]);
  assert.match(runner, /--locked --lib/);
  assert.match(await read("engine/src/services/review_delegation_store/mod.rs"), /#\[cfg\(test\)\]\s*mod writer_context_tests;/);
  assert.match(await read("engine/src/services/review_delegation_store/writer_context_tests.rs"), /#\[ignore[^\n]*\]\s*async fn postgres_review_delegation_borrowed_writers_reject_snapshot_isolation_without_coercion/);
});

test("reviewer ledger SQL runner requires explicit disposable selection without ambient fallback", () => {
  const env = { ...process.env, DATABASE_URL: "postgres://PRIVATE_APPLICATION_DO_NOT_USE" };
  delete env.CYANREX_TEST_DATABASE_URL;
  const run = spawnSync("bash", [new URL("scripts/test-review-delegation-store.sh", root).pathname], { env, encoding: "utf8", timeout: 5000 });
  assert.equal(run.error, undefined);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /CYANREX_TEST_DATABASE_URL/);
  assert.doesNotMatch(run.stdout + run.stderr, /PRIVATE_APPLICATION_DO_NOT_USE/);
});

test("bilingual reviewer ledger docs keep trusted metadata distinct from authenticated sharing", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/review-delegation-store.md`);
    assert.ok((await read(`docs/${locale}/reference-index.md`)).includes("(review-delegation-store.md)"));
    for (const term of ["ReviewDelegationStore", "StoredReviewDelegation", "ReviewDelegationId", "installation", "TaskRef", "ArtifactRef", "Session", "test-review-delegation-store.sh"])
      assert.ok(doc.includes(term), `${locale}: ${term}`);
    assert.match(doc, /not authenticated sharing authority|不是已经认证的共享权限/);
    assert.match(doc, /not a delivery outbox|不是投递 outbox/);
  }
});
