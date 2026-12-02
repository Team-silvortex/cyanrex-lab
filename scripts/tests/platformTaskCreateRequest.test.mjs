import assert from "node:assert/strict";
import test from "node:test";
import { platformRequest } from "../../engine/src/bin/cyanrex-platform/session_ui/request.js";

const path = "/platform/v1/tasks";
const invalid = { message: "platformRequest.unknown" };
const reply = (raw = "{}", status = 201) => new Response(raw,
  { status, headers: { "content-type": "application/json" } });

test("only exact empty-Task collection POST uses the existing private same-origin transport", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (target, options) => { calls.push({ target, options }); return reply(); });
  assert.deepEqual(await platformRequest(path, "POST", { body: "{}" }), { status: 201, raw: "{}" });
  assert.equal(calls.length, 1); assert.equal(calls[0].target, path);
  const options = calls[0].options;
  for (const [key, value] of Object.entries({ method: "POST", mode: "same-origin", credentials: "same-origin",
    cache: "no-store", redirect: "error", body: "{}" })) assert.equal(options[key], value);
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(options.headers, { "X-Cyanrex-Platform-Request": "1", "Content-Type": "application/json" });
});

test("collection aliases, wrong methods and unbound publication are refused before handoff", async t => {
  let calls = 0, handed = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return reply(); });
  for (const [target, method] of [[path, "GET"], [path, "PUT"], [path, "DELETE"], [path, "post"],
    [path + "/", "POST"], [path + "?", "POST"], [path + "?owner=other", "POST"],
    [path + "#x", "POST"], [path + "\n", "POST"], [path + "\r", "POST"],
    ["/platform/v1/%74asks", "POST"], ["/platform/v1/./tasks", "POST"],
    ["https://example.invalid" + path, "POST"], ["//example.invalid" + path, "POST"],
    ["/platform/v1/text-artifacts", "POST"]])
    await assert.rejects(platformRequest(target, method, { body: "{}", onHandedOff() { handed++; } }), invalid);
  assert.equal(calls, 0); assert.equal(handed, 0);
});

test("creation body admission is a string bounded by 64KiB of UTF-8 including the exact boundary", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_target, options) => { calls.push(options.body); return reply(); });
  for (const body of [undefined, null, {}, new String("{}"), "x".repeat(64 * 1024 + 1),
    "é".repeat(32 * 1024) + "a"])
    await assert.rejects(platformRequest(path, "POST", { body }), invalid);
  assert.equal(calls.length, 0);
  const body = "é".repeat(32 * 1024);
  await platformRequest(path, "POST", { body });
  assert.deepEqual(calls, [body]);
});

test("creation replies keep the independent inclusive 128KiB and 4096-frame budgets", async t => {
  const exact = "x".repeat(128 * 1024);
  t.mock.method(globalThis, "fetch", async () => reply(exact));
  assert.equal((await platformRequest(path, "POST", { body: "{}" })).raw, exact);
  t.mock.method(globalThis, "fetch", async () => reply(exact + "x"));
  await assert.rejects(platformRequest(path, "POST", { body: "{}" }), invalid);
  const response = count => new Response(new ReadableStream({ start(controller) {
    for (let index = 0; index < count; index++) controller.enqueue(new Uint8Array([120]));
    controller.close();
  } }), { status: 201, headers: { "content-type": "application/json" } });
  t.mock.method(globalThis, "fetch", async () => response(4096));
  assert.equal((await platformRequest(path, "POST", { body: "{}" })).raw.length, 4096);
  t.mock.method(globalThis, "fetch", async () => response(4097));
  await assert.rejects(platformRequest(path, "POST", { body: "{}" }), invalid);
});

test("denial headers reach the caller before a held error body and timeout stays unconfirmed", async t => {
  let denied = 0, fire, calls = 0, handed = 0;
  t.mock.method(globalThis, "setTimeout", (callback, delay) => { assert.equal(delay, 10_000); fire = callback; return 1; });
  t.mock.method(globalThis, "clearTimeout", () => {});
  const response = new Response(new ReadableStream({ start() {} }),
    { status: 401, headers: { "content-type": "application/json" } });
  t.mock.method(globalThis, "fetch", async () => { calls++; return response; });
  const request = platformRequest(path, "POST", { body: "{}", onHandedOff() { handed++; },
    onDenied(status) { assert.equal(status, 401); denied++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(denied, 1); fire();
  await assert.rejects(request, error => error.message === invalid.message && error.deniedStatus === 401);
  assert.equal(calls, 1); assert.equal(handed, 1);
});

test("a creation timeout does not replay and late original bytes cannot confirm the stopped wait", async t => {
  let fire, settle, calls = 0;
  t.mock.method(globalThis, "setTimeout", (callback, delay) => { assert.equal(delay, 10_000); fire = callback; return 1; });
  t.mock.method(globalThis, "clearTimeout", () => {});
  t.mock.method(globalThis, "fetch", () => { calls++; return new Promise(resolve => { settle = resolve; }); });
  const request = platformRequest(path, "POST", { body: "{}" }); fire();
  await assert.rejects(request, invalid);
  settle(reply()); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
});
