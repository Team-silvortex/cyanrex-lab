import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const script = "scripts/test-session-delegated-review.sh";
const scriptPath = fileURLToPath(new URL(script, root));
const target = "session_delegated_review_tdd";

test("the invitation and opinion commands remain outside live application routes", async () => {
  for (const path of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(await read(path), /SessionDelegatedReview|issue_session_review_invitation|delegated[-_]review/, path);
});

async function ignoredTests(path, prefix = "") {
  const source = await read(path);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, file, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(path.slice(0, path.lastIndexOf("/") + 1) + file, prefix + name + "::"));
  return cases;
}

const selectedCases = async () => [...(await read(script)).matchAll(/^  ((?:\w+::)*postgres_\w+)\b/gm)]
  .map(([, name]) => name);

test("CI runs every opt-in delegated Review SQL case exactly once after shared reads", async () => {
  const selected = await selectedCases();
  const cases = await ignoredTests(`engine/tests/${target}.rs`);
  for (const name of ["behavior::postgres_review_manual_approval_is_not_acceptance",
    "behavior::postgres_review_read_only_and_foreign_access", "resources::postgres_review_corrupt_or_copied_opinion",
    "faults::postgres_review_deferred_other_opinion", "waits::postgres_review_concurrent_submissions",
    "waits::postgres_review_session_expires_after_write", "waits::postgres_review_delegation_expires_after_write"])
    assert.ok(cases.includes(name), name);
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  const runner = await read(script);
  assert.match(runner, /set -euo pipefail/);
  assert.doesNotMatch(runner, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  const workflow = await read(".github/workflows/ci.yml");
  assert.ok(workflow.includes(`test-session-review-delegation-read.sh && bash ${script}`));
  assert.equal(workflow.split(script).length, 2);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(script.slice("scripts/".length)), file);
});

test("delegated Review runner refuses implicit databases and extra arguments without echoing either", () => {
  for (const args of [[], ["PRIVATE_ARGUMENT"]]) {
    const env = { PATH: process.env.PATH, DATABASE_URL: "postgres://PRIVATE_APPLICATION" };
    if (args.length) env.CYANREX_TEST_DATABASE_URL = "postgres://PRIVATE_DISPOSABLE";
    const run = spawnSync("bash", [scriptPath, ...args], { env, encoding: "utf8", timeout: 5000 });
    assert.ifError(run.error);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, args.length ? /Usage:/ : /CYANREX_TEST_DATABASE_URL/);
    assert.doesNotMatch(run.stdout + run.stderr, /PRIVATE_/);
  }
});

// Substitute the test harness to exercise the selection and stop conditions without PostgreSQL.
test("delegated Review runner verifies the entire compiled list before execution and stops on failure", async () => {
  const selected = await selectedCases();
  const simulate = (names, fail = "") => {
    const env = { PATH: process.env.PATH, CYANREX_TEST_DATABASE_URL: "unused", FAIL_AT: fail,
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
    `, scriptPath], { env, encoding: "utf8", timeout: 5000 });
    assert.ifError(result.error);
    return { status: result.status, runs: [...result.stdout.matchAll(/^RUN (.+)$/gm)].map(([, name]) => name) };
  };
  assert.deepEqual(simulate(selected), { status: 0, runs: selected });
  for (const names of [[...selected, "new_test"], [...selected.slice(0, -1), "renamed_test"]]) {
    const result = simulate(names);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.runs, []);
  }
  assert.deepEqual(simulate(selected, selected[1]), { status: 7, runs: selected.slice(0, 2) });
});
