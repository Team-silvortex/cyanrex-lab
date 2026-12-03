import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const runnerUrl = new URL("../test-learning-feedback-timestamps.sh", import.meta.url);

test("feedback timestamp runner selects all three explicit PostgreSQL compatibility cases exactly", async () => {
  const source = await readFile(new URL("../../engine/src/services/learning_store/feedback_timestamp_tests.rs", import.meta.url), "utf8");
  const mount = await readFile(new URL("../../engine/src/services/learning_store/feedback_tests.rs", import.meta.url), "utf8");
  const prefix = "services::learning_store::feedback::tests::feedback_timestamp_tests::";
  const all = [...source.matchAll(/async fn (postgres_feedback_\w+)\(/g)].map(match => `${prefix}${match[1]}`);
  const ignored = [...source.matchAll(/#\[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"\]\s*async fn (postgres_feedback_\w+)\(/g)].map(match => `${prefix}${match[1]}`);
  assert.equal(all.length, 3);
  assert.deepEqual(ignored.sort(), all.sort());
  assert.match(mount, /#\[path = "feedback_timestamp_tests\.rs"\]\s*mod feedback_timestamp_tests;/);
  const runner = await readFile(runnerUrl, "utf8");
  const listed = [...runner.matchAll(/^  '((?:\w+::)*postgres_feedback_\w+)'/gm)].map(match => match[1]);
  assert.deepEqual(listed.sort(), all.sort(), "no omitted, duplicate or wrong-target selectors");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b|setenv|export CYANREX_DB_FALLBACK/);
  assert.match(runner, /--locked --lib "\$feedback_time_case" -- --ignored --list \| grep -Fx "\$feedback_time_case: test"/);
  assert.match(runner, /--locked --lib "\$feedback_time_case" -- --ignored --exact --nocapture/);
});

test("learning CI retains its original CAS and all five decode cases before feedback-time acceptance", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL learning integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_DB_FALLBACK: "true"/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.ok(step.includes("services::learning_store::feedback::tests::postgres_feedback_migrates_legacy_rows_and_serializes_updates"));
  assert.match(step, /--ignored --list \| grep -Fx/);
  assert.match(step, /--ignored --exact --nocapture && bash scripts\/test-learning-sql-reads\.sh && bash scripts\/test-learning-feedback-timestamps\.sh/);
  assert.equal((step.match(/bash scripts\/test-learning-feedback-timestamps\.sh/g) ?? []).length, 1);
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("feedback timestamp runner requires an explicit URL instead of ambient app state", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});

test("feedback timestamp runner rejects arbitrary arguments before selecting tools or connections", () => {
  const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl), "--unexpected"], {
    env: { PATH: "", CYANREX_TEST_DATABASE_URL: "postgres://synthetic@invalid/unused" }, encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), "This fixed regression runner does not accept arguments.");
});
