import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { checkDraft, checkSuccess, consentTarget, disposeEffect, grant, holdAddEffect, holdFirstCompilation,
  openAssistant, state, submit } from "./helpers/leseWasmBrowser.mjs";
import { baseUrl, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

test("the local task guide is available before consent in every locale without opening the runtime",
  { timeout: 60000 }, async () => {
    // The guide reads the pin even if an old bridge is still installed.
    const manifest = new URL("../package.json", import.meta.resolve("@leselang/bridge"));
    const bridge = JSON.parse(await readFile(manifest, "utf8"));
    assert.equal(bridge.name, "@leselang/bridge");
    assert.equal(bridge.version, "0.5.2", "installed draft bridge");
    const labels = new Set();
    for (const initialLocale of ["zh-CN", "zh-Hant", "en", "es", "ja", "ko"]) {
      const f = await setupTask(browser, { initialLocale, viewport: { width: 320, height: 790 }, touch: true });
      try {
        const { page } = f;
        assert.equal(await page.getByTestId("lese-toggle").getAttribute("aria-expanded"), "false");
        await openAssistant(page);
        await page.getByTestId("task-title").fill("private draft");
        await page.getByTestId("lese-title").fill("private proposal");
        const guide = page.getByTestId("lese-guide");
        assert.equal(await guide.count(), 1, initialLocale);
        const summary = guide.locator("summary");
        labels.add(await summary.innerText());
        await summary.tap();
        assert.equal(await guide.locator("li:visible").count(), 3);
        const content = await guide.innerText();
        for (const value of [bridge.version, "prepare_draft", "256", "32"]) assert.ok(content.includes(value), initialLocale);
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
    await openAssistant(page);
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

test("editing after verification revokes access and focuses the existing text without another append", { timeout: 60000 }, async () => {
  for (const touch of [false, true]) {
    const f = await setupTask(browser, touch ? { viewport: { width: 320, height: 740 }, touch } : {});
    try {
      const { page } = f;
      await grant(page);
      await submit(page, "One item");
      await state(page, "verified");
      assert.equal(await page.getByTestId("lese-run").count(), 0);
      if (!touch) await page.locator(".monaco-editor").waitFor();
      const handoff = await consentTargetForEdit(page, touch);
      await handoff.evaluate(button => button.click());
      await state(page, "verified");
      if (touch) await handoff.tap();
      else await handoff.click();
      assert.equal(await page.getByTestId("lese-toggle").getAttribute("aria-expanded"), "false");
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      const focused = touch ? await page.getByTestId("editor-text").evaluate(el => {
        const box = el.getBoundingClientRect();
        return document.activeElement === el && box.top >= 0 && box.bottom <= innerHeight;
      }) : await page.evaluate(() => window.monaco.editor.getEditors()[0].hasTextFocus());
      assert.equal(focused, true);
      await page.keyboard.insertText("Written by hand");
      const draft = await f.export();
      assert.equal(draft.title, "One item");
      assert.deepEqual(draft.payload.map(item => item.text), ["Written by hand"]);
      await openAssistant(page);
      assert.equal(await page.getByTestId("lese-run").isEnabled(), false);
      assert.equal(await page.getByTestId("lese-report").count(), 0);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  }
});

async function consentTargetForEdit(page, touch) {
  const button = touch ? await consentTarget(page, "revoke", "touch handoff") : page.getByTestId("lese-revoke");
  assert.match(await button.innerText(), /授权.*编辑/);
  return button;
}

test("cold editor hands typing to Monaco only if the user stayed on the requested surface", { timeout: 60000 }, async () => {
  for (const moved of [false, true]) {
    const f = await setupTask(browser);
    const { page } = f;
    const loader = Promise.withResolvers();
    try {
      await page.route("**/monaco/vs/loader.js", async route => { await loader.promise; await route.continue(); });
      const loading = page.waitForRequest("**/monaco/vs/loader.js");
      await grant(page);
      await submit(page, "Cold draft");
      await state(page, "verified");
      await loading;
      await page.getByTestId("lese-revoke").click();
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      assert.equal(await page.locator(".language-editor-surface").evaluate(el => document.activeElement === el), true);
      if (moved) await page.getByTestId("task-title").focus();
      loader.resolve();
      await page.getByTestId("editor-filename").waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-testid="editor-filename"]').disabled);
      assert.equal(await page.evaluate(() => window.monaco.editor.getEditors()[0].hasTextFocus()), !moved);
      if (moved) assert.equal(await page.getByTestId("task-title").evaluate(el => document.activeElement === el), true);
      else await page.keyboard.insertText("First manual line");
      const draft = await f.export();
      assert.equal(draft.title, "Cold draft");
      assert.deepEqual(draft.payload.map(item => item.text), [moved ? "" : "First manual line"]);
      await f.assertLocalOnly();
    } finally { loader.resolve(); await f.close(); }
  }
});

test("preparing another item never repeats a successful run without an explicit action", { timeout: 30000 }, async () => {
  const f = await setupTask(browser);
  try {
    const { page } = f;
    await grant(page);
    await submit(page, "Shared title");
    await state(page, "verified");
    const first = await checkDraft(f, "Shared title", 1);
    await page.getByTestId("lese-next").click();
    await state(page, "ready");
    assert.equal(await page.getByTestId("lese-report").count(), 0);
    assert.deepEqual(await f.ids(), first);
    await page.getByTestId("lese-run").click();
    await state(page, "verified");
    const ids = await checkDraft(f, "Shared title", 2);
    assert.equal(ids[0], first[0]);
    assert.notEqual(ids[0], ids[1]);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("closing the assistant hands control back, even with a Wasm reply in flight", { timeout: 60000 }, async () => {
  const f = await setupTask(browser);
  let gate;
  try {
    const { page } = f;
    await grant(page);
    gate = await holdAddEffect(page, "reply");
    const title = "Draft before taking over";
    await submit(page, title);
    await gate.evaluate(old => old.held);
    await state(page, "running");
    const plan = page.getByTestId("lese-plan");
    assert.equal(await plan.locator('[aria-current="step"]').getAttribute("data-step"), "verify");
    const ids = await checkDraft(f, title, 1);
    const toggle = page.getByTestId("lese-toggle");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.getByTestId("lese-grant").isVisible(), false);
    await page.getByTestId("task-title").fill("Manual revision");
    await openAssistant(page);
    assert.equal(await page.getByTestId("lese-interrupted").isVisible(), true);
    assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
    await gate.evaluate(async old => { old.release(); await old.returned; });
    await state(page, "locked");
    assert.equal(await page.getByTestId("lese-report").count(), 0);
    assert.deepEqual(await checkDraft(f, "Manual revision", 1), ids);
    await f.assertLocalOnly();
  } finally {
    await disposeEffect(gate);
    await f.close();
  }
});

test("taking over before the append returns to the title without typing into a previous item",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser);
    const { page } = f;
    let gate;
    try {
      const id = await f.add();
      await f.setSource("Keep the previous text");
      const original = await f.export();
      assert.equal(original.payload[0].id, id);
      await grant(page);
      gate = await holdAddEffect(page, "request");
      await submit(page, "Agent title");
      await gate.evaluate(old => old.held);
      await page.getByTestId("lese-revoke").click();
      await state(page, "locked");
      assert.ok(await page.getByTestId("task-title").evaluate(el => document.activeElement === el));
      await page.keyboard.press("End");
      await page.keyboard.insertText(" · edited");
      await gate.evaluate(async old => { old.release(); await old.returned; });
      assert.deepEqual(await f.export(), { ...original, title: "Agent title · edited" });
      await f.assertLocalOnly();
    } finally {
      await disposeEffect(gate);
      await f.close();
    }
  });

test("taking over a pending check on touch keeps the committed steps and accepts typing before the reply",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { viewport: { width: 320, height: 740 }, touch: true });
    const { page } = f;
    let gate;
    try {
      await grant(page);
      gate = await holdAddEffect(page, "reply");
      await submit(page, "Night sky");
      await gate.evaluate(old => old.held);
      await state(page, "running");
      const [id] = await checkDraft(f, "Night sky", 1);
      await (await consentTarget(page, "revoke", "touch takeover")).tap();
      await state(page, "locked");
      assert.ok(await page.getByTestId("editor-text").evaluate(el => document.activeElement === el));
      assert.equal(await page.getByTestId("lese-interrupted").isVisible(), true);
      assert.equal(await page.locator('[data-step-state="done"]').count(), 2);
      await page.keyboard.insertText("Handwritten note");
      await gate.evaluate(async old => { old.release(); await old.returned; });
      await state(page, "locked");
      assert.equal(await page.getByTestId("lese-report").count(), 0);
      assert.deepEqual(await f.export(), taskDraft([textItem(id, { text: "Handwritten note", revision: 2 })], "Night sky"));
      await f.assertLocalOnly();
    } finally {
      await disposeEffect(gate);
      await f.close();
    }
  });

test("closing while Wasm compiles cannot grant access later or disturb a new grant", { timeout: 30000 }, async () => {
  const f = await setupTask(browser);
  const { page } = f;
  try {
    await openAssistant(page);
    await page.getByTestId("lese-title").fill("Only once");
    // Compilation can finish after fetch was cancelled. Hold the first real
    // compiled module, then let a subsequent grant start its own runtime.
    const first = await holdFirstCompilation(page);
    await page.getByTestId("lese-grant").click();
    await state(page, "loading");
    await first.evaluate(gate => gate.held);
    await page.getByTestId("lese-toggle").click();
    await openAssistant(page);
    assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
    await grant(page);
    await first.evaluate(async gate => {
      gate.resume();
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
    });
    await first.dispose();
    await state(page, "ready");
    await checkDraft(f, "", 0);
    await page.getByTestId("lese-run").click();
    await state(page, "verified");
    await checkDraft(f, "Only once", 1);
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
      await openAssistant(page);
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
    await openAssistant(f.page);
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
    assert.equal(await f.page.locator('[data-testid="lese-plan"] [data-step-state="done"]').count(), 2);
    assert.equal(await f.page.locator('[data-step="verify"]').getAttribute("data-step-state"), "unverified");
    assert.equal(await f.page.getByTestId("lese-run").count(), 0, "no immediate second append after an uncertain result");
    assert.equal(await f.page.getByTestId("lese-title").isDisabled(), true);
    assert.deepEqual(await f.export(), taskDraft([textItem(id)], title));
    const next = f.page.getByTestId("lese-next");
    await next.evaluate(button => button.click());
    await state(f.page, "failed");
    await next.click();
    await state(f.page, "ready");
    assert.equal(await f.page.getByTestId("lese-title").isEnabled(), true);
    assert.deepEqual(await f.export(), taskDraft([textItem(id)], title));
    t.diagnostic(JSON.stringify({ status: outcome.status, possiblePartialEffects: outcome.possiblePartialEffects,
      predicate: outcome.verificationFailure?.predicate, retainedItems: (await f.ids()).length }));
    await f.assertLocalOnly();
  } finally {
    await disposeEffect(gate);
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
      await openAssistant(page);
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
      await disposeEffect(gate);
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
      const plan = f.page.getByTestId("lese-plan");
      assert.equal(await plan.locator('[data-step-state="done"]').count(), 1);
      assert.equal(await plan.locator('[aria-current="step"]').getAttribute("data-step"), "append");
      await f.page.getByTestId("lese-revoke").click();
      await state(f.page, "locked");
      assert.equal(await f.page.getByTestId("lese-interrupted").isVisible(), true);
      assert.equal(await plan.locator('[aria-current="step"]').count(), 0);
      assert.ok(await f.page.getByTestId("task-title").evaluate(el => el === document.activeElement));
      assert.equal(await plan.locator('[data-step-state="done"]').count(), 1);
      await grant(f.page);
      assert.equal(await plan.locator('[data-step-state="done"]').count(), 0);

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
      await disposeEffect(gate);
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
      assert.equal(await f.page.locator('[data-step="append"]').getAttribute("data-step-state"), "unverified");
      await f.page.getByTestId("lese-revoke").click();
      assert.equal(await f.page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      assert.ok(await f.page.getByTestId("task-title").evaluate(el => document.activeElement === el));
      await checkDraft(f, manual, 0);
      await f.assertLocalOnly();
    } finally {
      await disposeEffect(gate);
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
      await openAssistant(f.page);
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
      await disposeEffect(gate);
      await f.close();
    }
  });
