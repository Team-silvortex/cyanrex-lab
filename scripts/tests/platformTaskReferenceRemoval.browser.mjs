import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { setup as bodySetup, saved, waitFor, SESSION, INDEX, TASK, active, invalid, conflict, failed }
  from "./platformTaskBody/browserFixture.mjs";
import { id, entry, page, content, copy } from "./platformTasks/data.mjs";

// Real Chrome/production assets/CSP, but ALL API responses are owned HTTP mocks.
// No real Session, SQL authorization, immutable Artifact deletion or COMMIT proof.
let browser;
const totals = { fixtures: 0, puts: 0, posts: 0, deletes: 0 };
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE); assert.ok(process.env.CYANREX_CHROMIUM_PATH);
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); console.log(`Mocked reference-removal totals: ${JSON.stringify(totals)}`); });

function snapshot(count = 3, status = "draft") {
  return content(entry(10, { payload_items: count, status }), Array.from({ length: count },
    (_, index) => `Original reference ${index}\r\n原文 😀\r\n<script>window.__removedTextExecuted=1</script>\r\n`));
}
function standard(record, f) {
  const current = f.current || f.original;
  if (record.path === SESSION) return f.respond(record, 200, active);
  if (record.path === INDEX) return f.respond(record, 200, page([entry(10, {
    reference: copy(current.task.reference), revision: current.task.revision, title: current.task.title,
    status: current.task.status, updated_at: current.task.updated_at, payload_items: current.contents.length })]));
  if (record.method === "GET" && record.path === f.task) return f.respond(record, 200, current);
  if (record.method === "PUT" && record.path === f.replacement) {
    const receipt = saved(record, f.original);
    f.current = { ...receipt, contents: receipt.manifest.payload.map(binding =>
      copy(f.original.contents.find(item => JSON.stringify(item.artifact) === JSON.stringify(binding.artifact)))) };
    return f.respond(record, 200, receipt);
  }
  return f.respond(record, 404, failed);
}
async function run(options, callback) {
  const { count = 3, status = "draft", original = snapshot(count, status), api = standard, ...rest } = options;
  const f = await bodySetup(browser, { capability: null, ...rest, api });
  Object.assign(f, { original, task: `${TASK}${id(10)}`, replacement: `${TASK}${id(10)}/content` });
  totals.fixtures++;
  try {
    await callback(f); await f.safe();
    assert.ok(f.api().every(record => record.method === "GET"
      || (record.method === "PUT" && record.path === f.replacement)), "no POST, DELETE, other target or publication");
    for (const record of f.api()) {
      assert.equal(record.headers.authorization, undefined);
      assert.equal(record.headers["x-cyanrex-platform-request"], "1");
      assert.equal(record.headers["sec-fetch-mode"], "same-origin");
      assert.equal(record.headers["sec-fetch-site"], "same-origin");
      if (record.method === "PUT") {
        assert.equal(record.headers.origin, f.origin); assert.equal(record.headers["content-type"], "application/json");
      }
    }
  } finally {
    totals.puts += f.puts().length;
    totals.posts += f.api().filter(record => record.method === "POST").length;
    totals.deletes += f.api().filter(record => record.method === "DELETE").length;
    await f.close();
  }
}
async function boot(f) {
  await f.page.goto(`${f.origin}/platform/`, { waitUntil: "domcontentloaded" }); await f.session(); await f.ready();
}
async function open(f, edit = true) {
  await boot(f); await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
  await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click();
  await f.readState(f.original.contents.length ? "opened" : "empty"); await f.ready();
  if (edit) { await f.page.locator("#edit-task").click(); await f.state("clean"); }
}
async function review(f, index = 0) {
  await f.page.locator("#task-edit-item").selectOption({ index });
  await f.page.locator("#remove-task-text").click();
  await f.page.locator("#save-metadata-dialog").waitFor({ state: "visible" });
  assert.equal(await f.page.evaluate(() => document.activeElement?.id), "cancel-save-metadata");
  assert.equal(await f.page.locator("#metadata-save-title").getAttribute("data-i18n"), "referenceRemoveTitle");
  assert.equal(await f.page.locator("#task-save-description").getAttribute("data-i18n"), "referenceRemoveDescription");
  assert.ok((await f.page.locator("#metadata-save-summary").textContent()).includes(f.original.manifest.payload[index].filename));
}
async function confirm(f, index = 0) { await review(f, index); await f.page.locator("#confirm-save-metadata").click(); }
async function unchangedEditor(f, index = 0) {
  assert.equal(await f.page.locator("#task-edit-title").inputValue(), f.original.task.title);
  assert.equal(await f.page.locator("#task-edit-item option").count(), f.original.contents.length);
  assert.equal(await f.page.locator("#task-edit-filename").inputValue(), f.original.manifest.payload[index].filename);
  assert.equal(await f.page.locator("#task-edit-language").inputValue(), f.original.manifest.payload[index].language);
  assert.equal(await f.page.locator("#task-edit-item").evaluate(node => node.selectedIndex), index);
}
function expected(f, removed) {
  return { schema_version: 1, expected_revision: f.original.task.revision,
    manifest: { ...copy(f.original.manifest), payload: copy(f.original.manifest.payload.filter((_, index) => index !== removed)) } };
}
async function assertSaved(f, removed) {
  await f.state("saved"); await f.ready();
  const retained = f.original.contents.filter((_, index) => index !== removed);
  assert.deepEqual(JSON.parse(f.puts()[0].body), expected(f, removed));
  assert.deepEqual(f.writes().map(record => record.method), ["PUT"]);
  assert.equal(f.api(f.task).length, 1, "no automatic GET/rebase/retry after one PUT");
  assert.equal(await f.page.locator("#task-content-title").textContent(), f.original.task.title);
  assert.equal(await f.page.locator("#task-payload-select option").count(), retained.length);
  await f.readState(retained.length ? "opened" : "empty");
  assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
  assert.equal(await f.page.locator("#edit-task").isDisabled(), true, "receipt is not a fresh editable GET");
  assert.equal(await f.page.locator("#task-edit-state").getAttribute("data-i18n"), "referenceRemoved");
  for (let index = 0; index < retained.length; index++) {
    await f.page.locator("#task-payload-select").selectOption({ index });
    assert.equal(await f.page.locator("#task-text").textContent(), retained[index].text, "original-index text and CRLF bytes retained");
  }
  if (!retained.length) assert.equal(await f.page.locator("#task-text").textContent(), "");
  assert.equal(await f.page.evaluate(() => window.__removedTextExecuted), undefined);
}
async function cleared(f) {
  for (const selector of ["#task-edit-title", "#task-edit-filename", "#task-edit-language", "#task-edit-text"])
    assert.equal(await f.page.locator(selector).inputValue(), "");
  for (const selector of ["#task-edit-item option", "#task-payload-select option", "#task-list button[data-task-id]"])
    assert.equal(await f.page.locator(selector).count(), 0);
  for (const selector of ["#task-content-title", "#task-content-metadata", "#task-text", "#metadata-save-target", "#metadata-save-summary"])
    assert.equal(await f.page.locator(selector).textContent(), "");
  assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
  assert.equal(await f.page.locator("#remove-task-text").isVisible(), false);
  const body = await f.page.locator("body").textContent();
  for (const item of f.original.contents) assert.ok(!body.includes(item.text));
}

