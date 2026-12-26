import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = promisify(execFile);

test("Engine Docker context admits compile-time OpenAPI and migration assets", async () => {
  const rules = (await readFile(path.join(root, ".dockerignore"), "utf8"))
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  assert.equal(rules[0], "**", "keep the Engine build context deny-by-default");
  for (const directory of ["openapi", "migrations"]) {
    assert.ok(rules.includes(`!engine/${directory}/`), `missing ${directory} directory allowance`);
    assert.ok(rules.includes(`!engine/${directory}/**`), `missing ${directory} content allowance`);
  }
});

test("Engine Docker builder copies compile-time assets before compiling", async () => {
  const dockerfile = await readFile(path.join(root, "engine/Dockerfile"), "utf8");
  const builder = dockerfile.split(/^FROM .* AS runtime$/m)[0];
  const build = builder.indexOf("cargo build");
  assert.ok(build >= 0, "builder must compile the Engine");
  for (const directory of ["openapi", "migrations"]) {
    const copy = builder.indexOf(`COPY engine/${directory} ./${directory}`);
    assert.ok(copy >= 0 && copy < build, `${directory} must be copied before cargo build`);
  }
});

test("Engine Docker builds only the runtime binaries and discards intermediate objects in that layer", async () => {
  const dockerfile = (await readFile(path.join(root, "engine/Dockerfile"), "utf8")).replace(/\\\r?\n\s*/g, " ");
  const [builder, runtime] = dockerfile.split(/^FROM .* AS runtime$/m);
  const copies = [...runtime.matchAll(/^COPY --from=builder \/app\/engine\/target\/release\/(\S+) \/usr\/local\/bin\/\1$/gm)]
    .map(match => match[1]).sort();
  assert.deepEqual(copies, ["cyanrex-engine", "cyanrex-release", "cyanrex-runner-agent"]);
  const layer = builder.split("\n").find(line => line.startsWith("RUN ") && line.includes("cargo build"));
  assert.ok(layer);
  const build = layer.split("&&").find(step => step.includes("cargo build"));
  assert.match(build, /cargo build --release --locked\b/);
  assert.doesNotMatch(build, /--(?:bins|all-targets|tests|examples|benches)\b/);
  assert.deepEqual([...build.matchAll(/--bin\s+(\S+)/g)].map(match => match[1]).sort(), copies);
  assert.match(layer, /cargo build .*&& rm -rf target\/release\/deps target\/release\/build\b/);
});

test("frontend Docker stages the exact local Lese bridge before npm ci", async () => {
  const frontend = path.join(root, "frontend");
  const manifest = JSON.parse(await readFile(path.join(frontend, "package.json"), "utf8"));
  const reference = manifest.dependencies["@leselang/bridge"];
  assert.match(reference, /^file:vendor\/lese\/leselang-bridge-\d+\.\d+\.\d+\.tgz$/);
  const archive = reference.slice("file:".length);
  const dockerfile = await readFile(path.join(frontend, "Dockerfile"), "utf8");
  const deps = dockerfile.split(/^FROM .* AS deps$/m)[1].split(/^FROM /m)[0];
  const copy = deps.indexOf(`COPY ${archive} ./vendor/lese/`);
  assert.ok(copy >= 0 && copy < deps.indexOf("npm ci"), `missing ${archive} before npm ci`);
});

test("frontend Docker builds carry verified postinstall Monaco assets past checkout copies", async () => {
  const dockerfile = await readFile(path.join(root, "frontend/Dockerfile"), "utf8");
  const builder = dockerfile.split(/^FROM .* AS builder$/m)[1]?.split(/^FROM .* AS runner$/m)[0] ?? "";
  const checkout = builder.indexOf("COPY . .");
  const assets = builder.indexOf("COPY --from=deps /app/public/monaco ./public/monaco");
  const build = builder.indexOf("RUN npm run build");
  assert.ok(checkout >= 0 && assets > checkout && build > assets,
    "fresh verified assets must replace stale or absent checkout assets before the production build");
  const ignored = (await readFile(path.join(root, "frontend/.dockerignore"), "utf8"))
    .split(/\r?\n/).map(line => line.trim());
  assert.ok(ignored.includes("public/monaco"), "COPY merges directories; exclude all stale host Monaco chunks first");
});

