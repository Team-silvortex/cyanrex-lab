import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const indexer = join(root, "scripts/index-rust-ci-tests.mjs");
const library = join(root, "scripts/lib/ignored-tests.sh");
const read = file => readFile(join(root, file), "utf8");

test("only the Rust job shares the measured dev profile between tests and browser builds", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  const engine = workflow.split("\n  engine:\n")[1].split("\n  frontend:\n")[0];
  const install = "mkdir .cargo && cp .github/rust-ci.toml .cargo/config.toml";
  assert.ok(engine.includes(install));
  assert.ok(engine.indexOf(install) < engine.indexOf("Swatinem/rust-cache"));
  assert.equal(workflow.split(".github/rust-ci.toml").length, 2);
  const config = (await read(".github/rust-ci.toml")).split("\n").filter(line => line && !line.startsWith("#"));
  assert.deepEqual(config, [
    "[profile.dev]", 'debug = "line-tables-only"',
    "[profile.dev.package.argon2]", "opt-level = 3",
    "[profile.dev.package.sha2]", "opt-level = 3",
    "[profile.dev.package.sqlx-postgres]", "opt-level = 3",
  ]);
});

test("the engine indexes after the default tests and routes each SQL selector through the runner", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  const engine = workflow.split("\n  engine:\n")[1].split("\n  frontend:\n")[0];
  const build = engine.indexOf("run: cargo test --manifest-path engine/Cargo.toml --locked\n");
  const index = engine.indexOf("run: node scripts/index-rust-ci-tests.mjs");
  assert.ok(build > 0 && index > build && index < engine.indexOf("bash scripts/test-utc-timestamp-postgres.sh"));
  assert.equal(engine.match(/index-rust-ci-tests\.mjs/g).length, 1);
  const steps = engine.split("      - name: ").filter(step => step.includes("CYANREX_TEST_DATABASE_URL:"));
  assert.ok(steps.length >= 25);
  for (const step of steps) {
    if (step.includes("--ignored")) {
      assert.match(step, /source scripts\/lib\/ignored-tests\.sh/);
      assert.match(step, /run_ignored_test --locked/);
      assert.doesNotMatch(step, /\bcargo test /);
    }
    for (const [, script] of step.matchAll(/bash (scripts\/test-[\w-]+\.sh)/g)) {
      if (script === "scripts/test-platform-browser-ci.sh") continue;
      const entry = await read(script);
      assert.match(entry, /source scripts\/lib\/(?:ignored-tests|review-sql)\.sh/, script);
      assert.match(entry, /run_ignored_test --locked|run_review_sql_tests /, script);
      assert.doesNotMatch(entry, /\bcargo test /, script);
    }
  }
});

async function fixture(t, layout = "deps") {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), "rust ci-")));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const debug = join(cwd, "engine/target/debug");
  const manifest = join(cwd, "engine/Cargo.toml");
  await mkdir(debug, { recursive: true });
  await writeFile(manifest, "");
  const calls = join(cwd, "trace");
  const env = {
    PATH: cwd + ":" + process.env.PATH, GITHUB_ENV: join(cwd, "env"), RUNNER_TEMP: cwd,
    EVENTS: join(cwd, "events"), CALLS: calls, CYANREX_TEST_DATABASE_URL: "private-placeholder",
  };
  await writeFile(env.GITHUB_ENV, "");
  await writeFile(calls, "");
  await writeFile(join(cwd, "cargo"), [
    "#!/bin/bash", 'echo "cargo $*" >> "$CALLS"',
    'if [[ "$*" == *"--no-run"* ]]; then cat "$EVENTS"; exit "$CARGO_STATUS"; fi',
    'exit 37',
  ].join("\n"), { mode: 0o700 });
  const artifact = (name, kind, hash = "0123456789abcdef") => ({
    reason: "compiler-artifact", manifest_path: manifest, fresh: true, target: { name, kind: [kind] },
    profile: { test: true },
    executable: join(debug, layout === "deps" ? "deps" : `build/cyanrex-engine/${hash}/out`, `${name}-${hash}`),
  });
  const lib = artifact("cyanrex_engine", "lib", "20063676290cf6a9");
  const target = artifact("notes_tdd", "test", "3d5233cb49212d4e");
  for (const { executable } of [target, lib]) {
    await mkdir(dirname(executable), { recursive: true });
    await writeFile(executable, [
      "#!/bin/bash", '[[ "$PWD" == "$RUNNER_TEMP/engine" && "$CYANREX_TEST_DATABASE_URL" == private-placeholder ]] || exit 42',
      'printf "%s %s %s\\n" "$$" "$0" "$*" >> "$CALLS"',
      'if [[ "$*" == *--list ]]; then echo "${1}${LIST_SUFFIX}: test"; exit "$LIST_STATUS"; fi',
      'exit "$RUN_STATUS"',
    ].join("\n"), { mode: 0o700 });
  }
  const finished = { reason: "build-finished", success: true };
  function execute(program, args, options = {}) {
    const run = spawnSync(program, args, { cwd, encoding: "utf8", timeout: 10000,
      env: { ...env, CARGO_STATUS: "0", LIST_STATUS: "0", RUN_STATUS: "0", ...options } });
    assert.ifError(run.error);
    assert.doesNotMatch(run.stdout + run.stderr, /private-placeholder/);
    return run;
  }
  async function prepare(events = [lib, target, finished], options) {
    await writeFile(env.EVENTS, events.map(value => typeof value === "string" ? value : JSON.stringify(value)).join("\n") + "\n");
    return execute(process.execPath, [indexer], options);
  }
  const published = () => readFile(env.GITHUB_ENV, "utf8");
  const log = () => readFile(calls, "utf8");
  const run = (args, options) => execute("bash", ["-euo", "pipefail", "-c",
    'source "$0"; run_ignored_test "$@"', library, ...args.split(" ")], options);
  async function activate() {
    const result = await prepare([lib, { ...target, fresh: false }, artifact("bin", "bin"), finished]);
    assert.equal(result.status, 0, result.stderr);
    const publishedPath = (await published()).match(/^CYANREX_CI_TEST_INDEX=(.+)\n$/)?.[1];
    assert.ok(publishedPath?.startsWith(cwd + "/"));
    return { CYANREX_CI_TEST_INDEX: publishedPath };
  }
  return { prepare, activate, published, log, run, lib, target, finished, cwd, debug, execute };
}

