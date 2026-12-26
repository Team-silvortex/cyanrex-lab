import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, link, lstat, mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  compareCourseDocs,
  syncCourseDocs,
} from "../../frontend/scripts/sync-course-docs.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(await realpath(os.tmpdir()), "cyanrex-course-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "docs");
  const destination = path.join(root, "frontend/public/course");
  return { root, source, destination };
}

test("identical course trees keep the existing files and directories, even with different timestamps", async t => {
  const { source, destination } = await fixture(t);
  for (const locale of ["zh-CN", "en", ".hidden"]) await mkdir(path.join(source, locale), { recursive: true });
  await writeFile(path.join(source, "en/lesson.md"), "lesson\n");
  await writeFile(path.join(source, "graph.json"), "{}\n");
  assert.deepEqual(await syncCourseDocs(source, destination), ["en", "zh-CN"]);

  const entries = [path.dirname(destination), destination, path.join(destination, "en"),
    path.join(destination, "en/lesson.md"), path.join(destination, "graph.json")];
  for (const entry of entries) await utimes(entry, 1_000_000_000, 1_000_000_000);
  const snapshot = () => Promise.all(entries.map(async entry => {
    const { ino, mtimeMs } = await lstat(entry);
    return { ino, mtimeMs };
  }));
  const before = await snapshot();
  assert.deepEqual(await syncCourseDocs(source, destination), ["en", "zh-CN"]);
  assert.deepEqual(await snapshot(), before);
});

test("a changed lesson leaves unrelated files and locale directories in place", async t => {
  const { root, source, destination } = await fixture(t);
  for (const locale of ["en", "zh-CN"]) {
    await mkdir(path.join(source, locale), { recursive: true });
    await writeFile(path.join(source, locale, "lesson.md"), "original\n");
  }
  await syncCourseDocs(source, destination);
  const unchanged = path.join(destination, "zh-CN/lesson.md");
  const changed = path.join(destination, "en/lesson.md");
  const linked = path.join(root, "previous.md");
  await link(changed, linked);
  const stable = [unchanged, path.dirname(unchanged)];
  for (const entry of stable) await utimes(entry, 1_000_000_000, 1_000_000_000);
  const identity = () => Promise.all(stable.map(async entry => {
    const { ino, mtimeMs } = await lstat(entry);
    return { ino, mtimeMs };
  }));
  const before = await identity();
  await writeFile(path.join(source, "en/lesson.md"), "revised!\n");
  assert.deepEqual(await compareCourseDocs(source, destination), ["changed: en/lesson.md"]);
  await syncCourseDocs(source, destination);
  assert.deepEqual(await identity(), before);
  assert.equal(await readFile(changed, "utf8"), "revised!\n");
  assert.equal(await readFile(linked, "utf8"), "original\n");
  await writeFile(changed, "local edit");
  assert.equal(await readFile(path.join(source, "en/lesson.md"), "utf8"), "revised!\n");
  assert.deepEqual(await readdir(path.dirname(destination)), ["course"]);
});

test("course sync resolves both file/directory transitions and removes only obsolete entries", async t => {
  const { source, destination } = await fixture(t);
  for (const [tree, file, directory] of [[source, "one", "two"], [destination, "two", "one"]]) {
    await mkdir(path.join(tree, directory, "sub/empty"), { recursive: true });
    await writeFile(path.join(tree, directory, "sub/text.md"), "inside\n");
    await writeFile(path.join(tree, file), "single\n");
  }
  await mkdir(path.join(destination, "stale/sub"), { recursive: true });
  await writeFile(path.join(destination, "stale/sub/text.md"), "stale\n");
  assert.deepEqual(await syncCourseDocs(source, destination), ["two"]);
  assert.deepEqual(await compareCourseDocs(source, destination), []);
  assert.deepEqual((await readdir(destination)).sort(), ["one", "two"]);
  assert.ok((await lstat(path.join(destination, "two/sub/empty"))).isDirectory());
});

test("course sync rejects overlapping roots before changing a source file", async t => {
  const { source } = await fixture(t);
  const nested = path.join(source, "en");
  await mkdir(nested, { recursive: true });
  const lesson = path.join(nested, "lesson.md");
  await writeFile(lesson, "stay\n");
  for (const [from, to] of [[source, source], [nested, source], [source, nested]]) {
    await assert.rejects(syncCourseDocs(from, to), /overlap/);
    assert.equal(await readFile(lesson, "utf8"), "stay\n");
  }
});

