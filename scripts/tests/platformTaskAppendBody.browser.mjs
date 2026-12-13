import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { setup, standard, snapshot, counts, waitFor, SESSION, TASK, invalid, conflict, failed } from "./platformTaskAppendBody/browserFixture.mjs";
import { id, copy, hash } from "./platformTasks/data.mjs";

// Actual Chrome/assets/CSP; every API reply is an owned synthetic HTTP response.
// No production authentication, SQL authorization, persisted bytes or COMMIT proof.
let browser;
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE); assert.ok(process.env.CYANREX_CHROMIUM_PATH);
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); console.log(`Mocked append fixture totals: ${JSON.stringify(counts)}`); });
async function run(options, callback) {
  const f = await setup(browser, options);
  try { await callback(f); await f.safe(); } finally { await f.close(); }
}
async function open(f) {
  await f.page.goto(`${f.origin}/platform/`, { waitUntil: "domcontentloaded" }); await f.session(); await f.ready();
  await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
  await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click();
  await f.readState(f.original.contents.length ? "opened" : "empty"); await f.ready();
  await f.page.locator("#edit-task").click(); await f.state("clean");
}
const title = "A discussion with one appended note", filename = "追加说明.txt", language = "future-valid+append";
const typedText = "New tail only\r\n讨论记录 😀\r\n<script>window.__appendExecuted=1</script>\r\n";
const appendedText = typedText.replaceAll("\r\n", "\n");
async function add(f, value = typedText) {
  await f.page.locator("#add-first-task-text").click(); await f.state("dirty");
  await f.page.locator("#task-edit-title").fill(title);
  await f.page.locator("#task-edit-filename").fill(filename);
  await f.page.locator("#task-edit-language").fill(language);
  await f.page.locator("#task-edit-text").fill(value); await f.state("dirty");
}
async function review(f) {
  await f.page.locator("#save-task-metadata").click(); await f.page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  await f.page.waitForFunction(() => document.activeElement?.id === "cancel-save-metadata" && document.body.dataset.busy === "false");
}
async function confirm(f) { await review(f); await f.page.locator("#confirm-save-metadata").click(); }
async function progress(f, count, confirmed = false) {
  assert.equal(await f.page.locator("#task-save-progress").getAttribute("data-confirmed-artifacts"), String(count));
  assert.equal(await f.page.locator("#task-save-progress").getAttribute("data-task-confirmed"), String(confirmed));
}
async function leave(f, selector) {
  await f.page.locator(selector).click(); assert.equal(await f.page.locator("#task-leave-dialog").evaluate(node => node.open), true);
  assert.equal(await f.page.evaluate(() => document.activeElement.id), "cancel-task-leave");
}
async function locked(f, expected = true) {
  for (const selector of ["#task-edit-filename", "#task-edit-language", "#task-edit-text"])
    assert.equal(await f.page.locator(selector).evaluate(node => node.readOnly), expected);
  assert.equal(await f.page.locator("#task-edit-title").evaluate(node => node.readOnly), false);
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
  for (const value of [title, filename, appendedText, ...f.original.contents.map(item => item.text)]) assert.ok(!body.includes(value));
}
function assertPublication(f, record, expectedText) {
  const body = JSON.parse(record.body);
  assert.equal(record.url, f.publication); assert.equal(record.method, "POST");
  assert.deepEqual(Object.keys(body).sort(), ["artifact_id", "expected", "revision_id", "schema_version", "text"]);
  assert.equal(body.schema_version, 1); assert.equal(body.text, expectedText);
  assert.deepEqual(body.expected, { task: f.original.task, manifest: f.original.manifest });
  for (const key of ["artifact_id", "revision_id"]) {
    assert.match(body[key], /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.ok(f.original.task.input_refs.every(reference => reference[key] !== body[key]));
  }
}

test("an explicitly opened nonempty Draft can append one local tail while retaining its original prefix", { timeout: 15_000 }, () => run({}, async f => {
  await open(f);
  const add = f.page.locator("#add-first-task-text");
  assert.equal(await add.isVisible(), true, "nonempty Draft must expose the explicit append action");
  assert.equal(await add.isEnabled(), true); assert.equal(await add.getAttribute("data-i18n"), "bodyAddText");
  await add.click(); await f.state("dirty");
  assert.equal(await f.page.locator("#task-edit-item option").count(), 3);
  assert.equal(await f.page.locator("#task-edit-item").evaluate(node => node.selectedIndex), 2);
  assert.equal(await f.page.locator("#task-edit-filename").inputValue(), "notes-3.txt");
  assert.equal(await f.page.locator("#task-edit-language").inputValue(), "plaintext");
  assert.equal(await f.page.locator("#task-edit-text").inputValue(), "");
  assert.equal(await add.isVisible(), false); assert.equal(f.writes().length, 0);
  await add.evaluate(node => { node.click(); node.click(); });
  assert.equal(await f.page.locator("#task-edit-item option").count(), 3);
  await f.page.locator("#task-edit-item").selectOption({ index: 0 }); await locked(f);
  assert.equal(await f.page.locator("#task-edit-filename").inputValue(), f.original.manifest.payload[0].filename);
  assert.equal(await f.page.locator("#task-edit-text").inputValue(), f.original.contents[0].text.replaceAll("\r\n", "\n"));
  await f.page.locator("#task-edit-item").selectOption({ index: 2 }); await locked(f, false);
}));

test("Cancel writes zero; 1/2/31 original items retain exact pins/order/bytes while only one new tail is published then attached", { timeout: 35_000 }, async () => {
  for (const count of [1, 2, 31]) await run({ count, api(record, f) {
    if (record.method !== "GET") return;
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f, count === 1 ? "" : typedText);
    const value = count === 1 ? "" : appendedText;
    await review(f); await f.page.locator("#cancel-save-metadata").click(); await f.state("dirty");
    assert.equal(f.writes().length, 0); assert.equal(await f.page.locator("#task-edit-text").inputValue(), value);
    await review(f); await f.page.locator("#confirm-save-metadata").evaluate(node => { node.click(); node.click(); });
    await waitFor(() => f.posts().length === 1); await f.state("pending"); await progress(f, 0);
    assert.equal(f.puts().length, 0); assertPublication(f, f.posts()[0], value);
    const publication = f.published(f.posts()[0]);
    assert.equal(publication.artifact.reference.sha256, hash(value));
    assert.equal(publication.artifact.byte_length, Buffer.byteLength(value));
    assert.equal(publication.artifact.title, f.original.task.title);
    f.respond(f.posts()[0], 201, publication); await waitFor(() => f.puts().length === 1); await progress(f, 1);
    assert.equal(await f.page.locator("#task-edit-state").getAttribute("data-state"), "pending");
    assert.equal(await f.page.locator("#task-content-title").textContent(), f.original.task.title);
    const manifest = { schema_version: 1, title, payload: [...copy(f.original.manifest.payload),
      { kind: "text", filename, language, artifact: publication.artifact.reference }] };
    assert.deepEqual(JSON.parse(f.puts()[0].body), { schema_version: 1, expected_revision: f.original.task.revision, manifest });
    f.respond(f.puts()[0], 200, f.saved(f.puts()[0])); await f.state("saved"); await f.ready(); await progress(f, 1, true);
    assert.equal(await f.page.locator("#task-payload-select option").count(), count + 1);
    for (const index of new Set([0, count - 1])) {
      await f.page.locator("#task-payload-select").selectOption({ index });
      assert.equal(await f.page.locator("#task-text").textContent(), f.original.contents[index].text, "original CRLF bytes remain unchanged in the read view");
    }
    await f.page.locator("#task-payload-select").selectOption({ index: count });
    assert.equal(await f.page.locator("#task-text").textContent(), value);
    assert.equal(await f.page.evaluate(() => window.__appendExecuted), undefined);
    assert.deepEqual(f.writes().map(record => record.method), ["POST", "PUT"], "no existing prefix item is republished");
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1, "no automatic GET or rebase");
  });
});

