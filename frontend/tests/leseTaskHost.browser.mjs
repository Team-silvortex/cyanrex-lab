import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { baseUrl, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

const state = (page, value) => page.locator(`[data-testid="lese-status"][data-state="${value}"]`).waitFor();
async function consentTarget(page, action, locale) {
  const button = page.getByTestId(`lese-${action}`);
  const box = await button.boundingBox();
  assert.ok(box && box.width >= 96 && box.height >= 48, `${locale} ${action}: ${box?.width} × ${box?.height}`);
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, `${locale} ${action} outside viewport`);
  return button;
}
async function grant(page) {
  await page.getByTestId("lese-grant").click();
  await state(page, "ready");
}
async function submit(page, title) {
  await page.getByTestId("lese-title").fill(title);
  await page.getByTestId("lese-run").click();
}

// Compare the rendered list's exact IDs with the controller's normal downloaded JSON.
// Neither of these observations comes from the Lese execution report.
async function checkDraft(f, title, count) {
  assert.equal(await f.page.getByTestId("task-title").inputValue(), title);
  const ids = await f.ids();
  assert.equal(ids.length, count);
  assert.deepEqual(await f.export(), taskDraft(ids.map(id => textItem(id)), title));
  return ids;
}
async function checkSuccess(f, title, t) {
  await state(f.page, "verified");
  const outcome = JSON.parse(await f.page.getByTestId("lese-report").textContent());
  assert.equal(outcome.status, "verified");
  assert.equal(outcome.plan.task, "prepare_draft");
  assert.match(outcome.plan.summary, /256 UTF-8 bytes/);
  assert.equal(outcome.plan.arguments.title, title);
  assert.match(outcome.plan.source, /gui\.set_text/);
  assert.match(outcome.plan.source, /gui\.click/);
  const run = JSON.parse(outcome.report);
  assert.equal(run.kind, "javascript_task_run");
  assert.deepEqual(run.result, { type: "string", value: title });
  const [id] = await checkDraft(f, title, 1);
  const field = name => run.objects_after.find(object => object.identifier === name);
  assert.equal(field("title").value, title);
  assert.equal(field("model_title").value, title);
  assert.equal(field("add_text").clicks, 1);
  assert.equal(field("add_text").value, field("model_items").value);
  assert.equal(field("model_items").value, id);
  assert.ok(run.effects > 0);
  await f.current(textItem(id));
  t.diagnostic(JSON.stringify({ status: outcome.status, effects: run.effects,
    pageTitle: field("title").value, modelTitle: field("model_title").value, confirmedItems: field("add_text").clicks }));
}

// Delay one native Wasm exchange on its original instance. The request and
// reply cases bracket the real JS dispatch without introducing application hooks.
async function holdAddEffect(page, phase) {
  return page.evaluateHandle(phase => {
    const { Suspending, Instance } = WebAssembly;
    const instances = new WeakMap();
    const decoder = new TextDecoder();
    const open = Promise.withResolvers();
    const held = Promise.withResolvers();
    const returned = Promise.withResolvers();
    let gated = false;
    function restore() {
      WebAssembly.Suspending = Suspending;
      WebAssembly.Instance = Instance;
    }
    WebAssembly.Suspending = new Proxy(Suspending, {
      construct(target, [exchange]) {
        const wrapped = new target(async (ptr, length, ...args) => {
          const instance = instances.get(wrapped);
          if (instance && !gated) {
            const request = JSON.parse(decoder.decode(new Uint8Array(instance.exports.memory.buffer, ptr, length)));
            if (request.operation === "gui.click") {
              gated = true;
              restore();
              try {
                const reply = phase === "reply" ? await exchange(ptr, length, ...args) : undefined;
                held.resolve({ operation: request.operation, scope: request.epoch, target: request.arguments.target.name });
                await open.promise;
                const result = phase === "reply" ? reply : await exchange(ptr, length, ...args);
                returned.resolve(result);
                return result;
              } catch (error) { returned.reject(error); throw error; }
            }
          }
          return exchange(ptr, length, ...args);
        });
        return wrapped;
      },
    });
    WebAssembly.Instance = new Proxy(Instance, {
      construct(target, args) {
        const instance = Reflect.construct(target, args);
        const exchange = args[1]?.lese?.exchange;
        if (exchange && typeof instance.exports.lese_run === "function") instances.set(exchange, instance);
        return instance;
      },
    });
    return { held: held.promise, returned: returned.promise, release() { restore(); open.resolve(); } };
  }, phase);
}