test("course sync repairs byte drift even when file sizes and timestamps match", async t => {
  const { source, destination } = await fixture(t);
  for (const [directory, byte] of [[source, 0xff], [destination, 0xfe]]) {
    await mkdir(directory, { recursive: true });
    const file = path.join(directory, "asset");
    await writeFile(file, Buffer.from([byte]));
    await utimes(file, 1_000_000_000, 1_000_000_000);
  }
  assert.deepEqual(await compareCourseDocs(source, destination), ["changed: asset"]);
  await syncCourseDocs(source, destination);
  assert.deepEqual(await readFile(path.join(destination, "asset")), Buffer.from([0xff]));
});

test("course sync mirrors empty locale directories and removes obsolete empty directories", async t => {
  const { source, destination } = await fixture(t);
  await mkdir(path.join(source, "en"), { recursive: true });
  await mkdir(path.join(destination, "obsolete"), { recursive: true });
  assert.deepEqual(await syncCourseDocs(source, destination), ["en"]);
  assert.ok((await lstat(path.join(destination, "en"))).isDirectory());
  await assert.rejects(lstat(path.join(destination, "obsolete")), { code: "ENOENT" });
});

for (const relative of ["docs", "docs/en", "frontend/public", "frontend/public/course", "frontend/public/course/en"]) {
  test(`course checks and sync reject a symbolic link at ${relative} before writing`, async t => {
    const { root, source, destination } = await fixture(t);
    const link = path.join(root, relative);
    const external = path.join(root, "external");
    const sentinel = path.join(external, "course/lesson.md");
    await mkdir(path.dirname(sentinel), { recursive: true });
    await writeFile(sentinel, "outside\n");
    await mkdir(path.dirname(link), { recursive: true });
    if (link !== source) {
      await mkdir(source, { recursive: true });
      await writeFile(path.join(source, "lesson.md"), "new\n");
    }
    if (link !== destination && link !== path.dirname(destination)) {
      await mkdir(destination, { recursive: true });
      await writeFile(path.join(destination, "lesson.md"), "original\n");
    }
    await symlink(external, link, "dir");
    await assert.rejects(compareCourseDocs(source, destination), /unsupported entry|symbolic link/);
    await assert.rejects(syncCourseDocs(source, destination), /unsupported entry|symbolic link/);
    assert.ok((await lstat(link)).isSymbolicLink());
    assert.equal(await readFile(sentinel, "utf8"), "outside\n");
    if (link !== destination && link !== path.dirname(destination))
      assert.equal(await readFile(path.join(destination, "lesson.md"), "utf8"), "original\n");
  });
}

test("a frontend-only build keeps its committed copy while --check still requires docs", async t => {
  const { root, source, destination } = await fixture(t);
  const cli = path.join(root, "frontend/scripts/sync-course-docs.mjs");
  await mkdir(path.dirname(cli), { recursive: true });
  await copyFile(new URL("../../frontend/scripts/sync-course-docs.mjs", import.meta.url), cli);
  await mkdir(destination, { recursive: true });
  const lesson = path.join(destination, "lesson.md");
  await writeFile(lesson, "committed\n");
  await utimes(lesson, 1_000_000_000, 1_000_000_000);
  const run = (...args) => promisify(execFile)(process.execPath, [cli, ...args], { cwd: root });
  assert.match((await run()).stdout, /using committed static copy/);
  await assert.rejects(run("--check"), /ENOENT/);
  assert.equal(await readFile(lesson, "utf8"), "committed\n");
  assert.equal((await lstat(lesson)).mtimeMs, 1_000_000_000_000);

  await symlink(path.join(root, "missing"), source, "dir");
  await assert.rejects(run(), /symbolic link/);
  await rm(source);
  await symlink(path.join(root, "missing"), path.join(destination, "linked"), "dir");
  await assert.rejects(run(), /unsupported entry|symbolic link/);
});

test("course documentation sync detects drift and repairs the generated tree", async t => {
  const { source, destination } = await fixture(t);
  await mkdir(path.join(source, "en"), { recursive: true });
  await mkdir(path.join(source, "zh-CN"), { recursive: true });
  await mkdir(path.join(destination, "en"), { recursive: true });
  await writeFile(path.join(source, "en", "README.md"), "current\n");
  await writeFile(path.join(source, "zh-CN", "README.md"), "当前\n");
  await writeFile(path.join(destination, "en", "README.md"), "stale\n");
  await writeFile(path.join(destination, "obsolete.md"), "remove me\n");

  assert.deepEqual(await compareCourseDocs(source, destination), [
    "changed: en/README.md",
    "missing: zh-CN/README.md",
    "unexpected: obsolete.md",
  ]);

  assert.deepEqual(await syncCourseDocs(source, destination), ["en", "zh-CN"]);
  assert.deepEqual(await compareCourseDocs(source, destination), []);
  assert.equal(await readFile(path.join(destination, "en", "README.md"), "utf8"), "current\n");
  await assert.rejects(readFile(path.join(destination, "obsolete.md")));
});
