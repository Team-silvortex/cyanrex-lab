import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { setup, created, waitFor, counts, SESSION, INDEX, CREATE, TASK, active, invalid, failed } from "./platformTaskCreate/browserFixture.mjs";
import { id, page, content } from "./platformTasks/data.mjs";

// Real Chrome, original production assets and CSP; all Engine responses are MOCKED.
// No real identity, SQL authorization, COMMIT, TLS, Artifact, Run or teaching runtime.
let browser;
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE, "set explicit Playwright module path");
  assert.ok(process.env.CYANREX_CHROMIUM_PATH, "set explicit Chrome executable path");
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); console.log(`Mocked create fixture totals: ${JSON.stringify(counts)}`); });
async function run(options, callback) {
  const f = await setup(browser, options);
  try { await callback(f); await f.safe(); } finally { await f.close(); }
}
function standard(record, f) {
  if (record.path === SESSION) return f.respond(record, 200, active);
  if (record.path === INDEX) return f.respond(record, 200, page());
  if (record.path === CREATE) return f.respond(record, 201, created(record));
  const posted = f.posts().find(item => JSON.parse(item.body).task_id === record.path.slice(TASK.length));
  return f.respond(record, 200, posted ? { ...created(posted), contents: [] } : content());
}
async function boot(f) {
  await f.page.goto(`${f.origin}/platform/`, { waitUntil: "domcontentloaded" });
  await f.session(); await f.ready();
  assert.equal(await f.page.locator("#new-task").count(), 1, "explicit empty Task creation control must exist");
}
async function open(f) {
  await boot(f);
  await f.page.locator("#new-task").click(); await f.ready();
  assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), true);
}
const title = "讨论纪要 <script>window.__createdExecuted=1</script> 😀";
async function fill(f, value = title) {
  await f.page.locator("#task-edit-title").fill(value); await f.state("dirty");
}
async function review(f) {
  await f.page.locator("#save-task-metadata").click();
  assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), true);
  assert.equal(await f.page.evaluate(() => document.activeElement.id), "cancel-save-metadata");
}
async function confirm(f) { await review(f); await f.page.locator("#confirm-save-metadata").click(); }
async function existing(f) {
  await boot(f);
  await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
  await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click();
  await f.readState("opened"); await f.ready();
}
async function leave(f, selector) {
  await f.page.locator(selector).click();
  assert.equal(await f.page.locator("#task-leave-dialog").evaluate(node => node.open), true);
  assert.equal(await f.page.evaluate(() => document.activeElement.id), "cancel-task-leave");
}
async function cleared(f) {
  assert.equal(await f.page.locator("#task-list button[data-task-id]").count(), 0);
  for (const selector of ["#task-content-title", "#task-content-metadata", "#task-text", "#metadata-save-target",
    "#metadata-save-summary", "#task-leave-target"]) assert.equal(await f.page.locator(selector).textContent(), "");
  for (const selector of ["#task-edit-title", "#task-edit-filename", "#task-edit-language"])
    assert.equal(await f.page.locator(selector).inputValue(), "");
  assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
  assert.equal(await f.page.locator("#task-payload-select option").count(), 0);
  assert.ok(!(await f.page.locator("body").textContent()).includes(title));
}

test("empty Task starts without code, payload or automatic writes", { timeout: 15_000 }, () => run({ api: standard }, async f => {
  await open(f);
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), "");
  assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
  for (const selector of ["#task-edit-item", "#task-edit-filename", "#task-edit-language", "#tasks-text-boundary"])
    assert.equal(await f.page.locator(selector).isVisible(), false, `${selector} is irrelevant during empty creation`);
  for (const selector of ["#task-edit-title", "#save-task-metadata"])
    assert.equal(await f.page.locator(selector).isVisible(), true);
  assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
  assert.deepEqual(f.api().map(record => [record.method, record.path]), [["GET", SESSION]]);
}));

