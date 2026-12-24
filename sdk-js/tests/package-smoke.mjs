import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const sdkRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(await readFile(path.join(sdkRoot, "package.json"), "utf8"));
const manifestPromise = packManifest();

test("the standalone text CLI ships only its three modules, outside the SDK imports", async () => {
  const manifest = await manifestPromise;
  assert.equal(packageJson.bin?.["cyanrex-text"], "host/run.mjs");
  assert.deepEqual(manifest.files.filter(file => file.path.startsWith("host/")).map(file => file.path).sort(),
    ["host/run.mjs", "host/text-host.mjs", "host/text-protocols.mjs"]);
  const lock = JSON.parse(await readFile(path.join(sdkRoot, "package-lock.json"), "utf8"));
  assert.deepEqual(lock.packages[""].bin, packageJson.bin);
  for (const entry of manifest.files.filter(file => /^dist\/.*\.js$/.test(file.path))) {
    assert.doesNotMatch(await readFile(path.join(sdkRoot, entry.path), "utf8"), /from ["'][^"']*\/host\//);
  }
});

test("package manifest contains the runtime and generated declaration closure", async () => {
  const manifest = await manifestPromise;
  const files = new Set(manifest.files.map((entry) => entry.path));
  for (const required of [
    "README.md",
    "STABILITY.md",
    "dist/generated/openapi.d.ts",
    "dist/generated/openapi.js",
    "dist/generated/operations.d.ts",
    "dist/generated/operations.js",
    "dist/index.d.ts",
    "dist/index.js",
    "dist/agents/index.js",
    "dist/agents/index.d.ts",
    "dist/generated/agent-tools.js",
    "dist/generated/agent-tools.d.ts",
    "dist/types.d.ts",
    "dist/types.js",
    "package.json",
  ]) {
    assert.ok(files.has(required), `packed SDK is missing ${required}`);
  }
  assert.equal([...files].some((file) => file.startsWith("src/") || file.startsWith("tests/")), false);

  for (const [name, definition] of Object.entries(packageJson.exports)) {
    for (const field of ["types", "import"]) {
      const target = definition[field]?.replace(/^\.\//, "");
      assert.ok(target && files.has(target), `${name} ${field} export is not packed: ${target}`);
    }
  }
  assert.ok(packageJson.exports["./openapi"], "generated OpenAPI types need an explicit subpath export");
  assert.ok(packageJson.exports["./operations"], "generated operations need an explicit subpath export");
  assert.ok(packageJson.exports["./agents"], "agent adapter needs an explicit subpath export");
});

test("packed JavaScript and declarations have no dangling relative imports", async () => {
  const manifest = await manifestPromise;
  const files = new Set(manifest.files.map((entry) => entry.path));
  const importPattern = /(?:from\s+|import\s*\()\s*["'](\.[^"']+)["']/g;

  for (const entry of manifest.files.filter((item) => /\.(?:js|d\.ts)$/.test(item.path))) {
    const source = await readFile(path.join(sdkRoot, entry.path), "utf8");
    for (const match of source.matchAll(importPattern)) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(entry.path), match[1]));
      assert.ok(files.has(resolved), `${entry.path} imports missing packed file ${resolved}`);
    }
  }
});

test("built ESM entry point works from a consumer-style import", async () => {
  const { CyanrexClient } = await import(packageJson.name);
  await import(`${packageJson.name}/openapi`);
  const { openApiOperations } = await import(`${packageJson.name}/operations`);
  const { createAgentBridge } = await import(`${packageJson.name}/agents`);
  const client = new CyanrexClient("http://localhost:8080", {
    fetch: async () => Response.json({ status: "ok" }),
  });

  assert.deepEqual(await client.system.health(), { status: "ok" });
  assert.equal(Object.keys(openApiOperations).length, 65);
  assert.equal(typeof client.aiAgents.settings, "function");
  assert.equal(typeof client.aiAgents.updateSettings, "function");
  assert.equal(createAgentBridge(client, { operations: ["getHealth"] }).tools("mcp")[0].name, "getHealth");
  assert.match(createAgentBridge(client, { operations: ["getHealth"] }).instructions(), /getHealth/);
  assert.equal(typeof client.classroom.join, "function");
  assert.equal(typeof client.learning.attempt, "function");
  assert.deepEqual(openApiOperations.getLearningAttempt, {
    method: "GET", path: "/learning/attempt", access: "authenticated", transport: "json",
  });
  assert.equal(typeof client.learning.saveTeacherFeedback, "function");
  assert.deepEqual(openApiOperations.postLearningTeacherFeedback, {
    method: "POST",
    path: "/learning/teacher/feedback",
    access: "staff",
    transport: "json",
  });
  assert.deepEqual(openApiOperations.getHealth, {
    method: "GET",
    path: "/health",
    access: "public",
    transport: "json",
  });
});

async function packManifest() {
  const { stdout } = await execFileAsync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    { cwd: sdkRoot, maxBuffer: 1024 * 1024 },
  );
  const result = JSON.parse(stdout);
  assert.equal(result.length, 1, "npm pack should describe exactly one package");
  return result[0];
}
