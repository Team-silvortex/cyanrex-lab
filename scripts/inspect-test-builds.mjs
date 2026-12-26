#!/usr/bin/env node
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const onlyMultiple = process.argv[2] === "--if-multiple";

// Local advisory only. Recognize Cargo's hashed binaries for engine/tests/*.rs,
// without walking dependencies, opening an executable or guessing which builds are stale.
function inspect() {
  const deps = "engine/target/debug/deps";
  for (const dir of ["engine", "engine/tests", "engine/target", "engine/target/debug", deps]) {
    if (!lstatSync(path.join(root, dir), { throwIfNoEntry: false })?.isDirectory()) {
      if (!onlyMultiple) console.log("[build] No local test directory available for inspection.");
      return;
    }
  }
  const known = new Set(readdirSync(path.join(root, "engine/tests"), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".rs"))
    .map(entry => entry.name.slice(0, -3).replaceAll("-", "_")));
  const seen = new Set(), counts = new Map();
  let bytes = 0;
  for (const name of readdirSync(path.join(root, deps))) {
    const match = /^(.+)-[0-9a-f]{16}(\.exe)?$/.exec(name);
    if (!match || !known.has(match[1])) continue;
    const file = lstatSync(path.join(root, deps, name), { throwIfNoEntry: false, bigint: true });
    if (!file?.isFile() || (!match[2] && !(file.mode & 0o111n))) continue;
    const key = file.dev + ":" + file.ino;
    if (seen.has(key)) continue;
    seen.add(key);
    bytes += Number(file.size);
    counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  const multiple = [...counts.values()].filter(n => n > 1).length;
  if (onlyMultiple && !multiple) return;
  const binaries = seen.size === 1 ? "1 binary" : `${seen.size} binaries`;
  const targets = counts.size === 1 ? "1 target" : `${counts.size} targets`;
  const size = (bytes / 2 ** 20).toFixed(1);
  console.log(`[build] ${binaries} for ${targets} in ${deps} (${size} MiB). Targets with multiple builds: ${multiple}.`);
  if (multiple) {
    console.log("[build] Different profiles and package versions can coexist. Preview all local package dev/test outputs with");
    console.log("cargo clean --manifest-path engine/Cargo.toml --target-dir engine/target --profile dev --locked --offline -p cyanrex-engine --dry-run");
  }
}

if (process.argv.length > (onlyMultiple ? 3 : 2)) {
  console.error("Usage: node scripts/inspect-test-builds.mjs [--if-multiple]");
  process.exitCode = 1;
} else {
  try { inspect(); }
  catch {
    console.error("[build] Could not inspect local test builds.");
    if (!onlyMultiple) process.exitCode = 1;
  }
}