for (const layout of ["deps", "build"]) {
  test(`Cargo ${layout} artifacts are indexed and used for both lib and integration list/exact`, async t => {
    const { activate, debug, lib, target, run, log } = await fixture(t, layout);
    const env = await activate();
    const expected = [];
    for (const [key, selector, artifact] of [
      ["lib", "--lib", lib], ["test-notes_tdd", "--test notes_tdd", target],
    ]) {
      const entry = await readFile(join(env.CYANREX_CI_TEST_INDEX, key), "utf8");
      assert.equal(entry, relative(debug, artifact.executable) + "\n");
      for (const flag of ["--list", "--exact"]) {
        const result = run(`--locked ${selector} suite::notes -- --ignored ${flag}`, env);
        assert.equal(result.status, 0, result.stderr);
        expected.push(`${artifact.executable} suite::notes --ignored ${flag}`);
      }
    }
    assert.deepEqual((await log()).trim().split("\n").slice(1).map(line => line.replace(/^\d+ /, "")), expected);
  });
}

async function mismatchedBuildPaths(lib, target) {
  const wrongHash = join(dirname(lib.executable), basename(target.executable));
  const wrongPackage = target.executable.replace("/build/cyanrex-engine/", "/build/other/");
  await mkdir(dirname(wrongPackage), { recursive: true });
  await copyFile(target.executable, wrongPackage);
  await copyFile(target.executable, wrongHash);
  return [lib.executable, wrongHash, wrongPackage];
}

test("Cargo build paths must match the reported package, target and output directory hash", async t => {
  const { prepare, published, lib, target, finished } = await fixture(t, "build");
  const paths = await mismatchedBuildPaths(lib, target);
  for (const executable of [...paths, target.executable.replace("/out/", "/out/./")]) {
    assert.notEqual((await prepare([lib, { ...target, executable }, finished])).status, 0, executable);
    assert.equal(await published(), "");
  }
});

test("an invalid or missing indexed build artifact never runs a different executable", async t => {
  const { activate, debug, lib, target, run, log } = await fixture(t, "build");
  const env = await activate();
  const entry = join(env.CYANREX_CI_TEST_INDEX, "test-notes_tdd");
  const args = "--locked --test notes_tdd suite::notes -- --ignored --exact";
  const before = await log();
  const valid = relative(debug, target.executable);
  const paths = await mismatchedBuildPaths(lib, target);
  await mkdir(join(debug, "deps"));
  await copyFile(target.executable, join(debug, "deps", basename(target.executable)));
  for (const path of [...paths.map(path => relative(debug, path)), "deps/../" + valid, target.executable]) {
    await writeFile(entry, path + "\n");
    assert.notEqual(run(args, env).status, 0, path);
  }
  await rm(entry);
  assert.notEqual(run(args, env).status, 0, "missing index entry");
  await writeFile(entry, valid + "\n");
  const out = dirname(target.executable);
  await rename(out, join(debug, "moved"));
  assert.notEqual(run(args, env).status, 0, "missing executable with a stale deps copy");
  await symlink(join(debug, "moved"), out);
  assert.notEqual(run(args, env).status, 0, "symlinked output directory");
  assert.equal(await log(), before);
});

