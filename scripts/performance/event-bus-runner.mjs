import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { appendFile, chmod, copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir,
  rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareRuns, summarizeRuns, validateRun } from "./event-bus-results.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const profileFile = "scripts/perf-baseline/event-bus-release-profile.json";
const harnessFile = "engine/src/bin/event_bus_bench.rs";
const harnessDirectory = "engine/src/bin/event_bus_bench";
const memoryLimit = 512 * 1024 * 1024;
const timeouts = { command: 30000, build: 1200000, sample: 180000 };
const limits = { events: [1, 10000000], users: [1, 1024], concurrency: [1, 256],
  payload_size: [0, 65536], max_records: [50, 50000], broadcast_buffer: [1, 65536],
  runtime_workers: [1, 128], warmup_events: [0, 1000000], repeats: [3, 15] };
const overrides = { EVENTS: "events", USERS: "users", CONCURRENCY: "concurrency",
  PAYLOAD_SIZE: "payload_size", MAX_RECORDS: "max_records", WORKERS: "runtime_workers",
  REPEATS: "repeats", BASELINE_REF: "baseline_ref" };
const thresholdNames = { throughput: "MIN_THROUGHPUT_DELTA_PCT", p50: "MAX_P50_INCREASE_PCT",
  p95: "MAX_P95_INCREASE_PCT", p99: "MAX_P99_INCREASE_PCT" };
const releaseProfile = { OPT_LEVEL: "3", DEBUG: "0", DEBUG_ASSERTIONS: "false",
  OVERFLOW_CHECKS: "false", LTO: "false", CODEGEN_UNITS: "16", INCREMENTAL: "false",
  PANIC: "unwind", STRIP: "none" };

export function loadConfig(profile, environment) {
  if (Object.hasOwn(environment, "CYANREX_BENCH_BASELINE_JSON"))
    throw Error("CYANREX_BENCH_BASELINE_JSON is legacy; paired release runs require a source baseline ref");
  if (profile?.version !== 1) throw Error("unsupported event-bus performance profile version");
  const config = Object.fromEntries([...Object.keys(limits), "baseline_ref"].map(key => [key, profile[key]]));
  for (const [name, key] of Object.entries(overrides)) {
    if (Object.hasOwn(environment, `CYANREX_BENCH_${name}`)) config[key] = environment[`CYANREX_BENCH_${name}`];
  }
  for (const [key, [min, max]] of Object.entries(limits)) {
    const value = config[key];
    if ((typeof value !== "number" && (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)))
      || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`invalid ${key}: expected an integer from ${min} to ${max}`);
    config[key] = Number(value);
  }
  if (typeof config.baseline_ref !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._/@+-]{0,254}$/.test(config.baseline_ref))
    throw Error("invalid baseline_ref: use an existing local ref or commit ID");
  if (config.concurrency > config.events) throw Error("concurrency cannot exceed measured events");
  config.prefill_per_user = config.max_records;
  config.retained_payload_bytes = config.users * config.max_records * config.payload_size;
  config.estimated_memory_bytes = (config.users * config.max_records + config.concurrency)
    * (config.payload_size + 512) + config.events * 16;
  if (config.retained_payload_bytes > memoryLimit || config.estimated_memory_bytes > memoryLimit)
    throw Error("retained history and measurement memory exceed the 512 MiB estimate limit");
  config.thresholds = {};
  for (const [key, suffix] of Object.entries(thresholdNames)) {
    const value = environment[`CYANREX_BENCH_${suffix}`] ?? profile.thresholds?.[key];
    if ((typeof value !== "number" && (typeof value !== "string" || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)))
      || !Number.isFinite(Number(value)) || Number(value) < (key === "throughput" ? -100 : 0) || Number(value) > 1000)
      throw Error(`invalid ${key} regression threshold`);
    config.thresholds[key] = Number(value);
  }
  if (environment.CYANREX_BENCH_OFFLINE !== undefined && !["0", "1"].includes(environment.CYANREX_BENCH_OFFLINE))
    throw Error("CYANREX_BENCH_OFFLINE must be 0 or 1");
  config.offline = environment.CYANREX_BENCH_OFFLINE === "1";
  return config;
}

