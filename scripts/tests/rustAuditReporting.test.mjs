import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const exec = promisify(execFile);
const script = new URL("../check-security-audit.sh", import.meta.url).pathname;
const canary = "synthetic-audit-private-extra-must-not-appear-19f3";

async function report(value, cargoExit = 0) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cyanrex-audit-report-"));
  try {
    const bin = path.join(directory, "bin");
    await mkdir(bin);
    const cargo = path.join(bin, "cargo");
    await writeFile(cargo, `#!${process.execPath}\nprocess.stdout.write(process.env.CYANREX_AUDIT_FIXTURE_JSON);\nprocess.exit(Number(process.env.CYANREX_AUDIT_FIXTURE_EXIT));\n`);
    await chmod(cargo, 0o700);
    try {
      const output = await exec("bash", [script], { env: { ...process.env,
        PATH: `${bin}:${process.env.PATH}`, CYANREX_AUDIT_FIXTURE_JSON: JSON.stringify(value),
        CYANREX_AUDIT_FIXTURE_EXIT: String(cargoExit),
      } });
      return { code: 0, ...output };
    } catch (error) {
      return { code: error.code, stdout: error.stdout, stderr: error.stderr };
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test("zero vulnerabilities still reports all informational warning categories without dumping report extras", async () => {
  const actual = await report({ vulnerabilities: { list: [] }, warnings: {
    unmaintained: [{ advisory: { id: "RUSTSEC-2026-0543" }, package: { name: "chrono", version: "0.4.45" } }],
    unsound: [{ advisory: { id: "RUSTSEC-2026-0386" }, package: { name: "tokio", version: "1.53.1" } }],
    yanked: [{ package: { name: "pin-project-lite", version: "0.2.17" } }],
  }, private_extra: canary });
  assert.equal(actual.code, 0, "retain the existing informational warning exit policy");
  for (const word of ["unmaintained", "chrono", "unsound", "tokio", "yanked", "pin-project-lite"])
    assert.ok(actual.stdout.includes(word), `missing warning detail: ${word}`);
  assert.match(actual.stdout, /3.*warning/i);
  assert.ok(!`${actual.stdout}${actual.stderr}`.includes(canary));
});

test("a clean audit distinguishes no vulnerabilities and no informational warnings", async () => {
  const actual = await report({ vulnerabilities: { list: [] }, warnings: { unmaintained: [], unsound: [], yanked: [] } });
  assert.equal(actual.code, 0);
  assert.match(actual.stdout, /no.*vulnerabilit/i);
  assert.match(actual.stdout, /no.*warning/i);
});

test("informational reporting does not accept a real vulnerability or suppress tool errors", async () => {
  const actual = await report({ vulnerabilities: { list: [{ advisory: {
    id: "RUSTSEC-2099-0001", package: "synthetic-crate", title: "synthetic vulnerability",
  } }] }, warnings: {} }, 1);
  assert.equal(actual.code, 1);
  assert.match(actual.stdout, /RUSTSEC-2099-0001/);
  const failed = await report({}, 2);
  assert.equal(failed.code, 2);
  assert.match(failed.stderr, /cargo audit failed/);
});
