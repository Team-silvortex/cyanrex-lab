import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import {
  setupTask, taskDraft, textItem, confirmation, approve, duringInputRead,
} from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const selected = textItem("original", { revision: 9, filename: "meeting.txt", text: "会议在 14:30 开始。\nRoom B" });
const other = textItem("other", { filename: "MODEL-result.txt", text: "not part of this request" });
const original = taskDraft([selected, other], "private title");
const instruction = "保留时间和地点，改写为一句提示。";
const inert = "<em>14:30, Room B</em>\n第二行";
const result = id => ({ format: "cyanrex.text-result", version: 1, id, text: inert });
const bytes = value => Buffer.from(JSON.stringify(value));

async function editor(t, touch = true) {
  const f = await setupTask(browser, touch ? { touch, viewport: { width: 320, height: 780 }, path: "/editor" } : {});
  t.after(async () => { try { await f.assertLocalOnly(); } finally { await f.close(); } });
  const { page } = f, dialog = confirmation(page);
  const press = button => touch ? button.tap() : button.click();
  const control = name => page.getByTestId("text-job-" + name);
  const panel = page.getByTestId("text-job");
  const confirm = async () => { await press(approve(page)); await dialog.waitFor({ state: "detached" }); };
  const cancel = async () => { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" }); };
  const review = async () => {
    await control("instruction").fill(instruction);
    await press(control("export"));
    await dialog.waitFor();
    assert.deepEqual(await dialog.locator("pre").allTextContents(), [instruction, selected.text]);
    assert.doesNotMatch(await dialog.innerText(), /not part of|private title|MODEL-result/);
  };
  const request = async () => {
    await review();
    const [file] = await Promise.all([page.waitForEvent("download"), confirm()]);
    const job = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.deepEqual(job, { format: "cyanrex.text-request", version: 1, id: job.id, text: selected.text, instruction });
    assert.match(job.id, /^[a-f0-9]{32}$/);
    assert.equal(file.suggestedFilename(), "cyanrex-request-" + job.id + ".json");
    await control("import").waitFor();
    assert.ok((await panel.innerText()).includes(file.suggestedFilename()));
    return job.id;
  };
  const choose = async (_format, buffer) => {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), press(control("import"))]);
    assert.equal(picker.isMultiple(), false);
    await picker.setFiles({ name: "input.json", mimeType: "application/json", buffer });
  };
  await f.import(original);
  await press(panel.locator("summary"));
  return { ...f, press, control, panel, dialog, confirm, cancel, review, request, choose };
}

test("phone editor exports only reviewed text and appends one separately confirmed inert result", { timeout: 60000 }, async t => {
  const f = await editor(t);
  let downloads = 0;
  f.page.on("download", () => downloads++);
  assert.match(await f.control("guidance").innerText(), /只.*文本|只.*正文/);
  assert.doesNotMatch(await f.control("guidance").innerText(), /14:30|private title|meeting\.txt/);
  assert.equal(await f.control("export").isDisabled(), true);
  await f.review();
  await f.cancel();
  assert.equal(await f.control("picker").count(), 0);
  const id = await f.request();
  assert.equal(downloads, 1);
  assert.ok(await f.panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
  assert.ok(await f.control("import").evaluate(el => el.getBoundingClientRect().height >= 44));
  for (const malformed of [bytes(result(id[0] === "a" ? "b".repeat(32) : "a".repeat(32))),
    bytes({ ...result(id), tool: "private-value" }), Buffer.alloc(512 * 1024 + 1)]) {
    await f.choose("", malformed);
    await f.panel.getByRole("alert").waitFor();
    assert.doesNotMatch(await f.panel.innerText(), /private-value/);
    assert.equal(await f.dialog.count(), 0);
    assert.deepEqual(await f.ids(), ["original", "other"]);
  }
  await f.choose("", bytes(result(id)));
  await f.dialog.waitFor();
  assert.deepEqual(await f.dialog.locator("pre").allTextContents(), [inert]);
  assert.equal(await f.dialog.locator("em").count(), 0);
  assert.match(await f.dialog.innerText(), /model-result-2\.txt/);
  await f.cancel();
  assert.deepEqual(await f.export(), original);
  await f.choose("", bytes(result(id)));
  await f.confirm();
  assert.equal(await f.control("picker").count(), 0);
  const saved = await f.export(), appended = saved.payload[2];
  assert.ok(appended.id && !["original", "other"].includes(appended.id));
  assert.deepEqual(saved, { ...original, payload: [...original.payload,
    textItem(appended.id, { filename: "model-result-2.txt", text: inert })] });
  assert.equal(await f.item(appended.id).getAttribute("aria-pressed"), "true");
});

test("desktop selection, mid-read edits, discard, replacement and page exit retire outstanding jobs", { timeout: 60000 }, async t => {
  const f = await editor(t, false), { page, control } = f;
  const first = await f.request();
  await f.item("other").click();
  await control("export").waitFor();
  await f.item("original").click();
  const second = await f.request();
  assert.notEqual(first, second);
  await f.choose("", bytes(result(first)));
  await f.panel.getByRole("alert").waitFor();
  await duringInputRead(f, "", bytes(result(second)), async () => {
    assert.equal(await control("import").isDisabled(), true);
    await page.getByTestId("task-title").fill("Changed");
    await control("export").waitFor();
    await page.getByTestId("task-title").fill(original.title);
  });
  assert.equal(await f.dialog.count(), 0);
  assert.equal(await control("import").count(), 0);
  const third = await f.request();
  await control("clear").click();
  assert.equal(await control("import").count(), 0);
  const fourth = await f.request();
  assert.notEqual(fourth, third);
  await f.choose("", bytes(result(fourth)));
  await f.dialog.waitFor();
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await f.dialog.waitFor({ state: "detached" });
  await control("export").waitFor();
  const replaced = await f.request();
  // A passive effect may run before the next Playwright read. Watch the new panel's
  // first commit too, even when the imported draft has the very same item IDs.
  const panels = await page.evaluateHandle(id => {
    const states = [];
    const observer = new MutationObserver(changes => {
      for (const { addedNodes } of changes) for (const node of addedNodes) {
        if (node instanceof Element && node.matches('[data-testid="text-job"]')) {
          states.push({ picker: !!node.querySelector('[data-testid="text-job-picker"]'), oldId: node.textContent.includes(id) });
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { observer.disconnect(); return states; };
  }, replaced);
  await f.import(original);
  assert.deepEqual(await panels.evaluate(stop => stop()), [{ picker: false, oldId: false }]);
  await panels.dispose();
  assert.equal(await control("picker").count(), 0);
  assert.equal(await control("instruction").inputValue(), "");
  assert.equal(await f.panel.locator('[role="alert"]').count(), 0);
  assert.deepEqual(await f.export(), original);
});

test("empty selection, oversized instructions and full drafts never open a download review", { timeout: 60000 }, async t => {
  const f = await editor(t);
  await f.control("instruction").fill("文".repeat(1366));
  await f.press(f.control("export"));
  await f.panel.getByRole("alert").waitFor();
  assert.equal(await f.dialog.count(), 0);
  for (const payload of [[], Array.from({ length: 32 }, (_, i) => textItem("item" + i, { text: "body" }))]) {
    const draft = taskDraft(payload);
    await f.import(draft);
    await f.press(f.panel.locator("summary"));
    assert.ok(await f.control("instruction").isDisabled());
    assert.ok(await f.control("export").isDisabled());
    assert.deepEqual(await f.export(), draft);
  }
});