test("review Cancel writes zero; double confirmation posts one fresh empty Task and only a manual GET enables editing", { timeout: 20_000 }, () => run({ api(record, f) {
  if (record.path === CREATE) return; // Real HTTP request remains held to test the admission lock.
  return standard(record, f);
} }, async f => {
  await existing(f);
  await f.page.locator("#new-task").click(); await f.ready(); await fill(f);
  for (const selector of ["#task-edit-item", "#task-edit-filename", "#task-edit-language", "#tasks-text-boundary"])
    assert.equal(await f.page.locator(selector).isVisible(), false);
  for (const selector of ["#task-edit-title", "#save-task-metadata"])
    assert.equal(await f.page.locator(selector).isVisible(), true);
  await review(f);
  assert.ok((await f.page.locator("#metadata-save-summary").textContent()).includes(title));
  assert.equal(await f.page.evaluate(() => window.__createdExecuted), undefined);
  await f.page.locator("#cancel-save-metadata").click(); await f.state("dirty");
  assert.equal(f.posts().length, 0);
  await review(f);
  await f.page.locator("#confirm-save-metadata").evaluate(node => { node.click(); node.click(); });
  await waitFor(() => f.posts().length === 1); await f.state("pending");
  assert.equal(await f.page.locator("#task-edit-title").isDisabled(), true);
  assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
  const request = f.posts()[0], body = JSON.parse(request.body);
  assert.match(body.task_id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.notEqual(body.task_id, id(10));
  assert.deepEqual(body, { schema_version: 1, task_id: body.task_id, title });
  assert.equal(request.url, CREATE); assert.equal(request.headers.origin, f.origin);
  assert.equal(request.headers["content-type"], "application/json");
  assert.equal(request.headers["x-cyanrex-platform-request"], "1");
  assert.equal(request.headers["sec-fetch-mode"], "same-origin");
  assert.equal(request.headers["sec-fetch-site"], "same-origin");
  assert.equal(request.headers.authorization, undefined);
  f.respond(request, 201, created(request));
  await f.state("created"); await f.readState("created"); await f.ready();
  const freshPath = `${TASK}${body.task_id}`;
  assert.equal(f.api(freshPath).length, 0, "201 metadata cannot trigger a content GET");
  assert.equal(f.api(INDEX).length, 1, "201 cannot automatically refresh the index");
  assert.equal(await f.page.locator("#task-list button[data-task-id]").count(), 1);
  assert.equal(await f.page.locator("#task-list button[data-task-id]").getAttribute("data-task-id"), body.task_id);
  assert.equal(await f.page.locator("#task-content-title").textContent(), "");
  assert.equal(await f.page.locator("#task-text").textContent(), "");
  assert.ok(!await f.page.locator("#edit-task").isVisible() || await f.page.locator("#edit-task").isDisabled());
  assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
  await f.page.locator(`#task-list button[data-task-id="${body.task_id}"]`).click();
  await f.readState("empty"); await f.ready();
  assert.equal(f.api(freshPath).length, 1);
  assert.equal(await f.page.locator("#edit-task").isEnabled(), true);
  await f.page.locator("#edit-task").click(); await f.state("clean");
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
  assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
  for (const selector of ["#task-edit-item", "#task-edit-filename", "#task-edit-language", "#tasks-text-boundary"])
    assert.equal(await f.page.locator(selector).isVisible(), true, `${selector} returns after an explicit GET and Edit`);
  for (const selector of ["#task-edit-item", "#task-edit-filename", "#task-edit-language"])
    assert.equal(await f.page.locator(selector).isDisabled(), true, "a freshly read empty Task still has no existing payload");
  assert.equal(f.posts().length, 1);
}));

test("invalid empty, whitespace, oversized or malformed local titles cannot dispatch and correction stays local", { timeout: 25_000 }, async () => {
  for (const value of [" ", "é".repeat(129), "bad\u0000title", "bad\u007ftitle"]) await run({ api: standard }, async f => {
    await open(f); await fill(f, value);
    if (!value.trim()) assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    else { await f.page.locator("#save-task-metadata").click(); await f.state("invalid-local"); }
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
    assert.equal(f.posts().length, 0);
    await fill(f); await f.page.locator("#task-edit-title").fill("");
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await fill(f); assert.equal(f.posts().length, 0);
  });
});

test("only strict 201 receipts with matching ID/title, Draft revision one and empty payload can confirm creation", { timeout: 60_000 }, async () => {
  const variants = [
    response => [200, response], response => [202, response], () => [409, failed], () => [503, failed],
    response => { response.task.reference.task_id = id(999); },
    response => { response.task.title = "different"; }, response => { response.manifest.title = "different"; },
    response => { response.task.status = "ready"; }, response => { response.task.revision = 2; },
    response => { response.task.input_refs = content().task.input_refs; },
    response => { response.manifest.payload = content().manifest.payload; },
    response => { response.task.definition = { arbitrary: true }; },
    response => { response.contents = []; }, response => { response.extra = true; },
    response => JSON.stringify(response).replace('"schema_version":1', '"schema_version":1,"schema_version":1'),
    () => "{", () => [201, "<html>synthetic bad body</html>", { "content-type": "text/html" }],
  ];
  for (const variant of variants) await run({ api(record, f) {
    if (record.path !== CREATE) return standard(record, f);
    const response = created(record), result = variant(response);
    return f.respond(record, Array.isArray(result) ? result[0] : 201,
      Array.isArray(result) ? result[1] : result ?? response, Array.isArray(result) ? result[2] : {});
  } }, async f => {
    await open(f); await fill(f); await confirm(f); await f.state("unknown"); await f.ready();
    assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await f.page.locator("#save-task-metadata").evaluate(node => { node.click(); node.click(); });
    assert.equal(f.posts().length, 1); assert.equal(f.api().filter(record => record.path.startsWith(TASK)).length, 0);
    assert.equal(await f.page.locator("#task-list button[data-task-id]").count(), 0);
  });
});

test("creation receipts must retain an already observed workspace and owner", { timeout: 20_000 }, async () => {
  for (const mutate of [response => { response.task.reference.workspace.workspace_id = id(999); },
    response => { response.task.owner.principal_id = id(999); }]) await run({ api(record, f) {
    if (record.path !== CREATE) return standard(record, f);
    const response = created(record); mutate(response); return f.respond(record, 201, response);
  } }, async f => {
    await existing(f); await f.page.locator("#new-task").click(); await fill(f); await confirm(f);
    await f.state("unknown"); await f.ready(); assert.equal(f.posts().length, 1);
  });
});

test("known workspace and owner survive discarding an unsent create draft before another New Task", { timeout: 15_000 }, () => run({ api(record, f) {
  if (record.path !== CREATE) return standard(record, f);
  const response = created(record);
  response.task.reference.workspace.workspace_id = id(999); response.task.owner.principal_id = id(998);
  return f.respond(record, 201, response);
} }, async f => {
  await existing(f); await f.page.locator("#new-task").click(); await fill(f, "Unsent first draft");
  const reads = f.api().length;
  await leave(f, "#new-task"); await f.page.locator("#confirm-task-leave").click(); await fill(f);
  assert.equal(f.api().length, reads, "discard/start cannot fetch or create implicitly");
  await confirm(f); await f.state("unknown"); await f.ready();
  assert.equal(f.posts().length, 1); assert.equal(await f.page.locator("#task-list button[data-task-id]").count(), 0);
}));

test("known owner survives successful creation and another New Task without an intervening GET", { timeout: 15_000 }, () => run({ api(record, f) {
  if (record.path !== CREATE) return standard(record, f);
  const response = created(record);
  if (f.posts().length === 2) response.task.owner.principal_id = id(999);
  return f.respond(record, 201, response);
} }, async f => {
  await existing(f); await f.page.locator("#new-task").click(); await fill(f); await confirm(f);
  await f.state("created"); await f.readState("created"); await f.ready();
  const first = JSON.parse(f.posts()[0].body).task_id;
  assert.equal(f.api(`${TASK}${first}`).length, 0);
  await f.page.locator("#new-task").click(); await fill(f, "Second deliberate creation"); await confirm(f);
  await f.state("unknown"); await f.ready();
  assert.equal(f.posts().length, 2); assert.equal(f.api(`${TASK}${first}`).length, 0);
  assert.equal(await f.page.locator("#task-list button[data-task-id]").count(), 0);
}));

test("unknown creation stays terminal until explicit discard; a new intent allocates a different UUID", { timeout: 20_000 }, () => run({ api(record, f) {
  if (record.path === CREATE) return f.respond(record, 503, failed);
  return standard(record, f);
} }, async f => {
  await open(f); await fill(f); await confirm(f); await f.state("unknown"); await f.ready();
  const first = JSON.parse(f.posts()[0].body).task_id, count = f.api().length;
  for (const selector of ["#new-task", "#load-tasks", "#check-session", "#discard-task-edit"]) {
    await leave(f, selector);
    assert.match(await f.page.locator("#task-leave-warning").textContent(), /may.*creat|creat.*may/i);
    await f.page.locator("#cancel-task-leave").click(); await f.state("unknown");
    assert.equal(f.api().length, count); assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
  }
  await leave(f, "#new-task"); await f.page.locator("#confirm-task-leave").click();
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), "");
  await fill(f, "A distinct new discussion"); await confirm(f); await f.state("unknown"); await f.ready();
  assert.equal(f.posts().length, 2); assert.notEqual(JSON.parse(f.posts()[1].body).task_id, first);
}));

