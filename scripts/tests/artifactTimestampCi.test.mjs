import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const runnerUrl = new URL("../test-artifact-storage.sh", import.meta.url);

test("Artifact timestamp acceptance deliberately extends the preserved seventeen SQL boundaries", async () => {
  const runner = await readFile(runnerUrl, "utf8");
  const root = await readFile(new URL("../../engine/tests/artifact_store_tdd.rs", import.meta.url), "utf8");
  const timestamps = await readFile(new URL("../../engine/tests/artifact_store/timestamps.rs", import.meta.url), "utf8");
  assert.match(root, /#\[path = "artifact_store\/timestamps\.rs"\]\s*mod timestamps;/);
  const existing = [];
  for (const [file, prefix] of [["artifact_store_tdd.rs", ""], ["artifact_store/faults.rs", "faults::"]]) {
    const source = await readFile(new URL(`../../engine/tests/${file}`, import.meta.url), "utf8");
    for (const [, name] of source.matchAll(/async fn (postgres_artifacts_\w+)\(/g)) existing.push(`${prefix}${name}`);
  }
  const additions = [...timestamps.matchAll(/#\[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"\]\s*async fn (postgres_artifacts_\w+)\(/g)].map(match => `timestamps::${match[1]}`);
  const allAdditions = [...timestamps.matchAll(/async fn (postgres_artifacts_\w+)\(/g)].map(match => `timestamps::${match[1]}`);
  const listed = [...runner.matchAll(/^  ((?:\w+::)*postgres_artifacts_\w+)\b/gm)].map(match => match[1]);
  assert.equal(existing.length, 17, "preserve the pre-migration seventeen SQL cases");
  assert.equal(additions.length, 2, "two explicit timestamp regressions are added");
  assert.deepEqual(additions.sort(), allAdditions.sort(), "new database tests remain opt-in");
  assert.deepEqual(listed.sort(), [...existing, ...additions].sort(), "all nineteen selectors exist exactly once");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b/);
  assert.match(runner, /--locked --test artifact_store_tdd "\$artifact_pg_case"/);
  assert.match(runner, /--ignored --list \| grep -Fx "\$artifact_pg_case: test"/);
  assert.match(runner, /--ignored --exact --nocapture/);
});

test("Artifact time regressions share the existing disposable SQL job without expanding its boundary", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL task artifact and review storage integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.match(step, /&& bash scripts\/test-artifact-storage\.sh/);
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("Artifact SQL runner requires an explicit disposable URL instead of an ambient deployment URL", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});
