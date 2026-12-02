// Actual private host, natural dedicated Cookie and passive response observation only.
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
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const collection = "/platform/v1/tasks", session = "/platform/v1/session";
let context, directory, stage = "creation-browser-startup";

async function run(config) {
  for (const key of ["CYANREX_PLAYWRIGHT_MODULE", "CYANREX_CHROMIUM_PATH"])
    assert.ok(process.env[key] && isAbsolute(process.env[key]), "explicit browser dependency required");
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  directory = await fs.mkdtemp(join(tmpdir(), "cyanrex-platform-browser-create-"));
  await fs.chmod(directory, 0o700);
  context = await chromium.launchPersistentContext(join(directory, "profile"), {
    executablePath: process.env.CYANREX_CHROMIUM_PATH, headless: true, ignoreHTTPSErrors: false,
    viewport: { width: 1100, height: 1000 }, env: { ...process.env,
      XDG_DATA_HOME: join(directory, "data"), XDG_CONFIG_HOME: join(directory, "config"),
      XDG_CACHE_HOME: join(directory, "cache") },
  });
  const page = context.pages()[0], origin = new URL(config.origin).origin;
  assert.equal(new URL(origin).protocol, "http:");
  const staticPaths = new Set(["/platform/", "/platform/ui/app.js", "/platform/ui/labels.js",
    "/platform/ui/style.css", "/platform/ui/tasks.js", "/platform/ui/task-contract.js",
    "/platform/ui/task-edit.js", "/platform/ui/request.js", "/platform/ui/body-contract.js",
    "/platform/ui/task-save/taskContentSave.js", "/platform/ui/task-save/taskSaveContract.js",
    "/platform/ui/task-save/taskDraft.js", "/platform/ui/task-save/taskPayloadLanguage.js", "/favicon.ico"]);
  const calls = [], errors = [], observations = createObservations();
  const responses = await createCdpResponses(await context.newCDPSession(page));
  let privateToken = null, createdId = null;
  page.on("pageerror", () => errors.push("unexpected creation browser runtime error"));
  page.on("request", request => {
    const url = new URL(request.url()), method = request.method();
    const record = { path: url.pathname, query: url.search, method };
    calls.push(record);
    if (record.path === collection && method === "POST") record.body = JSON.parse(request.postData());
    observations.track("request-contract", async () => {
      assert.equal(url.origin, origin); assert.ok(!url.username && !url.password && !url.hash);
      if (staticPaths.has(url.pathname)) {
        assert.equal(method, "GET"); assert.equal(url.search, ""); return;
      }
      const headers = await request.allHeaders();
      assert.equal(headers.authorization, undefined);
      assert.equal(headers["x-cyanrex-platform-request"], "1");
      assert.equal(headers["sec-fetch-mode"], "same-origin");
      assert.equal(headers["sec-fetch-site"], "same-origin");
      if (url.pathname === `${session}/login`) {
        assert.equal(method, "POST"); assert.equal(headers.origin, origin); assert.equal(url.search, ""); return;
      }
      if (url.pathname === collection) {
        assert.equal(method, "POST"); assert.equal(url.search, ""); assert.equal(headers.origin, origin);
        assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
        assert.match(headers["content-type"], /^application\/json(?:;\s*charset=utf-8)?$/i);
        assert.deepEqual(Object.keys(record.body).sort(), ["schema_version", "task_id", "title"]);
        assert.equal(record.body.schema_version, 1); assert.match(record.body.task_id, uuid);
        assert.ok([config.create_title, config.denied_title].includes(record.body.title)); return;
      }
      assert.equal(method, "GET", "no Artifact publication, Task PUT/status write, logout or replay");
      assert.equal(url.search, "");
      if (url.pathname === session) return;
      assert.equal(url.pathname, `${collection}/${createdId}`);
      assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
    });
  });
  const posts = () => calls.filter(call => call.path === collection && call.method === "POST");
  const reads = () => calls.filter(call => call.method === "GET" && call.path.startsWith("/platform/v1/"));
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
  const incoming = (path, method) => {
    const response = responses.expect(`${origin}${path}`, method);
    observations.track(method === "POST" ? "reply-create" : "reply-task", async () => { await response; });
    return response;
  };
  const safe = async () => {
    const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(![privateToken, config.password, config.otp, config.create_title, config.denied_title]
      .filter(Boolean).some(value => stored.includes(value)), "no private Web Storage persistence");
    assert.ok(!(await page.locator("body").textContent()).includes(config.foreign_title));
    assert.ok(!(await page.evaluate(() => document.cookie)).includes("cyanrex_platform_session"));
    assert.equal(await page.evaluate(() => Object.hasOwn(globalThis, "__createExecuted")), false);
    assert.equal(page.frames().length, 1); assert.equal(context.pages().length, 1);
    assert.equal(await page.locator("#task-list script, #task-content script").count(), 0);
    await flush();
  };
  await page.goto(`${origin}/platform/`); await state("status", "unauthenticated");
  assert.equal(await page.locator("body").getAttribute("data-task-text-publication"), "disabled");
  assert.equal(await page.locator("#new-task").isDisabled(), true);
  assert.equal(posts().length, 0); assert.equal(reads().length, 1);
  assert.ok(!Object.hasOwn(config, "otp")); emit({ phase: "ready_login" });
  const fresh = await read(); assert.deepEqual(Object.keys(fresh), ["otp"]); assert.match(fresh.otp, /^[0-9]{6}$/);
  config.otp = fresh.otp;
  await page.locator("#username").fill(config.username); await page.locator("#password").fill(config.password);
  await page.locator("#otp").fill(config.otp); await page.locator("#login").click(); await state("status", "active");
  const cookies = (await context.cookies(`${origin}${session}`)).filter(cookie => cookie.name === "cyanrex_platform_session");
  assert.equal(cookies.length, 1); const cookie = cookies[0]; privateToken = cookie.value;
  assert.match(privateToken, uuid); assert.equal(cookie.domain, new URL(origin).hostname);
  assert.equal(cookie.path, "/platform/v1"); assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, "Strict"); assert.equal(cookie.secure, false); assert.equal(cookie.expires, -1);
  assert.equal(await page.locator("#password").inputValue(), ""); assert.equal(await page.locator("#otp").inputValue(), "");
  assert.equal(reads().length, 2); assert.equal(posts().length, 0);
  await safe(); emit({ phase: "authenticated", digest: createHash("sha256").update(privateToken).digest("hex") }); await advance();

  await page.locator("#new-task").click(); await state("task-edit-state", "dirty");
  await page.locator("#task-edit-title").fill(config.create_title);
  assert.equal(await page.locator("#task-edit-item option").count(), 0);
  assert.equal(await page.locator("#task-text-editor").isVisible(), false);
  await page.locator("#save-task-metadata").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "cancel-save-metadata");
  await page.locator("#cancel-save-metadata").click(); await state("task-edit-state", "dirty");
  assert.equal(posts().length, 0); assert.equal(reads().length, 2);
  assert.equal(await page.locator("#task-edit-title").inputValue(), config.create_title);
  await safe(); emit({ phase: "cancelled" }); await advance();

  await page.locator("#save-task-metadata").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  const createdResponse = incoming(collection, "POST");
  await page.locator("#confirm-save-metadata").click(); await state("task-edit-state", "created");
  const created = await createdResponse; assert.equal(created.status, 201);
  assert.equal(posts().length, 1); assert.equal(reads().length, 2);
  createdId = posts()[0].body.task_id; const receipt = created.body;
  assert.deepEqual(Object.keys(receipt).sort(), ["manifest", "schema_version", "task"]);
  assert.equal(receipt.schema_version, 1); assert.equal(receipt.task.reference.task_id, createdId);
  assert.equal(receipt.task.title, config.create_title); assert.equal(receipt.task.definition, null);
  assert.equal(receipt.task.status, "draft"); assert.equal(receipt.task.revision, 1);
  assert.equal(receipt.task.created_at, receipt.task.updated_at); assert.deepEqual(receipt.task.input_refs, []);
  assert.deepEqual(receipt.manifest, { schema_version: 1, title: config.create_title, payload: [] });
  assert.equal(await page.locator("#task-content").isVisible(), false);
  assert.equal(await page.locator("#edit-task").isDisabled(), true);
  assert.equal(await page.locator("#task-list button[data-task-id]").count(), 1);
  assert.equal(await page.locator("#task-list .task-entry-title").textContent(), config.create_title);
  await safe(); emit({ phase: "created", receipt }); await advance();

  const reopenedResponse = incoming(`${collection}/${createdId}`, "GET");
  await page.locator(`#task-list button[data-task-id="${createdId}"]`).click(); await state("task-read-state", "empty");
  const reopened = await reopenedResponse; assert.equal(reopened.status, 200);
  assert.deepEqual(reopened.body, { ...receipt, contents: [] });
  assert.equal(posts().length, 1); assert.equal(reads().length, 3);
  assert.equal(await page.locator("#task-content-title").textContent(), config.create_title);
  assert.equal(await page.locator("#task-payload-select option").count(), 0);
  assert.equal(await page.locator("#task-text").textContent(), "");
  assert.equal(await page.locator("#edit-task").isEnabled(), true);
  await page.locator("#edit-task").click(); await state("task-edit-state", "clean");
  assert.equal(await page.locator("#task-edit-title").inputValue(), config.create_title);
  await page.locator("#task-edit-title").fill("Unsaved title-only editing still works");
  await state("task-edit-state", "dirty"); assert.equal(posts().length, 1);
  assert.equal(calls.filter(call => call.method === "PUT").length, 0);
  await page.locator("#discard-task-edit").click();
  await page.locator("#task-leave-dialog").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "cancel-task-leave");
  await page.locator("#confirm-task-leave").click(); await state("task-edit-state", "clean");
  await safe(); emit({ phase: "reopened" }); await advance();

  await page.locator("#new-task").click(); await state("task-edit-state", "dirty");
  await page.locator("#task-edit-title").fill(config.denied_title);
  await page.locator("#save-task-metadata").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  const deniedId = (await page.locator("#metadata-save-target").textContent()).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?.[0];
  assert.match(deniedId, uuid); assert.notEqual(deniedId, createdId);
  assert.equal(posts().length, 1); emit({ phase: "revoked_ready", task_id: deniedId }); await advance();
  const deniedResponse = incoming(collection, "POST");
  await page.locator("#confirm-save-metadata").click(); await state("task-edit-state", "quarantined");
  const denied = await deniedResponse; assert.equal(denied.status, 401);
  assert.deepEqual(denied.body, { schema_version: 1, error: { code: "invalid_session", outcome: "unconfirmed" } });
  assert.equal(posts().length, 2); assert.equal(posts()[1].body.task_id, deniedId);
  assert.equal(reads().length, 3); assert.equal(calls.filter(call => call.method === "PUT").length, 0);
  assert.equal(await page.locator("#task-edit-title").inputValue(), "");
  assert.equal(await page.locator("#task-metadata-editor").isVisible(), false);
  assert.equal(await page.locator("#task-list button").count(), 0);
  assert.notEqual(await page.locator("#status").getAttribute("data-state"), "active");
  assert.ok(!(await page.locator("body").textContent()).includes(config.denied_title));
  for (const locale of ["ko", "zh-CN", "en"]) await page.locator("#locale").selectOption(locale);
  assert.equal(posts().length, 2); assert.equal(reads().length, 3);
  await safe(); emit({ phase: "denied" }); await advance();
  await responses.close(); await context.close(); context = undefined;
  emit({ phase: "complete" });
}

try { await run(await read()); }
catch (error) {
  const check = typeof error?.check === "string" && /^(?:request|reply)-[a-z-]+$/.test(error.check)
    ? error.check : error?.name === "TimeoutError" ? "browser-wait-timeout" : "fixture-assertion";
  emit({ phase: "failure", stage, check }); process.stderr.write("platform creation browser fixture failed\n"); process.exitCode = 1;
}
finally {
  await context?.close().catch(() => {}); lines.close();
  if (directory) await fs.rm(directory, { recursive: true, force: true });
}
