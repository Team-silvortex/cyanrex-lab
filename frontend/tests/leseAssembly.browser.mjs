import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";
import { disposeEffect, holdAddEffect } from "./helpers/leseWasmBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const note = textItem("minutes", { filename: "讨论.txt", revision: 7, text: "\ufeff会后补充\r\n周三 14:30\n留出十分钟。" });
const other = textItem("unselected", { filename: "私人草稿.txt", text: "不入选的文字" });
const opening = textItem("opening", { filename: "导读.txt", revision: 2, text: "开场 💡\n<book> & $&" });
const draft = taskDraft([note, other, opening], "书目计划");
const get = (page, name) => page.getByTestId("lese-assembly-" + name);
const panel = page => get(page, "panel");
const dialog = page => page.getByRole("dialog");
const status = (page, value) => page.locator(`[data-testid="lese-assembly-status"][data-state="${value}"]`).waitFor();
const confirm = page => dialog(page).getByRole("button").last();
const focused = locator => locator.evaluate(el => el === document.activeElement);
const contents = "1. 导读.txt\n开场 💡\n<book> & $&\n\n2. 讨论.txt\n会后补充\r\n周三 14:30\n留出十分钟。";

async function prepare(f, original = draft) {
  const { page } = f;
  await f.import(original);
  await page.locator(".monaco-editor, [data-testid=editor-text]").first().waitFor();
  assert.equal(await panel(page).count(), 1, "nonempty draft offers a separate assembly");
  await panel(page).locator(":scope > summary").tap();
}
function verifyReceipt(report, task) {
  assert.deepEqual(Object.keys(report).sort(), ["effects", "status", "task"]);
  assert.equal(report.task, task);
  assert.equal(report.status, "verified");
  assert.ok(Number.isSafeInteger(report.effects) && report.effects > 0);
}