test("metadata-only and body-enabled clean Drafts review one reference without changing the draft; Cancel writes zero", { timeout: 20_000 }, async () => {
  for (const capability of [null, "enabled"]) await run({ capability }, async f => {
    await open(f); const remove = f.page.locator("#remove-task-text");
    assert.equal(await remove.count(), 1, "explicit reference removal control must exist");
    assert.equal(await remove.isVisible(), true); assert.equal(await remove.isEnabled(), true);
    assert.equal(await remove.getAttribute("data-i18n"), "referenceRemove");
    const requests = f.api().length;
    await review(f, 1); await unchangedEditor(f, 1); await f.state("clean");
    assert.equal(f.writes().length, 0);
    await f.page.locator("#cancel-save-metadata").click(); await f.state("clean");
    await unchangedEditor(f, 1); assert.equal(f.api().length, requests);
    assert.equal(await remove.isEnabled(), true);
    await review(f, 1); await f.page.keyboard.press("Escape"); await f.state("clean");
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
    await unchangedEditor(f, 1); assert.equal(f.writes().length, 0);
  });
});

test("first, middle, last and sole-reference removal sends one existing PUT and preserves every retained pin, label, order and byte", { timeout: 40_000 }, async () => {
  for (const [count, index, capability] of [[4, 0, null], [4, 2, "enabled"], [4, 3, null], [1, 0, "enabled"], [32, 31, null]])
    await run({ count, capability }, async f => {
      await open(f); await confirm(f, index); await assertSaved(f, index);
      await f.page.locator("#edit-task").evaluate(node => node.click());
      assert.equal(f.api(f.task).length, 1); assert.equal(await f.page.locator("#task-metadata-editor").isVisible(), false);
      await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click();
      await f.readState(count > 1 ? "opened" : "empty"); await f.ready(); assert.equal(f.api(f.task).length, 2);
      assert.equal(await f.page.locator("#edit-task").isEnabled(), true);
    });
});