export function sanitizedEnvironment(environment, config, targetDirectory) {
  const env = { ...environment };
  for (const name of Object.keys(env)) {
    if (name.startsWith("PG") || name.startsWith("POSTGRES") || name.startsWith("CARGO_PROFILE_")
      || ["DATABASE_URL", "CYANREX_TEST_DATABASE_URL", "CYANREX_BENCH_DATABASE_URL", "CYANREX_DB_FALLBACK",
        "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_RUSTFLAGS", "RUSTDOCFLAGS",
        "RUSTC", "RUSTDOC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET"].includes(name)) delete env[name];
  }
  for (const [name, value] of Object.entries(releaseProfile)) env[`CARGO_PROFILE_RELEASE_${name}`] = value;
  return { ...env, RUSTC: "rustc", RUSTDOC: "rustdoc", RUSTFLAGS: "", CARGO_ENCODED_RUSTFLAGS: "",
    CARGO_INCREMENTAL: "0", CARGO_TARGET_DIR: targetDirectory,
    CARGO_BUILD_BUILD_DIR: path.join(targetDirectory, "build"), CARGO_TERM_COLOR: "never",
    TOKIO_WORKER_THREADS: String(config.runtime_workers) };
}

export async function createOutputDirectory(output) {
  await mkdir(path.dirname(output), { recursive: true });
  try { await mkdir(output, { mode: 0o700 }); }
  catch (error) {
    if (error.code === "EEXIST") throw Error("output already exists; refusing to overwrite a previous report");
    throw Error("cannot create the new output directory");
  }
}

