import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createOutputDirectory, loadConfig, parseBenchmarkOutput, parseCargoExecutable, runCommand,
  sanitizedEnvironment, assertSameInputs, createBuildDirectories, buildBenchmark } from "../performance/event-bus-runner.mjs";

const profile = { version: 1, baseline_ref: "77ed225d366991a5f8862b82c58be8f22f10c695",
  events: 200000, users: 8, concurrency: 32, payload_size: 128, max_records: 20000,
  broadcast_buffer: 1024, runtime_workers: 4, warmup_events: 10000, repeats: 5,
  thresholds: { throughput: -5, p50: 15, p95: 20, p99: 30 } };

test("paired runner keeps release defaults, binds prefill to retention, and validates overrides", () => {
  const config = loadConfig(profile, {});
  assert.equal(config.prefill_per_user, 20000);
  assert.equal(config.runtime_workers, 4);
  assert.equal(config.repeats, 5);
  assert.deepEqual(config.thresholds, profile.thresholds);
  const custom = loadConfig(profile, { CYANREX_BENCH_EVENTS: "1000", CYANREX_BENCH_USERS: "2",
    CYANREX_BENCH_CONCURRENCY: "4", CYANREX_BENCH_PAYLOAD_SIZE: "0",
    CYANREX_BENCH_MAX_RECORDS: "50", CYANREX_BENCH_WORKERS: "2", CYANREX_BENCH_REPEATS: "3",
    CYANREX_BENCH_BASELINE_REF: "refs/tags/v0.6.8", CYANREX_BENCH_OFFLINE: "1",
    CYANREX_BENCH_MIN_THROUGHPUT_DELTA_PCT: "-2.5", CYANREX_BENCH_MAX_P50_INCREASE_PCT: "10" });
  assert.equal(custom.prefill_per_user, 50);
  assert.equal(custom.payload_size, 0);
  assert.equal(custom.offline, true);
  assert.equal(custom.baseline_ref, "refs/tags/v0.6.8");
  assert.deepEqual(custom.thresholds, { throughput: -2.5, p50: 10, p95: 20, p99: 30 });
  assert.equal(profile.max_records, 20000);
});

test("runner rejects invalid counts, excessive retained memory, legacy JSON and unsafe refs", () => {
  for (const value of ["", "1.5", "-1", "0", "NaN", "Infinity", "1e4", "10000001"])
    assert.throws(() => loadConfig(profile, { CYANREX_BENCH_EVENTS: value }), /events/i, value);
  for (const [name, value] of Object.entries({ USERS: "0", CONCURRENCY: "0", WORKERS: "0",
    REPEATS: "2", MAX_RECORDS: "49", PAYLOAD_SIZE: "65537", BASELINE_REF: "--all" }))
    assert.throws(() => loadConfig(profile, { [`CYANREX_BENCH_${name}`]: value }));
  assert.throws(() => loadConfig(profile, { CYANREX_BENCH_USERS: "1024" }), /memory|retained/i);
  assert.throws(() => loadConfig(profile, { CYANREX_BENCH_BASELINE_JSON: "" }), /legacy|BASELINE_JSON/);
  assert.throws(() => loadConfig(profile, { CYANREX_BENCH_BASELINE_REF: "postgres://private" }));
  assert.throws(() => loadConfig(profile, { CYANREX_BENCH_MAX_P50_INCREASE_PCT: "NaN" }));
  assert.throws(() => loadConfig({ ...profile, version: 99 }, {}), /version/i);
});