test("duplicate filenames still remove exactly the selected original index, not the first matching name", { timeout: 15_000 }, () => {
  const original = snapshot(3);
  for (const item of original.manifest.payload) item.filename = "same-name.txt";
  return run({ original }, async f => {
    await open(f); await confirm(f, 1); await assertSaved(f, 1);
    const retained = JSON.parse(f.puts()[0].body).manifest.payload;
    assert.deepEqual(retained.map(item => item.artifact), [original.manifest.payload[0].artifact, original.manifest.payload[2].artifact]);
  });
});

test("fresh GET and explicit Edit are mandatory; empty and non-Draft Tasks reject synthetic removal", { timeout: 35_000 }, async () => {
  await run({}, async f => {
    await boot(f); const remove = f.page.locator("#remove-task-text");
    assert.equal(await remove.isVisible(), false); await remove.evaluate(node => node.click());
    assert.equal(f.writes().length, 0);
    await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
    await remove.evaluate(node => node.click()); assert.equal(f.writes().length, 0);
    await f.page.locator(`#task-list button[data-task-id="${id(10)}"]`).click(); await f.readState("opened"); await f.ready();
    assert.equal(await remove.isVisible(), false); await remove.evaluate(node => node.click());
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
    assert.equal(f.writes().length, 0);
  });
  await run({ count: 0 }, async f => {
    await open(f); assert.equal(await f.page.locator("#remove-task-text").isVisible(), false);
    await f.page.locator("#remove-task-text").evaluate(node => node.click()); assert.equal(f.writes().length, 0);
  });
  for (const status of ["ready", "in_progress", "blocked", "in_review", "cancelled"]) await run({ status }, async f => {
    await open(f, false); assert.equal(await f.page.locator("#edit-task").isDisabled(), true);
    await f.page.locator("#edit-task").evaluate(node => node.click());
    await f.page.locator("#remove-task-text").evaluate(node => node.click());
    assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false); assert.equal(f.writes().length, 0);
  });
});

test("dirty title, labels, body or appended tail cannot be mixed into reference removal, including synthetic clicks", { timeout: 30_000 }, async () => {
  for (const selector of ["#task-edit-title", "#task-edit-filename", "#task-edit-language", "#task-edit-text", "append"])
    await run({ capability: "enabled" }, async f => {
      await open(f);
      if (selector === "append") await f.page.locator("#add-first-task-text").click();
      else await f.page.locator(selector).fill(selector.endsWith("language") ? "markdown" : "Distinct local change");
      await f.state("dirty"); assert.equal(await f.page.locator("#remove-task-text").isDisabled(), true);
      const before = await f.page.locator("#task-edit-title").inputValue();
      await f.page.locator("#remove-task-text").evaluate(node => { node.disabled = false; node.click(); });
      assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
      assert.equal(await f.page.locator("#task-edit-title").inputValue(), before); assert.equal(f.writes().length, 0);
    });
});

test("pending double confirmation is one PUT; busy and terminal guards prohibit another removal or automatic read", { timeout: 15_000 }, () => run({ api(record, f) {
  if (record.method === "PUT") return;
  return standard(record, f);
} }, async f => {
  await open(f); await review(f, 2);
  await f.page.locator("#confirm-save-metadata").evaluate(node => { node.click(); node.click(); });
  await waitFor(() => f.puts().length === 1); await f.state("pending");
  assert.equal(await f.page.locator("#remove-task-text").isDisabled(), true);
  await f.page.locator("#remove-task-text").evaluate(node => { node.disabled = false; node.click(); });
  assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
  assert.deepEqual(JSON.parse(f.puts()[0].body), expected(f, 2));
  f.respond(f.puts()[0], 409, conflict); await f.state("conflict"); await f.ready();
  await f.page.locator("#remove-task-text").evaluate(node => { node.disabled = false; node.click(); });
  await f.page.locator("#save-task-metadata").evaluate(node => node.click());
  assert.equal(f.puts().length, 1); assert.equal(f.api(f.task).length, 1); await unchangedEditor(f, 2);
}));

