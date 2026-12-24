import assert from "node:assert/strict";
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
  assert.equal(pin.projectVersion, "0.5.1");
  assert.equal(pin.revision, "4b6811bfbfe26633be40aa3574d4f8f59c853f05");
  assert.ok(provenance.includes("github.com/Team-silvortex/leselang/tree/" + pin.revision));
  const name = "@leselang/bridge";
  const path = "vendor/lese/leselang-bridge-" + pin.projectVersion + ".tgz";
  const lock = (await json("package-lock.json")).packages;
  const installed = lock["node_modules/" + name];
  assert.equal((await json("package.json")).dependencies[name], "file:" + path);
  assert.equal(lock[""].dependencies[name], "file:" + path);
  assert.equal(installed.resolved, "file:" + path);
  assert.equal(installed.version, pin.projectVersion);
  const bytes = await read(path);
  assert.equal(installed.integrity, "sha512-" + digest(bytes, "sha512", "base64"));
  assert.ok(provenance.includes(digest(bytes, "sha256", "hex")));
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
  for (const name of ["lese_describe", "lese_run", "lese_run_logged"]) {
    assert.ok(exports.some(item => item.kind === "function" && item.name === name));
  }
});
