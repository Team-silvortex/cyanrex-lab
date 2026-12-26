import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "cyanrex-lengths-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "scripts"));
  for (const name of ["check-file-lengths.sh", "check-file-lengths.mjs"])
    await copyFile(new URL("../" + name, import.meta.url), path.join(root, "scripts", name));
  const file = async (name, content) => {
    const out = path.join(root, name);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, content);
  };
  const run = () => spawnSync("bash", [path.join(root, "scripts/check-file-lengths.sh")],
    { encoding: "utf8", cwd: tmpdir(), timeout: 10_000 });
  return { root, file, run };
}

test("the standalone line check retains the source and document limits, including untracked files", async t => {
  const { file, run } = await fixture(t);
  await file("engine/src/at limit.rs", "x\r\n".repeat(600));
  await file("docs/标题.mdx", "\n".repeat(2000));
  await file("edge.ts", "x".repeat(65535) + "\n".repeat(600) + "no final newline");
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /File length limits passed/);
  await file("engine/src/over limit.rs", "x\r\n".repeat(601));
  await file("docs/例子.rst", "\n".repeat(2001));
  await file("frontend/src/a.tsx", "x".repeat(65535) + "\n".repeat(602));
  const invalid = run();
  assert.equal(invalid.status, 1);
  assert.deepEqual(invalid.stderr.trim().split("\n").sort(), [
    "docs/例子.rst: 2001 lines (limit: 2000)",
    "engine/src/over limit.rs: 601 lines (limit: 600)",
    "frontend/src/a.tsx: 602 lines (limit: 600)",
  ]);
});

test("generated trees and symlinks are skipped while similarly named sources stay in scope", async t => {
  const { root, file, run } = await fixture(t);
  const long = "x\n".repeat(601);
  for (const tree of [".git", "frontend/node_modules", "frontend/public/monaco", "engine/target",
    "frontend/.next", "sdk-js/dist", "modules/pack/build"]) await file(tree + "/sub/a.js", long);
  await file("test.data", long);
  await symlink(path.join(root, "test.data"), path.join(root, "import.js"));
  assert.equal(run().status, 0);
  await file("engine/targeting/test.sh", long);
  const invalid = run();
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stderr.trim(), "engine/targeting/test.sh: 601 lines (limit: 600)");
});