test("capability/status/GET/Edit gates remain mandatory and 32 items cannot append a thirty-third item", { timeout: 30_000 }, async () => {
  for (const capability of [null, "disabled", "true", "ENABLED"]) await run({ capability }, async f => {
    await open(f); assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#add-first-task-text").evaluate(node => node.click());
    assert.equal(await f.page.locator("#task-edit-item option").count(), 2); assert.equal(f.writes().length, 0);
  });
  await run({}, async f => {
    await f.page.goto(`${f.origin}/platform/`); await f.session(); await f.ready();
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
    await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click(); await f.readState("opened"); await f.ready();
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false); assert.equal(f.writes().length, 0);
  });
  for (const status of ["ready", "cancelled"]) await run({ status }, async f => {
    await f.page.goto(`${f.origin}/platform/`); await f.session(); await f.ready();
    await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
    await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click(); await f.readState("opened"); await f.ready();
    assert.equal(await f.page.locator("#edit-task").isDisabled(), true);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false); assert.equal(f.writes().length, 0);
  });
  await run({ count: 32 }, async f => {
    await open(f); assert.equal(await f.page.locator("#task-edit-item option").count(), 32);
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), false);
    await f.page.locator("#add-first-task-text").evaluate(node => { node.click(); node.click(); });
    assert.equal(await f.page.locator("#task-edit-item option").count(), 32); assert.equal(f.writes().length, 0);
  });
});

