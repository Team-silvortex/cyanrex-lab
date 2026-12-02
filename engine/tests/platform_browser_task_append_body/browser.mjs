// Real narrow append: one new publication, exact prior prefix, natural Cookie and passive CDP.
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
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
let context, directory, stage = "append-body-browser-startup";

async function run(config) {
  assert.equal(config.tls, false); assert.equal(typeof config.revoked, "boolean");
  for (const key of ["CYANREX_PLAYWRIGHT_MODULE", "CYANREX_CHROMIUM_PATH"])
    assert.ok(process.env[key] && isAbsolute(process.env[key]), "explicit browser dependency required");
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  directory = await fs.mkdtemp(join(tmpdir(), "cyanrex-platform-browser-append-body-"));
  await fs.chmod(directory, 0o700);
  context = await chromium.launchPersistentContext(join(directory, "profile"), {
    executablePath: process.env.CYANREX_CHROMIUM_PATH, headless: true, ignoreHTTPSErrors: false,
    viewport: { width: 1100, height: 1000 }, env: { ...process.env,
      XDG_DATA_HOME: join(directory, "data"), XDG_CONFIG_HOME: join(directory, "config"),
      XDG_CACHE_HOME: join(directory, "cache") },
  });
  const page = context.pages()[0], origin = new URL(config.origin).origin;
  assert.equal(new URL(origin).protocol, "http:");
  const session = "/platform/v1/session", task = `/platform/v1/tasks/${config.text_id}`;
  const publish = `${task}/text-artifacts`, replace = `${task}/content`;
  const staticPaths = new Set(["/platform/", "/platform/ui/app.js", "/platform/ui/labels.js",
    "/platform/ui/style.css", "/platform/ui/tasks.js", "/platform/ui/task-contract.js",
    "/platform/ui/task-edit.js", "/platform/ui/request.js", "/platform/ui/body-contract.js",
    "/platform/ui/task-save/taskContentSave.js", "/platform/ui/task-save/taskSaveContract.js",
    "/platform/ui/task-save/taskDraft.js", "/platform/ui/task-save/taskPayloadLanguage.js", "/favicon.ico"]);
  const calls = [], errors = [], observations = createObservations();
  const responses = await createCdpResponses(await context.newCDPSession(page));
  let privateToken = null, putRequested;
  const actualPut = new Promise(resolve => { putRequested = resolve; });
  page.on("pageerror", () => errors.push("unexpected append-body browser runtime error"));
  page.on("request", request => {
    const url = new URL(request.url()), method = request.method();
    const record = { path: url.pathname, query: url.search, method }; calls.push(record);
    if (url.pathname === publish || url.pathname === replace) record.body = JSON.parse(request.postData());
    if (url.pathname === replace) putRequested();
    observations.track("request-contract", async () => {
      assert.equal(url.origin, origin); assert.ok(!url.username && !url.password && !url.hash);
      if (staticPaths.has(url.pathname)) { assert.equal(method, "GET"); assert.equal(url.search, ""); return; }
      const headers = await request.allHeaders();
      assert.equal(headers.authorization, undefined); assert.equal(headers["x-cyanrex-platform-request"], "1");
      assert.equal(headers["sec-fetch-mode"], "same-origin"); assert.equal(headers["sec-fetch-site"], "same-origin");
      if (url.pathname === `${session}/login`) {
        assert.equal(method, "POST"); assert.equal(url.search, ""); assert.equal(headers.origin, origin); return;
      }
      if (url.pathname === publish || url.pathname === replace) {
        assert.equal(method, url.pathname === publish ? "POST" : "PUT"); assert.equal(url.search, "");
        assert.equal(headers.origin, origin); assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
        assert.match(headers["content-type"], /^application\/json(?:;\s*charset=utf-8)?$/i); return;
      }
      assert.equal(method, "GET", "no Task creation/status, unbound publication, logout or replay");
      if (url.pathname === session) { assert.equal(url.search, ""); return; }
      assert.equal(headers.cookie, `cyanrex_platform_session=${privateToken}`);
      if (url.pathname === "/platform/v1/task-index") {
        assert.deepEqual([...url.searchParams], [["limit", "20"]]); return;
      }
      assert.equal(url.pathname, task); assert.equal(url.search, "");
    });
  });
  const posts = () => calls.filter(call => call.path === publish && call.method === "POST");
  const puts = () => calls.filter(call => call.path === replace && call.method === "PUT");
  const reads = () => calls.filter(call => call.method === "GET" && call.path.startsWith("/platform/v1/")).length;
  const flush = async () => {
    observations.track("reply-observer", () => responses.check());
    await observations.drain(); assert.deepEqual(errors, []);
  };
  const state = async (id, expected) => {
    stage = `${id}-${expected}`;
    await page.waitForFunction(({ id, expected }) => document.getElementById(id)?.dataset.state === expected
      && document.body.dataset.busy === "false", { id, expected }, { timeout: 10000 }); await flush();
  };
  const incoming = (path, method) => {
    const response = responses.expect(`${origin}${path}`, method);
    observations.track(method === "GET" ? "reply-task" : "reply-save", async () => { await response; }); return response;
  };
  const safe = async () => {
    const stored = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(![privateToken, config.password, config.otp, config.append_title, config.append_text, config.first_text, config.second_text]
      .filter(Boolean).some(value => stored.includes(value)), "private work never persists in Web Storage");
    assert.ok(!(await page.locator("body").textContent()).includes(config.foreign_title));
    assert.ok(!(await page.evaluate(() => document.cookie)).includes("cyanrex_platform_session"));
    assert.equal(await page.evaluate(() => Object.hasOwn(globalThis, "__firstBodyExecuted")), false);
    assert.equal(await page.evaluate(() => Object.hasOwn(globalThis, "__privateTaskExecuted")), false);
    assert.equal(page.frames().length, 1); assert.equal(context.pages().length, 1);
    assert.equal(await page.locator("#task-text script, #task-text img").count(), 0); await flush();
  };
  await page.goto(`${origin}/platform/`); await state("status", "unauthenticated");
  assert.equal(await page.locator("body").getAttribute("data-task-text-publication"), "enabled");
  assert.equal(posts().length, 0); assert.equal(puts().length, 0); assert.equal(reads(), 1);
  assert.ok(!Object.hasOwn(config, "otp")); emit({ phase: "ready_login" });
  const fresh = await read(); assert.deepEqual(Object.keys(fresh), ["otp"]); assert.match(fresh.otp, /^[0-9]{6}$/);
  config.otp = fresh.otp;
  await page.locator("#username").fill(config.username); await page.locator("#password").fill(config.password);
  await page.locator("#otp").fill(config.otp); await page.locator("#login").click(); await state("status", "active");
  const cookies = (await context.cookies(`${origin}${session}`)).filter(cookie => cookie.name === "cyanrex_platform_session");
  assert.equal(cookies.length, 1); const cookie = cookies[0]; privateToken = cookie.value;
  assert.match(privateToken, uuid); assert.equal(cookie.domain, new URL(origin).hostname);
  assert.equal(cookie.path, "/platform/v1"); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, "Strict");
  assert.equal(cookie.secure, false); assert.equal(cookie.expires, -1); assert.equal(reads(), 2);
  await safe(); emit({ phase: "authenticated", digest: hash(privateToken) }); await advance();

  await page.locator("#load-tasks").click(); await state("task-read-state", "listed");
  const opened = incoming(task, "GET");
  await page.locator(`#task-list button[data-task-id="${config.text_id}"]`).click(); await state("task-read-state", "opened");
  const firstRead = await opened; assert.equal(firstRead.status, 200); const baseline = firstRead.body;
  assert.equal(baseline.task.title, config.text_title); assert.equal(baseline.task.revision, 1);
  assert.equal(baseline.task.definition, null); assert.equal(baseline.task.status, "draft");
  assert.equal(baseline.task.input_refs.length, 2); assert.equal(baseline.manifest.payload.length, 2);
  assert.equal(baseline.contents.length, 2); assert.equal(baseline.contents[0].text, config.first_text);
  assert.equal(baseline.contents[1].text, config.second_text);
  await page.locator("#edit-task").click(); await state("task-edit-state", "clean");
  stage = "explicit-nonempty-get-edit-append-text-button";
  assert.equal(await page.locator("#add-first-task-text").count(), 1, "explicit nonempty Task Edit needs the append action");
  assert.equal(await page.locator("#add-first-task-text").isVisible(), true);
  assert.equal(await page.locator("#add-first-task-text").getAttribute("data-i18n"), "bodyAddText");
  await page.locator("#add-first-task-text").click(); await state("task-edit-state", "dirty");
  assert.equal(await page.locator("#task-edit-item option").count(), 3);
  assert.equal(await page.locator("#task-edit-item").evaluate(select => select.selectedIndex), 2);
  assert.equal(await page.locator("#task-edit-filename").inputValue(), "notes-3.txt");
  assert.equal(await page.locator("#task-edit-language").inputValue(), "plaintext");
  assert.equal(await page.locator("#task-edit-text").inputValue(), "");
  assert.equal(await page.locator("#add-first-task-text").isVisible(), false);
  stage = "retained-prefix-fields-read-only";
  for (let index = 0; index < 2; index++) {
    await page.locator("#task-edit-item").selectOption({ index });
    const item = baseline.manifest.payload[index];
    assert.equal(await page.locator("#task-edit-filename").inputValue(), item.filename);
    assert.equal(await page.locator("#task-edit-language").inputValue(), item.language);
    assert.equal(await page.locator("#task-edit-text").inputValue(), baseline.contents[index].text.replace(/\r\n?/g, "\n"));
    for (const id of ["task-edit-filename", "task-edit-language", "task-edit-text"])
      assert.equal(await page.locator(`#${id}`).evaluate(field => field.readOnly), true);
  }
  await page.locator("#task-edit-item").selectOption({ index: 2 });
  stage = "new-tail-fields-editable";
  for (const id of ["task-edit-filename", "task-edit-language", "task-edit-text"])
    assert.equal(await page.locator(`#${id}`).evaluate(field => field.readOnly), false);
  await page.locator("#task-edit-title").fill(config.append_title);
  await page.locator("#task-edit-filename").fill(config.append_filename);
  await page.locator("#task-edit-language").fill(config.append_language);
  await page.locator("#task-edit-text").fill(config.append_text);
  stage = "append-review-cancel-preserves-local-tail";
  await page.locator("#save-task-metadata").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.activeElement?.id === "cancel-save-metadata");
  await page.locator("#cancel-save-metadata").click(); await state("task-edit-state", "dirty");
  assert.equal(posts().length, 0); assert.equal(puts().length, 0);
  assert.equal(await page.locator("#task-edit-text").inputValue(), config.append_text);
  const readsBeforeSave = reads(); await safe(); emit({ phase: "prepared" }); await advance();

  await page.locator("#save-task-metadata").click();
  await page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  const publication = incoming(publish, "POST"), replacement = incoming(replace, "PUT");
  await page.locator("#confirm-save-metadata").click();
  stage = "strict-artifact-confirmed-real-put-pending";
  await page.waitForFunction(() => document.getElementById("task-save-progress")?.dataset.confirmedArtifacts === "1"
    && document.getElementById("task-save-progress")?.dataset.taskConfirmed === "false"
    && document.getElementById("task-edit-state")?.dataset.state === "pending"
    && document.body.dataset.busy === "true", null, { timeout: 10000 });
  const published = await publication; await actualPut;
  // Keep pending PUT header checks in the ledger, but do not await allHeaders() while its
  // response is intentionally blocked. Provisional method/body already prove a real PUT.
  assert.equal(published.status, 201); assert.equal(posts().length, 1); assert.equal(puts().length, 1);
  assert.equal(reads(), readsBeforeSave); assert.deepEqual(errors, []);
  const post = posts()[0].body;
  assert.deepEqual(Object.keys(post).sort(), ["artifact_id", "expected", "revision_id", "schema_version", "text"]);
  assert.equal(post.schema_version, 1); assert.equal(post.text, config.append_text);
  assert.deepEqual(post.expected, { task: baseline.task, manifest: baseline.manifest });
  assert.match(post.artifact_id, uuid); assert.match(post.revision_id, uuid);
  for (const old of baseline.task.input_refs) {
    assert.notEqual(post.artifact_id, old.artifact_id); assert.notEqual(post.revision_id, old.revision_id);
  }
  const reference = { workspace: baseline.task.reference.workspace, artifact_id: post.artifact_id,
    revision_id: post.revision_id, sha256: hash(config.append_text) };
  const artifact = published.body.artifact;
  assert.deepEqual(Object.keys(published.body).sort(), ["artifact", "schema_version"]);
  assert.equal(published.body.schema_version, 1); assert.deepEqual(artifact.reference, reference);
  assert.deepEqual(artifact.owner, baseline.task.owner); assert.equal(artifact.title, baseline.task.title);
  assert.equal(artifact.sequence, 1); assert.equal(artifact.parent, null);
  assert.equal(artifact.kind, "cyanrex.task-text"); assert.equal(artifact.media_type, "text/plain");
  assert.equal(artifact.byte_length, Buffer.byteLength(config.append_text, "utf8"));
  assert.deepEqual(puts()[0].body, { schema_version: 1, expected_revision: 1,
    manifest: { schema_version: 1, title: config.append_title, payload: [...baseline.manifest.payload, { kind: "text",
      filename: config.append_filename, language: config.append_language, artifact: reference }] } });
  emit({ phase: "artifact_confirmed_put_pending", reference }); await advance();

  const replaced = await replacement;
  if (config.revoked) {
    assert.equal(replaced.status, 401);
    assert.deepEqual(replaced.body, { schema_version: 1, error: { code: "invalid_session", outcome: "unconfirmed" } });
    await state("task-edit-state", "quarantined");
    assert.notEqual(await page.locator("#status").getAttribute("data-state"), "active");
    for (const id of ["task-edit-title", "task-edit-filename", "task-edit-language", "task-edit-text"])
      assert.equal(await page.locator(`#${id}`).inputValue(), "");
    assert.equal(await page.locator("#task-list button").count(), 0);
    assert.equal(await page.locator("#task-save-progress").isVisible(), false);
    assert.equal(await page.locator("#task-metadata-editor").isVisible(), false);
    assert.ok(!(await page.locator("body").textContent()).includes(config.append_text));
  } else {
    assert.equal(replaced.status, 200); await state("task-edit-state", "saved");
    assert.equal(replaced.body.task.revision, 2); assert.equal(replaced.body.task.title, config.append_title);
    assert.deepEqual(replaced.body.task.input_refs, [...baseline.task.input_refs, reference]); assert.deepEqual(replaced.body.manifest, puts()[0].body.manifest);
    assert.equal(await page.locator("#task-save-progress").getAttribute("data-confirmed-artifacts"), "1");
    assert.equal(await page.locator("#task-save-progress").getAttribute("data-task-confirmed"), "true");
    assert.equal(await page.locator("#task-text").textContent(), baseline.contents[0].text);
  }
  assert.equal(posts().length, 1); assert.equal(puts().length, 1); assert.equal(reads(), readsBeforeSave);
  await safe(); emit({ phase: config.revoked ? "denied" : "saved" }); await advance();

  for (const locale of ["ko", "zh-CN", "en"]) await page.locator("#locale").selectOption(locale);
  assert.equal(posts().length, 1); assert.equal(puts().length, 1); assert.equal(reads(), readsBeforeSave);
  if (!config.revoked) {
    const reopened = incoming(task, "GET");
    await page.locator(`#task-list button[data-task-id="${config.text_id}"]`).click(); await state("task-read-state", "opened");
    const fresh = await reopened; assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.body.contents, [...baseline.contents, { artifact: reference, text: config.append_text }]);
    assert.deepEqual(fresh.body.manifest.payload.slice(0, 2), baseline.manifest.payload);
    assert.deepEqual(fresh.body.task.input_refs.slice(0, 2), baseline.task.input_refs);
    for (let index = 0; index < 3; index++) {
      await page.locator("#task-payload-select").selectOption({ index });
      assert.equal(await page.locator("#task-text").textContent(), fresh.body.contents[index].text);
    }
    assert.equal(posts().length, 1); assert.equal(puts().length, 1); assert.equal(reads(), readsBeforeSave + 1);
  }
  await safe(); emit({ phase: "terminal" }); await advance();
  await responses.close(); await context.close(); context = undefined; emit({ phase: "complete" });
}

try { await run(await read()); }
catch (error) {
  const check = typeof error?.check === "string" && /^(?:request|reply)-[a-z-]+$/.test(error.check)
    ? error.check : error?.name === "TimeoutError" ? "browser-wait-timeout" : "fixture-assertion";
  emit({ phase: "failure", stage, check }); process.stderr.write("platform append-body browser fixture failed\n"); process.exitCode = 1;
}
finally {
  await context?.close().catch(() => {}); lines.close();
  if (directory) await fs.rm(directory, { recursive: true, force: true });
}