test("browser timeout never replays or lets a late 201 turn an unknown creation into success", { timeout: 15_000 }, () => run({ fastTimeout: true, api(record, f) {
  if (record.path === CREATE) return;
  return standard(record, f);
} }, async f => {
  await open(f); await fill(f); await confirm(f); await waitFor(() => f.posts().length === 1);
  await f.state("unknown"); await f.ready();
  f.respond(f.posts()[0], 201, created(f.posts()[0])); await f.page.waitForTimeout(80);
  await f.state("unknown"); assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
  assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
  assert.equal(f.posts().length, 1); assert.equal(f.api().filter(record => record.path.startsWith(TASK)).length, 0);
}));

test("dirty creation navigation defaults to Cancel, and explicit discard performs only the chosen action", { timeout: 40_000 }, async () => {
  for (const selector of ["#load-tasks", "#check-session", "#logout", "#discard-task-edit", "#new-task"]) await run({ api: standard }, async f => {
    await open(f); await fill(f); const count = f.api().length;
    await leave(f, selector);
    assert.equal(await f.page.locator("#logout-dialog").evaluate(node => node.open), false);
    await f.page.locator("#cancel-task-leave").click(); await f.state("dirty");
    assert.equal(await f.page.locator("#task-edit-title").inputValue(), title); assert.equal(f.api().length, count);
    if (selector === "#logout") return; // No logout POST is permitted by this creation-only fixture.
    await leave(f, selector); await f.page.locator("#confirm-task-leave").click(); await f.ready();
    if (["#load-tasks", "#check-session"].includes(selector)) {
      await waitFor(() => f.api().length === count + 1);
      assert.equal(f.api().at(-1).path, selector === "#load-tasks" ? INDEX : SESSION);
      assert.equal(f.api().at(-1).method, "GET");
    } else assert.equal(f.api().length, count);
    if (selector === "#new-task") assert.equal(await f.page.locator("#task-edit-title").inputValue(), "");
    else assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
    assert.equal(f.posts().length, 0);
  });
});

