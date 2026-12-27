import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { posix } from "node:path";

// Node imports the re-export files. Browser fixtures need the same static
// module that the Rust host assembles from the listed sources at compile time.
export function embeddedScripts(read, entries) {
  const combined = new Set(entries);
  async function scriptParts(name) {
    if (!combined.has(name)) return [name];
    const lines = (await read(name)).split("\n").map(line => line.trim());
    const parts = lines.filter(line => line && !line.startsWith("//")).map(line => {
      const match = /^export \* from "\.\/([a-z][a-z-]*\.js)";$/.exec(line);
      if (!match) throw new Error("Expected a local re-export in " + name);
      return match[1];
    });
    if (parts.length < 2 || new Set(parts).size !== parts.length) throw new Error("Invalid module list in " + name);
    return parts;
  }

  async function scriptSource(name) {
    const parts = await scriptParts(name);
    return (await Promise.all(parts.map(read))).join("\n");
  }

  return { scriptParts, scriptSource };
}

// Only static imports contribute to cold startup. Resolve the nested text
// handoff imports relative to their module within the same host.
export const imports = /(?:from\s*|import\s*)["']\.\/([^"']+)["']/g;
export async function staticGraph(entry, scriptSource) {
  const visited = new Set();
  async function visit(name) {
    if (visited.has(name)) return;
    visited.add(name);
    const source = await scriptSource(name);
    for (const [, file] of source.matchAll(imports)) await visit(posix.join(posix.dirname(name), file));
  }
  await visit(entry);
  return visited;
}

// Separate imports in Node would miss duplicate module-level bindings.
export function checkCombinedScript(file, text) {
  const check = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: text, encoding: "utf8" });
  if (check.error) throw check.error;
  assert.equal(check.status, 0, file + "\n" + check.stderr);
}
