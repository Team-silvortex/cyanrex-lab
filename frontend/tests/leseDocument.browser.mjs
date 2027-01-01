import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";
import { disposeEffect, grant, holdAddEffect, openAssistant } from "./helpers/leseWasmBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const item = textItem("minutes", { filename: "读书会.md", revision: 5,
  text: "\ufeff📝 8 月\r\n- [ ] 会场\r📖 待确认（2 楼）\n" + "拟定\n".repeat(72) + "🗓️ TODO 带书\n" });
const other = textItem("appendix", { filename: "附录.txt", text: "FIXME not for this review" });
const original = taskDraft([item, other], "Reading group");
const field = (page, name) => page.getByTestId("lese-review-" + name);
const state = (page, name) => page.locator('[data-testid="lese-review-status"][data-state="' + name + '"]').waitFor();
async function open(page) {
  const panel = field(page, "panel");
  assert.equal(await panel.count(), 1, "the selected editor offers a separate local text review");
  if (!await panel.evaluate(el => el.open)) await panel.locator(":scope > summary").click();
  await field(page, "run").waitFor();
}
async function selection(page, touch) {
  if (touch) return page.getByTestId("editor-text").evaluate(el =>
    el === document.activeElement && el.value.slice(el.selectionStart, el.selectionEnd));
  return page.evaluate(() => {
    const editor = window.monaco.editor.getEditors()[0];
    return editor.hasTextFocus() && editor.getModel().getValueInRange(editor.getSelection());
  });
}

for (const touch of [false, true]) {
  test("review of one draft shows line evidence and hands back the exact selection · " + (touch ? "touch" : "Monaco"),
    { timeout: 40000 }, async () => {
      const f = await setupTask(browser, touch ? { touch, path: "/editor", viewport: { width: 320, height: 690 } } : {});
      const { page } = f;
      const loads = [];
      page.on("request", r => { if (r.url().endsWith("/lese/registered.wasm")) loads.push(r.url()); });
      try {
        assert.equal(await field(page, "panel").count(), 0);
        await f.import(original);
        await page.locator(touch ? "[data-testid=editor-text]" : ".monaco-editor").first().waitFor();
        await open(page);
        await field(page, "run").evaluate(el => el.click());
        assert.equal(loads.length, 0);
        await field(page, "run").press("Enter");
        await state(page, "verified");
        assert.equal(loads.length, 1);
        const findings = field(page, "finding");
        assert.deepEqual(await findings.evaluateAll(elements => elements.map(el => el.dataset.line)), ["2", "3", "76"]);
        assert.doesNotMatch(await field(page, "panel").innerText(), /not for this review/);
        assert.deepEqual(JSON.parse(await field(page, "report").textContent()),
          { task: "review_document", status: "verified", effects: 6 });
        assert.ok(await field(page, "panel").evaluate(el => el.scrollWidth <= el.clientWidth));
        await findings.last().press("Enter");
        assert.equal(await selection(page, touch), "TODO");
        assert.deepEqual(await f.export(), original);
        await field(page, "query").fill("2 楼");
        assert.equal(await findings.count(), 0);
        assert.equal(await field(page, "report").count(), 0);
        await field(page, "run").click();
        await state(page, "verified");
        assert.equal(await findings.count(), 1);
        await findings.click();
        assert.equal(await selection(page, touch), "2 楼");
        await page.keyboard.insertText("一楼");
        await findings.waitFor({ state: "detached" });
        assert.equal(await field(page, "report").count(), 0);
        const next = await f.export();
        assert.equal(next.payload[0].text, item.text.replace("2 楼", "一楼"));
        assert.deepEqual(next.payload[1], other);
        await open(page);
        await field(page, "query").fill("一楼");
        await field(page, "run").click();
        await state(page, "verified");
        assert.equal(await findings.getAttribute("data-line"), "3");
        await field(page, "clear").click();
        assert.equal(await field(page, "report").count(), 0);
        assert.deepEqual(await f.export(), next);
        await f.assertLocalOnly();
      } finally { await f.close(); }
    });
}