test("production filesystem caches compress their contents without changing other Webpack caches", async () => {
  const { default: config } = await import("../../frontend/next.config.js");
  const configure = (cache, dev = false) => config.webpack({ module: { rules: [] }, cache }, { dev }).cache;
  const disk = { type: "filesystem", name: "project", compression: false };
  assert.deepEqual(configure({ ...disk }), { ...disk, compression: "gzip" });
  assert.deepEqual(configure({ ...disk }, true), disk);
  assert.deepEqual(configure({ type: "memory" }), { type: "memory" });
  assert.equal(configure(false), false);
});

test("frontend Docker excludes local test outputs and drops its single-use build cache", async () => {
  const ignored = (await readFile(path.join(root, "frontend/.dockerignore"), "utf8")).split(/\r?\n/);
  for (const item of ["tests", "coverage", "*.tsbuildinfo", ".next", "node_modules"]) assert.ok(ignored.includes(item), item);
  const dockerfile = await readFile(path.join(root, "frontend/Dockerfile"), "utf8");
  const builder = dockerfile.split(/^FROM .* AS builder$/m)[1].split(/^FROM .* AS runner$/m)[0];
  assert.match(builder, /^RUN npm run build && rm -rf \.next\/cache$/m);
});

test("frontend standalone output is opt-in and leaves local next start available", async () => {
  const cwd = path.join(root, "frontend");
  const { scripts } = JSON.parse(await readFile(path.join(cwd, "package.json"), "utf8"));
  assert.equal(scripts.build, "next build");
  assert.equal(scripts.start, "next start");
  for (const flag of [undefined, "0", "1"]) {
    const env = { ...process.env };
    if (flag === undefined) delete env.CYANREX_NEXT_STANDALONE;
    else env.CYANREX_NEXT_STANDALONE = flag;
    const result = await run(process.execPath, ["-p", "require('./next.config.js').output"], { cwd, env });
    assert.equal(result.stdout.trim(), flag === "1" ? "standalone" : "undefined");
  }
});

test("frontend Docker runner ships standalone dependencies, static chunks and offline assets only", async () => {
  const dockerfile = await readFile(path.join(root, "frontend/Dockerfile"), "utf8");
  const [builder, runner] = dockerfile.split(/^FROM .* AS builder$/m)[1].split(/^FROM .* AS runner$/m);
  const enabled = builder.indexOf("ENV CYANREX_NEXT_STANDALONE=1");
  assert.ok(enabled >= 0 && enabled < builder.indexOf("RUN npm run build"));
  assert.deepEqual(runner.match(/^COPY .+$/gm), [
    "COPY --from=builder /app/.next/standalone ./",
    "COPY --from=builder /app/.next/static ./.next/static",
    "COPY --from=builder /app/public ./public",
  ]);
  assert.match(runner, /^ENV HOSTNAME=0\.0\.0\.0$/m);
  assert.match(runner, /^ENV PORT=3000$/m);
  assert.match(runner, /^EXPOSE 3000$/m);
  assert.match(runner, /^CMD \["node", "server\.js"\]$/m);
});

test("frontend prebuild works with only its Docker context and committed course copy", async () => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), "cyanrex-frontend-context-"));
  const frontend = path.join(fixture, "frontend");
  const course = path.join(frontend, "public/course/en");
  try {
    await mkdir(course, { recursive: true });
    await cp(path.join(root, "frontend/package.json"), path.join(frontend, "package.json"));
    await cp(path.join(root, "frontend/scripts"), path.join(frontend, "scripts"), { recursive: true });
    const monaco = path.join(frontend, "public/monaco/vs");
    await mkdir(monaco, { recursive: true });
    await writeFile(path.join(monaco, "loader.js"), "loader");
    const hash = createHash("sha256").update("loader").digest("hex");
    await writeFile(path.join(frontend, "scripts/monaco-assets.sha256"), `${hash}  loader.js\n`);
    await writeFile(path.join(course, "lesson.md"), "committed lesson\n");
    await writeFile(path.join(frontend, "._sidecar"), "remove this");
    await writeFile(path.join(frontend, ".DS_Store"), "remove this too");
    await writeFile(path.join(fixture, "._outside"), "outside frontend scope");
    const result = await run("npm", ["run", "prebuild"], { cwd: frontend, timeout: 15_000 });
    assert.match(result.stdout, /removed 2 macOS filesystem metadata entries/);
    assert.equal(await readFile(path.join(course, "lesson.md"), "utf8"), "committed lesson\n");
    assert.equal(await readFile(path.join(fixture, "._outside"), "utf8"), "outside frontend scope");
    await assert.rejects(readFile(path.join(frontend, "._sidecar")), { code: "ENOENT" });
    await assert.rejects(readFile(path.join(frontend, ".DS_Store")), { code: "ENOENT" });
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