test("the local task guide is available before consent in every locale without opening the runtime",
  { timeout: 60000 }, async () => {
    const labels = new Set();
    for (const initialLocale of ["zh-CN", "zh-Hant", "en", "es", "ja", "ko"]) {
      const f = await setupTask(browser, { initialLocale, viewport: { width: 320, height: 790 }, touch: true });
      try {
        const { page } = f;
        await state(page, "locked");
        await page.getByTestId("task-title").fill("private draft");
        await page.getByTestId("lese-title").fill("private proposal");
        const guide = page.getByTestId("lese-guide");
        assert.equal(await guide.count(), 1, initialLocale);
        const summary = guide.locator("summary");
        labels.add(await summary.innerText());
        await summary.tap();
        assert.equal(await guide.locator("li:visible").count(), 3);
        const content = await guide.innerText();
        for (const value of ["0.5.1", "prepare_draft", "256", "32"]) assert.ok(content.includes(value), initialLocale);
        assert.doesNotMatch(content, /private|draftAgent\.|\{\w+\}/);
        assert.ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
        assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
          .some(entry => new URL(entry.name).pathname === "/lese/registered.wasm")), false);
        await state(page, "locked");
        assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
        await consentTarget(page, "grant", initialLocale);
        assert.equal(await page.getByTestId("task-title").inputValue(), "private draft");
        assert.deepEqual(await f.ids(), []);
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
    assert.equal(labels.size, 6);
  });

