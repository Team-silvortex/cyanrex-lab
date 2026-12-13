import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { setup, standard, counts, SESSION, INDEX, TASK, original, publication, replacement,
  published, saved, waitFor, active, invalid, conflict, failed } from "./platformTaskFirstBody/browserFixture.mjs";
import { id, entry, page, content, hash } from "./platformTasks/data.mjs";
import { setupCreated, createCounts } from "./platformTaskFirstBody/createBrowserFixture.mjs";

// Actual Chrome and production assets/CSP; ALL Engine replies are owned loopback MOCKS.
// This establishes no production authorization, SQL/File persistence or COMMIT provenance.
let browser;
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE, "set explicit Playwright module path");
  assert.ok(process.env.CYANREX_CHROMIUM_PATH, "set explicit Chrome executable path");
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); console.log(`Mocked first-body fixture totals: ${JSON.stringify({ ...counts, createAdmission: createCounts })}`); });
async function run(options, callback) {
  const f = await setup(browser, options);
  try { await callback(f); await f.safe(); } finally { await f.close(); }
}
async function boot(f) {
  await f.page.goto(`${f.origin}/platform/`, { waitUntil: "domcontentloaded" });
  await f.session(); await f.ready();
}
async function open(f, expected = "empty") {
  await boot(f);
  await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
  await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click();
  await f.readState(expected); await f.ready();
  await f.page.locator("#edit-task").click(); await f.state("clean");
}
const title = "A discussion note without code", filename = "协作记录.txt", language = "future-valid+note";
const typedText = "讨论记录 😀\r\n한국어 note\r\n<script>window.__firstBodyExecuted=1</script>\r\n";
const displayedText = typedText.replaceAll("\r\n", "\n");
async function add(f, value = typedText) {
  await f.page.locator("#add-first-task-text").click(); await f.state("dirty");
  await f.page.locator("#task-edit-title").fill(title);
  await f.page.locator("#task-edit-filename").fill(filename);
  await f.page.locator("#task-edit-language").fill(language);
  await f.page.locator("#task-edit-text").fill(value); await f.state("dirty");
}
async function review(f) {
  await f.page.locator("#save-task-metadata").click();
  await f.page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  await f.page.waitForFunction(() => document.activeElement?.id === "cancel-save-metadata" && document.body.dataset.busy === "false");
}
async function confirm(f) { await review(f); await f.page.locator("#confirm-save-metadata").click(); }
async function progress(f, count, confirmed = false) {
  assert.equal(await f.page.locator("#task-save-progress").getAttribute("data-confirmed-artifacts"), String(count));
  assert.equal(await f.page.locator("#task-save-progress").getAttribute("data-task-confirmed"), String(confirmed));
}
async function leave(f, selector) {
  await f.page.locator(selector).click();
  assert.equal(await f.page.locator("#task-leave-dialog").evaluate(node => node.open), true);
  assert.equal(await f.page.evaluate(() => document.activeElement.id), "cancel-task-leave");
}
async function cleared(f) {
  for (const selector of ["#task-edit-title", "#task-edit-filename", "#task-edit-language", "#task-edit-text"])
    assert.equal(await f.page.locator(selector).inputValue(), "");
  for (const selector of ["#task-edit-item option", "#task-payload-select option", "#task-list button[data-task-id]"])
    assert.equal(await f.page.locator(selector).count(), 0);
  for (const selector of ["#task-content-title", "#task-content-metadata", "#task-text", "#metadata-save-target", "#metadata-save-summary", "#task-leave-target"])
    assert.equal(await f.page.locator(selector).textContent(), "");
  for (const selector of ["#task-metadata-editor", "#task-save-progress", "#add-first-task-text"])
    assert.equal(await f.page.locator(selector).isVisible(), false);
  const body = await f.page.locator("body").textContent();
  for (const privateValue of [title, filename, language, displayedText]) assert.ok(!body.includes(privateValue));
}
function assertPublication(record, expectedText) {
  assert.equal(record.method, "POST"); assert.equal(record.url, publication);
  const body = JSON.parse(record.body);
  assert.deepEqual(Object.keys(body).sort(), ["artifact_id", "expected", "revision_id", "schema_version", "text"]);
  assert.equal(body.schema_version, 1); assert.equal(body.text, expectedText);
  assert.deepEqual(body.expected, { task: original.task, manifest: original.manifest });
  for (const key of ["artifact_id", "revision_id"]) assert.match(body[key], /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
}

test("an explicitly read empty Draft can add exactly one local plaintext item without code or writes", { timeout: 15_000 }, () => run({ api: standard }, async f => {
  await open(f);
  const add = f.page.locator("#add-first-task-text");
  assert.equal(await add.count(), 1, "the first-text control must exist");
  assert.equal(await add.isVisible(), true); assert.equal(await add.isEnabled(), true);
  assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
  assert.equal(await f.page.locator("#task-edit-text").isDisabled(), true);
  assert.equal(f.writes().length, 0);
  await add.click(); await f.state("dirty");
  assert.equal(await add.isVisible(), false);
  assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
  assert.equal(await f.page.locator("#task-edit-filename").inputValue(), "notes.txt");
  assert.equal(await f.page.locator("#task-edit-language").inputValue(), "plaintext");
  assert.equal(await f.page.locator("#task-edit-text").inputValue(), "");
  assert.equal(await f.page.locator("#task-edit-text").isEnabled(), true);
  await add.evaluate(node => { node.click(); node.click(); });
  assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
  assert.equal(f.writes().length, 0);
}));

test("host capability, explicit GET, Edit and manual Draft are required for first text or one nonempty tail", { timeout: 30_000 }, async () => {
  for (const capability of [null, "disabled", "true", "ENABLED"]) await run({ capability, api: standard }, async f => {
    await open(f);
    const button = f.page.locator("#add-first-task-text"); assert.equal(await button.isVisible(), false);
    await button.evaluate(node => node.click());
    assert.equal(await f.page.locator("#task-edit-item option").count(), 0); assert.equal(f.writes().length, 0);
  });
  await run({ api: standard }, async f => {
    await boot(f); assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click(); await f.readState("empty"); await f.ready();
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#edit-task").click(); await f.state("clean");
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), true); assert.equal(f.writes().length, 0);
  });
  for (const [status, texts] of [["draft", ["Existing plain note\r\n"]], ["ready", []], ["cancelled", []]]) await run({ api(record, f) {
    const selected = entry(10, { status, payload_items: texts.length });
    if (record.path === SESSION) return f.respond(record, 200, active);
    if (record.path === INDEX) return f.respond(record, 200, page([selected]));
    return f.respond(record, 200, content(selected, texts));
  } }, async f => {
    await boot(f); await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
    await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click(); await f.readState(texts.length ? "opened" : "empty"); await f.ready();
    if (status === "draft") { await f.page.locator("#edit-task").click(); await f.state("clean"); }
    else assert.equal(await f.page.locator("#edit-task").isDisabled(), true);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), status === "draft");
    const count = await f.page.locator("#task-edit-item option").count();
    await f.page.locator("#add-first-task-text").evaluate(node => node.click());
    assert.equal(await f.page.locator("#task-edit-item option").count(), count + (status === "draft" ? 1 : 0));
    assert.equal(f.writes().length, 0);
  });
});

