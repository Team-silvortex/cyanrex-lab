import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");
const runner = "scripts/test-platform-review-preflight.sh";
const path = fileURLToPath(new URL(runner, root));
const target = "platform_review_preflight_tdd";
const cases = ["empty_and_text", "selectors", "participants", "ledger", "original_storage", "wire"]
  .map(name => "flow::postgres_platform_review_preflight_" + name)
  .concat("waits::postgres_platform_review_preflight_recheck");

test("retained review preflight stays opt-in and runs once in the disposable SQL chain", async () => {
  for (const file of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/openapi/openapi.json", "engine/src/bin/cyanrex-platform/main.rs",
    "engine/src/platform_http/workspace_router/mod.rs"])
    assert.doesNotMatch(await read(file), /build_platform_review_preflight_router|\/platform\/v1\/reviews\/preflight/, file);
  const workflow = await read(".github/workflows/ci.yml");
  const step = workflow.split("- name: Run shared prepared resource SQL regressions")[1]?.split("\n      - name:")[0] ?? "";
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.ok(step.includes("test-session-review-http.sh && bash " + runner));
  assert.equal(workflow.split(runner).length, 2);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(runner.slice("scripts/".length)), file);
});

test("review preflight requires an explicit test database and rejects arguments", () => {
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

test("all seven retained review preflight cases, including the lock-wait recheck, require explicit SQL selection", async () => {
  const registration = await read("engine/tests/" + target + ".rs");
  const registered = [];
  for (const module of ["flow", "waits"]) {
    const file = "platform_review_preflight/" + module + ".rs";
    assert.ok(registration.includes(`#[path = "${file}"]\nmod ${module};`));
    const rust = await read("engine/tests/" + file);
    for (const [, name] of rust.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g))
      registered.push(module + "::" + name);
  }
  assert.deepEqual(registered.sort(), [...cases].sort());
});

// Check selection and error propagation without running the compiler or opening a database.
function simulate(names, failAt = "") {
  const env = { PATH: process.env.PATH, CYANREX_TEST_DATABASE_URL: "unused", FAIL_AT: failAt,
    LIST: names.map(name => name + ": test").join("\n") };
  const result = spawnSync("bash", ["-c", `
    cargo() {
      if [[ "$*" == "test --manifest-path engine/Cargo.toml --locked --test ${target} -- --ignored --list" ]]; then
        printf '%s\\n' "$LIST"
        [[ "$FAIL_AT" != "inventory" ]] || return 8
        return 0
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

test("preflight verifies the whole inventory before SQL and exits at the first error", async () => {
  const source = await read(runner);
  assert.match(source, /set -euo pipefail/);
  assert.doesNotMatch(source, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  assert.deepEqual(simulate([...cases].reverse()), { status: 0, runs: cases });
  assert.deepEqual(simulate(cases, "inventory"), { status: 8, runs: [] });
  for (const names of [[], cases.slice(1), [...cases, "extra"], [...cases.slice(0, -1), "renamed"],
    [...cases.slice(0, -1), cases[0]]]) {
    const mismatch = simulate(names);
    assert.notEqual(mismatch.status, 0);
    assert.deepEqual(mismatch.runs, []);
  }
  assert.deepEqual(simulate(cases, cases[1]), { status: 7, runs: cases.slice(0, 2) });
  assert.deepEqual(simulate(cases, cases.at(-1)), { status: 7, runs: cases });
});
