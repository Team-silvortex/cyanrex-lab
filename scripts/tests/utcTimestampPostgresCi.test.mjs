import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const runnerUrl = new URL("../test-utc-timestamp-postgres.sh", import.meta.url);

test("owned UTC timestamp runner selects every ignored protocol boundary exactly once", async () => {
  const runner = await readFile(runnerUrl, "utf8");
  const root = await readFile(new URL("../../engine/tests/utc_timestamp_postgres_tdd.rs", import.meta.url), "utf8");
  const source = await readFile(new URL("../../engine/tests/utc_timestamp_postgres/protocol.rs", import.meta.url), "utf8");
  assert.match(root, /#\[path = "utc_timestamp_postgres\/protocol\.rs"\]\s*mod protocol;/);
  const cases = [...source.matchAll(/#\[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"\]\s*async fn (postgres_owned_timestamp_\w+)\(/g)]
    .map(match => `protocol::${match[1]}`);
  const allCases = [...source.matchAll(/async fn (postgres_owned_timestamp_\w+)\(/g)].map(match => `protocol::${match[1]}`);
  const listed = [...runner.matchAll(/^  (protocol::postgres_owned_timestamp_\w+)\b/gm)].map(match => match[1]);
  assert.equal(cases.length, 3, "new protocol boundaries require deliberate CI inclusion");
  assert.deepEqual(cases.sort(), allCases.sort(), "each real SQL case must remain opt-in");
  assert.deepEqual(listed.sort(), cases.sort(), "no missing, repeated or invented selectors");
  assert.match(runner, /set -euo pipefail/);
  assert.match(runner, /CYANREX_TEST_DATABASE_URL:\?/);
  assert.doesNotMatch(runner, /\$\{?DATABASE_URL\b|\beval\b/);
  assert.match(runner, /--locked --test utc_timestamp_postgres_tdd "\$utc_timestamp_pg_case"/);
  assert.match(runner, /--ignored --list \| grep -Fx "\$utc_timestamp_pg_case: test"/);
  assert.match(runner, /--ignored --exact --nocapture/);
});

test("Rust CI runs owned timestamp SQL protocols before the early browser chain", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL UTC timestamp codec integration";
  assert.equal(workflow.split(marker).length, 2, "the codec step must appear once");
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.match(step, /run: bash scripts\/test-utc-timestamp-postgres\.sh/);
  assert.ok(workflow.indexOf("- name: Run tests") < workflow.indexOf(marker));
  assert.ok(workflow.indexOf(marker) < workflow.indexOf("- name: Run early platform browser integration"));
});

test("owned timestamp runner refuses missing test URL without using ambient DATABASE_URL", () => {
  for (const env of [{ PATH: "" }, { PATH: "", DATABASE_URL: "postgres://synthetic@invalid/unused" }]) {
    const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl)], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set an explicit disposable PostgreSQL database URL/);
    assert.doesNotMatch(result.stderr, /command not found|No such file/);
  }
});

test("owned timestamp runner refuses arguments before resolving tools or a database", () => {
  const result = spawnSync("/usr/bin/bash", [fileURLToPath(runnerUrl), "--unexpected"], {
    env: { PATH: "", CYANREX_TEST_DATABASE_URL: "postgres://synthetic@invalid/unused" },
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), "This fixed regression runner does not accept arguments.");
});
