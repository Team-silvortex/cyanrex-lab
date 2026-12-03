import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");
const suites = [
  ["task_store_tdd", "task_store", "test-task-storage.sh", "postgres_tasks_", 15, [["task_store_tdd.rs", ""], ["task_store/faults.rs", "faults::"]]],
  ["task_content_store_tdd", "task_content_store", "test-task-content-storage.sh", "postgres_task_content_", 21, [["task_content_store_tdd.rs", ""], ["task_content_store/behavior.rs", "behavior::"], ["task_content_store/faults.rs", "faults::"], ["task_content_store/concurrency.rs", "concurrency::"]]],
  ["task_content_index_tdd", "task_content_index", "test-task-content-index.sh", "postgres_content_index_", 4, [["task_content_index/index_trusted.rs", "index_trusted::"]]],
];

for (const [target, folder, script, prefix, oldCount, files] of suites) {
  test(`${target} preserves its previous SQL selectors and exactly adds two timestamp regressions`, async () => {
    const runner = await read(`scripts/${script}`);
    const root = await read(`engine/tests/${target}.rs`);
    const source = await read(`engine/tests/${folder}/timestamps.rs`);
    assert.ok(root.includes(`#[path = "${folder}/timestamps.rs"]\nmod timestamps;`));
    const old = [];
    for (const [file, module] of files) {
      const text = await read(`engine/tests/${file}`);
      for (const [, name] of text.matchAll(new RegExp(`async fn (${prefix}\\w+)\\(`, "g"))) old.push(module + name);
    }
    const additions = [...source.matchAll(new RegExp(`#\\[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"\\]\\s*async fn (${prefix}\\w+)\\(`, "g"))].map(match => `timestamps::${match[1]}`);
    const allAdditions = [...source.matchAll(new RegExp(`async fn (${prefix}\\w+)\\(`, "g"))].map(match => `timestamps::${match[1]}`);
    const listed = [...runner.matchAll(new RegExp(`^  ((?:\\w+::)*${prefix}\\w+)\\b`, "gm"))].map(match => match[1]);
    assert.equal(old.length, oldCount, "preserve all pre-migration SQL regressions");
    assert.equal(additions.length, 2, "each independent consumer gets two deliberate time cases");
    assert.deepEqual(additions.sort(), allAdditions.sort(), "new database cases remain opt-in");
    assert.deepEqual(listed.sort(), [...old, ...additions].sort(), "no missing, duplicate or invented selectors");
    for (const pattern of [/set -euo pipefail/, /CYANREX_TEST_DATABASE_URL:\?/, /--locked --test/, /--ignored --list \| grep -Fx/, /--ignored --exact --nocapture/]) assert.match(runner, pattern);
    assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b/);
    assert.match(source, /tokio::spawn\(body\(/);
    assert.ok(source.indexOf("let outcome = tokio::spawn") < source.indexOf("fixture.cleanup().await"));
  });
}

test("Task time SQL regressions retain the existing CI service and all eight Session index cases", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  const marker = "- name: Run real PostgreSQL task artifact and review storage integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  for (const [, , script] of suites) assert.ok(step.includes(`bash scripts/${script}`));
  const runner = await read("scripts/test-task-content-index.sh");
  const sessionFiles = ["behavior", "validation", "artifact_independence", "lifecycle", "waits"];
  const session = [];
  for (const module of sessionFiles) {
    const source = await read(`engine/tests/session_task_content_index/${module}.rs`);
    for (const [, name] of source.matchAll(/async fn (postgres_session_content_index_\w+)\(/g)) session.push(`${module}::${name}`);
  }
  const selected = [...runner.matchAll(/^  (\w+::postgres_session_content_index_\w+)\b/gm)].map(match => match[1]);
  assert.equal(session.length, 8);
  assert.deepEqual(selected.sort(), session.sort());
  for (const path of [".github/workflows/ci.yml", "scripts/tests/postgresCi.test.mjs"]) {
    const source = await read(path);
    assert.ok(source.split("\n").length - Number(source.endsWith("\n")) <= 600, path);
  }
});

test("all Task timestamp runners require explicit disposable URLs, never an ambient database", () => {
  for (const [, , script] of suites) {
    const path = new URL(`../${script}`, import.meta.url);
    for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
      const result = spawnSync("/usr/bin/bash", [path.pathname], { env, encoding: "utf8" });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
      assert.doesNotMatch(result.stderr, /command not found|No such file/);
    }
  }
});