test("child environment removes database settings and fixes the optimization and worker profile", () => {
  const env = sanitizedEnvironment({ DATABASE_URL: "private", CYANREX_TEST_DATABASE_URL: "private",
    CYANREX_BENCH_DATABASE_URL: "private", PGHOST: "private", PGPASSWORD: "private",
    POSTGRES_PASSWORD: "private", TOKIO_WORKER_THREADS: "1000", RUSTFLAGS: "-C opt-level=0",
    CARGO_ENCODED_RUSTFLAGS: "-C\x1fopt-level=0", CARGO_PROFILE_RELEASE_OPT_LEVEL: "0",
    CARGO_BUILD_BUILD_DIR: "/shared-build-cache", RUSTUP_TOOLCHAIN: "1.100.1",
    RUSTC_WRAPPER: "unknown-wrapper", PATH: process.env.PATH }, loadConfig(profile, {}), "/tmp/target");
  for (const name of ["DATABASE_URL", "CYANREX_TEST_DATABASE_URL", "CYANREX_BENCH_DATABASE_URL",
    "PGHOST", "PGPASSWORD", "POSTGRES_PASSWORD", "RUSTC_WRAPPER"])
    assert.equal(env[name], undefined, name);
  assert.equal(env.TOKIO_WORKER_THREADS, "4");
  assert.equal(env.RUSTUP_TOOLCHAIN, "1.100.1");
  assert.equal(env.CARGO_PROFILE_RELEASE_OPT_LEVEL, "3");
  assert.equal(env.CARGO_PROFILE_RELEASE_DEBUG, "0");
  assert.equal(env.CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS, "false");
  assert.equal(env.CARGO_ENCODED_RUSTFLAGS, "");
  assert.equal(env.CARGO_TARGET_DIR, "/tmp/target");
  assert.equal(env.CARGO_BUILD_BUILD_DIR, "/tmp/target/build");
});

