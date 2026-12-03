import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("current bilingual Artifact and Review runner tables match their actual SQL selectors", async () => {
  for (const runner of ["test-artifact-storage.sh", "test-review-storage.sh"]) {
    const source = await readFile(new URL(`../${runner}`, import.meta.url), "utf8");
    const count = [...source.matchAll(/^  (?:\w+::)*postgres_(?:artifacts|reviews)_\w+\b/gm)].length;
    assert.ok(count > 0);
    for (const locale of ["en", "zh-CN"]) {
      const guide = await readFile(new URL(`../../docs/${locale}/testing-guide.md`, import.meta.url), "utf8");
      const rows = guide.split("\n").filter(line => line.startsWith(`| \`scripts/${runner}\` |`));
      assert.equal(rows.length, 1, `${locale}/${runner}: one current runner table row`);
      assert.equal(Number(rows[0].split("|")[2].trim()), count, `${locale}/${runner}`);
    }
  }
});

const runnerUrl = new URL("../test-review-storage.sh", import.meta.url);

test("Review timestamp acceptance preserves seventeen existing SQL selectors and adds exactly two", async () => {
  const runner = await readFile(runnerUrl, "utf8");
  const root = await readFile(new URL("../../engine/tests/review_store_tdd.rs", import.meta.url), "utf8");
  const timestamps = await readFile(new URL("../../engine/tests/review_store/timestamps.rs", import.meta.url), "utf8");
  assert.match(root, /#\[path = "review_store\/timestamps\.rs"\]\s*mod timestamps;/);
  const existing = [];
  for (const [file, prefix] of [["review_store_tdd.rs", ""], ["review_store/faults.rs", "faults::"], ["review_store/integration.rs", "integration::"]]) {
    const source = await readFile(new URL(`../../engine/tests/${file}`, import.meta.url), "utf8");
    for (const [, name] of source.matchAll(/async fn (postgres_reviews_\w+)\(/g)) existing.push(`${prefix}${name}`);
  }
  const additions = [...timestamps.matchAll(/#\[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"\]\s*async fn (postgres_reviews_\w+)\(/g)].map(match => `timestamps::${match[1]}`);
  const allAdditions = [...timestamps.matchAll(/async fn (postgres_reviews_\w+)\(/g)].map(match => `timestamps::${match[1]}`);
  const listed = [...runner.matchAll(/^  ((?:\w+::)*postgres_reviews_\w+)\b/gm)].map(match => match[1]);
  assert.equal(existing.length, 17, "preserve the pre-migration seventeen Review SQL cases");
  assert.equal(additions.length, 2, "two explicit timestamp regressions are added");
  assert.deepEqual(additions.sort(), allAdditions.sort(), "new real database tests remain opt-in");
  assert.deepEqual(listed.sort(), [...existing, ...additions].sort(), "all nineteen selectors exist exactly once");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b/);
  assert.match(runner, /--locked --test review_store_tdd "\$review_pg_case"/);
  assert.match(runner, /--ignored --list \| grep -Fx "\$review_pg_case: test"/);
  assert.match(runner, /--ignored --exact --nocapture/);
});

test("Review time SQL tests stay in the existing disposable PostgreSQL CI job", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL task artifact and review storage integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.match(step, /&& bash scripts\/test-review-storage\.sh/);
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("Review SQL runner cannot use an ambient deployment URL instead of an explicit test URL", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});
