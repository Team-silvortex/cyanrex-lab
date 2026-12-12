import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");

export function assertReviewSqlGuards(script, hint = "Set an explicit disposable PostgreSQL database URL") {
  const path = fileURLToPath(new URL(script, root));
  for (const args of [[], ["PRIVATE_ARGUMENT"]]) {
    const env = { PATH: process.env.PATH, DATABASE_URL: "postgres://PRIVATE_APPLICATION" };
    if (args.length) env.CYANREX_TEST_DATABASE_URL = "postgres://PRIVATE_DISPOSABLE";
    const run = spawnSync("bash", [path, ...args], { env, encoding: "utf8", timeout: 5000 });
    assert.ifError(run.error);
    assert.notEqual(run.status, 0);
    if (args.length) {
      assert.equal(run.status, 2);
      assert.equal(run.stderr.trim(), "Usage: bash " + script);
    } else {
      assert.match(run.stderr, /CYANREX_TEST_DATABASE_URL/);
      assert.ok(run.stderr.includes(hint));
    }
    assert.doesNotMatch(run.stdout + run.stderr, /PRIVATE_/);
  }
}

async function ignoredTests(file, prefix = "") {
  const source = await read(file);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)].map(([, name]) => prefix + name);
  for (const [, module, name] of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod (\w+);/g))
    cases.push(...await ignoredTests(new URL(module, new URL(file, root)), prefix + name + "::"));
  return cases;
}

// Exercise the real entry point with a fake Cargo, without a compiler or PostgreSQL.
function simulate(script, target, names, failAt = "") {
  const env = { PATH: process.env.PATH, CYANREX_TEST_DATABASE_URL: "unused", FAIL_AT: failAt,
    TARGET: target, COUNT: String(names.length), LIST: names.map(name => name + ": test").join("\n") };
  const result = spawnSync("bash", ["-c", `
    cargo() {
      [[ -f engine/Cargo.toml ]] || return 9
      if [[ "$*" == "test --manifest-path engine/Cargo.toml --locked --test $TARGET -- --ignored --list" ]]; then
        echo LIST >&2
        printf '%s\\n\\n%s tests, 0 benchmarks\\n' "$LIST" "$COUNT"
        [[ "$FAIL_AT" != "inventory" ]] || return 8
        return 0
      fi
      [[ "$*" == "test --manifest-path engine/Cargo.toml --locked --test $TARGET $7 -- --ignored --exact --nocapture" ]] || return 9
      echo "RUN $7"
      [[ "$7" != "$FAIL_AT" ]] || return 7
    }
    source "$0"
  `, fileURLToPath(new URL(script, root))], { env, cwd: new URL("../", import.meta.url), encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.stderr.match(/^LIST$/gm)?.length, 1, result.stderr);
  return { status: result.status, runs: [...result.stdout.matchAll(/^RUN (.+)$/gm)].map(([, name]) => name) };
}

export async function assertReviewSqlRunner(script, target, previous) {
  const workflow = await read(".github/workflows/ci.yml");
  const step = workflow.split("- name: Run shared prepared resource SQL regressions")[1]?.split("\n      - name:")[0] ?? "";
  assert.match(step, /CYANREX_TEST_DATABASE_URL:/);
  assert.ok(step.includes(previous + " && bash " + script));
  assert.equal(workflow.split(script).length, 2);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes(script.slice("scripts/".length)), file);

  const source = await read(script);
  assert.match(source, /set -euo pipefail/);
  const helper = await read("scripts/lib/review-sql.sh");
  assert.doesNotMatch(source + helper, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  const selected = [...source.matchAll(/^  ((?:\w+::)*postgres_\w+)\b/gm)].map(([, name]) => name);
  const cases = await ignoredTests("engine/tests/" + target + ".rs");
  assert.ok(selected.length > 1);
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual([...selected].sort(), [...cases].sort());

  const run = (names, failAt) => simulate(script, target, names, failAt);
  assert.deepEqual(run([...cases].reverse()), { status: 0, runs: selected });
  assert.deepEqual(run(cases, "inventory"), { status: 8, runs: [] });
  for (const names of [[], cases.slice(1), [...cases, "extra"], [...cases.slice(0, -1), "renamed"],
    [...cases.slice(0, -1), cases[0]]]) {
    const mismatch = run(names);
    assert.notEqual(mismatch.status, 0, "unexpected inventory accepted: " + names.join(", "));
    assert.deepEqual(mismatch.runs, []);
  }
  assert.deepEqual(run(cases, selected[1]), { status: 7, runs: selected.slice(0, 2) });
  assert.deepEqual(run(cases, selected.at(-1)), { status: 7, runs: selected });
  return selected;
}
