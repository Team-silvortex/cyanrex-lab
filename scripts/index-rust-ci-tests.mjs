// Run once on the native Linux CI worker, after the ordinary locked test suite.
// Never discover executables by globbing target/ or by trusting another build's index.
import { spawnSync } from "node:child_process";
import { accessSync, appendFileSync, constants, lstatSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

// Cargo reports the executable, including which layout it used. Never search
// the other layout if that exact artifact is missing.
function testEntry(debug, key, name, path) {
  const error = "Invalid Rust test executable for " + key;
  const file = typeof path === "string" ? basename(path) : "";
  const hash = file.slice(name.length + 1);
  check(file.startsWith(name + "-") && /^[0-9a-f]+$/.test(hash), error);
  const entry = [
    join("deps", file),
    join("build", "cyanrex-engine", hash, "out", file),
  ].find(candidate => join(debug, candidate) === path);
  check(entry && lstatSync(path).isFile() && realpathSync(path) === path, error);
  accessSync(path, constants.X_OK);
  return entry;
}

function testArtifacts(stdout) {
  const manifest = resolve("engine/Cargo.toml");
  const debug = resolve(process.env.CARGO_TARGET_DIR || "engine/target", "debug");
  const targets = new Map();
  let done = false;
  for (const line of stdout.trimEnd().split("\n")) {
    check(!done, "Unexpected output after Cargo finished");
    const event = JSON.parse(line);
    if (event.reason === "build-finished") {
      check(event.success === true, "Test build failed");
      done = true;
      continue;
    }
    if (event.reason !== "compiler-artifact" || event.manifest_path !== manifest || event.profile?.test !== true) continue;
    const { kind, name } = event.target;
    if (kind.length !== 1 || !["lib", "test"].includes(kind[0])) continue;
    const lib = kind[0] === "lib";
    check(/^\w+$/.test(name) && (!lib || name === "cyanrex_engine"), "Unexpected Rust target");
    const key = lib ? "lib" : "test-" + name;
    check(!targets.has(key), "Duplicate Rust test target " + key);
    targets.set(key, testEntry(debug, key, name, event.executable));
  }
  check(done && targets.has("lib") && targets.size > 1, "Incomplete Rust test build");
  return targets;
}

const { RUNNER_TEMP, GITHUB_ENV } = process.env;
check([RUNNER_TEMP, GITHUB_ENV].every(path => path && isAbsolute(path) && !/[\r\n]/.test(path)),
  "An explicit CI temporary directory and environment file are required");
const build = spawnSync("cargo", ["test", "--manifest-path", "engine/Cargo.toml", "--locked",
  "--no-run", "--message-format=json-render-diagnostics"], {
  stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
});
if (build.error) throw build.error;
check(build.status === 0, "Cargo did not finish building CI tests");
const targets = testArtifacts(build.stdout);
const index = mkdtempSync(join(RUNNER_TEMP, "cyanrex-rust-tests-"));
for (const [key, entry] of targets) {
  writeFileSync(join(index, key), entry + "\n", { flag: "wx", mode: 0o600 });
}
// Publish only after the complete index is available. It is never put in the Cargo cache.
appendFileSync(GITHUB_ENV, "CYANREX_CI_TEST_INDEX=" + index + "\n");
console.log("Indexed " + targets.size + " locked Rust test targets for this job.");
