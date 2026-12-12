import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const code = source => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const auth = "engine/src/services/auth_service/durable_source/";
const ledger = "engine/src/services/review_delegation_store/";

// Source inventory only; the exact disposable SQL cases establish transaction behavior.
test("Session reviewer metadata derives the owner without enabling issuance or shared reads", async () => {
  const source = code(await read(auth + "review_delegation_metadata.rs"));
  for (const symbol of ["review_delegation_metadata_workspace", "get_session_review_delegation_metadata", "revoke_session_review_delegation_metadata"])
    assert.ok(source.includes(symbol), symbol);
  for (const pattern of [/begin_index_for/, /context\.owner/, /context\.account_id\(\)/, /READ COMMITTED/, /self\.transaction\(\)/, /new_with_sql_origins/])
    assert.match(source, pattern);
  assert.doesNotMatch(source, /issue_in_transaction|issue_session_review_delegation|require_private_subject|READ WRITE|install_empty_namespace|FileGrant|read_session_artifact|ArtifactStore|std::(?:fs|net|env)|tokio::fs|reqwest|\.pool\.begin\(|\.acquire\(/);
  const workspace = source.match(/pub struct SessionReviewDelegationMetadataWorkspace\s*\{([^}]+)\}/);
  assert.ok(workspace, "an opaque host-configured workspace");
  assert.doesNotMatch(workspace[1], /\bpub\b/);
  assert.doesNotMatch(source, /derive\([^)]*(?:Serialize|Deserialize)/);
  assert.match(await read(auth + "mod.rs"), /mod review_delegation_metadata;/);
  for (const path of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(code(await read(path)), /SessionReviewDelegationMetadata|session_review_delegation_metadata/, path);
});

test("Session metadata commits only after deferred, original-ledger and fresh Source checks", async () => {
  const source = code(await read(auth + "review_delegation_metadata.rs"));
  const commands = source.split(/pub async fn (?:get|revoke)_session_review_delegation_metadata/).slice(1);
  assert.equal(commands.length, 2);
  for (const command of commands) {
    const flush = command.indexOf("SET CONSTRAINTS ALL IMMEDIATE");
    const verify = command.search(/verify_(?:read|mutation)_in_transaction/);
    const finish = command.indexOf("context.finish");
    const commit = command.indexOf("tx.commit");
    const disclose = command.indexOf("into_record");
    assert.ok(flush >= 0 && flush < verify && verify < finish && finish < commit && commit < disclose,
      "deferred flush, retained observation verification, current Source/Session, commit, then metadata");
    assert.doesNotMatch(command.slice(finish, commit), /sqlx::query|\.execute\(|verify_(?:read|mutation)_in_transaction/);
  }
});

test("borrowed reviewer metadata retains original observations and never owns the Source transaction", async () => {
  const source = code(await read(ledger + "read.rs"));
  for (const pattern of [/PendingReviewDelegationRead/, /read_owned_in_transaction/, /verify_read_in_transaction/, /SchemaPin/, /Option<Selected>/, /\.schema\.verify/, /into_record/, /SHARE/])
    assert.match(source, pattern);
  assert.doesNotMatch(source, /\.begin\(|\.acquire\(|\.commit\(|SET LOCAL|SET TRANSACTION|SET CONSTRAINTS|verify_sql_origins|derive\([^)]*(?:Clone|Serialize|Deserialize)/);
  assert.match(await read(ledger + "mod.rs"), /mod read;/);
});

async function ignoredCases(file, prefix = "") {
  const source = await read(file);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\][\s\S]*?async fn (postgres_\w+)\(/g)].map(match => `${prefix}${match[1]}`);
  const directory = file.slice(0, file.lastIndexOf("/") + 1);
  for (const match of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*(?:pub\([^)]*\)\s+|pub\s+)?mod\s+(\w+)\s*;/g))
    cases.push(...await ignoredCases(directory + match[1], `${prefix}${match[2]}::`));
  return cases;
}

test("Session reviewer metadata runner exactly selects every wired opt-in SQL case", async () => {
  const cases = await ignoredCases("engine/tests/session_review_delegation_metadata_tdd.rs");
  assert.ok(cases.length >= 10, "include privacy, lifecycle, SQL faults, current authorization and fencing");
  const runner = await read("scripts/test-session-review-delegation-metadata.sh");
  const allSelected = [...runner.matchAll(/\b[\w:]+::postgres_\w+/g)].map(match => match[0]);
  const selected = allSelected.filter(name => !name.startsWith("services::"));
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  const internal = await ignoredCases(ledger + "read_context_tests.rs", "services::review_delegation_store::read_context_tests::");
  assert.equal(internal.length, 3);
  assert.deepEqual(allSelected.filter(name => name.startsWith("services::")).sort(), internal.sort());
  for (const pattern of [/set -euo pipefail/, /CYANREX_TEST_DATABASE_URL:\?/, /--locked --test session_review_delegation_metadata_tdd/, /--ignored --list/, /grep -Fx/, /--ignored --exact --nocapture/])
    assert.match(runner, pattern);
  assert.match(runner, /--locked --lib/);
  assert.match(await read(ledger + "mod.rs"), /#\[cfg\(test\)\]\s*mod read_context_tests;/);
  assert.doesNotMatch(runner, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  assert.match(await read(".github/workflows/ci.yml"), /test-review-delegation-sql-origin\.sh && bash scripts\/test-session-review-delegation-metadata\.sh/);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes("test-session-review-delegation-metadata.sh"), file);
});

test("Session reviewer runner rejects absent disposable selection and arguments without private output", () => {
  const env = { ...process.env, DATABASE_URL: "postgres://PRIVATE_APPLICATION_DO_NOT_USE" };
  delete env.CYANREX_TEST_DATABASE_URL;
  const script = new URL("scripts/test-session-review-delegation-metadata.sh", root).pathname;
  const missing = spawnSync("bash", [script], { env, encoding: "utf8", timeout: 5000 });
  assert.equal(missing.error, undefined);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /CYANREX_TEST_DATABASE_URL/);
  assert.doesNotMatch(missing.stdout + missing.stderr, /PRIVATE_APPLICATION_DO_NOT_USE/);
  const args = spawnSync("bash", [script, "PRIVATE_ARGUMENT_DO_NOT_PRINT"], { env: { ...env, CYANREX_TEST_DATABASE_URL: "postgres://PRIVATE_DISPOSABLE_DO_NOT_USE" }, encoding: "utf8", timeout: 5000 });
  assert.equal(args.error, undefined);
  assert.equal(args.status, 2);
  assert.match(args.stderr, /Usage:/);
  assert.doesNotMatch(args.stdout + args.stderr, /PRIVATE_(?:APPLICATION|ARGUMENT|DISPOSABLE)/);
});