test("touch consent keeps the shorter revoke action reachable without changing the draft", { timeout: 60000 }, async () => {
  const initialLocale = "zh-CN";
  const f = await setupTask(browser, { initialLocale, viewport: { width: 320, height: 790 }, touch: true });
  try {
    const { page } = f;
    await state(page, "locked");
    await page.getByTestId("lese-title").fill("Proposed title");
    const allow = await consentTarget(page, "grant", initialLocale);
    await allow.tap();
    await state(page, "ready");
    assert.equal(await page.getByTestId("lese-run").isEnabled(), true);
    const revoke = await consentTarget(page, "revoke", initialLocale);
    await revoke.tap();
    await state(page, "locked");
    await consentTarget(page, "grant", initialLocale);
    assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
    assert.equal(await page.getByTestId("task-title").inputValue(), "");
    assert.deepEqual(await f.ids(), []);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("a different module or unavailable JSPI never enables the local task", { timeout: 60000 }, async () => {
  for (const failure of ["integrity", "jspi"]) {
    const f = await setupTask(browser);
    try {
      const { page } = f;
      if (failure === "integrity") {
        await page.route("**/lese/registered.wasm", async route => {
          const response = await route.fetch();
          // A valid custom section changes the digest without breaking the Wasm ABI.
          const body = Buffer.concat([await response.body(), Buffer.from([0, 2, 1, 120])]);
          assert.ok(WebAssembly.validate(body));
          await route.fulfill({ response, body });
        });
      } else {
        await page.evaluate(() => { WebAssembly.Suspending = undefined; });
      }
      await page.getByTestId("lese-title").fill("Must stay local");
      await page.getByTestId("lese-grant").click();
      await state(page, "failed");
      assert.equal(await page.getByTestId("lese-grant").count(), 1);
      assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
      if (failure === "jspi") assert.match(await page.getByTestId("lese-status").innerText(), /WebAssembly/);
      await checkDraft(f, "", 0);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  }
});

test("page consent enables the local Lese task and preserves the model's title limit", { timeout: 60000 }, async t => {
  const f = await setupTask(browser);
  try {
    const title = '实验记录 "A" ✓';
    await state(f.page, "locked");
    await f.page.getByTestId("lese-title").fill(title);
    assert.equal(await f.page.getByTestId("lese-run").isDisabled(), true);
    await f.page.getByTestId("lese-grant").evaluate(el => el.click());
    await state(f.page, "locked");
    assert.equal(await f.page.getByTestId("lese-run").isDisabled(), true);
    await checkDraft(f, "", 0);

    await grant(f.page);
    await f.page.getByTestId("lese-run").evaluate(el => el.click());
    await checkDraft(f, "", 0);
    await state(f.page, "ready");
    await submit(f.page, title);
    await checkSuccess(f, title, t);
    const before = await f.export();
    await submit(f.page, "测".repeat(86));
    await state(f.page, "failed");
    assert.deepEqual(await f.export(), before);
    await checkDraft(f, title, 1);

    await f.page.getByTestId("lese-revoke").click();
    await state(f.page, "locked");
    assert.equal(await f.page.getByTestId("lese-run").isDisabled(), true);
    assert.deepEqual(await f.export(), before);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("a 256-byte title stays literal even when it resembles another task", { timeout: 60000 }, async t => {
  const f = await setupTask(browser);
  try {
    const start = '  task prepare_draft:"第二次" 🍵 ';
    const title = start + "x".repeat(255 - Buffer.byteLength(start)) + " ";
    assert.equal(Buffer.byteLength(title), 256);
    await grant(f.page);
    await submit(f.page, title);
    await checkSuccess(f, title, t);
    const prior = await f.export();
    await submit(f.page, title + "x");
    await state(f.page, "failed");
    assert.deepEqual(await f.export(), prior);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("a committed model edit with a mismatching rendered title fails verification", { timeout: 60000 }, async t => {
  const f = await setupTask(browser);
  let gate;
  try {
    const title = "Model title survives a stale display";
    await grant(f.page);
    gate = await holdAddEffect(f.page, "reply");
    await submit(f.page, title);
    await gate.evaluate(old => old.held);
    const [id] = await checkDraft(f, title, 1);
    // Simulate a stale display without sending an input event to the controller.
    await f.page.getByTestId("task-title").evaluate(el => { el.value = "Stale display"; });
    assert.equal(await f.page.getByTestId("task-title").inputValue(), "Stale display");
    await gate.evaluate(old => old.release());
    await state(f.page, "failed");
    const outcome = JSON.parse(await f.page.getByTestId("lese-report").textContent());
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.possiblePartialEffects, true);
    assert.deepEqual(await f.export(), taskDraft([textItem(id)], title));
    t.diagnostic(JSON.stringify({ status: outcome.status, possiblePartialEffects: outcome.possiblePartialEffects,
      predicate: outcome.verificationFailure?.predicate, retainedItems: (await f.ids()).length }));
    await f.assertLocalOnly();
  } finally {
    if (gate) {
      try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
    }
    await f.close();
  }
});

test("the agent fills the last draft slot once and a full draft prevents the next title write", { timeout: 60000 }, async () => {
  const f = await setupTask(browser);
  try {
    const original = Array.from({ length: 31 }, (_, i) => textItem(`note-${i}`, {
      revision: i + 1, filename: `lesson-${i}.md`, language: "markdown", text: `Existing notes: ${i}`,
    }));
    await f.import(taskDraft(original, "Before final item"));
    await grant(f.page);
    const title = "Draft with exactly 32 items";
    await submit(f.page, title);
    await state(f.page, "verified");
    const full = await f.export();
    assert.equal(full.title, title);
    assert.equal(full.payload.length, 32);
    assert.deepEqual(full.payload.slice(0, 31), original);
    const ids = await f.ids();
    assert.deepEqual(ids, full.payload.map(item => item.id));
    assert.equal(new Set(ids).size, 32);
    assert.deepEqual(full.payload[31], textItem(ids[31]));

    await f.page.getByTestId("lese-title").fill("A full draft must keep its title");
    const run = f.page.getByTestId("lese-run");
    assert.equal(await run.isDisabled(), true);
    await run.click({ force: true });
    assert.equal(await f.page.getByTestId("task-title").inputValue(), title);
    assert.deepEqual(await f.export(), full);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("leaving after the title write fences the old Wasm add even after a new owner grants permission",
  { timeout: 60000 }, async t => {
    const f = await setupTask(browser);
    const { page } = f;
    let gate;
    try {
      const oldTitle = "Leaving after the title was accepted";
      await grant(page);
      gate = await holdAddEffect(page, "request");
      const started = performance.now();
      await submit(page, oldTitle);
      const held = await gate.evaluate(value => value.held);
      assert.equal(held.operation, "gui.click");
      assert.equal(held.target, "add_text");
      assert.ok(held.scope);
      await checkDraft(f, oldTitle, 0);
      await state(page, "running");

      const owner = await page.getByTestId("task-title").elementHandle();
      page.once("dialog", dialog => { void dialog.accept(); });
      await page.locator('nav a[href="/account"]').click();
      await page.waitForURL(`${baseUrl}/account`);
      // Next.js updates history before React commits the destination view.
      await page.locator('nav a[href="/account"][aria-current="page"]').waitFor();
      assert.equal(await owner.evaluate(el => el.isConnected), false);
      await owner.dispose();
      await page.locator('nav a[href="/tasks/new"]').click();
      await page.waitForURL(`${baseUrl}/tasks/new`);
      await state(page, "locked");
      await checkDraft(f, "", 0);
      await grant(page);
      const bytes = await gate.evaluate(async old => { old.release(); return old.returned; });
      assert.equal(bytes, 0, "the old exchange must return no response bytes to Wasm");
      assert.ok(performance.now() - started < 10000, "the navigation must fence the old call before the 15s VM timeout");
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await state(page, "ready");
      const replacement = await checkDraft(f, "", 0);
      t.diagnostic(JSON.stringify({ interruptedEffect: held.operation, target: held.target, staleReplyBytes: bytes,
        replacementTitle: await page.getByTestId("task-title").inputValue(), replacementItems: replacement.length }));

      const fresh = "Explicit submission on the replacement draft";
      await submit(page, fresh);
      await checkSuccess(f, fresh, t);
      await f.assertLocalOnly();
    } finally {
      if (gate) {
        try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
      }
      await f.close();
    }
  });

test("revoking a pending Wasm effect fences it even after the same draft grants fresh access",
  { timeout: 60000 }, async t => {
    const f = await setupTask(browser);
    let gate;
    try {
      const title = "Applied before revocation";
      await grant(f.page);
      gate = await holdAddEffect(f.page, "request");
      await submit(f.page, title);
      assert.equal((await gate.evaluate(old => old.held)).operation, "gui.click");
      await checkDraft(f, title, 0);
      await f.page.getByTestId("lese-revoke").click();
      await state(f.page, "locked");
      await grant(f.page);

      const bytes = await gate.evaluate(async old => { old.release(); return old.returned; });
      assert.equal(bytes, 0, "a revoked exchange must not deliver response bytes to its old Wasm run");
      await state(f.page, "ready");
      await checkDraft(f, title, 0);
      assert.equal(await f.page.getByTestId("lese-report").count(), 0);

      const fresh = "A fresh request after revocation";
      await submit(f.page, fresh);
      await checkSuccess(f, fresh, t);
      await f.assertLocalOnly();
    } finally {
      if (gate) {
        try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
      }
      await f.close();
    }
  });

test("an intervening manual edit in the same draft generation rejects the pending Wasm mutation",
  { timeout: 60000 }, async () => {
    const f = await setupTask(browser);
    let gate;
    try {
      await grant(f.page);
      gate = await holdAddEffect(f.page, "request");
      await submit(f.page, "Agent title before manual edit");
      assert.equal((await gate.evaluate(old => old.held)).operation, "gui.click");
      const manual = "Keep the manual title instead";
      await f.page.getByTestId("task-title").fill(manual);
      await checkDraft(f, manual, 0);

      await gate.evaluate(old => old.release());
      await state(f.page, "failed");
      const outcome = JSON.parse(await f.page.getByTestId("lese-report").textContent());
      assert.equal(outcome.status, "failed");
      assert.equal(outcome.possiblePartialEffects, true);
      await checkDraft(f, manual, 0);
      assert.equal(await f.page.getByTestId("lese-revoke").count(), 1);
      await f.assertLocalOnly();
    } finally {
      if (gate) {
        try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
      }
      await f.close();
    }
  });

test("replacing the whole draft retires a pending effect before a replacement owner grants access",
  { timeout: 60000 }, async () => {
    const f = await setupTask(browser);
    let gate;
    try {
      await grant(f.page);
      gate = await holdAddEffect(f.page, "request");
      await submit(f.page, "Old draft before replacement");
      assert.equal((await gate.evaluate(old => old.held)).operation, "gui.click");
      await checkDraft(f, "Old draft before replacement", 0);
      const retained = textItem("replacement-note", {
        revision: 7, filename: "replacement.md", language: "markdown", text: "Replacement content stays exact.\r\n",
      });
      const replacement = taskDraft([retained], "Independent replacement draft");
      await f.import(replacement);
      await state(f.page, "locked");
      await grant(f.page);

      const bytes = await gate.evaluate(async old => { old.release(); return old.returned; });
      assert.equal(bytes, 0, "the replaced generation must not resume its old effect");
      await state(f.page, "ready");
      assert.deepEqual(await f.export(), replacement);
      assert.deepEqual(await f.ids(), [retained.id]);
      assert.equal(await f.page.getByTestId("task-title").inputValue(), replacement.title);
      await f.current(retained);
      assert.equal(await f.page.getByTestId("lese-report").count(), 0);
      await f.assertLocalOnly();
    } finally {
      if (gate) {
        try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
      }
      await f.close();
    }
  });