test("prefix edits block appending until exactly restored; appended drafts lock old fields against synthetic inputs and locale changes", { timeout: 20_000 }, () => run({}, async f => {
  await open(f); await f.page.locator("#task-edit-title").fill(title); await f.state("dirty");
  assert.equal(await f.page.locator("#add-first-task-text").isEnabled(), true, "a title change can accompany append");
  const first = f.original.manifest.payload[0], raw = f.original.contents[0].text;
  for (const [selector, changed, restored] of [["#task-edit-filename", "changed.txt", first.filename],
    ["#task-edit-language", "changed-valid", first.language], ["#task-edit-text", "Changed prefix\n", raw.replaceAll("\r\n", "\n")]]) {
    await f.page.locator(selector).fill(changed); await f.state("dirty");
    assert.equal(await f.page.locator("#add-first-task-text").isVisible(), true);
    assert.equal(await f.page.locator("#add-first-task-text").isDisabled(), true);
    await f.page.locator("#add-first-task-text").evaluate(node => node.click());
    assert.equal(await f.page.locator("#task-edit-item option").count(), 2);
    await f.page.locator("#task-edit-item").selectOption({ index: 1 });
    assert.equal(await f.page.locator("#add-first-task-text").isDisabled(), true, "an unselected prefix edit still blocks append");
    await f.page.locator("#task-edit-item").selectOption({ index: 0 }); await f.page.locator(selector).fill(restored);
    assert.equal(await f.page.locator("#add-first-task-text").isEnabled(), true);
  }
  await add(f); await f.page.locator("#task-edit-item").selectOption({ index: 0 }); await locked(f);
  for (const selector of ["#task-edit-filename", "#task-edit-language", "#task-edit-text"]) await f.page.locator(selector).evaluate(node => {
    node.value = "synthetic prefix tampering"; node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  for (const locale of ["zh-CN", "en"]) {
    await f.page.locator("#locale").selectOption(locale); await locked(f);
    assert.equal(await f.page.locator("#task-edit-filename").inputValue(), first.filename);
    assert.equal(await f.page.locator("#task-edit-language").inputValue(), first.language);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), raw.replaceAll("\r\n", "\n"));
  }
  await f.page.locator("#task-edit-item").selectOption({ index: 2 }); await locked(f, false);
  assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText);
  await confirm(f); await f.state("saved"); await f.ready();
  assert.deepEqual(JSON.parse(f.puts()[0].body).manifest.payload.slice(0, 2), f.original.manifest.payload);
  assertPublication(f, f.posts()[0], appendedText); assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 1);
}));

test("invalid new-tail labels or text remain local without changing the prefix", { timeout: 20_000 }, async () => {
  for (const [selector, value] of [["#task-edit-filename", "../outside.txt"], ["#task-edit-language", "Rust"],
    ["#task-edit-text", "\u0000"]]) await run({}, async f => {
    await open(f); await add(f); await f.page.locator(selector).fill(value);
    await f.page.locator("#save-task-metadata").click(); await f.state("invalid-local"); await f.ready();
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false); assert.equal(f.writes().length, 0);
    await f.page.locator(selector).fill(selector.endsWith("filename") ? filename : selector.endsWith("language") ? language : typedText);
    await f.state("dirty"); assert.equal(await f.page.locator("#task-edit-item option").count(), 3);
    await f.page.locator("#task-edit-item").selectOption({ index: 0 }); await locked(f);
    assert.equal(await f.page.locator("#task-edit-filename").inputValue(), f.original.manifest.payload[0].filename);
  });
});

