#!/usr/bin/env node

import { constants, copyFile, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, "..");
const defaultSource = path.resolve(frontendDir, "..", "docs");
const defaultDestination = path.resolve(frontendDir, "public", "course");

async function collectTree(root, allowMissing = false) {
  const absolute = path.resolve(root);
  const files = new Set();
  const directories = new Set();

  // Check each component before descending, including a potentially linked public/ directory.
  try {
    let current = path.parse(absolute).root;
    for (const part of absolute.slice(current.length).split(path.sep)) {
      current = path.join(current, part);
      if ((await lstat(current)).isSymbolicLink())
        throw new Error(`course documentation contains symbolic link ${current}`);
    }
  } catch (error) {
    if (allowMissing && error?.code === "ENOENT") return { files, directories };
    throw error;
  }

  const visit = async (directory, relativeDirectory = "") => {
    const entries = await readdir(directory, { withFileTypes: true });
    directories.add(relativeDirectory);
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relative = path.posix.join(relativeDirectory, entry.name);
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(target, relative);
      else if (entry.isFile()) files.add(relative);
      else throw new Error(`course documentation contains unsupported entry ${relative}`);
    }
  };

  await visit(absolute);
  return { files, directories };
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep);
}

async function inspectCourseDocs(source, destination) {
  if (contains(source, destination) || contains(destination, source))
    throw new Error("course documentation roots must not overlap");
  const { files: sourceFiles, directories } = await collectTree(source);
  const { files: destinationFiles, directories: mirrored } = await collectTree(destination, true);
  const differences = [], writes = [], removals = [];

  // Compare one pair at a time. Neither timestamps nor file lengths establish equality.
  for (const relative of sourceFiles) {
    if (destinationFiles.has(relative)) {
      const [expected, actual] = await Promise.all([
        readFile(path.join(source, relative)), readFile(path.join(destination, relative)),
      ]);
      if (expected.equals(actual)) continue;
      differences.push(`changed: ${relative}`);
    } else differences.push(`missing: ${relative}`);
    writes.push(relative);
  }
  for (const relative of destinationFiles) {
    if (sourceFiles.has(relative)) continue;
    differences.push(`unexpected: ${relative}`);
    removals.push(relative);
  }
  const createDirs = [...directories].filter(name => !mirrored.has(name));
  const removeDirs = [...mirrored].reverse().filter(name => !directories.has(name));
  return { differences, directories, writes, removals, createDirs, removeDirs };
}

export async function compareCourseDocs(source, destination) {
  return (await inspectCourseDocs(source, destination)).differences;
}

async function applyChanges(source, destination, { writes, removals, createDirs, removeDirs }) {
  const parent = path.dirname(path.resolve(destination));
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(path.join(parent, ".course-sync-"));
  try {
    // Stage every changed file before deleting anything. Rename replaces hard links safely.
    for (const [index, name] of writes.entries()) {
      await copyFile(path.join(source, name), path.join(stage, String(index)),
        constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    }
    // Inventory order is parent-first. Removing leaves first and creating parents
    // first lets files and directories swap without recursively removing a tree.
    for (const name of removals) await unlink(path.join(destination, name));
    for (const name of removeDirs) await rmdir(path.join(destination, name));
    for (const name of createDirs) await mkdir(path.join(destination, name));
    for (const [index, name] of writes.entries()) {
      await rename(path.join(stage, String(index)), path.join(destination, name));
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function syncCourseDocs(source, destination) {
  const plan = await inspectCourseDocs(source, destination);
  if (plan.differences.length || plan.createDirs.length || plan.removeDirs.length)
    await applyChanges(source, destination, plan);
  return [...plan.directories]
    .filter(name => name && !name.includes("/") && !name.startsWith("."))
    .sort();
}

function usage() {
  console.log(`Usage: node frontend/scripts/sync-course-docs.mjs [--check]

With no arguments, sync changed entries from docs into frontend/public/course and remove obsolete entries.
Use --check to reject missing, changed, or unexpected files without modifying either tree.`);
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const arguments_ = process.argv.slice(2);
  if (arguments_.includes("-h") || arguments_.includes("--help")) {
    usage();
  } else if (arguments_.length > 1 || (arguments_.length === 1 && arguments_[0] !== "--check")) {
    throw new Error(`unknown course sync argument: ${arguments_.join(" ")}`);
  } else if (arguments_[0] === "--check") {
    const differences = await compareCourseDocs(defaultSource, defaultDestination);
    if (differences.length > 0) {
      console.error("[course] committed frontend course copy differs from docs:");
      for (const difference of differences) console.error(`  ${difference}`);
      process.exitCode = 1;
    } else {
      console.log("[course] committed frontend course copy matches docs.");
    }
  } else {
    try {
      const locales = await syncCourseDocs(defaultSource, defaultDestination);
      console.log(`[course] synchronized locale copies: ${locales.join(", ")}`);
    } catch (error) {
      if (error?.code === "ENOENT" && error.path === defaultSource) {
        await collectTree(defaultDestination, true);
        console.log("[course] source docs are outside this build context; using committed static copy");
      } else {
        throw error;
      }
    }
  }
}
