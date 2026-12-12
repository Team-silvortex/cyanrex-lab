import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const script = "scripts/test-session-review-delegation-issue.sh";
const target = "session_review_delegation_issue_tdd";
const issueSource = async () => (await read("engine/src/services/auth_service/durable_source/review_delegation_issue.rs"))
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

test("only the explicit invitation opts into a written opinion under the same issuance guard", async () => {
  const source = await issueSource();
  for (const [command, access] of [["delegation", "ReadOnly"], ["invitation", "InviteReview"]]) {
    const entry = source.split(`pub async fn issue_session_review_${command}(`)[1];
    const body = entry?.match(/^[^{]*\{([^{}]*)\}/)?.[1];
    assert.equal(body?.replace(/\s+/g, ""), `self.issue_review_access(token,workspace,id,intent,Access::${access}).await`);
  }
  const guarded = source.split(/async fn issue_review_access\b/)[1];
  assert.ok(guarded);
  assert.equal([...source.matchAll(/\binvite_in_transaction\s*\(/g)].length, 1);
  assert.equal([...guarded.matchAll(/\baccess\b/g)].length, 2, "the mode is used as supplied");
  assert.ok(guarded.replace(/\s+/g, "").includes(
    "ifmatches!(access,Access::InviteReview){" +
      "letsnapshot=store.review_snapshot(&original.task,original.manifest.as_ref())?;" +
      "store.invite_in_transaction(&muttx,&mutpending,&snapshot).await?;}"
  ));
});

// The disposable PostgreSQL cases exercise the actual transaction and its failure paths.
test("Session reviewer issuance checks work across the ledger write and discloses only after commit", async () => {
  const command = (await issueSource()).split(/async fn issue_review_access\b/)[1];
  assert.ok(command);
  const checks = [...command.matchAll(/\bcheck_work\s*\(/g)].map(match => match.index);
  const write = command.indexOf("issue_in_transaction");
  const invite = command.indexOf("invite_in_transaction");
  const flush = command.indexOf("SET CONSTRAINTS ALL IMMEDIATE");
  const verify = command.indexOf("verify_mutation_in_transaction");
  const finish = command.indexOf("finish_in_window");
  const commit = command.indexOf("tx.commit");
  assert.ok(checks[0] < write && write < invite && invite < flush && flush < checks[1] && checks[1] < finish);
  assert.ok(flush < verify && verify < finish && finish < commit && commit < command.indexOf("into_record"));
  assert.doesNotMatch(command, /\bpreflight_session_review_delegation\s*\(|\.issue\s*\(|READ WRITE/);
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(file), /SessionReviewDelegationIssue|issue_session_review_delegation|review[-_]delegation[-_]issue/, file);
});

async function ignoredTests(path, prefix = "") {
  const source = await read(path);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, file, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(path.slice(0, path.lastIndexOf("/") + 1) + file, prefix + name + "::"));
  return cases;
}

test("CI selects every opt-in Session reviewer issuance SQL case exactly once", async () => {
  const runner = await read(script);
  const cases = await ignoredTests(`engine/tests/${target}.rs`);
  const selected = [...runner.matchAll(/^  ((?:\w+::)*postgres_\w+)\b/gm)].map(([, name]) => name);
  for (const name of ["behavior::postgres_issue_concurrent_same_id", "origination::postgres_issue_isolates_untrusted_ledger_and_copied_rows",
    "origination::postgres_issue_pins_delegated_review_schema",
    "origination::postgres_issue_pins_task_acceptance_schema",
    "faults::postgres_issue_deferred_same_revision_change_rolls_back", "waits::postgres_issue_window_expires_while_blocked"])
    assert.ok(cases.includes(name), name);
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  assert.ok(runner.includes(`--locked --test ${target}`));
  for (const pattern of [/set -euo pipefail/, /--ignored --list/, /grep -Fx/, /--ignored --exact --nocapture/])
    assert.match(runner, pattern);
  assert.doesNotMatch(runner, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  assert.ok((await read(".github/workflows/ci.yml")).includes(`test-session-review-delegation-preflight.sh && bash ${script}`));
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(script.slice("scripts/".length)), file);
});

test("issuance runner requires explicit disposable PostgreSQL and refuses arguments", () => {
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
