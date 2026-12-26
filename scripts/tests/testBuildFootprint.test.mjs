import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, link, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "cyanrex-test-builds-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tool = path.join(root, "scripts/inspect-test-builds.mjs");
  const tests = path.join(root, "engine/tests");
  const deps = path.join(root, "engine/target/debug/deps");
  await mkdir(path.dirname(tool));
  await copyFile(new URL("../inspect-test-builds.mjs", import.meta.url), tool);
  await mkdir(tests, { recursive: true });
  await writeFile(path.join(tests, "demo.rs"), "");
  const run = (...args) => {
    const result = spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", cwd: tmpdir() });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  return { root, tests, deps, run };
}

test("the test footprint advisory counts only distinct builds of known integration tests", async t => {
  const { tests, deps, run } = await fixture(t);
  assert.equal(run("--if-multiple"), "");
  await mkdir(deps, { recursive: true });
  const file = name => path.join(deps, name);
  const first = file("demo-0123456789abcdef");
  await writeFile(first, Buffer.alloc(1024 * 1024), { mode: 0o700 });
  await link(first, file("demo-0000000000000000"));
  await symlink(first, file("demo-0000000000000001"));
  await writeFile(file("demo-0000000000000002"), "", { mode: 0o600 });
  await writeFile(file("other-0000000000000003"), "", { mode: 0o700 });
  await writeFile(file("demo-0000000000000004.d"), "", { mode: 0o700 });
  assert.equal(run("--if-multiple"), "");
  assert.match(run(), /1 binary for 1 target.*1\.0 MiB/);
  await writeFile(path.join(tests, "notes.rs"), "");
  await writeFile(file("notes-0000000000000001.exe"), "");
  await writeFile(file("demo-fedcba9876543210"), Buffer.alloc(1024 * 1024), { mode: 0o700 });
  const before = await readdir(deps);
  const report = run("--if-multiple");
  assert.match(report, /3 binaries for 2 targets.*2\.0 MiB/);
  assert.match(report, /multiple builds: 1/);
  assert.match(report, /--profile dev --locked --offline -p cyanrex-engine --dry-run/);
  assert.deepEqual(await readdir(deps), before);
});

test("the footprint advisory does not follow a redirected target directory", async t => {
  const { root, deps, run } = await fixture(t);
  const other = path.join(root, "elsewhere");
  await mkdir(path.join(other, "debug/deps"), { recursive: true });
  await symlink(other, path.join(root, "engine/target"), "dir");
  for (const name of ["demo-0000000000000001", "demo-0000000000000002"])
    await writeFile(path.join(deps, name), "", { mode: 0o700 });
  assert.equal(run("--if-multiple"), "");
});