test("a strict create ACK cannot add text until its row is explicitly GET-opened and edited", { timeout: 15_000 }, async () => {
  const f = await setupCreated(browser);
  try {
    await boot(f); await f.page.locator("#new-task").click(); await f.page.locator("#task-edit-title").fill(title);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await confirm(f); await f.state("created"); await f.readState("created"); await f.ready();
    const request = f.api().find(record => record.method === "POST"), fresh = JSON.parse(request.body).task_id;
    assert.equal(f.api(`${TASK}${fresh}`).length, 0);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#add-first-task-text").evaluate(node => node.click());
    assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
    await f.page.locator(`#task-list button[data-task-id="${fresh}"]`).click(); await f.readState("empty"); await f.ready();
    await f.page.locator("#edit-task").click(); await f.state("clean");
    assert.equal(f.api(`${TASK}${fresh}`).length, 1);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), true);
    await f.page.locator("#add-first-task-text").click(); await f.state("dirty");
    assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
    assert.equal(f.api().filter(record => record.method !== "GET").length, 1, "only the independently permitted collection POST was sent");
    await f.safe();
  } finally { await f.close(); }
});

test("Cancel is write-free; empty or Unicode/newline text confirms exactly one original-baseline POST followed by one PUT", { timeout: 25_000 }, async () => {
  for (const value of ["", typedText]) await run({ api(record, f) {
    if (record.method !== "GET") return; // Hold each real HTTP write to observe ordering.
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f, value);
    const expectedText = value.replaceAll("\r\n", "\n");
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), expectedText, "Chrome textarea normalizes newly typed CRLF to LF");
    assert.equal(await f.page.locator("#task-edit-item option").textContent(), `1. ${filename}`, "the selected item name follows the edited filename immediately");
    for (const locale of ["zh-CN", "en"]) {
      await f.page.locator("#locale").selectOption(locale);
      assert.equal(await f.page.locator("#task-edit-item option").textContent(), `1. ${filename}`);
      assert.equal(await f.page.locator("#task-edit-filename").inputValue(), filename);
      assert.equal(await f.page.locator("#task-edit-language").inputValue(), language);
      assert.equal(await f.page.locator("#task-edit-text").inputValue(), expectedText);
    }
    await review(f);
    const summary = await f.page.locator("#metadata-save-summary").textContent();
    for (const expected of [title, filename, language]) assert.ok(summary.includes(expected));
    await f.page.locator("#cancel-save-metadata").click(); await f.state("dirty"); assert.equal(f.writes().length, 0);
    await review(f); await f.page.locator("#confirm-save-metadata").evaluate(node => { node.click(); node.click(); });
    await waitFor(() => f.posts().length === 1); await f.state("pending"); await progress(f, 0);
    assert.equal(f.puts().length, 0); assertPublication(f.posts()[0], expectedText);
    for (const selector of ["#task-edit-title", "#task-edit-item", "#task-edit-filename", "#task-edit-language", "#task-edit-text", "#save-task-metadata"])
      assert.equal(await f.page.locator(selector).isDisabled(), true);
    const artifact = published(f.posts()[0]);
    assert.equal(artifact.artifact.reference.sha256, hash(expectedText));
    assert.equal(artifact.artifact.byte_length, Buffer.byteLength(expectedText));
    assert.equal(artifact.artifact.title, original.task.title);
    f.respond(f.posts()[0], 201, artifact); await waitFor(() => f.puts().length === 1); await progress(f, 1);
    assert.equal(await f.page.locator("#task-edit-state").getAttribute("data-state"), "pending", "Artifact success alone is not Task success");
    assert.equal(await f.page.locator("#task-content-title").textContent(), original.task.title);
    const manifest = { schema_version: 1, title, payload: [{ kind: "text", filename, language, artifact: artifact.artifact.reference }] };
    assert.deepEqual(JSON.parse(f.puts()[0].body), { schema_version: 1, expected_revision: original.task.revision, manifest });
    f.respond(f.puts()[0], 200, saved(f.puts()[0])); await f.state("saved"); await f.ready(); await progress(f, 1, true);
    assert.equal(await f.page.locator("#task-content-title").textContent(), title);
    assert.equal(await f.page.locator("#task-text").textContent(), expectedText);
    assert.equal(await f.page.evaluate(() => window.__firstBodyExecuted), undefined);
    assert.equal(await f.page.locator("#task-payload-select option").count(), 1);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), true, "the confirmed one-item Draft can start a separate append intent");
    assert.equal(await f.page.locator("#add-first-task-text").isEnabled(), true);
    assert.equal(await f.page.locator("#add-first-task-text").getAttribute("data-i18n"), "bodyAddText");
    assert.deepEqual(f.writes().map(record => record.method), ["POST", "PUT"]);
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1, "success cannot auto-refresh");
  });
});

