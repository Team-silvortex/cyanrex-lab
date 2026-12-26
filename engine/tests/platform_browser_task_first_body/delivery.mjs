// Natural loopback login and writes. The fault below discards one real, complete
// success response at the Fetch boundary, without intercepting or repeating a request.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { thirdEdition } from "../../../scripts/tests/helpers/thirdEdition.mjs";

const lines = createInterface({ input: process.stdin, terminal: false });
const input = lines[Symbol.asyncIterator]();
const read = async () => {
  const next = await input.next();
  assert.ok(!next.done && Buffer.byteLength(next.value) < 16 * 1024);
  return JSON.parse(next.value);
};
const emit = value => process.stdout.write(JSON.stringify(value) + "\n");
const advance = async () => assert.deepEqual(await read(), { continue: true });
const hash = value => createHash("sha256").update(value, "utf8").digest("hex");
let browser, directory, stage = "launch";

async function run(config) {
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  directory = await mkdtemp(join(tmpdir(), "cyanrex-delivery-test-"));
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH, headless: true,
    env: { ...process.env, XDG_CONFIG_HOME: join(directory, "config"), XDG_DATA_HOME: join(directory, "data"),
      XDG_CACHE_HOME: join(directory, "cache") } });
  const origin = new URL(config.origin).origin, task = "/platform/v1/tasks/" + config.empty_id;
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const publish = task + "/text-artifacts", attach = task + "/content", lookup = task + "/delivery-receipts/2";
  const pending = task + "/delivery-receipts/4";
  const session = "/platform/v1/session", login = session + "/login", index = "/platform/v1/task-index?limit=20";
  const calls = [], failures = [];
  const count = path => calls.filter(value => value === path).length;
  let page, context, reference;
  async function state(id, expected) {
    stage = id + "-" + expected;
    await page.waitForFunction(({ id, expected }) => document.getElementById(id).dataset.state === expected
      && document.body.dataset.busy === "false", { id, expected });
  }
  async function enter(first) {
    stage = first ? "first-session" : "fresh-session";
    context = await browser.newContext({ acceptDownloads: true, ignoreHTTPSErrors: false, locale: "en-US" });
    page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("pageerror", () => failures.push("page"));
    page.on("request", request => {
      const url = new URL(request.url()), path = url.pathname + url.search;
      if (url.origin !== origin || url.username || url.password || url.hash) failures.push("origin");
      if (path === "/platform/" || path.startsWith("/platform/ui/") || path === "/favicon.ico") {
        if (request.method() !== "GET" || url.search) failures.push("asset");
        return;
      }
      calls.push(path);
      if (![session, login, index, task, publish, attach, lookup, pending].includes(path)) failures.push("path");
      if (request.method() !== (path === attach ? "PUT" : path === publish || path === login ? "POST" : "GET"))
        failures.push("method");
      if (request.headers()["x-cyanrex-platform-request"] !== "1" || request.headers().authorization) failures.push("request");
      if (path === attach) {
        const body = JSON.parse(request.postData());
        if (body.expected_revision !== 1 || body.manifest.title !== config.empty_title || body.manifest.payload.length !== 1)
          failures.push("binding");
        reference = body.manifest.payload[0].artifact;
      }
    });
    if (first) await page.addInitScript(target => {
      const send = window.fetch;
      window.fetch = async (path, options) => {
        const response = await send(path, options);
        if (path === target && options.method === "PUT" && response.status === 200) {
          await response.arrayBuffer();
          window.discardedDeliveryReply = (window.discardedDeliveryReply ?? 0) + 1;
          throw new TypeError("synthetic lost reply");
        }
        return response;
      };
    }, attach);
    await page.goto(origin + "/platform/");
    await state("status", "unauthenticated");
    emit({ phase: first ? "ready_login" : "reauthorize" });
    const { otp } = await read();
    await page.locator("#username").fill(config.username);
    await page.locator("#password").fill(config.password);
    await page.locator("#otp").fill(otp);
    await page.locator("#login").click();
    await state("status", "active");
    const cookies = (await context.cookies(origin + session)).filter(c => c.name === "cyanrex_platform_session");
    assert.equal(cookies.length, 1);
    assert.ok(cookies[0].httpOnly && cookies[0].sameSite === "Strict" && cookies[0].path === "/platform/v1");
    await page.locator("#load-tasks").click();
    await state("task-read-state", "listed");
    await page.locator(`#task-list button[data-task-id="${config.empty_id}"]`).click();
    await state("task-read-state", first ? "empty" : "opened");
    assert.equal(await page.locator("#task-content-title").textContent(), first ? config.empty_title : config.admin_title);
    if (!first) {
      assert.equal(await page.locator("#task-text").textContent(), thirdEdition.text);
      assert.match(await page.locator("#task-content-metadata").textContent(), /Revision 3/);
    }
    stage = "open-delivery";
    await page.locator("#task-delivery summary").click();
    await page.waitForFunction(() => !document.getElementById("delivery-check").disabled);
    return hash(cookies[0].value);
  }

  async function select(button, buffer) {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator(button).click()]);
    await chooser.setFiles({ name: "synthetic.json", mimeType: "application/json", buffer });
  }
  async function safe() {
    assert.deepEqual(failures, []);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length,
      Object.hasOwn(window, "__firstBodyExecuted"), document.cookie]), [0, 0, false, ""]);
    assert.ok(!(await page.locator("body").textContent()).includes(config.foreign_title));
  }

  async function review() {
    stage = "review-copy";
    await select("#delivery-open", Buffer.from(JSON.stringify(thirdEdition)));
    await page.locator("#delivery-dialog[open]").waitFor();
    assert.equal(await page.locator("#delivery-text").textContent(), thirdEdition.text);
    assert.equal(await page.locator("#delivery-send").isDisabled(), true);
    assert.match(await page.locator("#delivery-source").textContent(), /Revision 3/);
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#delivery-download").click()]);
    const check = await readFile(await download.path());
    assert.ok(check.length < 4096 && !check.includes(thirdEdition.filename) && !check.includes(thirdEdition.text));
    return check;
  }

  const first = await enter(true);
  const cancelled = await review();
  await page.locator("#delivery-cancel").click();
  const check = await review();
  // The file contents and destination are identical. Only the operation IDs differ.
  assert.ok(!check.equals(cancelled));
  assert.equal(count(publish) + count(attach), 0);
  await safe(); emit({ phase: "reviewed", digest: first }); await advance();

  await page.locator("#delivery-send").click();
  await state("delivery-state", "unknown");
  assert.equal(await page.evaluate(() => window.discardedDeliveryReply), 1);
  assert.deepEqual(calls.slice(-3), [task, publish, attach]);
  assert.equal(reference.sha256, hash(thirdEdition.text));
  await safe(); emit({ phase: "unknown", reference }); await advance();

  stage = "revoked-receipt";
  const denied = page.waitForResponse(r => r.url() === origin + lookup);
  await select("#delivery-check", check);
  assert.equal((await denied).status(), 401);
  await page.locator("#task-content").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#task-text").textContent(), "");
  assert.equal(await page.locator("#delivery-owner").textContent(), "");
  await safe(); await context.close();
  emit({ phase: "denied" }); await advance();

  const second = await enter(false);
  stage = "query-original";
  const before = calls.length;
  const receipt = page.waitForResponse(r => r.url() === origin + lookup);
  await select("#delivery-check", check);
  await state("delivery-state", "matched");
  assert.equal((await receipt).status(), 200);
  assert.match(await page.locator("#delivery-state").textContent(), /revision 2/);
  assert.deepEqual(calls.slice(before), [lookup]);
  assert.equal(count(lookup), 2);
  assert.equal(count(login), 2);
  assert.equal(count(publish), 1);
  assert.equal(count(attach), 1);
  // A second intent for those same bytes cannot claim the successful append.
  const alternate = page.waitForResponse(r => r.url() === origin + lookup);
  await select("#delivery-check", cancelled);
  await state("delivery-state", "conflict");
  assert.equal((await alternate).status(), 200);
  // A check saved before confirming a new append is not proof of failure or success.
  const unsubmitted = await review();
  await page.locator("#delivery-cancel").click();
  const missing = page.waitForResponse(r => r.url() === origin + pending);
  await select("#delivery-check", unsubmitted);
  await state("delivery-state", "unknown");
  assert.equal((await missing).status(), 404);
  assert.deepEqual(calls.slice(before), [lookup, lookup, pending]);
  assert.equal(count(publish), 1);
  assert.equal(count(attach), 1);
  await safe(); emit({ phase: "confirmed", digest: second }); await advance();
  await context.close(); await browser.close(); browser = null; emit({ phase: "complete" });
}

try { await run(await read()); }
catch (error) {
  emit({ phase: "failure", stage, check: error?.name === "TimeoutError" ? "browser-wait-timeout" : "fixture-assertion" });
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  lines.close();
  if (directory) await rm(directory, { recursive: true, force: true });
}
