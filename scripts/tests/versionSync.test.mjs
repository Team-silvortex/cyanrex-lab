import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const documents = [
  "docs/en/runner-agent.md", "docs/zh-CN/runner-agent.md",
  "frontend/public/course/en/runner-agent.md", "frontend/public/course/zh-CN/runner-agent.md",
];

function fixture(run, version = "1.2.3") {
  const root = mkdtempSync(path.join(tmpdir(), "cyanrex-version-sync-"));
  const read = file => readFileSync(path.join(root, file), "utf8");
  const write = (file, value) => writeFileSync(path.join(root, file), value);
  try {
    // Preserve the actual script and complete existing metadata/docs, not reduced fake targets.
    for (const file of [
      "scripts/check-version-sync.sh", "README.md", "README.zh-CN.md", "CHANGELOG.md",
      "engine/Cargo.toml", "engine/Cargo.lock", "engine/openapi/openapi.json",
      "frontend/package.json", "frontend/package-lock.json",
      "sdk-js/package.json", "sdk-js/package-lock.json", ...documents,
    ]) {
      const destination = path.join(root, file);
      mkdirSync(path.dirname(destination), { recursive: true });
      copyFileSync(path.join(projectRoot, file), destination);
    }
    write("README.md", read("README.md").replace(/^Version: `[^`]+`/m, `Version: \`${version}\``));
    write("README.zh-CN.md", read("README.zh-CN.md").replace(/^版本：`[^`]+`/m, `版本：\`${version}\``));
    write("engine/Cargo.toml", read("engine/Cargo.toml").replace(/^version = "[^"]+"/m, `version = "${version}"`));
    write("engine/Cargo.lock", read("engine/Cargo.lock").replace(
      /(\[\[package\]\]\r?\nname = "cyanrex-engine"\r?\nversion = )"[^"]+"/,
      (_, prefix) => `${prefix}"${version}"`,
    ));
    for (const directory of ["frontend", "sdk-js"]) {
      for (const file of ["package.json", "package-lock.json"]) {
        const name = `${directory}/${file}`;
        const value = JSON.parse(read(name));
        value.version = version;
        if (file === "package-lock.json") value.packages[""].version = version;
        write(name, `${JSON.stringify(value, null, 2)}\n`);
      }
    }
    const openapi = JSON.parse(read("engine/openapi/openapi.json"));
    openapi.info.version = version;
    write("engine/openapi/openapi.json", `${JSON.stringify(openapi, null, 2)}\n`);
    write("CHANGELOG.md", read("CHANGELOG.md").replace(
      /^## \[Unreleased\]$/m, `## [Unreleased]\n\n## [${version}] - 2026-12-03`,
    ));
    for (const document of documents) {
      write(document, read(document)
        .replace(/\bVersion [0-9]+\.[0-9]+\.[0-9]+/, `Version ${version}`)
        .replace(/[0-9]+\.[0-9]+\.[0-9]+ 版本/, `${version} 版本`)
        .replace(/cyanrex\/cyanrex-engine:[0-9]+\.[0-9]+\.[0-9]+/g, `cyanrex/cyanrex-engine:${version}`));
    }
    run({ root, read, write });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function check(root) {
  const result = spawnSync("bash", [path.join(root, "scripts/check-version-sync.sh")], {
    cwd: root, encoding: "utf8", timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, "the fixture check must finish without termination");
  return result;
}

test("Cargo.lock version extraction uses portable quotes in awk regexp literals", () => {
  const script = readFileSync(path.join(projectRoot, "scripts/check-version-sync.sh"), "utf8");
  const reader = script.match(/read_cargo_lock_version\(\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(reader, "the actual Cargo.lock reader must remain covered");
  assert.match(reader, /gsub\(\/\^version = "\|"\$\/, ""\)/);
  assert.doesNotMatch(reader, /gsub\(\/[^/\n]*\\"/,
    "an unnecessary quote escape warns under GNU awk even if mawk accepts it");
});

test("version sync accepts the complete synchronized bilingual metadata fixture", () => {
  fixture(({ root }) => {
    const result = check(root);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "Version metadata is synchronized at 1.2.3.\n");
  });
});

test("release patches roll over from 9 to 0 without limiting the minor number", () => {
  for (const version of ["0.8.9", "0.9.0", "0.10.0"]) {
    fixture(({ root }) => {
      const result = check(root);
      assert.equal(result.status, 0, result.stderr);
    }, version);
  }
  fixture(({ root }) => {
    const result = check(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /single patch digit/);
  }, "0.8.10");
});

test("version sync rejects a stale Chinese README even when all other targets match", () => {
  fixture(({ root, read, write }) => {
    write("README.zh-CN.md", read("README.zh-CN.md").replace(/^版本：`[^`]+`/m, "版本：`1.2.2`"));
    const result = check(root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /^Version mismatch: README\.zh-CN\.md is 1\.2\.2, expected 1\.2\.3$/m);
  });
});

test("version sync rejects a missing Chinese README version instead of ignoring it", () => {
  fixture(({ root, read, write }) => {
    write("README.zh-CN.md", read("README.zh-CN.md").replace(/^版本：`[^`]+`\r?\n/m, ""));
    const result = check(root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /^Version mismatch: README\.zh-CN\.md is <missing>, expected 1\.2\.3$/m);
  });
});
