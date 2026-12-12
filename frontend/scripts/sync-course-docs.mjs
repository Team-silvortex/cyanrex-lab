#!/usr/bin/env node

import { cp, lstat, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, "..");
const defaultSource = path.resolve(frontendDir, "..", "docs");
const defaultDestination = path.resolve(frontendDir, "public", "course");

async function collectTree(root, allowMissing = false) {
  const absolute = path.resolve(root);
  const files = new Map();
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
      else if (entry.isFile()) files.set(relative, await readFile(target));
      else throw new Error(`course documentation contains unsupported entry ${relative}`);
    }
  };

  await visit(absolute);
  return { files, directories };
}

async function inspectCourseDocs(source, destination) {
  const { files: sourceFiles, directories } = await collectTree(source);
  const { files: destinationFiles, directories: mirrored } = await collectTree(destination, true);
  const differences = [];

  for (const [relative, expected] of sourceFiles) {
    const actual = destinationFiles.get(relative);
    if (!actual) differences.push(`missing: ${relative}`);
    else if (!actual.equals(expected)) differences.push(`changed: ${relative}`);
  }
  for (const relative of destinationFiles.keys()) {
    if (!sourceFiles.has(relative)) differences.push(`unexpected: ${relative}`);
  }
  return { differences, directories, sameDirectories: isDeepStrictEqual(directories, mirrored) };
}

export async function compareCourseDocs(source, destination) {
  return (await inspectCourseDocs(source, destination)).differences;
}

export async function syncCourseDocs(source, destination) {
  const { differences, directories, sameDirectories } = await inspectCourseDocs(source, destination);
  if (differences.length > 0 || !sameDirectories) {
    await mkdir(path.dirname(path.resolve(destination)), { recursive: true });
    await rm(destination, { recursive: true, force: true });
    await cp(source, destination, { recursive: true, force: true });
  }
  return [...directories]
    .filter(name => name && !name.includes("/") && !name.startsWith("."))
    .sort();
}

function usage() {
  console.log(`Usage: node frontend/scripts/sync-course-docs.mjs [--check]

With no arguments, replace frontend/public/course only if it differs from the authoritative docs tree.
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