test("switching from draft preparation to text review surrenders the preparation grant", { timeout: 35000 }, async () => {
  const f = await setupTask(browser, { touch: true });
  const { page } = f;
  try {
    await f.import(original);
    await grant(page);
    const visit = page.getByTestId("lese-go-to-review");
    assert.equal(await visit.count(), 1);
    await visit.click();
    assert.ok(await field(page, "panel").evaluate(el => el.open && el.querySelector("summary") === document.activeElement));
    assert.equal(await page.getByTestId("lese-toggle").getAttribute("aria-expanded"), "false");
    await openAssistant(page);
    assert.deepEqual(await f.export(), original);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

for (const [phase, action] of [["request", "switch"], ["reply", "edit"], ["request", "stop"], ["reply", "close"]]) {
  test("a delayed review cannot republish results after " + action, { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    let gate;
    try {
      await f.import(original);
      await open(page);
      gate = await holdAddEffect(page, phase);
      await field(page, "run").click();
      assert.equal((await gate.evaluate(g => g.held)).target, "show_findings");
      await state(page, phase === "request" ? "running" : "verifying");
      if (action === "switch") {
        await f.item(other.id).click();
        await f.item(item.id).click();
      } else if (action === "edit") await page.getByTestId("editor-text").fill("人工修改");
      else if (action === "stop") {
        await field(page, "stop").press("Enter");
        await state(page, "stopped");
      } else {
        await field(page, "panel").locator(":scope > summary").click();
        await page.waitForFunction(() => !document.querySelector('[data-testid="lese-review-stop"]'));
      }
      const bytes = await gate.evaluate(async g => {
        g.release();
        const length = await g.returned;
        await new Promise(requestAnimationFrame);
        return length;
      });
      if (phase === "request") assert.equal(bytes, 0, "retired before dispatch");
      else assert.ok(bytes > 0, "the held reply was already produced before takeover");
      await open(page);
      assert.equal(await field(page, "finding").count(), 0);
      assert.equal(await field(page, "report").count(), 0);
      const exported = await f.export();
      if (action === "edit") assert.equal(exported.payload[0].text, "人工修改");
      else assert.deepEqual(exported, original);
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });
}

test("a stale native input and a browser without JSPI never show a verified review", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { touch: true });
  const { page } = f;
  try {
    await f.import(original);
    await open(page);
    const actual = page.getByTestId("editor-text");
    const loads = [];
    page.on("request", r => { if (r.url().endsWith("/lese/registered.wasm")) loads.push(r.url()); });
    const restore = await actual.inputValue();
    await actual.evaluate(el => { el.value = "uncommitted"; });
    await field(page, "run").click();
    await state(page, "failed");
    await actual.evaluate((el, text) => { el.value = text; }, restore);
    await page.evaluate(() => { WebAssembly.Suspending = undefined; });
    await field(page, "run").click();
    await state(page, "failed");
    assert.match(await field(page, "status").textContent(), /浏览器.*手动/);
    assert.equal(loads.length, 0, "unsupported review must not fetch a module");
    assert.equal(await field(page, "finding").count(), 0);
    assert.equal(await field(page, "report").count(), 0);
    assert.deepEqual(await f.export(), original);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("Monaco locates after a bare LF in a CRLF document and preserves all other bytes on handoff",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser);
    const { page } = f;
    try {
      const text = "\ufeff甲\r\n乙\r\n丙\n周五 TODO 提交\r\n";
      await f.import(taskDraft([textItem("mixed", { text })]));
      await page.locator(".monaco-editor").first().waitFor();
      assert.equal(await page.evaluate(() => window.monaco.editor.getModels()[0].getEOL()), "\r\n");
      await open(page);
      await field(page, "run").click();
      await state(page, "verified");
      await field(page, "finding").press("Enter");
      assert.equal(await selection(page, false), "TODO");
      await page.keyboard.insertText("已确认");
      assert.equal((await f.export()).payload[0].text, text.replace("TODO", "已确认"));
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("renaming and naming back retires the original review even when the text stays equal",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      await f.import(original);
      await open(page);
      await field(page, "run").click();
      await state(page, "verified");
      await page.getByTestId("editor-filename").fill("新名字.md");
      await page.getByTestId("editor-filename").fill(item.filename);
      assert.equal(await field(page, "report").count(), 0);
      assert.equal(await field(page, "finding").count(), 0);
      const current = (await f.export()).payload[0];
      assert.equal(current.filename, item.filename);
      assert.equal(current.text, item.text);
      assert.ok(current.revision > item.revision);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a long search does not silently match its prefix or start the runtime until corrected",
  { timeout: 25000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      const prefix = "一".repeat(100);
      const loads = [];
      page.on("request", r => { if (r.url().endsWith("/lese/registered.wasm")) loads.push(r.url()); });
      await f.import(taskDraft([textItem("intro", { text: prefix })]));
      await open(page);
      const query = field(page, "query");
      await query.fill(prefix + "二");
      assert.equal(await query.getAttribute("aria-invalid"), "true");
      await query.press("Enter");
      assert.ok(await field(page, "run").isDisabled());
      assert.equal(await field(page, "finding").count(), 0);
      assert.equal(loads.length, 0);
      await query.fill(prefix);
      await query.press("Enter");
      await state(page, "verified");
      assert.equal(await field(page, "finding").count(), 1);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a touch reader sees the selected passage deep in a long text and can return to that hit",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 620 } });
    const { page } = f;
    try {
      await f.import(original);
      await open(page);
      await field(page, "run").click();
      await state(page, "verified");
      const last = field(page, "finding").last();
      await last.click();
      const editor = page.getByTestId("editor-text");
      assert.equal(await selection(page, true), "TODO");
      // Each short line in this fixture fits. The last match is just before the final newline.
      assert.ok(await editor.evaluate(async el => {
        await new Promise(requestAnimationFrame);
        const line = parseFloat(getComputedStyle(el).lineHeight);
        return el.scrollHeight - el.scrollTop - el.clientHeight <= line + 10;
      }), "the highlighted last line must actually be on screen");
      const back = field(page, "back");
      assert.equal(await back.count(), 1);
      await back.press("Enter");
      assert.ok(await last.evaluate(el => el === document.activeElement && el.getBoundingClientRect().top >= 0));
      await last.press("Enter");
      await page.keyboard.insertText("读完");
      assert.equal(await back.count(), 0);
      assert.equal((await f.export()).payload[0].text, item.text.replace("TODO", "读完"));
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a held review loses to a later query even when the user returns to the same words",
  { timeout: 25000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    let gate;
    try {
      await f.import(original);
      await open(page);
      const q = field(page, "query");
      await q.fill("楼");
      gate = await holdAddEffect(page, "reply");
      await q.press("Enter");
      assert.equal((await gate.evaluate(g => g.held)).target, "show_findings");
      await state(page, "verifying");
      await q.fill("TODO");
      await q.fill("楼");
      assert.equal(await field(page, "finding").count(), 0);
      assert.ok(await gate.evaluate(async g => {
        g.release();
        const bytes = await g.returned;
        await new Promise(requestAnimationFrame);
        return bytes > 0;
      }));
      assert.equal(await field(page, "report").count(), 0);
      assert.ok(await q.evaluate(el => document.activeElement === el));
      await q.fill("楼\nTODO");
      assert.equal(await q.getAttribute("aria-invalid"), "true");
      assert.ok(await field(page, "run").isDisabled());
      await q.fill("楼");
      await q.press("Enter");
      await state(page, "verified");
      assert.equal(await field(page, "finding").getAttribute("data-line"), "3");
      assert.deepEqual(await f.export(), original);
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });

test("text review shows the exact cue and explains whitespace and emoji lengths during input",
  { timeout: 24000 }, async () => {
    const f = await setupTask(browser, { touch: true, initialLocale: "zh-CN" });
    const { page } = f;
    let ime;
    try {
      const content = taskDraft([textItem("minutes", { text: "TODOS, then TODO\n读  书\n" + "💡".repeat(50) + "书" })]);
      await f.import(content);
      await open(page);
      const query = field(page, "query"), results = field(page, "finding");
      await query.fill("  ");
      await query.press("Enter");
      await state(page, "verified");
      assert.equal(await results.count(), 1);
      assert.equal(await results.locator("mark").count(), 1);
      assert.equal(await results.locator("mark").evaluate(el => el.previousSibling?.textContent), "TODOS, then ");
      assert.equal(await results.locator("mark").textContent(), "TODO");
      await query.fill("💡".repeat(50) + "书");
      assert.ok(await field(page, "run").isDisabled());
      assert.match(await field(page, "panel").getByRole("alert").innerText(), /101/);
      await query.fill("");
      ime = await page.context().newCDPSession(page);
      await query.focus();
      await ime.send("Input.imeSetComposition", { text: "shu", selectionStart: 3, selectionEnd: 3 });
      await query.press("Enter");
      assert.equal(await field(page, "report").count(), 0);
      await ime.send("Input.insertText", { text: "书" });
      assert.equal(await query.inputValue(), "书");
      await query.press("Enter");
      await state(page, "verified");
      assert.deepEqual(await results.locator("mark").allTextContents(), ["书", "书"]);
      assert.deepEqual(await f.export(), content);
      await f.assertLocalOnly();
    } finally { await ime?.detach(); await f.close(); }
  });