test("metadata edits and new creation share the existing held-work departure guard", { timeout: 15_000 }, () => run({ api: standard }, async f => {
  await existing(f); await f.page.locator("#edit-task").click(); await f.state("clean"); await fill(f);
  const count = f.api().length;
  await leave(f, "#new-task"); await f.page.locator("#cancel-task-leave").click(); await f.state("dirty");
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
  assert.equal(await f.page.locator("#task-edit-item option").count(), 2); assert.equal(f.api().length, count);
  await leave(f, "#new-task"); await f.page.locator("#confirm-task-leave").click();
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), "");
  assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
  assert.equal(f.api().length, count); assert.equal(f.posts().length, 0);
}));

test("401/403 headers quarantine creation immediately, and Session/page restoration cannot reveal or revive it", { timeout: 35_000 }, async () => {
  const denied = '{"schema_version":1,"error":{"code":"access_denied","outcome":"unconfirmed"}}';
  for (const [status, raw, held, expected] of [[401, invalid, false, "unauthenticated"],
    [403, denied, false, "unknown"], [401, "<html>synthetic denial</html>", true, "unknown"],
    [403, Buffer.from([0xc3, 0x28]), true, "unknown"]]) await run({ api(record, f) {
    if (record.path === CREATE) return held ? f.holdHeaders(record, status) : f.respond(record, status, raw);
    return standard(record, f);
  } }, async f => {
    await open(f); await fill(f);
    const header = held ? f.page.waitForResponse(response => response.request().method() === "POST"
      && response.url() === `${f.origin}${CREATE}` && response.status() === status) : null;
    await confirm(f);
    if (held) assert.equal((await header).status(), status, "real denial headers precede any body byte or EOF");
    await f.state("quarantined"); await f.session(expected); await cleared(f);
    assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready(); await f.state("quarantined"); await cleared(f);
    if (held) { f.posts()[0].response.end(raw); await f.page.waitForTimeout(80); }
    await f.session(); await f.state("quarantined"); await cleared(f);
    await leave(f, "#new-task"); await f.page.locator("#cancel-task-leave").click();
    await f.state("quarantined"); assert.equal(f.posts().length, 1);
    assert.equal(f.api(SESSION).length, 2); assert.equal(f.api(INDEX).length, 0);
  });
});

