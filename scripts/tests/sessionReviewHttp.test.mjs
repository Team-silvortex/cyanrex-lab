import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");
const runner = "scripts/test-session-review-http.sh";
const path = fileURLToPath(new URL(runner, root));
const target = "session_review_http_tdd";

test("two-person Review HTTP is opt-in, separate from the teaching app and retained host", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/openapi/openapi.json", "engine/src/bin/cyanrex-platform/main.rs",
    "engine/src/platform_http/workspace_router/mod.rs"])
    assert.doesNotMatch(await read(file), /ReviewHttpState|build_review_router|\/platform\/v1\/reviews/, file);
  const workflow = await read(".github/workflows/ci.yml");
  const step = workflow.split("- name: Run shared prepared resource SQL regressions")[1]?.split("\n      - name:")[0] ?? "";
  assert.ok(step.includes(`test-session-task-acceptance.sh && bash ${runner}`));
  assert.equal(workflow.split(runner).length, 2);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(runner.slice("scripts/".length)), file);
});

test("Review HTTP SQL runner rejects arguments and will not select the application database", () => {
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

// Simulate Cargo's ignored inventory and record every attempted test, including failures.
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

test("Review HTTP checks the entire inventory, runs each exact case once and stops on failure", async () => {
  const source = await read(runner);
  assert.match(source, /set -euo pipefail/);
  assert.doesNotMatch(source, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  const registration = await read(`engine/tests/${target}.rs`);
  assert.match(registration, /#\[path = "session_review_http\/flow\.rs"\]\s*mod flow;/);
  const rust = await read("engine/tests/session_review_http/flow.rs");
  const cases = [...rust.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => "flow::" + name);
  for (const name of ["manual_approval", "ordered_inputs", "read_only_revocation", "participants",
    "exact_acceptance", "changes_requested", "unconfirmed_issue", "admission"])
    assert.ok(cases.includes("flow::postgres_review_http_" + name), name);
  const { status, runs } = simulate([...cases].reverse());
  assert.equal(status, 0);
  assert.deepEqual([...runs].sort(), [...cases].sort());
  assert.equal(new Set(runs).size, cases.length);
  for (const names of [[], cases.slice(1), [...cases, "extra"], [...cases.slice(0, -1), "renamed"],
    [...cases.slice(0, -1), cases[0]]]) {
    const mismatch = simulate(names);
    assert.notEqual(mismatch.status, 0);
    assert.deepEqual(mismatch.runs, []);
  }
  assert.deepEqual(simulate(cases, runs[1]), { status: 7, runs: runs.slice(0, 2) });
});
