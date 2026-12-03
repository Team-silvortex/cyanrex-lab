// Real native metadata-only host, natural login and passive CDP observations. No API mocks.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { createObservations } from "../platform_browser_task_metadata/observations.mjs";
import { createCdpResponses } from "../platform_browser_task_metadata/cdp-responses.mjs";

const lines = createInterface({ input: process.stdin, terminal: false });
const input = lines[Symbol.asyncIterator]();
const read = async () => {
  const next = await input.next();
  assert.ok(!next.done && Buffer.byteLength(next.value) < 16 * 1024, "bounded private IPC required");
  return JSON.parse(next.value);
};
const emit = value => process.stdout.write(`${JSON.stringify(value)}\n`);
const advance = async () => assert.deepEqual(await read(), { continue: true });
const hash = value => createHash("sha256").update(value, "utf8").digest("hex");
let context, directory, stage = "reference-removal-startup";

async function run(config) {
  assert.equal(typeof config.revoked, "boolean");
  assert.ok([1, 3].includes(config.initial_count));
  assert.equal(config.removed_index, config.initial_count === 3 ? 1 : 0);
  for (const key of ["CYANREX_PLAYWRIGHT_MODULE", "CYANREX_CHROMIUM_PATH"])
    assert.ok(process.env[key] && isAbsolute(process.env[key]), "explicit browser dependency required");
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  directory = await fs.mkdtemp(join(tmpdir(), "cyanrex-platform-reference-removal-"));
  await fs.chmod(directory, 0o700);
  context = await chromium.launchPersistentContext(join(directory, "profile"), {
    executablePath: process.env.CYANREX_CHROMIUM_PATH, headless: true, ignoreHTTPSErrors: false,
    viewport: { width: 1100, height: 1000 }, env: { ...process.env,
      XDG_DATA_HOME: join(directory, "data"), XDG_CONFIG_HOME: join(directory, "config"),
      XDG_CACHE_HOME: join(directory, "cache") },
  });
  const page = context.pages()[0], origin = new URL(config.origin).origin;
  assert.equal(new URL(origin).protocol, "http:");
  const session = "/platform/v1/session", task = `/platform/v1/tasks/${config.text_id}`, save = `${task}/content`;
  const staticPaths = new Set(["/platform/", "/platform/ui/app.js", "/platform/ui/labels.js",
    "/platform/ui/style.css", "/platform/ui/tasks.js", "/platform/ui/task-contract.js",
    "/platform/ui/task-edit.js", "/platform/ui/request.js", "/platform/ui/body-contract.js",
    "/platform/ui/task-save/taskContentSave.js", "/platform/ui/task-save/taskSaveContract.js",
    "/platform/ui/task-save/taskDraft.js", "/platform/ui/task-save/taskPayloadLanguage.js", "/favicon.ico"]);
  const calls = [], errors = [], observations = createObservations();
  const responses = await createCdpResponses(await context.newCDPSession(page));
  let privateToken;
  page.on("pageerror", () => errors.push("unexpected reference-removal browser runtime error"));
  page.on("request", request => {
    const url = new URL(request.url()), method = request.method();
    const record = { path: url.pathname, method }; calls.push(record);
    observations.track("request-contract", async () => {
      assert.equal(url.origin, origin); assert.ok(!url.username && !url.password && !url.hash);
      if (staticPaths.has(url.pathname)) { assert.equal(method, "GET"); assert.equal(url.search, ""); return; }
      const headers = await request.allHeaders();
      assert.equal(headers.authorization, undefined); assert.equal(headers["x-cyanrex-platform-request"], "1");
      assert.equal(headers["sec-fetch-mode"], "same-origin"); assert.equal(headers["sec-fetch-site"], "same-origin");
      if (url.pathname === `${session}/login`) {
        assert.equal(method, "POST"); assert.equal(headers.origin, origin); assert.equal(url.search, ""); return;
      }
      if (url.pathname === save) {
        assert.equal(method, "PUT"); assert.equal(url.search, ""); assert.equal(headers.origin, origin);
        assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
        assert.match(headers["content-type"], /^application\/json(?:;\s*charset=utf-8)?$/i);
        record.body = JSON.parse(request.postData());
        assert.deepEqual(Object.keys(record.body).sort(), ["expected_revision", "manifest", "schema_version"]); return;
      }
      assert.equal(method, "GET", "no Artifact publication/deletion, Task creation or write replay");
      if (url.pathname === session) { assert.equal(url.search, ""); return; }
      assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
      if (url.pathname === "/platform/v1/task-index") {
        assert.deepEqual([...url.searchParams], [["limit", "20"]]); return;
      }
      assert.equal(url.pathname, task); assert.equal(url.search, "");
    });
  });
  const puts = () => calls.filter(call => call.path === save && call.method === "PUT");
  const reads = () => calls.filter(call => call.method === "GET" && call.path.startsWith("/platform/v1/")).length;
  const incoming = (path, method) => {
    const response = responses.expect(`${origin}${path}`, method);
    observations.track(method === "GET" ? "reply-task" : "reply-save", async () => { await response; });
    return response;
  };
  const flush = async () => {
    observations.track("reply-observer", () => responses.check());
    await observations.drain(); assert.deepEqual(errors, []);
  };
  const state = async (id, expected) => {
    stage = `${id}-${expected}`;
    await page.waitForFunction(({ id, expected }) => document.getElementById(id)?.dataset.state === expected
      && document.body.dataset.busy === "false", { id, expected }, { timeout: 10000 });
    await flush();
  };
  const safe = async () => {
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    assert.ok(!(await page.evaluate(() => document.cookie)).includes("cyanrex_platform_session"));
    assert.ok(!(await page.locator("body").textContent()).includes(config.foreign_title));
    assert.equal(await page.evaluate(() => Object.hasOwn(globalThis, "__privateTaskExecuted")), false);
    assert.equal(page.frames().length, 1); assert.equal(context.pages().length, 1);
    assert.equal(await page.locator("#task-text script, #task-text img").count(), 0); await flush();
  };
  const fields = async () => ({ title: await page.locator("#task-edit-title").inputValue(),
    filename: await page.locator("#task-edit-filename").inputValue(),
    language: await page.locator("#task-edit-language").inputValue(),
    count: await page.locator("#task-edit-item option").count(),
    selected: await page.locator("#task-edit-item").evaluate(node => node.selectedIndex) });
  const open = async expected => {
    await page.locator("#load-tasks").click(); await state("task-read-state", "listed");
    const pending = incoming(task, "GET");
    await page.locator(`#task-list button[data-task-id="${config.text_id}"]`).click();
    await state("task-read-state", expected);
    const result = await pending; assert.equal(result.status, 200); return result.body;
  };

  await page.goto(`${origin}/platform/`); await state("status", "unauthenticated");
  assert.equal(await page.locator("body").getAttribute("data-task-text-publication"), "disabled");
  assert.equal(reads(), 1); assert.equal(puts().length, 0);
  assert.ok(!Object.hasOwn(config, "otp")); emit({ phase: "ready_login" });
  const fresh = await read(); assert.deepEqual(Object.keys(fresh), ["otp"]); assert.match(fresh.otp, /^[0-9]{6}$/);
  await page.locator("#username").fill(config.username); await page.locator("#password").fill(config.password);
  await page.locator("#otp").fill(fresh.otp); await page.locator("#login").click(); await state("status", "active");
  const cookies = (await context.cookies(`${origin}${session}`)).filter(cookie => cookie.name === "cyanrex_platform_session");
  assert.equal(cookies.length, 1); const cookie = cookies[0]; privateToken = cookie.value;
  assert.match(privateToken, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.equal(cookie.domain, new URL(origin).hostname); assert.equal(cookie.path, "/platform/v1");
  assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, "Strict"); assert.equal(cookie.secure, false);
  assert.equal(cookie.expires, -1); assert.equal(reads(), 2);
  assert.equal(calls.filter(call => call.path === `${session}/login`).length, 1);
  await safe(); emit({ phase: "authenticated", digest: hash(privateToken) }); await advance();

  const baseline = await open("opened");
  stage = "original-task-and-exact-text-baseline";
  assert.equal(baseline.task.revision, 2); assert.equal(baseline.task.title, config.text_title);
  assert.equal(baseline.task.definition, null); assert.equal(baseline.task.status, "draft");
  assert.equal(baseline.manifest.payload.length, config.initial_count);
  assert.deepEqual(baseline.task.input_refs, baseline.manifest.payload.map(item => item.artifact));
  assert.deepEqual(baseline.contents.map(item => item.text),
    config.initial_count === 3 ? [config.first_text, config.second_text, config.third_text] : [config.first_text]);
  await page.locator("#edit-task").click(); await state("task-edit-state", "clean");
  await page.locator("#task-edit-item").selectOption({ index: config.removed_index });
  const originalFields = await fields(), before = reads();
  stage = "reference-removal-cancel-keeps-original-draft";
  assert.equal(await page.locator("#remove-task-text").isEnabled(), true);
  await page.locator("#remove-task-text").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "cancel-save-metadata");
  assert.equal(puts().length, 0); assert.deepEqual(await fields(), originalFields);
  await page.locator("#cancel-save-metadata").click(); await state("task-edit-state", "clean");
  assert.deepEqual(await fields(), originalFields); assert.equal(puts().length, 0); assert.equal(reads(), before);
  await page.locator("#remove-task-text").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "cancel-save-metadata");
  const expected = structuredClone(baseline.manifest); expected.payload.splice(config.removed_index, 1);
  emit({ phase: "reviewed" }); await advance();

  const saved = incoming(save, "PUT");
  await page.locator("#confirm-save-metadata").evaluate(node => { node.click(); node.click(); });
  await state("task-edit-state", config.revoked ? "quarantined" : "saved");
  const response = await saved;
  stage = "single-put-exact-replacement-and-receipt";
  assert.equal(puts().length, 1); assert.equal(reads(), before, "no implicit content read after removal or refusal");
  assert.deepEqual(puts()[0].body, { schema_version: 1, expected_revision: 2, manifest: expected });
  assert.equal(calls.filter(call => call.method !== "GET").length, 2, "one login and one confirmed PUT only");
  if (config.revoked) {
    assert.equal(response.status, 401);
    assert.deepEqual(response.body, { schema_version: 1, error: { code: "invalid_session", outcome: "unconfirmed" } });
    assert.notEqual(await page.locator("#status").getAttribute("data-state"), "active");
    assert.equal(await page.locator("#task-list button").count(), 0);
    assert.equal(await page.locator("#task-payload-select option").count(), 0);
    assert.equal(await page.locator("#task-edit-item option").count(), 0);
    assert.equal(await page.locator("#task-edit-title").inputValue(), "");
    assert.equal(await page.locator("#task-text").textContent(), "");
    assert.equal(await page.locator("#task-content-title").textContent(), "");
    assert.equal(await page.locator("#task-metadata-editor").isVisible(), false);
  } else {
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body).sort(), ["manifest", "schema_version", "task"]);
    assert.equal(response.body.schema_version, 1); assert.deepEqual(response.body.manifest, expected);
    assert.equal(response.body.task.revision, 3); assert.equal(response.body.task.title, baseline.task.title);
    assert.deepEqual(response.body.task.input_refs, expected.payload.map(item => item.artifact));
    for (const key of ["owner", "reference", "created_at", "status", "definition"])
      assert.deepEqual(response.body.task[key], baseline.task[key]);
    assert.equal(await page.locator("#task-edit-state").getAttribute("data-i18n"), "referenceRemoved");
    assert.equal(await page.locator("#task-metadata-editor").isVisible(), false);
    assert.equal(await page.locator("#edit-task").isDisabled(), true, "a PUT receipt cannot supply a new editable GET baseline");
    assert.equal(await page.locator("#task-payload-select option").count(), config.initial_count - 1);
    assert.equal(await page.locator("#task-text").textContent(), config.initial_count === 3 ? config.first_text : "");
    await page.locator("#edit-task").evaluate(node => node.click());
    assert.equal(await page.locator("#task-metadata-editor").isVisible(), false); assert.equal(reads(), before);
  }
  await safe(); emit({ phase: config.revoked ? "denied" : "saved" }); await advance();
  if (!config.revoked) {
    const reread = await open(expected.payload.length ? "opened" : "empty");
    assert.equal(reread.task.revision, 3); assert.deepEqual(reread.manifest, expected);
    assert.deepEqual(reread.contents, baseline.contents.filter((_item, index) => index !== config.removed_index));
    assert.equal(await page.locator("#edit-task").isEnabled(), true);
    await page.locator("#edit-task").click(); await state("task-edit-state", "clean");
    assert.equal(await page.locator("#task-edit-item option").count(), expected.payload.length);
    assert.equal(reads(), before + 2); assert.equal(puts().length, 1);
  }
  assert.equal(calls.filter(call => call.method !== "GET").length, 2);
  await safe(); emit({ phase: "terminal" }); await advance();
  await responses.close(); await context.close(); context = undefined; emit({ phase: "complete" });
}

try { await run(await read()); }
catch (error) {
  const check = /^(?:request|reply)-[a-z-]+$/.test(error?.check) ? error.check
    : error?.name === "TimeoutError" ? "browser-wait-timeout" : "fixture-assertion";
  emit({ phase: "failure", stage, check });
  process.stderr.write("platform reference-removal browser fixture failed\n"); process.exitCode = 1;
}
finally { await context?.close().catch(() => {}); lines.close(); if (directory) await fs.rm(directory, { recursive: true, force: true }); }