// Errors deliberately omit child output and environment, including on spawn failures.
export function runCommand(program, args, { cwd, env, timeout = timeouts.command,
  maxBuffer = 16 * 1024 * 1024, label = "subprocess", logFile } = {}) {
  return new Promise((resolve, reject) => {
    const grouped = process.platform !== "win32";
    const child = spawn(program, args, { cwd, env, detached: grouped, stdio: ["ignore", "pipe", "pipe"] });
    const stdout = [], stderr = [];
    let size = 0, failure;
    const stop = reason => {
      failure ??= reason;
      try {
        if (grouped) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch { /* The child may already have exited. */ }
    };
    const timer = setTimeout(() => stop("timeout"), timeout);
    const collect = target => data => {
      size += data.length;
      if (size > maxBuffer) stop("output exceeded limit");
      else target.push(data);
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    child.on("error", () => { failure ??= "could not start"; });
    child.on("close", async (code, signal) => {
      clearTimeout(timer);
      if (logFile) {
        try {
          await writeFile(logFile, Buffer.concat([...stdout, Buffer.from("\n--- stderr ---\n"), ...stderr]),
            { flag: "wx", mode: 0o600 });
        } catch {
          reject(Error(`${label} failed: could not save its private diagnostic log`));
          return;
        }
      }
      if (failure || signal || code !== 0)
        reject(Error(`${label} failed: ${failure || (signal ? `signal ${signal}` : `exit ${code}`)}`));
      else resolve({ stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
    });
  });
}

export function parseBenchmarkOutput(stdout) {
  let result;
  try { result = JSON.parse(stdout.trim().split("\n").at(-1)); }
  catch { throw Error("benchmark did not finish with valid JSON"); }
  if (!result || typeof result !== "object" || Array.isArray(result)) throw Error("missing benchmark JSON result");
  return result;
}

export function parseCargoExecutable(stdout, manifest) {
  let messages;
  try { messages = stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line)); }
  catch { throw Error("release build did not return valid Cargo artifact JSON"); }
  const artifacts = messages.filter(item => item.reason === "compiler-artifact"
    && item.manifest_path === manifest && item.target?.name === "event_bus_bench"
    && item.target.kind?.includes("bin") && typeof item.executable === "string");
  if (artifacts.length !== 1) throw Error("release build did not identify exactly one benchmark executable");
  const artifact = artifacts[0];
  if (artifact.fresh !== false) throw Error("isolated release build unexpectedly reused a cached benchmark artifact (fresh must be false)");
  if (artifact.profile?.opt_level !== "3" || artifact.profile.debug_assertions !== false
    || ![0, null].includes(artifact.profile.debuginfo)) throw Error("unexpected release artifact optimization profile");
  return artifact.executable;
}

export async function createBuildDirectories(targetBase) {
  await mkdir(targetBase, { recursive: true });
  const directory = await mkdtemp(path.join(targetBase, "event-bus-paired-"));
  const targets = { root: directory, baseline: path.join(directory, "baseline"), current: path.join(directory, "current") };
  try {
    for (const phase of ["baseline", "current"]) await mkdir(targets[phase], { mode: 0o700 });
    return targets;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function buildBenchmark({ phase, source, output, targetDirectory, environment, config }, command) {
  if ((await readdir(targetDirectory)).length !== 0)
    throw Error("benchmark phase requires an initially empty target directory; refusing cache reuse");
  const manifest = path.join(source, "engine/Cargo.toml");
  const buildArgs = ["build", "--manifest-path", manifest, "--release", "--locked",
    "--bin", "event_bus_bench", "--message-format=json"];
  if (config.offline) buildArgs.push("--offline");
  const buildOutput = await command("cargo", buildArgs, { timeout: timeouts.build, label: `build ${phase}`,
    env: sanitizedEnvironment(environment, config, targetDirectory), logFile: path.join(output, `build-${phase}.log`) });
  const artifact = parseCargoExecutable(buildOutput, manifest);
  const artifactRelative = path.relative(targetDirectory, artifact);
  if (!artifactRelative || artifactRelative === ".." || artifactRelative.startsWith(`..${path.sep}`) || path.isAbsolute(artifactRelative))
    throw Error("benchmark artifact must be within its own isolated phase target directory");
  const binary = path.join(output, "bin", `${phase}-event-bus-bench${process.platform === "win32" ? ".exe" : ""}`);
  await copyFile(artifact, binary, constants.COPYFILE_EXCL);
  await chmod(binary, 0o500);
  return { binary, sha256: await hashFile(binary), cargo_artifact_fresh: false };
}

export function assertSameInputs(before, after) {
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error("benchmark inputs changed during the comparison");
}

async function hashFile(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function filesWithin(directory) {
  const files = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesWithin(file));
    else if (entry.isFile()) files.push(file);
    else throw Error("benchmark source must contain only regular files and directories");
  }
  return files;
}

async function snapshotTree(directory) {
  const hashes = {};
  for (const file of await filesWithin(directory)) hashes[path.relative(directory, file)] = await hashFile(file);
  return hashes;
}

async function snapshotInputs(command) {
  const tracked = (await command("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "engine"]))
    .split("\0").filter(Boolean);
  const files = new Set([...tracked, profileFile, "scripts/check-event-bus-performance.mjs",
    ...(await filesWithin(path.join(root, "scripts/performance"))).map(file => path.relative(root, file))]);
  for (const file of [".cargo/config", ".cargo/config.toml", "rust-toolchain", "rust-toolchain.toml"]) {
    try { await lstat(path.join(root, file)); files.add(file); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const hashes = {};
  for (const file of [...files].sort()) {
    let info;
    try { info = await lstat(path.join(root, file)); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      hashes[file] = null;
      continue;
    }
    if (!info.isFile()) throw Error("benchmark source must be regular files");
    hashes[file] = await hashFile(path.join(root, file));
  }
  return { commit: await command("git", ["rev-parse", "--verify", "HEAD^{commit}"]),
    status: await command("git", ["status", "--porcelain", "--untracked-files=all", "--", "engine",
      profileFile, "scripts/check-event-bus-performance.mjs", "scripts/performance"]), files: hashes };
}

function benchmarkArguments(config, label) {
  return ["--events", String(config.events), "--users", String(config.users),
    "--concurrency", String(config.concurrency), "--payload-size", String(config.payload_size),
    "--max-records", String(config.max_records), "--broadcast-buffer", String(config.broadcast_buffer),
    "--policy", "drop_oldest", "--require-memory", "--prefill", String(config.prefill_per_user),
    "--warmup-events", String(config.warmup_events), "--json", "--label", label];
}

function hostMetadata() {
  return { os: os.platform(), os_version: os.version(), kernel: os.release(), architecture: os.arch(),
    cpu_models: [...new Set(os.cpus().map(cpu => cpu.model))], logical_cpus: os.cpus().length,
    available_parallelism: os.availableParallelism(), total_memory_bytes: os.totalmem(), node: process.version,
    runner_image: { os: process.env.ImageOS ?? null, version: process.env.ImageVersion ?? null } };
}

async function checkBinaries(binaries, hashes) {
  for (const phase of Object.keys(binaries)) {
    if (await hashFile(binaries[phase]) !== hashes[phase]) throw Error("frozen benchmark binary changed");
  }
}

export async function runPerformanceCheck(args, environment = process.env) {
  if (args.length !== 1 || !args[0] || args[0].startsWith("--"))
    throw Error("Usage: node scripts/check-event-bus-performance.mjs <new-output-directory>");
  const output = path.resolve(args[0]);
  const relativeOutput = path.relative(root, output);
  if (!relativeOutput || ["engine", ".git", "scripts"].some(part => relativeOutput === part || relativeOutput.startsWith(`${part}${path.sep}`)))
    throw Error("output directory must be outside source directories (for example .run/perf/<new-name>)");
  const config = loadConfig(JSON.parse(await readFile(path.join(root, profileFile), "utf8")), environment);
  const target = path.resolve(root, environment.CARGO_TARGET_DIR || "engine/target");
  const env = sanitizedEnvironment(environment, config, target);
  const command = async (program, commandArgs, options = {}) =>
    (await runCommand(program, commandArgs, { cwd: root, env, ...options })).stdout.trim();
  const commit = await command("git", ["rev-parse", "--verify", "--end-of-options", `${config.baseline_ref}^{commit}`],
    { label: "resolve existing baseline ref (no fetch is attempted)" });
  if (!/^[a-f0-9]{40,64}$/.test(commit)) throw Error("baseline ref did not resolve to a commit");
  await createOutputDirectory(output);
  const report = { version: 1, complete: false, passed: false, config, thresholds: config.thresholds,
    metadata: { started_at: new Date().toISOString(), host: hostMetadata(), release_profile: releaseProfile,
      timeouts_ms: timeouts, backend: "memory", subscribers: 0, baseline_ref: config.baseline_ref,
      baseline_commit: commit, sampling_order: "alternating baseline/current then current/baseline per pair",
      scope: "Same release compiler, harness and fixed runtime; full per-user history before warmup and each measured run. Per-run percentiles are summarized, never pooled." }, samples: [] };
  const save = () => writeFile(path.join(output, "result.json"), JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  let temporary, buildDirectories;
  try {
    const initial = await snapshotInputs(command);
    report.metadata.candidate_commit = initial.commit;
    report.metadata.candidate_status = await command("git", ["status", "--porcelain", "--untracked-files=all"]);
    report.metadata.candidate_dirty = Boolean(report.metadata.candidate_status);
    report.metadata.candidate_input_status = initial.status;
    report.metadata.source_sha256 = initial.files;
    report.metadata.harness_sha256 = Object.fromEntries(Object.entries(initial.files)
      .filter(([file]) => file === harnessFile || file.startsWith(`${harnessDirectory}/`)));
    const rustc = await command("rustc", ["--version", "--verbose"], { label: "identify Rust compiler" });
    report.metadata.rustc = rustc;
    report.metadata.cargo = await command("cargo", ["--version"], { label: "identify Cargo" });
    await save();
    temporary = await mkdtemp(path.join(os.tmpdir(), "cyanrex-event-bus-"));
    const archive = path.join(temporary, "baseline.tar");
    await command("git", ["archive", "--format=tar", "--prefix=baseline/", "--output", archive, commit, "engine"],
      { label: "archive baseline source" });
    await command("tar", ["--extract", "--file", archive, "--directory", temporary, "--no-same-owner"],
      { label: "extract baseline source" });
    const baselineRoot = path.join(temporary, "baseline");
    const baselineHarness = path.join(baselineRoot, harnessDirectory);
    await rm(baselineHarness, { recursive: true, force: true });
    await copyFile(path.join(root, harnessFile), path.join(baselineRoot, harnessFile));
    await cp(path.join(root, harnessDirectory), baselineHarness, { recursive: true, errorOnExist: true });
    for (const [file, hash] of Object.entries(report.metadata.harness_sha256)) {
      if (await hashFile(path.join(baselineRoot, file)) !== hash) throw Error("baseline measurement harness copy changed");
    }
    const baselineEngine = path.join(baselineRoot, "engine");
    const baselineSources = await snapshotTree(baselineEngine);
    report.metadata.baseline_source_sha256 = baselineSources;
    const checkInputs = async () => {
      assertSameInputs(initial, await snapshotInputs(command));
      assertSameInputs(baselineSources, await snapshotTree(baselineEngine));
    };
    await checkInputs();
    await mkdir(path.join(output, "bin"), { mode: 0o700 });
    await mkdir(path.join(output, "samples"), { mode: 0o700 });
    await writeFile(path.join(output, "samples.jsonl"), "", { flag: "wx", mode: 0o600 });
    buildDirectories = await createBuildDirectories(target);
    report.metadata.build_isolation = { strategy: "new empty per-phase Cargo target directories; no shared package artifacts",
      target_directories: { baseline: buildDirectories.baseline, current: buildDirectories.current },
      initial_targets_empty: true, cargo_artifact_fresh: {}, owned_build_directory_cleaned: false };
    await save();
    const binaries = {}, hashes = {};
    for (const [phase, source] of [["baseline", baselineRoot], ["current", root]]) {
      console.log(`[event-bus performance] building ${phase} with the fixed release profile`);
      if (await command("rustc", ["--version", "--verbose"]) !== rustc) throw Error("Rust compiler changed before build");
      const built = await buildBenchmark({ phase, source, output, targetDirectory: buildDirectories[phase],
        environment, config }, command);
      binaries[phase] = built.binary;
      hashes[phase] = built.sha256;
      report.metadata.build_isolation.cargo_artifact_fresh[phase] = built.cargo_artifact_fresh;
      await checkInputs();
    }
    report.metadata.binary_sha256 = hashes;
    await save();
    for (let pair = 1; pair <= config.repeats; pair++) {
      const phases = pair % 2 ? ["baseline", "current"] : ["current", "baseline"];
      for (const [order, phase] of phases.entries()) {
        await checkInputs();
        await checkBinaries(binaries, hashes);
        const label = `${pair}-${phase}`;
        const startedAt = new Date().toISOString(), loadBefore = os.loadavg();
        const stdout = await command(binaries[phase], benchmarkArguments(config, label),
          { timeout: timeouts.sample, maxBuffer: 1024 * 1024, label: `measurement ${label}` });
        const result = parseBenchmarkOutput(stdout);
        validateRun(result, config);
        if (result.label !== label) throw Error("benchmark result label mismatch");
        const sample = { pair, order: order + 1, phase, started_at: startedAt,
          finished_at: new Date().toISOString(), load_before: loadBefore, load_after: os.loadavg(), result };
        await writeFile(path.join(output, "samples", `${label}.json`), JSON.stringify(result) + "\n", { flag: "wx", mode: 0o600 });
        await appendFile(path.join(output, "samples.jsonl"), JSON.stringify(sample) + "\n");
        report.samples.push(sample);
        await save();
        console.log(`[event-bus performance ${pair}/${config.repeats}] ${phase}: p50=${result.p50_publish_latency_ms.toFixed(6)}ms throughput=${result.throughput.toFixed(2)}/s`);
      }
    }
    await checkInputs();
    await checkBinaries(binaries, hashes);
    if (await command("rustc", ["--version", "--verbose"]) !== rustc) throw Error("Rust compiler changed during comparison");
    report.summary = Object.fromEntries(["baseline", "current"].map(phase => [phase,
      summarizeRuns(report.samples.filter(sample => sample.phase === phase).map(sample => sample.result), config)]));
    report.comparison = compareRuns(report.summary.baseline, report.summary.current, config.thresholds);
    report.complete = true;
    report.passed = report.comparison.passed;
    report.metadata.finished_at = new Date().toISOString();
    report.metadata.inputs_unchanged = true;
    await save();
    console.log(`[event-bus performance] ${report.passed ? "passed" : `failed: ${report.comparison.failures.join(", ")}`} (${path.join(output, "result.json")})`);
    return report;
  } catch (error) {
    report.error = error.message;
    report.metadata.finished_at = new Date().toISOString();
    await save();
    throw error;
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
    if (buildDirectories) {
      await rm(buildDirectories.root, { recursive: true, force: true });
      report.metadata.build_isolation.owned_build_directory_cleaned = true;
      await save();
    }
  }
}