test("unconfirmed or malformed new-Artifact receipts never send a PUT or republish retained prefix items", { timeout: 30_000 }, async () => {
  for (const variant of ["conflict", "server", "old-id", "digest"]) await run({ api(record, f) {
    if (record.method !== "POST") return standard(record, f);
    if (variant === "conflict") return f.respond(record, 409, conflict);
    if (variant === "server") return f.respond(record, 503, failed);
    const receipt = f.published(record);
    if (variant === "old-id") receipt.artifact.reference.artifact_id = f.original.task.input_refs[0].artifact_id;
    if (variant === "digest") receipt.artifact.reference.sha256 = hash("different");
    return f.respond(record, 201, receipt);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state(variant === "conflict" ? "conflict" : "unknown"); await f.ready(); await progress(f, 0);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 0); assertPublication(f, f.posts()[0], appendedText);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await f.page.locator("#save-task-metadata").evaluate(node => node.click()); assert.equal(f.writes().length, 1);
    assert.equal(f.api(`${TASK}${id(10)}`).length, 1); assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText);
  });
});

test("one published tail followed by unknown/conflicting PUT or altered-prefix ACK stays terminal with Task unconfirmed", { timeout: 30_000 }, async () => {
  for (const variant of ["conflict", "server", "filename", "order", "pin"]) await run({ api(record, f) {
    if (record.method !== "PUT") return standard(record, f);
    if (variant === "conflict") return f.respond(record, 409, conflict);
    if (variant === "server") return f.respond(record, 503, failed);
    const receipt = f.saved(record);
    if (variant === "filename") receipt.manifest.payload[0].filename = "changed-prefix.txt";
    if (variant === "order") [receipt.manifest.payload[0], receipt.manifest.payload[1]] = [receipt.manifest.payload[1], receipt.manifest.payload[0]];
    if (variant === "pin") receipt.manifest.payload[0].artifact.revision_id = id(999);
    receipt.task.input_refs = receipt.manifest.payload.map(item => item.artifact);
    return f.respond(record, 200, receipt);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state(variant === "conflict" ? "conflict" : "unknown"); await f.ready(); await progress(f, 1);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 1);
    assert.equal(await f.page.locator("#task-payload-select option").count(), 2);
    assert.equal(await f.page.locator("#task-content-title").textContent(), f.original.task.title);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
    await f.page.locator("#save-task-metadata").evaluate(node => node.click());
    await leave(f, "#new-task"); await f.page.locator("#cancel-task-leave").click();
    assert.equal(f.writes().length, 2); assert.equal(f.api(`${TASK}${id(10)}`).length, 1);
  });
});

test("POST/PUT browser timeouts fence late receipts and preserve the same terminal append attempt", { timeout: 20_000 }, async () => {
  for (const method of ["POST", "PUT"]) await run({ fastTimeout: true, api(record, f) {
    if (record.method === method) return;
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state("unknown"); await f.ready(); await progress(f, method === "POST" ? 0 : 1);
    const held = f.writes().at(-1); f.respond(held, method === "POST" ? 201 : 200, method === "POST" ? f.published(held) : f.saved(held));
    await f.page.waitForTimeout(80); await f.state("unknown"); await progress(f, method === "POST" ? 0 : 1);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText);
    assert.equal(await f.page.locator("#save-task-metadata").isDisabled(), true);
  });
});

test("401/403 POST and PUT headers quarantine old prefix and new tail before a held body, across restored Sessions", { timeout: 35_000 }, async () => {
  for (const [method, status] of [["POST", 401], ["POST", 403], ["PUT", 401], ["PUT", 403]]) await run({ api(record, f) {
    if (record.method === method) return f.holdHeaders(record, status);
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f);
    const observed = f.page.waitForResponse(response => response.request().method() === method && response.status() === status);
    await confirm(f); assert.equal((await observed).status(), status);
    await f.state("quarantined"); await f.session("unknown"); await cleared(f);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready(); await f.state("quarantined"); await cleared(f);
    f.writes().at(-1).response.end(status === 401 ? invalid : "<html>synthetic denial</html>");
    await f.page.waitForTimeout(80); await f.state("quarantined"); await cleared(f);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1);
  });
});

