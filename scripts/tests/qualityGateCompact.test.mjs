import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const compact = {
  CARGO_PROFILE_DEV_DEBUG: "0",
  CARGO_PROFILE_TEST_DEBUG: "0",
  CARGO_PROFILE_DEV_STRIP: "symbols",
  CARGO_PROFILE_TEST_STRIP: "symbols",
  CARGO_BUILD_JOBS: "2",
  CARGO_INCREMENTAL: "0",
};

function mockGate(t) {
  const root = mkdtempSync(path.join(tmpdir(), "cyanrex-gate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["scripts", "bin", "frontend"]) mkdirSync(path.join(root, dir));
  const gate = path.join(root, "scripts/quality-gate.sh");
  copyFileSync(new URL("../quality-gate.sh", import.meta.url), gate);
  // Exercise the real option parser and dispatch without builds, installs or network access.
  const mock = `#!/bin/bash
printf 'call\\t%s %s' "\${0##*/}" "$*"
for name in "\${!CARGO_@}"; do printf '\\t%s=%s' "$name" "\${!name}"; done
printf '\\n'
if [[ "\${0##*/}" == cargo && "$1" == test && "$FAIL_TEST" == 1 ]]; then exit 42; fi
`;
  for (const file of [
    "bin/cargo", "bin/node", "bin/npm", "bin/npx", "scripts/check-file-lengths.sh",
    "scripts/check-version-sync.sh", "scripts/test-runner-agent-tools.sh",
    "scripts/test-distribution-tools.sh", "scripts/test-live-kernel-smoke.sh",
    "scripts/test-release-candidate.sh", "scripts/check-security-audit.sh",
  ]) writeFileSync(path.join(root, file), mock, { mode: 0o700 });

  return (args, env = {}, expectedStatus = 0) => {
    const result = spawnSync("bash", [gate, ...args], {
      cwd: root, encoding: "utf8", timeout: 10_000,
      env: { PATH: `${root}/bin:/usr/bin:/bin`, ...env },
    });
    assert.ifError(result.error);
    assert.equal(result.status, expectedStatus, result.stderr + result.stdout);
    return result.stdout.replaceAll(root, "<root>").split("\n")
      .filter(line => line.startsWith("call\t")).map(line => {
        const [, command, ...vars] = line.split("\t");
        return { command: command.trim(), env: Object.fromEntries(vars.map(pair => pair.split("="))) };
      });
  };
}

test("compact keeps every gate step and only changes the Rust test environment", t => {
  const run = mockGate(t);
  const normal = run([]);
  const small = run(["--compact"]);
  assert.ok(normal.every(call => Object.keys(call.env).length === 0));
  const cargoTest = "cargo test --manifest-path <root>/engine/Cargo.toml --locked";
  assert.ok(normal.some(call => call.command === cargoTest));
  assert.deepEqual(small, normal.map(call => call.command === cargoTest ? { ...call, env: compact } : call));
});

test("compact respects explicit Cargo settings and combines with permissions and install flags", t => {
  const run = mockGate(t);
  const overrides = {
    CARGO_PROFILE_DEV_DEBUG: "2", CARGO_PROFILE_TEST_DEBUG: "1",
    CARGO_PROFILE_DEV_STRIP: "none", CARGO_PROFILE_TEST_STRIP: "debuginfo",
    CARGO_BUILD_JOBS: "4", CARGO_INCREMENTAL: "1", CARGO_PROFILE_RELEASE_DEBUG: "1",
  };
  const args = ["--permissions-only", "--no-npm-install"];
  const calls = run([...args, "--compact"], overrides);
  assert.deepEqual(calls, run(args, overrides));
  assert.ok(calls.every(call => !call.command.startsWith("npm ci")));
  assert.ok(calls.some(call => call.command === "npm --prefix <root>/frontend run test:ui-permissions"));
  const command = "cargo test --manifest-path <root>/engine/Cargo.toml --test routes_tdd -- --nocapture";
  const partial = run(["--compact", ...args], { CARGO_BUILD_JOBS: "3" });
  assert.deepEqual(partial.filter(call => call.command.startsWith("cargo ")),
    [{ command, env: { ...compact, CARGO_BUILD_JOBS: "3" } }]);
});

test("backend gates report multiple test builds without cleaning or inspecting custom targets", t => {
  const run = mockGate(t);
  const inspect = "node <root>/scripts/inspect-test-builds.mjs --if-multiple";
  const calls = run(["--backend-only"]);
  const index = calls.findIndex(call => call.command === inspect);
  assert.ok(index > 0 && calls[index - 1].command.startsWith("cargo test "));
  assert.ok(calls.every(call => !call.command.startsWith("cargo clean")));
  assert.ok(run(["--backend-only"], { CARGO_TARGET_DIR: "/external" }).every(call => call.command !== inspect));
  assert.ok(run(["--frontend-only"]).every(call => call.command !== inspect));
  const failed = run(["--compact"], { FAIL_TEST: "1" }, 42);
  assert.ok(failed.at(-1).command.startsWith("cargo test "));
  assert.ok(failed.every(call => call.command !== inspect));
});
