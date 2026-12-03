import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const runnerUrl = new URL("../test-script-timestamps.sh", import.meta.url);

test("ScriptStore timestamp SQL runner explicitly selects every ignored acceptance case", async () => {
  const runner = await readFile(runnerUrl, "utf8");
  const root = await readFile(new URL("../../engine/tests/module_boundaries_tdd.rs", import.meta.url), "utf8");
  const cases = [];
  const all = [];
  for (const module of ["script_timestamps", "script_decode_errors"]) {
    const source = await readFile(new URL(`../../engine/tests/module_boundaries/${module}.rs`, import.meta.url), "utf8");
    assert.ok(root.includes(`#[path = "module_boundaries/${module}.rs"]\nmod ${module};`));
    cases.push(...[...source.matchAll(/#\[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"\]\s*async fn (postgres_script_\w+)\(/g)]
      .map(match => `${module}::${match[1]}`));
    all.push(...[...source.matchAll(/async fn (postgres_script_\w+)\(/g)].map(match => `${module}::${match[1]}`));
  }
  const listed = [...runner.matchAll(/^  (script_(?:timestamps|decode_errors)::postgres_script_\w+)\b/gm)].map(match => match[1]);
  assert.equal(cases.length, 3, "new real database boundaries require deliberate CI inclusion");
  assert.deepEqual(cases.sort(), all.sort(), "every acceptance case must remain opt-in");
  assert.deepEqual(listed.sort(), cases.sort(), "no missing, duplicate or invented selectors");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b/);
  assert.match(runner, /--locked --test module_boundaries_tdd "\$script_timestamps_case"/);
  assert.match(runner, /--ignored --list \| grep -Fx "\$script_timestamps_case: test"/);
  assert.match(runner, /--ignored --exact --nocapture/);
});

test("Rust CI includes ScriptStore timestamp acceptance in its existing disposable database step", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL event and script boundaries";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_DB_FALLBACK: "true"/);
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.match(step, /bash scripts\/test-script-timestamps\.sh/);
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("ScriptStore timestamp runner refuses missing test URL without reading ambient deployment URL", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});

test("ScriptStore timestamp runner rejects arguments before selecting tools or connecting", () => {
  const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl), "--unexpected"], {
    env: { PATH: "", CYANREX_TEST_DATABASE_URL: "postgres://synthetic@invalid/unused" },
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), "This fixed regression runner does not accept arguments.");
});
