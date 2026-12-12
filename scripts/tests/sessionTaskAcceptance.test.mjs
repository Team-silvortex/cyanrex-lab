import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const runner = "scripts/test-session-task-acceptance.sh";
const path = fileURLToPath(new URL(runner, root));
const target = "session_task_acceptance_tdd";

test("owner acceptance stays internal and runs immediately after delegated Review in CI", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(file), /SessionTaskAcceptance|accept_session_task_revision|read_session_task_acceptance/, file);
  const workflow = await read(".github/workflows/ci.yml");
  assert.ok(workflow.includes(`test-session-delegated-review.sh && bash ${runner}`));
  assert.equal(workflow.split(runner).length, 2);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(runner.slice("scripts/".length)), file);
});

test("acceptance runner needs a disposable database and rejects arguments without disclosing them", () => {
  for (const args of [[], ["PRIVATE_ARGUMENT"]]) {
    const env = { PATH: process.env.PATH, DATABASE_URL: "postgres://PRIVATE_APPLICATION" };
    if (args.length) env.CYANREX_TEST_DATABASE_URL = "postgres://PRIVATE_DISPOSABLE";
    const run = spawnSync("bash", [path, ...args], { env, encoding: "utf8", timeout: 5000 });
    assert.ifError(run.error);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, args.length ? /Usage:/ : /CYANREX_TEST_DATABASE_URL/);
    assert.doesNotMatch(run.stdout + run.stderr, /PRIVATE_/);
  }
});

async function ignoredTests(file, prefix = "") {
  const source = await read(file);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, module, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(new URL(module, new URL(file, root)), prefix + name + "::"));
  return cases;
}

// Use the Rust cases as the simulated Cargo inventory. No real database or toolchain is used.
function simulate(names, failAt = "") {
  const env = { PATH: process.env.PATH, CYANREX_TEST_DATABASE_URL: "unused", FAIL_AT: failAt,
    LIST: names.map(name => name + ": test").join("\n") };
  const result = spawnSync("bash", ["-c", `
    cargo() {
      if [[ "$*" == "test --manifest-path engine/Cargo.toml --locked --test ${target} -- --ignored --list" ]]; then
        printf '%s\\n' "$LIST"
        return
      fi
      [[ "$*" == "test --manifest-path engine/Cargo.toml --locked --test ${target} $7 -- --ignored --exact --nocapture" ]] || return 9
      echo "RUN $7"
      [[ "$7" != "$FAIL_AT" ]] || return 7
    }
    source "$0"
  `, path], { env, encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  return { status: result.status, runs: [...result.stdout.matchAll(/^RUN (.+)$/gm)].map(([, name]) => name) };
}

test("the runner checks the complete acceptance inventory before running each exact case once", async () => {
  const source = await read(runner);
  assert.match(source, /set -euo pipefail/);
  assert.doesNotMatch(source, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  const cases = await ignoredTests(`engine/tests/${target}.rs`);
  for (const name of ["behavior::postgres_accept_only_approved_and_invited",
    "behavior::postgres_accept_exact_request_coordinates", "authority::postgres_accept_revoked_preserves_history",
    "faults::postgres_accept_deferred_opinion_change", "waits::postgres_accept_concurrent_invitations",
    "waits::postgres_accept_queued_behind_revocation", "waits::postgres_accept_expiry_after_write"])
    assert.ok(cases.includes(name), name);
  const { status, runs } = simulate([...cases].reverse());
  assert.equal(status, 0);
  assert.deepEqual([...runs].sort(), [...cases].sort());
  assert.equal(new Set(runs).size, cases.length);
  for (const names of [cases.slice(1), [...cases, "extra"], [...cases.slice(0, -1), "renamed"],
    [...cases.slice(0, -1), cases[0]]]) {
    const mismatch = simulate(names);
    assert.notEqual(mismatch.status, 0);
    assert.deepEqual(mismatch.runs, []);
  }
  assert.deepEqual(simulate(cases, runs[1]), { status: 7, runs: runs.slice(0, 2) });
});
