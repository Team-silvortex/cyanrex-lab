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

// These checks inspect declarations, not a resolved build graph. Default Cargo graphs unify
// dev/test features; normal-only cargo tree/build checks must be selected separately.
test("normal and build dependencies do not reintroduce Chrono or SQLx Chrono features", () => {
  const normal = tables.filter(({ name }) => /(?:^|\.)(?:build-)?dependencies$/.test(name));
  assert.ok(normal.some(({ name }) => name === "dependencies"));
  for (const { name, body } of normal) {
    assert.doesNotMatch(body, /^\s*chrono\s*=/m, name);
    assert.doesNotMatch(body, /\bpackage\s*=\s*"chrono"/, `${name}: renamed Chrono`);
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

test("independent legacy oracles retain Chrono serde and the matching dev-only SQLx codec", () => {
  const development = table("dev-dependencies");
  const legacy = dependency(development, "chrono");
  assert.equal(version(legacy), "0.4");
  assert.deepEqual(features(legacy), ["serde"]);
  const postgres = dependency(development, "sqlx-postgres");
  assert.equal(version(postgres), version(dependency(table("dependencies"), "sqlx-postgres")));
  assert.match(postgres, /\bdefault-features\s*=\s*false/);
  assert.deepEqual(features(postgres), ["chrono"]);
});
