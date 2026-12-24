import assert from "node:assert/strict";
import test from "node:test";
import { baseUrl, draft, setup } from "./helpers/actionSafetyBrowser.mjs";
import { approve, confirmation, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

const title = "读图课 · Class notes";
const notes = "只记录课堂讨论。\n<em>Text, not markup</em>";

async function teachingWorkspace(t) {
  const f = await setup("student", true);
  t.after(async () => { await f.browser.close(); });
  const { page } = f;
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 360, height: 820 });
  await page.goto(baseUrl + "/ebpf");
  await page.locator(".script-title-field input").fill(title);
  const panel = page.getByTestId("ebpf-lesson");
  await panel.locator("summary").tap();
  const button = page.getByTestId("ebpf-export-lesson");
  await button.waitFor();
  assert.ok((await button.boundingBox()).height >= 44);
  const notesHeight = (await page.getByTestId("ebpf-lesson-notes").boundingBox()).height;
  assert.ok(notesHeight >= 80 && notesHeight <= 160, "optional notes start at four lines, without the source editor minimum");
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1
    && node.getBoundingClientRect().right <= innerWidth + 1));
  return { ...f, panel, button, dialog: confirmation(page) };
}

async function downloadReviewed(page) {
  const [file] = await Promise.all([page.waitForEvent("download"), approve(page).tap()]);
  assert.equal(file.suggestedFilename(), "cyanrex-ebpf-lesson.json");
  const chunks = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test("student reviews a teaching export and opens only the two text items in a fresh offline task", { timeout: 90000 }, async t => {
  const source = await teachingWorkspace(t);
  const { page, button, dialog } = source;
  const downloads = [];
  page.on("download", download => downloads.push(download));
  await page.getByTestId("ebpf-lesson-notes").fill(notes);
  await button.tap();
  await dialog.waitFor();
  for (const part of [title, draft, notes, "lesson.bpf.c", "lesson-notes.txt"]) {
    assert.ok((await dialog.textContent()).includes(part));
  }
  assert.equal(await dialog.locator("em").count(), 0);
  assert.equal(downloads.length, 0);
  await dialog.getByRole("button", { name: "取消", exact: true }).tap();
  await dialog.waitFor({ state: "detached" });
  assert.equal(downloads.length, 0);
  await button.tap();
  const handout = await downloadReviewed(page);
  assert.deepEqual(JSON.parse(handout), { format: "cyanrex.ebpf-lesson", version: 1, title, source: draft, notes });
  assert.equal(await source.code(), draft);
  assert.deepEqual(source.writes, []);
  assert.deepEqual(source.errors, []);

  const f = await setupTask(source.browser, { touch: true, viewport: { width: 320, height: 800 } });
  t.after(async () => { try { await f.assertLocalOnly(); } finally { await f.close(); } });
  const before = taskDraft([textItem("keep", { text: "Unrelated draft" })], "Original");
  await f.import(before);
  await f.page.getByTestId("task-payload-import-toggle").tap();
  await f.page.getByTestId("task-payload-catalog-search").fill("lesson.bpf.c");
  const card = f.page.getByTestId("task-payload-card-ebpf");
  await card.waitFor();
  for (const value of ["cyanrex.ebpf-lesson", "lesson.bpf.c", "lesson-notes.txt", "2 MiB"]) {
    assert.ok((await card.innerText()).includes(value));
  }
  assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1
    && node.getBoundingClientRect().right <= innerWidth + 1));
  const choose = async buffer => {
    const [picker] = await Promise.all([f.page.waitForEvent("filechooser"), f.page.getByTestId("task-payload-import-ebpf").tap()]);
    assert.equal(picker.isMultiple(), false);
    await picker.setFiles({ name: "lesson.json", mimeType: "application/json", buffer });
  };
  await choose(Buffer.from(JSON.stringify({ ...JSON.parse(handout), completed: true, run: true })));
  await f.page.locator(".task-draft-notice[role=alert]").waitFor();
  const review = confirmation(f.page);
  assert.equal(await review.count(), 0);
  assert.deepEqual(await f.export(), before);
  await choose(handout);
  await review.waitFor();
  assert.ok((await review.textContent()).includes(notes));
  assert.equal(await review.locator("em").count(), 0);
  assert.deepEqual(await f.ids(), ["keep"]);
  await review.getByRole("button", { name: "取消", exact: true }).tap();
  await review.waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), before);
  await choose(handout);
  await approve(f.page).tap();
  await review.waitFor({ state: "detached" });
  const expected = taskDraft([
    textItem("source", { filename: "lesson.bpf.c", language: "c", text: draft }),
    textItem("notes", { filename: "lesson-notes.txt", text: notes }),
  ], title);
  // Touch devices start with the native input. Check both paths before leaving the draft.
  for (const item of expected.payload) {
    await f.item(item.id).tap();
    assert.equal(await f.page.getByTestId("editor-text").inputValue(), item.text);
    assert.equal(await f.page.getByTestId("editor-filename").inputValue(), item.filename);
    assert.equal(await f.page.getByTestId("language-select").inputValue(), item.language);
  }
  await f.item("source").tap();
  await f.page.getByTestId("editor-switch").tap();
  await f.current(expected.payload[0]);
  assert.deepEqual(await f.export(), expected);
  assert.deepEqual(source.writes, []);
  assert.deepEqual(source.errors, []);
});

