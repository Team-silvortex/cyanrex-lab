import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Also runs in a clean checkout before npm has installed the browser dependencies.
const read = path => readFile(new URL("../../frontend/" + path, import.meta.url));
const json = async path => JSON.parse(await read(path));
const digest = (bytes, algorithm, encoding) => createHash(algorithm).update(bytes).digest(encoding);
const pin = await json("vendor/lese/pin.json");
const provenance = (await read("vendor/lese/README.md")).toString();

test("the local bridge and registered Wasm are pinned to one LeseLang source revision", async () => {
  assert.equal(pin.projectVersion, "0.5.3");
  assert.equal(pin.revision, "4bf946f7304e55247e1cd7b174502834cfd5a697");
  assert.equal(pin.wasmIntegrity, "sha256-x41TUvvJn0GwqI4x7/BCW987gPQj6dxiQl3d83EIh68=");
  assert.ok(provenance.includes("github.com/Team-silvortex/leselang/tree/" + pin.revision));
  const name = "@leselang/bridge";
  const path = "vendor/lese/leselang-bridge-" + pin.projectVersion + ".tgz";
  const lock = (await json("package-lock.json")).packages;
  const installed = lock["node_modules/" + name];
  assert.equal((await json("package.json")).dependencies[name], "file:" + path);
  assert.equal(lock[""].dependencies[name], "file:" + path);
  assert.equal(installed.resolved, "file:" + path);
  assert.equal(installed.version, pin.projectVersion);
  const dockerfile = (await read("Dockerfile")).toString();
  assert.ok(dockerfile.split(/\r?\n/).includes(`COPY ${path} ./vendor/lese/`));
  const bytes = await read(path);
  assert.equal(installed.integrity, "sha512-" + digest(bytes, "sha512", "base64"));
  assert.ok(provenance.includes(digest(bytes, "sha256", "hex")));
});

test("the vendored bridge contains the declared browser entry points and types", async () => {
  const input = await read(`vendor/lese/leselang-bridge-${pin.projectVersion}.tgz`);
  const tar = (...args) => execFileSync("tar", args, { input, encoding: "utf8" });
  const manifest = JSON.parse(tar("-xzOf", "-", "package/package.json"));
  assert.equal(manifest.name, "@leselang/bridge");
  assert.equal(manifest.version, pin.projectVersion);
  assert.equal(manifest.license, "MIT");
  assert.equal(tar("-xzOf", "-", "package/LICENSE"), (await read("public/lese/LICENSE.txt")).toString());
  const members = new Set(tar("-tzf", "-").split(/\r?\n/));
  for (const entry of [".", "./wasm"]) {
    for (const kind of ["import", "types"]) {
      const file = manifest.exports[entry][kind];
      assert.match(file, /^\.\/dist\//);
      assert.ok(members.has("package/" + file.slice(2)), file);
    }
  }
});

test("the pinned browser module imports only the registered exchange and liveness check", async () => {
  const bytes = await read("public/lese/registered.wasm");
  assert.equal(pin.wasmIntegrity, "sha256-" + digest(bytes, "sha256", "base64"));
  assert.ok(provenance.includes(digest(bytes, "sha256", "hex")));
  const module = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), [
    { module: "lese", name: "is_live", kind: "function" },
    { module: "lese", name: "exchange", kind: "function" },
  ]);
  const exports = WebAssembly.Module.exports(module);
  assert.ok(exports.some(item => item.kind === "memory" && item.name === "memory"));
  for (const name of ["lese_describe", "lese_input_ptr", "lese_output_ptr", "lese_run", "lese_run_logged"]) {
    assert.ok(exports.some(item => item.kind === "function" && item.name === name), name);
  }
});
