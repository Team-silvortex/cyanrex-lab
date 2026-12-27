import assert from "node:assert/strict";
import { checkCombinedScript, imports, staticGraph } from "./helpers/embeddedScripts.mjs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { coldScriptLimits, receiptScripts, fileScripts, scriptParts, scriptSource } from "./reviewPageAssets.mjs";

const root = new URL("../../engine/src/platform_http/review/ui/", import.meta.url);

test("the cold receipt page stays within its six-script request budget", async () => {
  const visited = await staticGraph("receipt.js", scriptSource);
  assert.ok(visited.size <= coldScriptLimits.receipt, "cold scripts: " + visited.size);
  assert.ok(!visited.has("receipt-center.js") && !visited.has("receipt-files.js"));
});

test("the optional file panel adds at most seven scripts and never imports the receipt controller", async () => {
  const visited = await staticGraph("receipt-files.js", scriptSource);
  assert.ok(visited.size <= coldScriptLimits.files, "file scripts: " + visited.size);
  for (const file of visited) assert.ok(fileScripts.includes(file), file);
});

test("each receipt import is served by its own feature set in the host and browser fixtures", async () => {
  const source = await readFile(new URL("../ui.rs", root), "utf8");
  const base = ["review.js", ...receiptScripts];
  for (const [name, scripts] of [
    ["ASSETS", base], ["CENTER_ASSETS", ["receipt-center.js"]], ["HANDOFF_ASSETS", fileScripts],
  ]) {
    const block = source.split("const " + name + ":")[1]?.split("];")[0];
    assert.ok(block, name);
    const hosted = Array.from(block.matchAll(/script!\(([^)]*)\)/g), match =>
      Array.from(match[1].matchAll(/"([^"]+)"/g), part => part[1]));
    assert.deepEqual(hosted.map(([file]) => file).sort(), [...scripts].sort(), name);
    for (const [file, ...parts] of hosted) {
      assert.deepEqual(await scriptParts(file), parts.length ? parts : [file], file);
      const text = await scriptSource(file);
      // Same per-response bound as the two-session review harness.
      assert.ok(Buffer.byteLength(text) <= 128 * 1024, file);
      if (parts.length) checkCombinedScript(file, text);
      for (const [, dependency] of text.matchAll(imports)) {
        assert.ok(base.includes(dependency) || scripts.includes(dependency), file + " -> " + dependency);
      }
    }
  }
});