test("invalid lesson metadata cannot start a download and blank notes stay absent", { timeout: 90000 }, async t => {
  const { page, button, panel, dialog, writes, errors } = await teachingWorkspace(t);
  const downloads = [];
  page.on("download", file => downloads.push(file));
  await page.locator(".script-title-field input").fill("　");
  await button.tap();
  await panel.getByRole("alert").waitFor();
  assert.equal(await dialog.count(), 0);
  assert.equal(downloads.length, 0);
  await page.locator(".script-title-field input").fill(title);
  await panel.getByRole("alert").waitFor({ state: "detached", timeout: 2000 });
  await page.getByTestId("ebpf-lesson-notes").fill(" \t\n");
  await button.tap();
  const bytes = await downloadReviewed(page);
  assert.deepEqual(JSON.parse(bytes), { format: "cyanrex.ebpf-lesson", version: 1, title, source: draft });
  assert.equal(downloads.length, 1);
  await panel.getByRole("status").waitFor();
  await page.locator(".script-title-field input").fill("Changed after export");
  await panel.getByRole("status").waitFor({ state: "detached" });
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});

test("a collaborator starts, edits and shares a lesson entirely in the local task page", { timeout: 90000 }, async t => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
  let f;
  t.after(async () => {
    try { await f?.assertLocalOnly(); } finally { await browser.close(); }
  });
  f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 810 } });
  const { page } = f;
  let filePickers = 0;
  page.on("filechooser", () => { filePickers++; });
  const downloads = [];
  page.on("download", file => downloads.push(file));
  const toggle = page.getByTestId("task-payload-import-toggle");
  const start = page.getByTestId("task-payload-example-ebpf");
  const share = page.getByTestId("task-payload-export-ebpf");
  const dialog = confirmation(page);
  await toggle.tap();
  assert.equal(await share.count(), 0);
  await start.tap();
  await dialog.waitFor();
  assert.ok((await dialog.textContent()).includes("/* eBPF */"));
  assert.ok((await dialog.textContent()).includes("事件 → eBPF 程序 → 映射表 → 应用"));
  assert.deepEqual(await f.ids(), []);
  await dialog.getByRole("button", { name: "取消", exact: true }).tap();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await f.ids(), []);
  await start.tap();
  await approve(page).tap();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await f.ids(), ["source", "notes"]);
  await page.getByTestId("task-title").fill(title);
  await page.getByTestId("editor-text").fill("/* Review 2 */\n");
  await f.item("notes").tap();
  await page.getByTestId("editor-text").fill(notes);
  const edited = await f.export();
  await toggle.tap();
  await share.tap();
  await dialog.waitFor();
  assert.ok((await dialog.textContent()).includes(notes));
  assert.ok((await dialog.textContent()).includes("/* Review 2 */"));
  await dialog.getByRole("button", { name: "取消", exact: true }).tap();
  await dialog.waitFor({ state: "detached" });
  assert.equal(downloads.length, 1, "only the explicit full draft download has occurred");
  await share.tap();
  const result = await downloadReviewed(page);
  assert.deepEqual(JSON.parse(result), { format: "cyanrex.ebpf-lesson", version: 1, title, source: "/* Review 2 */\n", notes });
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), edited, "export leaves local revisions and the draft intact");
  await page.getByTestId("task-payload-add").tap();
  assert.equal(await share.count(), 0, "a third item cannot be silently dropped");
  assert.equal((await f.export()).payload.length, 3);
  assert.equal(filePickers, 0);
  assert.equal(new URL(page.url()).pathname, "/tasks/new");
});
