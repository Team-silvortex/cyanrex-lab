import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const runnerUrl = new URL("../test-learning-sql-reads.sh", import.meta.url);

test("learning SQL read runner selects all three store and both HTTP decoding regressions exactly", async () => {
  const runner = await readFile(runnerUrl, "utf8");
  const cases = [];
  for (const [kind, file, prefix, mount, expected] of [
    ["lib", "engine/src/services/learning_store/sql_read_tests.rs", "services::learning_store::feedback::tests::sql_read_tests::",
      "engine/src/services/learning_store/feedback_tests.rs", 3],
    ["module_boundaries_tdd", "engine/tests/module_boundaries/learning_decode_errors.rs", "learning_decode_errors::",
      "engine/tests/module_boundaries_tdd.rs", 2],
  ]) {
    const source = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");
    const root = await readFile(new URL(`../../${mount}`, import.meta.url), "utf8");
    const module = prefix.split("::").at(-2);
    assert.ok(root.includes(`mod ${module};`), `${file} must remain mounted`);
    const all = [...source.matchAll(/async fn (postgres_learning_\w+)\(/g)].map(match => `${kind}|${prefix}${match[1]}`);
    const ignored = [...source.matchAll(/#\[ignore = "requires (?:explicit disposable CYANREX_TEST_DATABASE_URL|CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL)"\]\s*async fn (postgres_learning_\w+)\(/g)]
      .map(match => `${kind}|${prefix}${match[1]}`);
    assert.equal(all.length, expected);
    assert.deepEqual(ignored.sort(), all.sort(), "every real SQL boundary must remain explicit opt-in");
    cases.push(...all);
  }
  const listed = [...runner.matchAll(/^  '([a-z_]+\|(?:\w+::)*postgres_learning_\w+)'/gm)].map(match => match[1]);
  assert.equal(cases.length, 5);
  assert.deepEqual(listed.sort(), cases.sort(), "no missing, duplicated or wrong-target selectors");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b|setenv|export CYANREX_DB_FALLBACK/);
  assert.match(runner, /IFS='\|' read -r learning_sql_kind learning_sql_name/);
  assert.match(runner, /learning_sql_target=\(--lib\)/);
  assert.match(runner, /learning_sql_target=\(--test "\$learning_sql_kind"\)/);
  assert.match(runner, /--locked "\$\{learning_sql_target\[@\]\}" "\$learning_sql_name"/);
  assert.match(runner, /--ignored --list \| grep -Fx "\$learning_sql_name: test"/);
  assert.match(runner, /--ignored --exact --nocapture/);
});

test("CI retains original feedback SQL acceptance and adds the fixed learning read runner", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL learning integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_DB_FALLBACK: "true"/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.ok(step.includes("services::learning_store::feedback::tests::postgres_feedback_migrates_legacy_rows_and_serializes_updates"));
  assert.match(step, /--ignored --list \| grep -Fx/);
  assert.match(step, /--ignored --exact --nocapture/);
  assert.equal((step.match(/bash scripts\/test-learning-sql-reads\.sh/g) ?? []).length, 1);
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("learning SQL read runner rejects a missing explicit URL before using ambient database state", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});

test("learning SQL read runner rejects arguments before tool selection or connections", () => {
  const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl), "--unexpected"], {
    env: { PATH: "", CYANREX_TEST_DATABASE_URL: "postgres://synthetic@invalid/unused" }, encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), "This fixed regression runner does not accept arguments.");
});