test("direct runs keep package cwd, flags, inventory, inherited fixture and process isolation", async t => {
  const { activate, run, log } = await fixture(t);
  const env = await activate();
  const individual = "--locked --test notes_tdd suite::notes -- --ignored ";
  const list = run(individual + "--list", env);
  assert.equal(list.status, 0, list.stderr);
  assert.equal(list.stdout, "suite::notes: test\n");
  assert.equal(run(individual + "--exact", env).status, 0);
  assert.equal(run("--locked --lib suite::notes -- --ignored --exact --nocapture", env).status, 0);
  assert.equal(run("--locked --test notes_tdd -- --ignored --list", env).status, 0);
  assert.equal(run(individual + "--list", { ...env, LIST_STATUS: "8" }).status, 8);
  assert.equal(run(individual + "--exact", { ...env, RUN_STATUS: "7" }).status, 7);
  const [build, ...trace] = (await log()).trim().split("\n");
  assert.match(build, /^cargo test --manifest-path engine\/Cargo.toml --locked --no-run --message-format=json-render-diagnostics$/);
  assert.equal(new Set(trace.map(line => line.split(" ")[0])).size, 6);
  assert.deepEqual(trace.map(line => line.replace(/^\d+ .*\/(\w+)-[0-9a-f]+ /, "$1 ")), [
    "notes_tdd suite::notes --ignored --list", "notes_tdd suite::notes --ignored --exact",
    "cyanrex_engine suite::notes --ignored --exact --nocapture", "notes_tdd --ignored --list",
    "notes_tdd suite::notes --ignored --list", "notes_tdd suite::notes --ignored --exact",
  ]);
});

test("an actual indexed SQL script stops on a missing name, a failed list pipe or a failed exact case", async t => {
  const { activate, cwd, execute, log } = await fixture(t);
  const entry = "scripts/test-prepared-resource-sql.sh";
  await mkdir(join(cwd, "scripts/lib"), { recursive: true });
  await copyFile(library, join(cwd, "scripts/lib/ignored-tests.sh"));
  await copyFile(join(root, entry), join(cwd, entry));
  const env = await activate();
  for (const [overrides, expected, calls] of [
    [{ LIST_SUFFIX: "_unrelated" }, 1, 1],
    [{ LIST_STATUS: "8" }, 8, 1],
    [{ RUN_STATUS: "7" }, 7, 2],
    [{}, 0, 4],
  ]) {
    const before = await log();
    const result = execute("bash", [entry], { ...env, ...overrides });
    assert.equal(result.status, expected, result.stderr);
    const observed = (await log()).slice(before.length).trim().split("\n");
    assert.equal(observed.length, calls);
    assert.doesNotMatch(observed.join("\n"), /cargo /);
  }
});

test("an absent index keeps Cargo for local calls, an incomplete CI selection fails closed", async t => {
  const { run, activate, log, target } = await fixture(t);
  const args = "--locked --test notes_tdd suite::notes -- --ignored --exact";
  assert.equal(run(args).status, 37);
  assert.equal(await log(), "cargo test --manifest-path engine/Cargo.toml " + args + "\n");
  const env = await activate();
  const before = await log();
  for (const invalid of [
    args.replace("notes_tdd", "missing"), args.replace("notes_tdd", "../notes_tdd"),
    args.replace("--locked ", ""), args.replace("suite::notes ", ""), args.replace("--ignored ", ""),
    args.replace("--exact", "--include-ignored"), args + " --skip", args.replace("--test", "--bin"),
  ]) assert.notEqual(run(invalid, env).status, 0, invalid);
  assert.notEqual(run(args, { CYANREX_CI_TEST_INDEX: "" }).status, 0);
  await rm(target.executable);
  assert.notEqual(run(args, env).status, 0);
  assert.equal(await log(), before);
});

test("a partial, duplicate, malformed or failed build never publishes an index", async t => {
  const { prepare, published, target, lib, finished } = await fixture(t);
  for (const events of [
    [target, finished], [lib, finished], [lib, target], [lib, target, target, finished],
    [lib, target, { ...finished, success: false }], [lib, target, "not JSON", finished],
    [lib, { ...target, profile: { test: false } }, finished],
    [lib, { ...target, profile: { test: "false" } }, finished],
    [lib, { ...target, manifest_path: "/unrelated/Cargo.toml" }, finished],
    [lib, { ...target, executable: lib.executable }, finished],
    [lib, { ...target, executable: null }, finished],
  ]) {
    assert.notEqual((await prepare(events)).status, 0);
    assert.equal(await published(), "");
  }
  assert.notEqual((await prepare(undefined, { CARGO_STATUS: "1" })).status, 0);
  await chmod(target.executable, 0o600);
  assert.notEqual((await prepare()).status, 0);
  await rm(target.executable);
  await symlink(lib.executable, target.executable);
  assert.notEqual((await prepare()).status, 0);
  assert.equal(await published(), "");
});