test("a Lese compilation appends the chosen order once, then hands the new text to the writer and back",
  { timeout: 45000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 780 }, path: "/editor" });
    const { page } = f;
    try {
      const loads = [];
      page.on("request", r => { if (r.url().endsWith("/lese/registered.wasm")) loads.push(r.url()); });
      assert.equal(await panel(page).count(), 0);
      await prepare(f);
      assert.equal(await panel(page).getByRole("checkbox", { checked: true }).count(), 0);
      assert.equal(await get(page, "preview").isDisabled(), true);
      await get(page, "source-minutes").check();
      await get(page, "source-opening").check();
      const up = get(page, "up-opening");
      await up.press("Enter");
      assert.ok(await focused(up), "keep the moved row in keyboard reach at the boundary");
      assert.deepEqual(await get(page, "order").locator("li").evaluateAll(rows => rows.map(r => r.dataset.source)), ["opening", "minutes"]);
      assert.deepEqual(await get(page, "order").locator("li bdi").allTextContents(), ["导读.txt", "讨论.txt"]);
      await get(page, "name").fill("发言底稿.txt");
      await get(page, "preview").tap();
      await dialog(page).waitFor();
      assert.deepEqual(await dialog(page).locator("pre").first().textContent(), contents);
      assert.doesNotMatch(await dialog(page).textContent(), /私人草稿|不入选的文字|书目计划/);
      assert.ok(await focused(dialog(page).getByRole("button").first()), "default action is cancel");
      await confirm(page).evaluate(el => el.click());
      assert.ok(await dialog(page).isVisible());
      await page.keyboard.press("Escape");
      assert.ok(await focused(get(page, "preview")));
      assert.deepEqual(await f.export(), draft);
      assert.equal(loads.length, 0, "preview and cancellation are local and never authorize execution");
      await get(page, "preview").press("Enter");
      await confirm(page).tap();
      await status(page, "verified");
      verifyReceipt(JSON.parse(await get(page, "report").textContent()), "assemble_text");
      assert.equal(loads.length, 1);
      const ids = await f.ids(), id = ids.at(-1);
      assert.equal(ids.length, 4);
      assert.equal(new Set(ids).size, 4);
      const entry = textItem(id, { filename: "发言底稿.txt", text: contents });
      const expected = item => taskDraft([...draft.payload, item], draft.title);
      assert.deepEqual(await f.export(), expected(entry));
      assert.equal(await f.item(note.id).getAttribute("aria-pressed"), "true");
      await get(page, "edit").press("Enter");
      const input = page.getByTestId("editor-text");
      assert.ok(await focused(input));
      assert.equal(await f.item(id).getAttribute("aria-pressed"), "true");
      await input.press("Control+End");
      await page.keyboard.insertText("✓");
      const byHand = contents + "✓";
      assert.deepEqual(await f.export(), expected({ ...entry, revision: 2, text: byHand }));
      const body = k => page.getByTestId("lese-body-" + k);
      await body("panel").locator(":scope > summary").tap();
      await body("mode").selectOption("append");
      await body("value").fill("下期再见");
      await body("preview").tap();
      assert.equal(await dialog(page).locator("pre").last().textContent(), byHand);
      await confirm(page).tap();
      await page.locator('[data-testid="lese-body-status"][data-state="verified"]').waitFor();
      const saved = await f.export();
      assert.deepEqual(saved, expected({ ...entry, revision: 3, text: byHand + "\n\n下期再见" }));
      await f.import(saved);
      assert.equal(await panel(page).evaluate(el => el.open), false);
      await f.item(id).tap();
      assert.equal(await input.inputValue(), saved.payload.at(-1).text.replace(/\r\n/g, "\n"));
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a filename-only index disambiguates duplicate names without including bodies, from the desktop Lese shortcut",
  { timeout: 35000 }, async () => {
    const f = await setupTask(browser);
    const { page } = f;
    try {
      const a = { ...note, filename: "笔记.txt" };
      const b = { ...opening, filename: "笔记.txt" };
      const originals = taskDraft([a, other, b], "书目计划");
      await f.import(originals);
      await page.locator(".monaco-editor").waitFor();
      await page.getByTestId("lese-toggle").click();
      const jump = page.getByTestId("lese-go-to-assembly");
      assert.equal(await jump.count(), 1);
      await page.getByTestId("lese-grant").click();
      await page.locator('[data-testid="lese-status"][data-state="ready"]').waitFor();
      await jump.press("Enter");
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      assert.ok(await focused(panel(page).locator(":scope > summary")));
      await page.keyboard.press("Tab");
      assert.ok(await focused(get(page, "mode")));
      await get(page, "mode").selectOption("index");
      await get(page, "all").press("Enter");
      assert.equal(await panel(page).getByRole("checkbox", { checked: true }).count(), 3);
      await get(page, "all").press("Enter");
      await get(page, "source-opening").press("Space");
      await get(page, "source-minutes").press("Space");
      assert.deepEqual(await get(page, "order").locator("li bdi").allTextContents(), ["笔记.txt [#3]", "笔记.txt [#1]"]);
      await get(page, "name").fill("读书会.txt");
      await get(page, "preview").press("Enter");
      const text = "1. 笔记.txt [#3]\n2. 笔记.txt [#1]";
      assert.equal(await dialog(page).locator("pre").first().textContent(), text);
      assert.doesNotMatch(await dialog(page).textContent(), /私人草稿|不入选的文字|会后补充|开场|书目计划/);
      await confirm(page).press("Enter");
      await status(page, "verified");
      verifyReceipt(JSON.parse(await get(page, "report").textContent()), "index_text");
      await get(page, "edit").press("Enter");
      const id = (await f.ids()).at(-1);
      const entry = textItem(id, { filename: "读书会.txt", text });
      await f.current(entry);
      await page.waitForFunction(() => window.monaco.editor.getEditors()[0].hasTextFocus());
      assert.deepEqual(await f.export(), taskDraft([...originals.payload, entry], originals.title));
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("the selection survives hand edits and name errors but never follows a replaced draft",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 700 } });
    const { page } = f;
    try {
      const input = page.getByTestId("editor-text");
      await prepare(f);
      await get(page, "source-minutes").check();
      await get(page, "name").fill("讨论.TXT");
      await get(page, "preview").tap();
      assert.ok(await panel(page).getByRole("alert").isVisible());
      assert.equal(await dialog(page).count(), 0);
      await input.fill("改过的正文");
      assert.equal(await panel(page).getByRole("alert").count(), 0);
      await get(page, "name").fill("../bad.txt");
      await get(page, "preview").tap();
      assert.ok(await panel(page).getByRole("alert").isVisible());
      await get(page, "name").fill("随笔.txt");
      await get(page, "preview").tap();
      assert.equal(await dialog(page).locator("pre").first().textContent(), "1. 讨论.txt\n改过的正文");
      await page.keyboard.press("Escape");
      await page.getByTestId("task-payload-remove").tap();
      await confirm(page).tap();
      assert.ok(await get(page, "preview").isDisabled());
      assert.ok(await panel(page).getByRole("alert").isVisible());
      await f.import(draft);
      await panel(page).locator(":scope > summary").tap();
      assert.equal(await panel(page).getByRole("checkbox", { checked: true }).count(), 0);
      assert.notEqual(await get(page, "name").inputValue(), "随笔.txt");
      assert.deepEqual(await f.export(), draft);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a full output slot or a too-large compilation stays local and still offers a compact index when space allows",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      const source = { ...note, text: "X".repeat(256 * 1024) };
      const items = Array.from({ length: 30 }, (_, i) => textItem("file-" + i));
      const initial = taskDraft([source, ...items]);
      await prepare(f, initial);
      await get(page, "source-minutes").check();
      await get(page, "preview").tap();
      assert.ok(await panel(page).getByRole("alert").isVisible());
      assert.equal(await dialog(page).count(), 0);
      await get(page, "mode").selectOption("index");
      await get(page, "preview").tap();
      assert.equal(await dialog(page).locator("pre").first().textContent(), "1. 讨论.txt");
      assert.doesNotMatch(await dialog(page).textContent(), /XXXX/);
      await confirm(page).tap();
      await status(page, "verified");
      const complete = await f.export();
      assert.equal(complete.payload.length, 32);
      assert.deepEqual(complete.payload.slice(0, 31), initial.payload);
      await get(page, "next").press("Enter");
      assert.ok(await focused(panel(page).locator(":scope > summary")), "return to summary when the form is full");
      await f.import(complete);
      await panel(page).locator(":scope > summary").tap();
      assert.ok(await get(page, "preview").isDisabled());
      assert.ok(await panel(page).getByRole("status").isVisible());
      assert.deepEqual(await f.export(), complete);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a list and draft disagreement cannot produce a verified Lese receipt before or after append",
  { timeout: 35000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      for (const phase of ["request", "reply"]) {
        await prepare(f);
        const row = f.item(note.id).locator(".task-payload-filename");
        assert.equal(await row.textContent(), note.filename, phase + " must start with the re-imported list");
        await get(page, "source-opening").check();
        await get(page, "preview").tap();
        const gate = await holdAddEffect(page, phase);
        try {
          await confirm(page).tap();
          await gate.evaluate(g => g.held);
          await row.evaluate(el => { el.textContent = "different.txt"; });
          await gate.evaluate(g => g.release());
          await status(page, phase === "request" ? "failed" : "retained");
          assert.equal(await get(page, "report").count(), 0);
          const actual = await f.export();
          assert.equal(actual.payload.length, phase === "request" ? 3 : 4);
          assert.deepEqual(actual.payload.slice(0, 3), draft.payload);
        } finally { await disposeEffect(gate); }
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("collection and index review remain keyboard reachable in six languages at 320 CSS pixels",
  { timeout: 45000 }, async () => {
    const names = new Set();
    for (const initialLocale of ["zh-CN", "zh-Hant", "en", "es", "ja", "ko"]) {
      const f = await setupTask(browser, { touch: true, initialLocale, viewport: { width: 320, height: 700 } });
      const { page } = f;
      try {
        await page.getByTestId("task-payload-add").tap();
        await page.getByTestId("editor-text").fill("Illustration");
        assert.equal(await panel(page).count(), 1);
        const title = panel(page).locator(":scope > summary");
        names.add(await title.innerText());
        await title.press("Enter");
        const id = (await f.ids())[0];
        await get(page, "source-" + id).press("Space");
        await get(page, "mode").selectOption("index");
        await get(page, "preview").press("Enter");
        const review = dialog(page);
        await review.waitFor();
        assert.doesNotMatch(await review.innerText(), /assembly\.|bodyRevision\.|Illustration/);
        for (const button of await review.getByRole("button").all()) {
          assert.ok(await button.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && r.height >= 44;
          }), initialLocale);
        }
        await page.keyboard.press("Escape");
        assert.ok(await focused(get(page, "preview")));
        assert.doesNotMatch(await panel(page).innerText(), /assembly\./);
        assert.ok(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
    assert.equal(names.size, 6);
  });

test("only the selected compilation and hand edit go to model-file review, with a fresh approval for Lese",
  { timeout: 45000 }, async () => {
    const { runTextReview } = await import("./helpers/textModelReview.mjs");
    const sample = {
      instruction: "提取时间、地点和要带的物品。",
      text: "1. 时间.txt\n读书会在 14:30 开始。\n\n2. 场地.txt\n房间编号是 ORCHID-27。\n\n手写补充：请带纸质书。",
    };
    for (const variant of ["revise", "append", "cancel"]) {
      const f = await setupTask(browser);
      const text = variant === "cancel" ? "待核对" : "14:30 | ORCHID-27 | 纸质书";
      let count = 0;
      try {
        const outcome = await runTextReview(f, sample, async job => {
          assert.equal(++count, 1);
          assert.deepEqual(job, { ...sample, format: "cyanrex.text-request", version: 1, id: job.id });
          const body = { format: "cyanrex.text-result", version: 1, id: job.id, text };
          const path = { name: "synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(body)) };
          return { path, text, matches: variant !== "cancel", expectNumberHint: true };
        }, { revise: variant !== "append", assemble: true });
        assert.equal(count, 1);
        const saved = await f.export();
        assert.equal(saved.payload[1].text, "not part of this request");
        assert.equal(saved.payload.length, variant === "append" ? 5 : 4);
        assert.equal(saved.payload[3].text, variant === "revise" ? text : sample.text);
        const afterTyping = 1 + [..."\n\n手写补充：请带纸质书。"].length;
        assert.equal(saved.payload[3].revision, afterTyping + Number(variant === "revise"));
        if (variant === "cancel") assert.equal(outcome, null);
        else {
          assert.deepEqual(outcome.saved, saved);
          assert.equal(outcome.target.text, text);
          assert.equal(outcome.target.id, saved.payload.at(-1).id);
        }
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
  });

test("a tall assembly opens at the visible summary and the first control stays below the navigation",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 640 } });
    const { page } = f;
    const visibleFocus = locator => locator.evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.activeElement === el && box.top >= 0 && box.bottom <= innerHeight
        && [box.top + 2, box.bottom - 2].every(y => el.contains(document.elementFromPoint(box.x + box.width / 2, y)));
    });
    try {
      const entries = Array.from({ length: 8 }, (_, index) => textItem("note" + index, { filename: "笔记" + index + ".txt" }));
      await f.import(taskDraft(entries, "十月读书会"));
      await page.getByTestId("editor-text").waitFor();
      for (const viewport of [{ width: 320, height: 640 }, { width: 750, height: 375 }]) {
        await page.setViewportSize(viewport);
        await page.getByTestId("lese-toggle").tap();
        await page.getByTestId("lese-go-to-assembly").press("Enter");
        const title = panel(page).locator(":scope > summary");
        assert.ok(await visibleFocus(title), "show the actual focused heading at width " + viewport.width);
        await page.keyboard.press("Tab");
        assert.ok(await visibleFocus(get(page, "mode")), "keep the first input visible at width " + viewport.width);
        await title.tap();
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