test("pagehide seals a pending creation and controlled late success cannot revive it after pageshow", { timeout: 20_000 }, () => run({ api: standard, init: () => {
  const actual = window.fetch; window.__createHeldCount = 0;
  window.fetch = function(path, options) {
    if (path === "/platform/v1/tasks" && options?.method === "POST") {
      // Synthetic transport ignores AbortSignal deliberately; no server dispatch is claimed.
      window.__createHeldCount++; window.__createHeldBody = options.body;
      return new Promise(resolve => { window.__createDeliverLate = raw => resolve(new Response(raw,
        { status: 201, headers: { "content-type": "application/json" } })); });
    }
    return actual.call(this, path, options);
  };
} }, async f => {
  await open(f); await fill(f);
  assert.equal(await f.page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented;
  }), true, "best-effort page-memory guard only; no browser/OS memory preservation claim");
  await confirm(f); await f.state("pending");
  await f.page.waitForFunction(() => typeof window.__createDeliverLate === "function");
  const request = { body: await f.page.evaluate(() => window.__createHeldBody) };
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await f.state("quarantined"); await cleared(f);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await f.session(); await f.ready();
  await f.page.evaluate(raw => window.__createDeliverLate(raw), JSON.stringify(created(request)));
  await f.page.waitForTimeout(80); await f.state("quarantined"); await cleared(f);
  assert.equal(await f.page.evaluate(() => window.__createHeldCount), 1);
  assert.equal(f.posts().length, 0, "the deliberately intercepted fetch made no real HTTP POST");
}));

test("six complete locales keep creation and Cancel-focused confirmations usable at 360px", { timeout: 25_000 }, () => run({ api: standard,
  viewport: { width: 360, height: 940 }, touch: true }, async f => {
  await open(f); await fill(f);
  for (const language of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    const requests = f.api().length; await f.page.locator("#locale").selectOption(language);
    const observed = await f.page.evaluate(async expected => {
      const { labels } = await import("/platform/ui/labels.js");
      return { locale: document.documentElement.lang, keys: Object.keys(labels[expected]).sort(),
        expected: Object.keys(labels.en).sort(), width: innerWidth, scroll: document.documentElement.scrollWidth,
        wrong: [...document.querySelectorAll("[data-i18n]")].filter(node => typeof labels[expected][node.dataset.i18n] !== "string"
          || !labels[expected][node.dataset.i18n].trim() || node.textContent !== labels[expected][node.dataset.i18n]).map(node => node.dataset.i18n) };
    }, language);
    assert.equal(observed.locale, language); assert.deepEqual(observed.keys, observed.expected);
    assert.deepEqual(observed.wrong, []); assert.ok(observed.scroll <= observed.width + 1);
    assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
    for (const selector of ["#new-task", "#task-edit-title", "#save-task-metadata", "#discard-task-edit"]) {
      await f.page.locator(selector).scrollIntoViewIfNeeded(); const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await review(f);
    for (const selector of ["#cancel-save-metadata", "#confirm-save-metadata"]) {
      const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await f.page.locator("#cancel-save-metadata").tap(); await f.state("dirty");
    await leave(f, "#new-task"); await f.page.locator("#cancel-task-leave").tap(); await f.state("dirty");
    assert.equal(f.api().length, requests);
  }
  assert.equal(f.posts().length, 0);
}));