test("invalid first-item title, labels or text stay local and correcting them retains the single slot", { timeout: 30_000 }, async () => {
  for (const [selector, value] of [["#task-edit-title", " "], ["#task-edit-filename", "../outside.txt"],
    ["#task-edit-language", "Rust"], ["#task-edit-text", "\u0000"], ["#task-edit-text", "é".repeat(131073)]]) await run({ api: standard }, async f => {
    await open(f); await add(f); await f.page.locator(selector).fill(value);
    await f.page.locator("#save-task-metadata").click(); await f.state("invalid-local"); await f.ready();
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
    assert.equal(f.writes().length, 0);
    await f.page.locator(selector).fill(selector.endsWith("title") ? title : selector.endsWith("filename") ? filename
      : selector.endsWith("language") ? language : typedText); await f.state("dirty");
    assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    assert.equal(await f.page.locator("#task-edit-title").inputValue(), title);
  });
});

test("unconfirmed or malformed publication receipts never attach, retry or mark the Task saved", { timeout: 45_000 }, async () => {
  const variants = [() => [503, failed, "unknown"], () => [409, conflict, "conflict"],
    response => [200, response, "unknown"],
    response => { response.artifact.reference.artifact_id = id(999); },
    response => { response.artifact.owner.principal_id = id(999); },
    response => { response.artifact.reference.sha256 = hash("different"); },
    response => { response.artifact.title = title; }, response => { response.artifact.byte_length++; },
    response => JSON.stringify(response).replace('"schema_version":1', '"schema_version":1,"schema_version":1'),
  ];
  for (const variant of variants) await run({ api(record, f) {
    if (record.method !== "POST") return standard(record, f);
    const response = published(record), result = variant(response);
    return f.respond(record, Array.isArray(result) ? result[0] : 201, Array.isArray(result) ? result[1] : result ?? response);
  } }, async f => {
    await open(f); await add(f); await confirm(f);
    const expected = variant === variants[1] ? "conflict" : "unknown";
    await f.state(expected); await f.ready(); await progress(f, 0);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 0);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), displayedText);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await f.page.locator("#save-task-metadata").evaluate(node => node.click()); assert.equal(f.writes().length, 1);
    assert.equal(await f.page.locator("#task-content-title").textContent(), original.task.title);
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1);
  });
});