test("synthetic dirty input after review invalidates the staged reference descriptor instead of mixing unreviewed edits", { timeout: 20_000 }, async () => {
  for (const selector of ["#task-edit-title", "#task-edit-filename", "#task-edit-language", "#task-edit-text"])
    await run({ capability: "enabled" }, async f => {
      await open(f); await review(f, 1);
      await f.page.locator(selector).evaluate(node => {
        node.value = node.id.endsWith("language") ? "markdown" : "Unreviewed synthetic edit";
        node.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await f.state("dirty"); await f.page.locator("#confirm-save-metadata").click(); await f.ready();
      assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
      assert.equal(await f.page.locator("#remove-task-text").isDisabled(), true);
      assert.equal(f.writes().length, 0); assert.equal(f.api(f.task).length, 1);
      assert.equal(await f.page.locator("#task-payload-select option").count(), 3);
    });
});

test("conflict, service failure and malformed or rebound 200 receipts never acknowledge removal or retry", { timeout: 40_000 }, async () => {
  for (const variant of ["conflict", "server", "malformed", "title", "pin", "order", "retained-removed"])
    await run({ api(record, f) {
      if (record.method !== "PUT") return standard(record, f);
      if (variant === "conflict") return f.respond(record, 409, conflict);
      if (variant === "server") return f.respond(record, 503, failed);
      if (variant === "malformed") return f.respond(record, 200, "{}");
      const receipt = saved(record, f.original);
      if (variant === "title") receipt.task.title = receipt.manifest.title = "Rebound title";
      if (variant === "pin") receipt.manifest.payload[0].artifact.revision_id = id(999);
      if (variant === "order") receipt.manifest.payload.reverse();
      if (variant === "retained-removed") receipt.manifest.payload = copy(f.original.manifest.payload);
      receipt.task.input_refs = receipt.manifest.payload.map(item => copy(item.artifact));
      return f.respond(record, 200, receipt);
    } }, async f => {
      await open(f); await confirm(f, 1); await f.state(variant === "conflict" ? "conflict" : "unknown"); await f.ready();
      assert.equal(await f.page.locator("#task-payload-select option").count(), 3);
      assert.equal(await f.page.locator("#task-content-title").textContent(), f.original.task.title);
      await unchangedEditor(f, 1); assert.equal(await f.page.locator("#remove-task-text").isDisabled(), true);
      await f.page.locator("#remove-task-text").evaluate(node => { node.disabled = false; node.click(); });
      assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
      assert.equal(f.puts().length, 1); assert.equal(f.api(f.task).length, 1);
    });
});

test("401 and 403 headers quarantine all private metadata/text before a held denial body and restored Session", { timeout: 20_000 }, async () => {
  for (const status of [401, 403]) await run({ api(record, f) {
    if (record.method === "PUT") return f.holdHeaders(record, status);
    return standard(record, f);
  } }, async f => {
    await open(f); await confirm(f, 1); await f.state("quarantined"); await f.session("unknown"); await cleared(f);
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await f.session(); await f.ready(); await f.state("quarantined"); await cleared(f);
    f.puts()[0].response.end(status === 401 ? invalid : "<html>synthetic denial</html>");
    await f.page.waitForTimeout(50); await f.state("quarantined"); await cleared(f);
    await f.page.locator("#remove-task-text").evaluate(node => { node.disabled = false; node.click(); });
    assert.equal(f.puts().length, 1); assert.equal(f.api(f.task).length, 1);
  });
});

test("synthetic pagehide closes a reviewed-but-unconfirmed removal without writes or private revival", { timeout: 15_000 }, () => run({}, async f => {
  await open(f); await review(f, 1);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await f.state("clean"); await cleared(f);
  assert.equal(await f.page.locator("#save-metadata-dialog").evaluate(node => node.open), false);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await f.session(); await f.ready(); await f.state("clean"); await cleared(f);
  await f.page.locator("#confirm-save-metadata").evaluate(node => { node.disabled = false; node.click(); });
  assert.equal(f.writes().length, 0); assert.equal(f.api(f.task).length, 1);
}));

// This controlled fetch ignores its signal only in this owned fixture. The real HTTP PUT
// completes first, then a synthetic Response reaches the actual transport after pagehide.
// Reading its status getter proves application-side receipt; it is not a real BFCache run.
function controlledFetch() {
  const original = window.fetch;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  window.__releaseRemovalAck = release;
  window.__removalAck = { received: false, observed: 0 };
  window.fetch = async (url, options) => {
    if (options?.method !== "PUT") return original(url, options);
    const { signal, ...configuration } = options;
    const native = await original(url, configuration), bytes = await native.arrayBuffer();
    const response = new Response(bytes, { status: native.status, headers: native.headers });
    const status = Object.getOwnPropertyDescriptor(Response.prototype, "status").get;
    Object.defineProperty(response, "status", { get() { window.__removalAck.observed++; return status.call(this); } });
    window.__removalAck.received = true; await gate; return response;
  };
}
test("controlled late ACK is actually delivered to the application after synthetic pagehide and is rejected", { timeout: 20_000 }, () => run({ init: controlledFetch }, async f => {
  await open(f); await confirm(f, 1); await f.state("pending");
  await f.page.waitForFunction(() => window.__removalAck.received);
  assert.equal(await f.page.evaluate(() => window.__removalAck.observed), 0);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await f.state("quarantined"); await cleared(f);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await f.session(); await f.ready();
  await f.page.evaluate(() => window.__releaseRemovalAck());
  await f.page.waitForFunction(() => window.__removalAck.observed > 0);
  await f.state("quarantined"); await cleared(f);
  assert.equal(f.puts().length, 1); assert.equal(f.api(f.task).length, 1); assert.equal(f.api(SESSION).length, 2);
}));

test("a bounded browser timeout remains terminal and never applies a later network reply", { timeout: 15_000 }, () => run({ fastTimeout: true, api(record, f) {
  if (record.method === "PUT") return;
  return standard(record, f);
} }, async f => {
  await open(f); await confirm(f, 1); await f.state("unknown"); await f.ready(); await unchangedEditor(f, 1);
  assert.equal(await f.page.locator("#remove-task-text").isDisabled(), true);
  f.respond(f.puts()[0], 200, saved(f.puts()[0], f.original));
  await f.page.waitForTimeout(60); await f.state("unknown");
  assert.equal(await f.page.locator("#task-payload-select option").count(), 3);
  assert.equal(f.puts().length, 1); assert.equal(f.api(f.task).length, 1);
}));

test("six locales at 360px retain a Cancel-focused reference-removal confirmation with zero writes", { timeout: 30_000 }, () => run({
  viewport: { width: 360, height: 940 }, touch: true }, async f => {
  await open(f);
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    const requests = f.api().length;
    await f.page.locator("#locale").selectOption(locale);
    await f.page.locator("#remove-task-text").scrollIntoViewIfNeeded();
    const remove = await f.page.locator("#remove-task-text").boundingBox();
    assert.ok(remove && remove.width >= 44 && remove.height >= 44 && remove.x >= 0 && remove.x + remove.width <= 361);
    await review(f, 1);
    const observed = await f.page.evaluate(async selected => {
      const { labels } = await import("/platform/ui/labels.js");
      return { locale: document.documentElement.lang, keys: Object.keys(labels[selected]).sort(), expected: Object.keys(labels.en).sort(),
        scroll: document.documentElement.scrollWidth, width: innerWidth,
        wrong: [...document.querySelectorAll("[data-i18n]")].filter(node => typeof labels[selected][node.dataset.i18n] !== "string"
          || !labels[selected][node.dataset.i18n].trim() || node.textContent !== labels[selected][node.dataset.i18n]).map(node => node.dataset.i18n) };
    }, locale);
    assert.equal(observed.locale, locale); assert.deepEqual(observed.keys, observed.expected); assert.deepEqual(observed.wrong, []);
    assert.ok(observed.scroll <= observed.width + 1);
    for (const selector of ["#cancel-save-metadata", "#confirm-save-metadata"]) {
      const box = await f.page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361);
    }
    await f.page.locator("#cancel-save-metadata").tap(); await f.state("clean"); await unchangedEditor(f, 1);
    assert.equal(f.api().length, requests); assert.equal(f.writes().length, 0);
  }
}));
