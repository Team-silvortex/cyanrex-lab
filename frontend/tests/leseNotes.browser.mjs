import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { approve, baseUrl, confirmation, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";
import { emulateOffline, forbidHttp } from "./helpers/fileRecovery.mjs";
import { disposeEffect, holdAddEffect } from "./helpers/leseWasmBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const doc = (page, id) => page.getByTestId("lese-review-" + id);
const notes = (page, id) => page.getByTestId("lese-notes-" + id);
const files = (page, id) => page.getByTestId("files-" + id);
const stage = (page, feature, name) =>
  page.locator('[data-testid="lese-' + feature + '-status"][data-state="' + name + '"]').waitFor();
const example = "待确认：周四交稿\r\n" + "TODO 内部细节，不带走\r".repeat(39) +
  "待确认：周五交稿\n预算另存\n发稿要等编辑签字。";
const source = textItem("first", { filename: "私人的讨论.md", text: example, revision: 6 });
const original = taskDraft([source, textItem("other", { filename: "别的.txt", text: "TODO 别的任务" })], "私有标题");

async function review(page) {
  await doc(page, "run").press("Enter");
  await stage(page, "review", "verified");
  assert.equal(await notes(page, "select").count(), 1, "a verified local review can supply a handoff");
}

async function fromEditor(f) {
  const { page } = f;
  const panel = doc(page, "panel");
  if (!await panel.evaluate(el => el.open)) await panel.locator(":scope > summary").click();
  await review(page);
  await notes(page, "select").press("Enter");
  await notes(page, "pick").first().press("Space");
  await notes(page, "summary").press("Enter");
  await notes(page, "comment").waitFor();
}

async function offline(t, text = example) {
  const context = await browser.newContext({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", err => errors.push(err.name));
  t.after(() => assert.deepEqual(errors, []));
  page.setDefaultTimeout(6000);
  await page.goto(baseUrl + "/personal/files.html#zh-CN");
  await page.locator('[data-testid="files-availability"][data-state="ready"]').waitFor();
  await emulateOffline(context);
  assert.ok((await page.reload()).fromServiceWorker());
  await forbidHttp(t, context);
  await files(page, "original-input").setInputFiles({
    name: source.filename, mimeType: "text/plain", buffer: Buffer.from(text),
  });
  await files(page, "review-text").click();
  await review(page);
  return page;
}

test("offline excerpts across pages and searches become one reviewed TXT that a second editor can open",
  { timeout: 45000 }, async t => {
    const page = await offline(t);
    const seen = [];
    page.on("download", d => seen.push(d.suggestedFilename()));
    const choose = async () => {
      const input = notes(page, "pick").first();
      await input.check();
      assert.ok(await input.isChecked());
    };
    await notes(page, "select").click();
    await choose();
    await doc(page, "next").click();
    await stage(page, "review", "verified");
    assert.equal(await doc(page, "finding").getAttribute("data-line"), "41");
    await choose();
    await doc(page, "query").fill("签字");
    assert.equal(await doc(page, "finding").count(), 0);
    await doc(page, "query").press("Enter");
    await stage(page, "review", "verified");
    await choose();
    await doc(page, "finding").click();
    assert.equal(await files(page, "excerpt").locator("mark").textContent(), "签字");
    await files(page, "lese-back").click();
    await notes(page, "summary").click();
    const rows = notes(page, "row");
    assert.equal(await rows.count(), 3);
    await notes(page, "remove").nth(1).press("Enter");
    assert.equal(await rows.count(), 2);
    assert.match(await rows.last().innerText(), /签字/);
    assert.ok(await notes(page, "remove").last().evaluate(el => el === document.activeElement));
    const revisit = notes(page, "locate").first();
    assert.equal(await notes(page, "locate").count(), 2);
    await revisit.press("Enter");
    assert.equal(await files(page, "excerpt").locator("mark").textContent(), "待确认");
    await files(page, "lese-back").press("Enter");
    assert.ok(await revisit.evaluate(el => el === document.activeElement));
    assert.equal(await doc(page, "query").inputValue(), "签字");
    assert.equal(await doc(page, "finding").getAttribute("data-line"), "43");
    const comment = "签字前先不定日期。\n请核对周四那一版。";
    await notes(page, "comment").fill(comment);
    await notes(page, "prepare").evaluate(button => button.click());
    assert.equal(await notes(page, "preview").count(), 0);
    await notes(page, "prepare").press("Enter");
    await stage(page, "notes", "verified");
    assert.deepEqual(JSON.parse(await notes(page, "report").textContent()),
      { task: "prepare_review_notes", status: "verified", effects: 6 });
    const preview = await notes(page, "preview").textContent();
    assert.ok(preview.includes(comment));
    assert.match(preview, /第 1 行\n> 待确认：周四交稿\n[\s\S]*第 43 行\n> 发稿要等编辑签字。\n$/);
    assert.doesNotMatch(preview, /私人的讨论|周五|预算|内部细节|prepare_review_notes|[0-9a-f]{32}/);
    assert.ok(await page.locator(".popup-content").evaluate(el => el.scrollWidth <= el.clientWidth));
    await notes(page, "download").evaluate(button => button.click());
    assert.deepEqual(seen, [], "neither preparation nor a script click saves a file");
    const [d] = await Promise.all([page.waitForEvent("download"), notes(page, "download").press("Enter")]);
    assert.deepEqual(seen, ["cyanrex-review.txt"]);
    const chunks = [];
    for await (const chunk of await d.createReadStream()) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    assert.deepEqual(buffer, Buffer.from(preview));
    assert.equal(await files(page, "excerpt").textContent(), example);
    await page.keyboard.press("Escape");
    await files(page, "review-text").click();
    await doc(page, "run").waitFor();
    assert.equal(await notes(page, "summary").count(), 0);

    const next = await setupTask(browser, { touch: true, path: "/editor" });
    try {
      await next.import(original);
      await next.page.getByTestId("task-text-import").setInputFiles({ name: d.suggestedFilename(), mimeType: "text/plain", buffer });
      await confirmation(next.page).waitFor();
      assert.equal((await next.ids()).length, 2);
      await approve(next.page).click();
      await confirmation(next.page).waitFor({ state: "detached" });
      const saved = await next.export();
      assert.deepEqual(saved.payload.slice(0, 2), original.payload);
      assert.equal(saved.payload.length, 3);
      assert.equal(saved.payload[2].filename, d.suggestedFilename());
      assert.equal(saved.payload[2].text, preview);
      await next.assertLocalOnly();
    } finally { await next.close(); }
  });

test("taking over a note preview keeps the selection, invalidates changed comments and never writes the draft",
  { timeout: 35000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    let gate;
    try {
      await f.import(original);
      await fromEditor(f);
      const comment = notes(page, "comment");
      const downloads = [];
      page.on("download", file => downloads.push(file.suggestedFilename()));
      await doc(page, "clear").click();
      assert.equal(await doc(page, "finding").count(), 0);
      const revisit = notes(page, "locate");
      assert.equal(await revisit.count(), 1);
      await revisit.press("Enter");
      assert.equal(await page.getByTestId("editor-text").evaluate(el =>
        el === document.activeElement && el.value.slice(el.selectionStart, el.selectionEnd)), "待确认");
      await doc(page, "back").press("Enter");
      assert.ok(await revisit.evaluate(el => el === document.activeElement));
      await comment.fill("先问编辑");
      gate = await holdAddEffect(page, "reply");
      await notes(page, "prepare").click();
      assert.equal((await gate.evaluate(g => g.held)).target, "show_notes");
      await stage(page, "notes", "verifying");
      assert.equal(await notes(page, "download").count(), 0);
      await notes(page, "stop").click();
      await stage(page, "notes", "stopped");
      assert.ok(await gate.evaluate(g => { g.release(); return g.returned; }) > 0);
      await disposeEffect(gate); gate = null;
      assert.equal(await comment.inputValue(), "先问编辑");
      assert.equal(await notes(page, "row").count(), 1);
      gate = await holdAddEffect(page, "request");
      await notes(page, "prepare").click();
      assert.equal((await gate.evaluate(g => g.held)).target, "show_notes");
      await comment.fill("问主编");
      await comment.fill("先问编辑");
      assert.equal(await gate.evaluate(g => { g.release(); return g.returned; }), 0);
      await disposeEffect(gate); gate = null;
      assert.equal(await notes(page, "status").getAttribute("data-state"), "idle");
      assert.equal(await notes(page, "preview").count(), 0);
      await notes(page, "prepare").click();
      await stage(page, "notes", "verified");
      await revisit.press("Enter");
      await notes(page, "summary").click();
      await doc(page, "back").waitFor({ state: "detached" });
      await notes(page, "summary").click();
      assert.ok(await notes(page, "preview").isVisible());
      const before = await notes(page, "preview").textContent();
      await page.evaluate(() => {
        const create = URL.createObjectURL;
        URL.createObjectURL = () => { URL.createObjectURL = create; throw Error("synthetic failure"); };
      });
      await notes(page, "download").click();
      assert.equal(await notes(page, "preview").textContent(), before);
      assert.match(await notes(page, "download").locator("..").innerText(), /无法开始下载|Couldn’t start the download/);
      assert.deepEqual(downloads, []);
      await comment.fill("等答复");
      await comment.fill("先问编辑");
      assert.equal(await notes(page, "preview").count(), 0);
      assert.equal(await notes(page, "report").count(), 0);
      await notes(page, "prepare").click();
      await stage(page, "notes", "verified");
      await notes(page, "preview").evaluate(el => { el.textContent = "unrelated"; });
      await notes(page, "download").click();
      await stage(page, "notes", "failed");
      assert.deepEqual(downloads, []);
      assert.deepEqual(await f.export(), original);
      await notes(page, "clear").press("Enter");
      assert.equal(await comment.inputValue(), "先问编辑");
      await notes(page, "confirm-clear").click();
      assert.equal(await notes(page, "summary").count(), 0);
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });

test("switching away and back before an excerpt is prepared retires the old source and all pending output",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, path: "/editor" });
    const { page } = f;
    let gate;
    try {
      await f.import(original);
      await fromEditor(f);
      gate = await holdAddEffect(page, "request");
      await notes(page, "prepare").click();
      assert.equal((await gate.evaluate(g => g.held)).target, "show_notes");
      await f.item("other").click();
      await f.item("first").click();
      assert.equal(await gate.evaluate(g => { g.release(); return g.returned; }), 0);
      await doc(page, "panel").locator(":scope > summary").click();
      await doc(page, "run").waitFor();
      assert.equal(await notes(page, "summary").count(), 0);
      assert.equal(await notes(page, "download").count(), 0);
      assert.deepEqual(await f.export(), original);
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });

test("two excerpts at one start keep their distinct ranges after the first row is removed",
  { timeout: 30000 }, async t => {
    const page = await offline(t, "TODO 初稿\n签字" + "甲".repeat(40) + "尾注不带走");
    await notes(page, "select").click();
    await notes(page, "pick").check();
    for (const q of ["签", "签字"]) {
      await doc(page, "query").fill(q);
      await review(page);
      await notes(page, "pick").check();
    }
    await notes(page, "summary").click();
    assert.equal(await notes(page, "row").count(), 3);
    await notes(page, "remove").first().click();
    const rows = notes(page, "row");
    assert.equal(await rows.count(), 2);
    assert.deepEqual(await rows.allTextContents(), ["签字" + "甲".repeat(27) + "…", "签字" + "甲".repeat(28) + "…"]);
    assert.deepEqual(await rows.locator("mark").allTextContents(), ["签", "签字"]);
    for (const [i, word] of ["签", "签字"].entries()) {
      await notes(page, "locate").nth(i).click();
      assert.equal(await files(page, "excerpt").locator("mark").textContent(), word);
      await files(page, "lese-back").click();
      assert.ok(await notes(page, "locate").nth(i).evaluate(el => document.activeElement === el));
    }
    await notes(page, "prepare").click();
    await stage(page, "notes", "verified");
    assert.doesNotMatch(await notes(page, "preview").textContent(), /尾注|初稿/);
  });

test("an empty notes editor keeps focus while replacing the comment and selecting a different excerpt",
  { timeout: 30000 }, async t => {
    const page = await offline(t, "TODO 初稿\n待办 改标题");
    await notes(page, "select").click();
    await notes(page, "pick").first().check();
    await notes(page, "summary").click();
    const comment = notes(page, "comment");
    await comment.fill("问作者");
    await notes(page, "remove").click();
    assert.ok(await comment.evaluate(el => el === document.activeElement));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    assert.equal(await comment.count(), 1);
    assert.ok(await comment.evaluate(el => el === document.activeElement));
    await page.keyboard.insertText("交给编辑");
    assert.ok(await notes(page, "prepare").isDisabled());
    await notes(page, "pick").last().check();
    assert.equal(await comment.inputValue(), "交给编辑");
    await notes(page, "prepare").click();
    await stage(page, "notes", "verified");
    assert.match(await notes(page, "preview").textContent(), /交给编辑\n\n第 2 行\n> 待办 改标题/);
    await comment.fill("字".repeat(499) + "📖");
    assert.equal(await comment.getAttribute("aria-invalid"), "true");
    assert.ok(await notes(page, "prepare").isDisabled());
    assert.equal(await notes(page, "download").count(), 0);
  });

test("a reader at the bottom of a limited preview can open all twelve picks without losing the scope",
  { timeout: 35000 }, async t => {
    const lines = Array.from({ length: 13 }, (_, i) => "TODO 议题 " + (i + 1)).join("\n");
    const page = await offline(t, lines + "\n" + "a".repeat(512 * 1024) + "\nTODO 后文");
    const picks = notes(page, "pick");
    await notes(page, "select").click();
    assert.equal(await picks.count(), 13);
    for (let i = 0; i < 12; i++) await picks.nth(i).press("Space");
    assert.ok(await picks.last().isDisabled());
    await picks.first().press("Space");
    assert.ok(await picks.last().isEnabled());
    await picks.last().press("Space");
    const jump = notes(page, "jump");
    assert.equal(await jump.count(), 1);
    await jump.press("Enter");
    assert.ok(await notes(page, "summary").evaluate(el => {
      const box = el.closest(".popup-content").getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return el === document.activeElement && el.parentElement.open && r.top >= box.top - 1 && r.bottom <= box.bottom;
    }));
    assert.equal(await notes(page, "row").count(), 12);
    await notes(page, "prepare").press("Enter");
    await stage(page, "notes", "verified");
    const preview = notes(page, "preview");
    assert.ok(await preview.evaluate(el => {
      const box = el.closest(".popup-content").getBoundingClientRect();
      const first = el.getBoundingClientRect().top;
      return first >= box.top && first + 44 < box.bottom;
    }));
    assert.match(await preview.textContent(), /512 KiB[\s\S]*议题 2\n[\s\S]*议题 13\n$/);
    assert.doesNotMatch(await preview.textContent(), /后文|议题 1\n/);
  });
