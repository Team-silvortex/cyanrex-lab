import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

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

async function ignoredTests(path, prefix = "") {
  const source = await read(path);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, file, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(path.slice(0, path.lastIndexOf("/") + 1) + file, prefix + name + "::"));
  return cases;
}

test("CI selects every opt-in Session reviewer preflight SQL test exactly once", async () => {
  const runner = await read(script);
  const cases = await ignoredTests(`engine/tests/${target}.rs`);
  const selected = [...runner.matchAll(/^  ((?:\w+::)*postgres_\w+)\b/gm)].map(([, name]) => name);
  assert.ok(cases.includes("authority::postgres_preflight_expiry_during_task_wait"));
  assert.ok(cases.includes("authority::postgres_preflight_session_expiry_during_artifact_wait"));
  assert.deepEqual(selected.sort(), cases.sort());
  assert.ok(runner.includes(`--locked --test ${target}`));
  for (const pattern of [/set -euo pipefail/, /--ignored --list/, /grep -Fx/, /--ignored --exact/])
    assert.match(runner, pattern);
  assert.ok((await read(".github/workflows/ci.yml")).includes(`test-session-review-delegation-metadata.sh && bash ${script}`));
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(script.slice("scripts/".length)), file);
});

test("preflight runner requires explicit disposable PostgreSQL and refuses arguments", () => {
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
