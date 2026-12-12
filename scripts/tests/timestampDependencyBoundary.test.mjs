import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../../engine/Cargo.toml", import.meta.url), "utf8");
const headers = [...source.matchAll(/^\[([^\n]+)\][ \t]*$/gm)];
const tables = headers.map((header, index) => ({
  name: header[1],
  body: source.slice(header.index + header[0].length, headers[index + 1]?.index ?? source.length),
}));
const table = name => {
  const matches = tables.filter(entry => entry.name === name);
  assert.equal(matches.length, 1, `expected exactly one [${name}] table`);
  return matches[0].body;
};
const dependency = (body, name) => {
  const value = body.match(new RegExp(`^${name}\\s*=\\s*(\\{[^\\n]+\\})\\s*$`, "m"))?.[1];
  assert.ok(value, `expected an explicit inline ${name} dependency`);
  return value;
};
const features = value => [...(value.match(/\bfeatures\s*=\s*\[([^\]]*)\]/)?.[1] ?? "")
  .matchAll(/"([^"]+)"/g)].map(([, feature]) => feature);
const version = value => value.match(/\bversion\s*=\s*"([^"]+)"/)?.[1];

test("normal, build and dev dependencies exclude Chrono and SQLx Chrono features", () => {
  const dependencies = tables.filter(({ name }) => /(?:^|\.)(?:build-|dev-)?dependencies(?:\.|$)/.test(name));
  assert.ok(dependencies.some(({ name }) => name === "dependencies"));
  assert.ok(dependencies.some(({ name }) => name === "dev-dependencies"));
  for (const { name, body } of dependencies) {
    assert.doesNotMatch(name, /\.chrono$/, name);
    assert.doesNotMatch(body, /^\s*chrono\s*=/m, name);
    assert.doesNotMatch(body, /\bpackage\s*=\s*"chrono"/, `${name}: renamed Chrono`);
    assert.doesNotMatch(body, /["'](?:sqlx(?:-core|-postgres)?\??\/)?chrono["']/, name);
    for (const sqlx of ["sqlx-core", "sqlx-postgres"]) {
      if (!new RegExp(`^${sqlx}\\s*=`, "m").test(body)) continue;
      assert.equal(features(dependency(body, sqlx)).includes("chrono"), false, `${name}: ${sqlx}`);
    }
  }
});

test("normal PostgreSQL UUID and owned-time features stay unchanged", () => {
  const postgres = dependency(table("dependencies"), "sqlx-postgres");
  assert.match(postgres, /\bdefault-features\s*=\s*false/);
  assert.deepEqual(features(postgres), ["uuid"]);
  assert.deepEqual(features(dependency(table("dependencies"), "time")), ["large-dates"]);
});

test("the locked graph includes no direct or transitive Chrono package", async () => {
  const lock = await readFile(new URL("../../engine/Cargo.lock", import.meta.url), "utf8");
  const packages = [...lock.matchAll(/^name\s*=\s*"([^"]+)"\s*$/gm)].map(match => match[1]);
  assert.ok(packages.includes("cyanrex-engine"));
  assert.equal(packages.includes("chrono"), false);
});

test("test-only formatting and parsing use the same pinned time release as production", () => {
  const reference = dependency(table("dev-dependencies"), "time");
  assert.equal(version(reference), version(dependency(table("dependencies"), "time")));
  assert.deepEqual(features(reference), ["parsing", "formatting"]);
});