test("new output directories are exclusive and cannot overwrite an existing report or file", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cyanrex-runner-test-"));
  try {
    const output = path.join(temporary, "new", "report");
    await createOutputDirectory(output);
    await writeFile(path.join(output, "result.json"), "preserved");
    await assert.rejects(createOutputDirectory(output), /exist|overwrite/i);
    assert.equal(await readFile(path.join(output, "result.json"), "utf8"), "preserved");
    const file = path.join(temporary, "file");
    await writeFile(file, "preserved");
    await assert.rejects(createOutputDirectory(file));
    assert.equal(await readFile(file, "utf8"), "preserved");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("subprocess errors and timeouts fail once without exposing command output", async () => {
  const options = { cwd: process.cwd(), env: {}, timeout: 2000, label: "fixture" };
  const success = await runCommand("/bin/sh", ["-c", "printf ok"], options);
  assert.equal(success.stdout, "ok");
  await assert.rejects(runCommand("/bin/sh",
    ["-c", "printf private-postgres-url >&2; exit 7"], options), error =>
    /fixture.*7/.test(error.message) && !error.message.includes("private-postgres-url"));
  await assert.rejects(runCommand("/bin/sh", ["-c", "sleep 10"],
    { ...options, timeout: 30 }), /timeout/i);
  await assert.rejects(runCommand("/bin/sh", ["-c", "kill -TERM $$"], options), /SIGTERM/);
  await assert.rejects(runCommand("/bin/sh", ["-c", "printf '%10000s' x"],
    { ...options, maxBuffer: 100 }), /output.*limit/i);
});

test("JSON parsing and input guards cannot accept a missing result or changed source", () => {
  assert.deepEqual(parseBenchmarkOutput('bench result\n{"label":"1-baseline"}\n'), { label: "1-baseline" });
  for (const stdout of ["", "bench result\n", "{}\ntrailing", "null\n", "[]\n"])
    assert.throws(() => parseBenchmarkOutput(stdout), /JSON|result/);
  const before = { commit: "a", status: "", files: { "engine/src/lib.rs": "abc" } };
  assert.doesNotThrow(() => assertSameInputs(before, structuredClone(before)));
  assert.throws(() => assertSameInputs(before, { ...before, commit: "b" }), /inputs changed/);
  assert.throws(() => assertSameInputs(before, { ...before, files: {} }), /inputs changed/);
});

test("release build must identify a newly compiled matching Cargo executable and reject cache reuse", () => {
  const artifact = { reason: "compiler-artifact", manifest_path: "/tmp/source/engine/Cargo.toml",
    target: { name: "event_bus_bench", kind: ["bin"] },
    profile: { opt_level: "3", debuginfo: 0, debug_assertions: false },
    executable: "/tmp/target/release/event_bus_bench", fresh: false };
  const manifest = artifact.manifest_path;
  assert.equal(parseCargoExecutable(JSON.stringify(artifact), manifest), artifact.executable);
  assert.throws(() => parseCargoExecutable("", manifest), /executable|artifact/);
  assert.throws(() => parseCargoExecutable(JSON.stringify({ ...artifact, executable: null }), manifest));
  assert.throws(() => parseCargoExecutable(JSON.stringify(artifact), "/different/Cargo.toml"));
  assert.throws(() => parseCargoExecutable(JSON.stringify({ ...artifact,
    profile: { ...artifact.profile, opt_level: "0" } }), manifest), /release|profile/);
  assert.throws(() => parseCargoExecutable(JSON.stringify({ ...artifact, fresh: true }), manifest), /fresh|cache/);
  assert.throws(() => parseCargoExecutable(JSON.stringify({ ...artifact, fresh: undefined }), manifest), /fresh|cache/);
});

test("opt-in private build logs preserve local diagnostics without putting them in errors", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cyanrex-build-log-test-"));
  try {
    const logFile = path.join(temporary, "build.log");
    await assert.rejects(runCommand("/bin/sh", ["-c", "printf compiler-diagnostic >&2; exit 4"],
      { env: {}, logFile, label: "build fixture" }), error =>
      error.message.includes("exit 4") && !error.message.includes("compiler-diagnostic"));
    assert.match(await readFile(logFile, "utf8"), /compiler-diagnostic/);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("same-package different-source fixtures compile in empty private targets and freeze different binaries", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "cyanrex-build-isolation-test-"));
  let builds;
  try {
    const targetBase = path.join(temporary, "user-target");
    const output = path.join(temporary, "report");
    await mkdir(targetBase);
    await mkdir(path.join(output, "bin"), { recursive: true });
    await writeFile(path.join(targetBase, "existing-user-cache"), "preserve");
    builds = await createBuildDirectories(targetBase);
    assert.notEqual(builds.baseline, builds.current);
    assert.deepEqual(await readdir(builds.baseline), []);
    assert.deepEqual(await readdir(builds.current), []);
    const observedTargets = [];
    const fakeCargo = async (program, args, options) => {
      assert.equal(program, "cargo");
      const manifest = args[args.indexOf("--manifest-path") + 1];
      const target = options.env.CARGO_TARGET_DIR;
      assert.equal(options.env.CARGO_BUILD_BUILD_DIR, path.join(target, "build"));
      observedTargets.push(target);
      const executable = path.join(target, "release", "event_bus_bench");
      let fresh = true;
      try { await readFile(executable); }
      catch (error) {
        if (error.code !== "ENOENT") throw error;
        fresh = false;
        await mkdir(path.dirname(executable));
        await writeFile(executable, await readFile(path.join(path.dirname(manifest), "source.txt")));
      }
      return JSON.stringify({ reason: "compiler-artifact", manifest_path: manifest,
        package_id: "path+fixture#same-package@1.0.0", target: { name: "event_bus_bench", kind: ["bin"] },
        profile: { opt_level: "3", debuginfo: 0, debug_assertions: false }, executable, fresh });
    };
    const results = {};
    for (const phase of ["baseline", "current"]) {
      const source = path.join(temporary, phase);
      await mkdir(path.join(source, "engine"), { recursive: true });
      await writeFile(path.join(source, "engine", "Cargo.toml"), '[package]\nname="same-package"\nversion="1.0.0"\n');
      await writeFile(path.join(source, "engine", "source.txt"), `${phase} implementation`);
      results[phase] = await buildBenchmark({ phase, source, output, targetDirectory: builds[phase],
        environment: {}, config: loadConfig(profile, {}) }, fakeCargo);
    }
    assert.deepEqual(observedTargets, [builds.baseline, builds.current]);
    assert.notEqual(results.baseline.sha256, results.current.sha256);
    assert.equal(await readFile(results.baseline.binary, "utf8"), "baseline implementation");
    assert.equal(await readFile(results.current.binary, "utf8"), "current implementation");
    await assert.rejects(buildBenchmark({ phase: "reused", source: path.join(temporary, "current"),
      output, targetDirectory: builds.baseline, environment: {}, config: loadConfig(profile, {}) }, fakeCargo), /empty|reus/);
    await rm(builds.root, { recursive: true });
    builds = undefined;
    assert.equal(await readFile(path.join(targetBase, "existing-user-cache"), "utf8"), "preserve");
    assert.equal(await readFile(results.current.binary, "utf8"), "current implementation");
  } finally {
    if (builds) await rm(builds.root, { recursive: true, force: true });
    await rm(temporary, { recursive: true, force: true });
  }
});
