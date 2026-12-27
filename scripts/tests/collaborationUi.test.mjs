import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { checkCollaborationUi } from "../check-collaboration-ui.mjs";
import { assertDocumentationReference } from "./helpers/documentation-navigation.mjs";

const dir = new URL("./", import.meta.url);

function run(...args) {
  const out = [], err = [];
  const output = { log: line => out.push(line), error: line => err.push(line) };
  const status = checkCollaborationUi(args, { env: {}, output, execute: () => assert.fail("unexpected execution") });
  return { status, stdout: out.join("\n"), stderr: err.join("\n") };
}
function list(...args) {
  const result = run(...args, "--list");
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split("\n");
}

test("offline UI checks share only the static assets between reviews and files", async () => {
  const files = (await readdir(dir)).filter(name => /^(?:work(?:Group|Identity)|review(?!Delegation|Timestamp))\w*\.test\.mjs$/.test(name));
  const all = list();
  assert.deepEqual(all, list("all"));
  assert.deepEqual(all, files.map(name => "scripts/tests/" + name).sort());
  const chosen = [];
  const shared = "scripts/tests/reviewPageAssets.test.mjs";
  for (const [selection, prefix] of [["groups", /^work/], ["reviews", /^review(?!File)/], ["files", /^reviewFile/]]) {
    const paths = list(selection);
    assert.ok(paths.length);
    assert.equal(paths.includes(shared), selection !== "groups");
    assert.ok(paths.every(path => path === shared || prefix.test(path.split("/").at(-1))));
    chosen.push(...paths);
  }
  assert.deepEqual(chosen.sort(), [...all, shared].sort());
});

test("the browser option includes the ordinary CI review cases and preserves the group gate", async () => {
  const ci = await readFile(new URL("../test-platform-browser-ci.sh", dir), "utf8");
  const expected = Array.from(ci.matchAll(/^node --test (scripts\/tests\/review\w+\.browser\.mjs)$/gm), m => m[1]);
  assert.ok(expected.length >= 7);
  const groups = "scripts/test-platform-browser-groups.sh";
  assert.deepEqual(list("--browser").sort(), [...list(), ...expected, groups].sort());
  assert.deepEqual(list("groups", "--browser"), [...list("groups"), groups]);
  assert.deepEqual(list("files", "--browser"), [...list("files"), "scripts/tests/reviewFiles.browser.mjs"]);
});

test("invalid selections and missing browser tools fail before starting any suite", () => {
  for (const args of [["files", "reviews"], ["--test-skip"], ["./groups"], ["--browser", "--browser"], ["groups", "--browser"]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage|CYANREX_PLAYWRIGHT_MODULE/);
  }
});

test("a failing check stops the sequence immediately and returns its exit code", () => {
  const env = { CYANREX_PLAYWRIGHT_MODULE: "playwright", CYANREX_CHROMIUM_PATH: "chrome" };
  for (const fail of [1, 2, 3]) {
    const calls = [];
    const status = checkCollaborationUi(["--browser"], { env, execute(command, args) {
      calls.push([command, args]);
      return calls.length === fail ? 42 : 0;
    } });
    assert.equal(status, 42);
    assert.equal(calls.length, fail);
    assert.deepEqual(calls[0], [process.execPath, ["--test", ...list()]]);
    if (fail >= 2) assert.deepEqual(calls[1][1].slice(0, 2), ["--test", "--test-concurrency=1"]);
    if (fail === 3) assert.deepEqual(calls[2], ["bash", ["scripts/test-platform-browser-groups.sh"]]);
  }
});

test("both contributor guides and compact maps point directly to the collaboration UI extension guide", async () => {
  for (const [lang, suffix] of [["en", ""], ["zh-CN", ".zh-CN"]]) {
    const target = `docs/${lang}/architecture.md#collaboration-ui`;
    for (const file of [`CONTRIBUTING${suffix}.md`, `scripts/README${suffix}.md`, `docs/${lang}/architecture-map.md`]) {
      await assertDocumentationReference(file, target, { maxDepth: 1 });
    }
  }
});