test("a confirmed Artifact with a conflict or unknown PUT retains partial progress without replay or Task success", { timeout: 30_000 }, async () => {
  for (const variant of ["conflict", "status", "owner", "revision", "payload"]) await run({ api(record, f) {
    if (record.method !== "PUT") return standard(record, f);
    if (variant === "conflict") return f.respond(record, 409, conflict);
    if (variant === "status") return f.respond(record, 201, saved(record));
    const response = saved(record);
    if (variant === "owner") response.task.owner.principal_id = id(999);
    if (variant === "revision") response.task.revision++;
    if (variant === "payload") { response.manifest.payload = []; response.task.input_refs = []; }
    return f.respond(record, 200, response);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state(variant === "conflict" ? "conflict" : "unknown"); await f.ready();
    await progress(f, 1); assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 1);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), displayedText);
    assert.equal(await f.page.locator("#task-content-title").textContent(), original.task.title);
    assert.equal(await f.page.locator("#task-payload-select option").count(), 0);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await f.page.locator("#save-task-metadata").evaluate(node => node.click()); assert.equal(f.writes().length, 2);
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1);
    await leave(f, "#new-task"); await f.page.locator("#cancel-task-leave").click();
    assert.equal(f.posts().length, 1); assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
  });
});

test("POST and PUT timeouts fence late replies and never continue or replay the first-text attempt", { timeout: 20_000 }, async () => {
  for (const method of ["POST", "PUT"]) await run({ fastTimeout: true, api(record, f) {
    if (record.method === method) return;
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state("unknown"); await f.ready();
    await progress(f, method === "POST" ? 0 : 1);
    const held = f.writes().at(-1); f.respond(held, method === "POST" ? 201 : 200, method === "POST" ? published(held) : saved(held));
    await f.page.waitForTimeout(80); await f.state("unknown"); await progress(f, method === "POST" ? 0 : 1);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), displayedText);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1);
  });
});

test("POST/PUT 401/403 headers quarantine all new local text before the body and restored Sessions cannot revive it", { timeout: 35_000 }, async () => {
  for (const [method, status] of [["POST", 401], ["POST", 403], ["PUT", 401], ["PUT", 403]]) await run({ api(record, f) {
    if (record.method === method) return f.holdHeaders(record, status);
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f);
    const headers = f.page.waitForResponse(response => response.request().method() === method && response.status() === status);
    await confirm(f); assert.equal((await headers).status(), status);
    await f.state("quarantined"); await f.session("unknown"); await cleared(f);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready(); await f.state("quarantined"); await cleared(f);
    f.writes().at(-1).response.end(status === 401 ? invalid : "<html>synthetic denial</html>");
    await f.page.waitForTimeout(80); await f.state("quarantined"); await cleared(f);
    const reads = f.api().length; await leave(f, "#load-tasks"); await f.page.locator("#cancel-task-leave").click();
    assert.equal(f.api().length, reads); assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1);
  });
});

