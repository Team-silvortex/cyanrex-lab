import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const frontend = new URL("../../frontend/", import.meta.url);

test("install always rebuilds Monaco and local entry points restore ignored assets", async () => {
  const { scripts } = JSON.parse(await readFile(new URL("package.json", frontend), "utf8"));
  assert.equal(scripts.postinstall, "node scripts/sync-monaco-assets.mjs");
  for (const name of ["predev", "prebuild", "prestart"]) {
    assert.ok(scripts[name]?.includes("node scripts/sync-monaco-assets.mjs --ensure"), name);
  }
  assert.equal(scripts["check:monaco"], "node scripts/sync-monaco-assets.mjs --check");
});

test("a complete tree verifies without dependencies and check never repairs drift", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "cyanrex-monaco-check-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await cp(new URL("scripts/", frontend), join(cwd, "scripts"), { recursive: true });
  const sync = (flag) => run(process.execPath, ["scripts/sync-monaco-assets.mjs", flag], { cwd });
  const vs = join(cwd, "public/monaco/vs");
  const receipt = join(cwd, "scripts/monaco-assets.sha256");
  const digest = createHash("sha256").update("ok").digest("hex");
  await writeFile(receipt, `${digest}  a.js\r\n${digest}  a/b.js\r\n`);
  await assert.rejects(sync("--check"));
  await assert.rejects(stat(vs), { code: "ENOENT" });
  await mkdir(join(vs, "a"), { recursive: true });
  const file = join(vs, "a.js");
  await writeFile(file, "ok");
  await assert.rejects(sync("--check"));
  await writeFile(join(vs, "a/b.js"), "ok");
  await sync("--check");
  await sync("--ensure");
  await assert.rejects(sync("--unexpected"));
  await writeFile(file, "changed");
  await assert.rejects(sync("--check"));
  await assert.rejects(sync("--ensure")); // No installed dependencies to rebuild from.
  assert.equal(await readFile(file, "utf8"), "changed");
  await writeFile(file, "ok");
  await writeFile(join(vs, "extra.js"), "ok");
  await assert.rejects(sync("--check"));
  assert.ok((await readdir(vs)).includes("extra.js"));
  await rm(join(vs, "extra.js"));
  await rm(file);
  await symlink("a/b.js", file);
  await assert.rejects(sync("--check"));
  await rm(file);
  await writeFile(file, "ok");
  await rename(join(cwd, "public"), join(cwd, "elsewhere"));
  await symlink("elsewhere", join(cwd, "public"), "dir");
  await assert.rejects(sync("--ensure"));
  await assert.rejects(sync("--check"));
});