test("pagehide seals pending publication or attachment and a late mocked success cannot revive append after pageshow", { timeout: 20_000 }, async () => {
  for (const method of ["POST", "PUT"]) await run({ api(record, f) {
    if (record.method === method) return;
    return standard(record, f);
  } }, async f => {
    await open(f); await add(f); await confirm(f); await f.state("pending");
    await waitFor(() => f.writes().some(record => record.method === method)); const held = f.writes().at(-1);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.state("quarantined"); await cleared(f);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready();
    f.respond(held, method === "POST" ? 201 : 200, method === "POST" ? f.published(held) : f.saved(held));
    await f.page.waitForTimeout(80); await f.state("quarantined"); await cleared(f);
    assert.equal(f.posts().length, 1); assert.equal(f.puts().length, method === "POST" ? 0 : 1); assert.equal(f.api(SESSION).length, 2);
  });
});

test("dirty navigation defaults to Cancel and only explicit discard can abandon the one local tail", { timeout: 30_000 }, async () => {
  for (const selector of ["#load-tasks", "#check-session", "#logout", "#new-task", "#discard-task-edit"]) await run({}, async f => {
    await open(f); await add(f); const requests = f.api().length;
    await leave(f, selector); await f.page.locator("#cancel-task-leave").click(); await f.state("dirty");
    assert.equal(await f.page.locator("#task-edit-item option").count(), 3);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText); assert.equal(f.api().length, requests);
    assert.equal(f.writes().length, 0); if (selector === "#logout") return;
    await leave(f, selector); await f.page.locator("#confirm-task-leave").click(); await f.ready();
    assert.equal(await f.page.locator("#task-edit-item option").count(), 0); assert.equal(f.writes().length, 0);
    assert.equal(f.api().length, requests + (["#load-tasks", "#check-session"].includes(selector) ? 1 : 0));
  });
});

test("six locales at 360px preserve the tail, retained-prefix locks and Cancel-focused review without writes", { timeout: 30_000 }, () => run({
  viewport: { width: 360, height: 940 }, touch: true }, async f => {
  await open(f);
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    await f.page.locator("#locale").selectOption(locale); await f.page.locator("#add-first-task-text").scrollIntoViewIfNeeded();
    assert.equal(await f.page.locator("#add-first-task-text").getAttribute("data-i18n"), "bodyAddText");
    const box = await f.page.locator("#add-first-task-text").boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
  }
  await add(f); await f.page.locator("#task-edit-item").selectOption({ index: 0 });
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    const requests = f.api().length; await f.page.locator("#locale").selectOption(locale); await locked(f);
    const observed = await f.page.evaluate(async selected => {
      const { labels } = await import("/platform/ui/labels.js");
      return { locale: document.documentElement.lang, keys: Object.keys(labels[selected]).sort(), expected: Object.keys(labels.en).sort(),
        scroll: document.documentElement.scrollWidth, width: innerWidth,
        wrong: [...document.querySelectorAll("[data-i18n]")].filter(node => typeof labels[selected][node.dataset.i18n] !== "string"
          || !labels[selected][node.dataset.i18n].trim() || node.textContent !== labels[selected][node.dataset.i18n]).map(node => node.dataset.i18n) };
    }, locale);
    assert.equal(observed.locale, locale); assert.deepEqual(observed.keys, observed.expected); assert.deepEqual(observed.wrong, []);
    assert.ok(observed.scroll <= observed.width + 1);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), f.original.contents[0].text.replaceAll("\r\n", "\n"));
    await f.page.locator("#task-edit-item").selectOption({ index: 2 }); await locked(f, false);
    assert.equal(await f.page.locator("#task-edit-text").inputValue(), appendedText);
    for (const selector of ["#task-edit-title", "#task-edit-item", "#task-edit-filename", "#task-edit-language", "#task-edit-text", "#save-task-metadata"]) {
      await f.page.locator(selector).scrollIntoViewIfNeeded(); const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await review(f);
    for (const selector of ["#cancel-save-metadata", "#confirm-save-metadata"]) {
      const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await f.page.locator("#cancel-save-metadata").tap(); await f.state("dirty");
    await f.page.locator("#task-edit-item").selectOption({ index: 0 }); assert.equal(f.api().length, requests);
  }
  assert.equal(f.writes().length, 0);
}));