test("pagehide seals pending first-text publication or attachment, including late mocked success after pageshow", { timeout: 20_000 }, async () => {
  for (const method of ["POST", "PUT"]) await run({ api(record, f) {
    if (record.method === method) return;
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state("pending");
    await waitFor(() => f.writes().some(record => record.method === method));
    const held = f.writes().at(-1);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.state("quarantined"); await cleared(f);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready();
    f.respond(held, method === "POST" ? 201 : 200, method === "POST" ? published(held) : saved(held));
    await f.page.waitForTimeout(80); await f.state("quarantined"); await cleared(f);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1);
    assert.equal(f.api(SESSION).length, 2);
  });
});

test("dirty leave defaults to Cancel and explicit discard clears the local first item without any implicit save", { timeout: 30_000 }, async () => {
  for (const selector of ["#load-tasks", "#check-session", "#logout", "#new-task", "#discard-task-edit"]) await run({ api: standard }, async f => {
    await open(f); await add(f); const requests = f.api().length;
    assert.equal(await f.page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented;
    }), true);
    await leave(f, selector); assert.equal(await f.page.locator("#logout-dialog").evaluate(node => node.open), false);
    await f.page.locator("#cancel-task-leave").click(); await f.state("dirty");
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), displayedText);
    assert.equal(await f.page.locator("#task-edit-item option").count(), 1);
    assert.equal(f.api().length, requests); assert.equal(f.writes().length, 0);
    if (selector === "#logout") return;
    await leave(f, selector); await f.page.locator("#confirm-task-leave").click(); await f.ready();
    assert.equal(await f.page.locator("#task-edit-item option").count(), 0);
    assert.equal(f.api().length, requests + (["#load-tasks", "#check-session"].includes(selector) ? 1 : 0));
    assert.equal(f.writes().length, 0);
  });
});

test("six complete locales keep the first-text button, fields and Cancel-focused confirmation usable at 360px", { timeout: 25_000 }, () => run({ api: standard,
  viewport: { width: 360, height: 940 }, touch: true }, async f => {
  await open(f);
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    await f.page.locator("#locale").selectOption(locale);
    await f.page.locator("#add-first-task-text").scrollIntoViewIfNeeded();
    const box = await f.page.locator("#add-first-task-text").boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
  }
  await add(f);
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    const reads = f.api().length; await f.page.locator("#locale").selectOption(locale);
    const observed = await f.page.evaluate(async language => {
      const { labels } = await import("/platform/ui/labels.js");
      return { locale: document.documentElement.lang, keys: Object.keys(labels[language]).sort(), expected: Object.keys(labels.en).sort(),
        width: innerWidth, scroll: document.documentElement.scrollWidth,
        wrong: [...document.querySelectorAll("[data-i18n]")].filter(node => typeof labels[language][node.dataset.i18n] !== "string"
          || !labels[language][node.dataset.i18n].trim() || node.textContent !== labels[language][node.dataset.i18n]).map(node => node.dataset.i18n) };
    }, locale);
    assert.equal(observed.locale, locale); assert.deepEqual(observed.keys, observed.expected); assert.deepEqual(observed.wrong, []);
    assert.ok(observed.scroll <= observed.width + 1); assert.equal(await f.page.locator("#task-edit-text").inputValue(), displayedText);
    for (const selector of ["#task-edit-title", "#task-edit-item", "#task-edit-filename", "#task-edit-language", "#task-edit-text", "#save-task-metadata"]) {
      await f.page.locator(selector).scrollIntoViewIfNeeded(); const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await review(f);
    for (const selector of ["#cancel-save-metadata", "#confirm-save-metadata"]) {
      const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await f.page.locator("#cancel-save-metadata").tap(); await f.state("dirty"); assert.equal(f.api().length, reads);
  }
  assert.equal(f.writes().length, 0);
}));
