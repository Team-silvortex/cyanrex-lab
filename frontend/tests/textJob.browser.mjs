import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { textJobControls } from "./helpers/textJobBrowser.mjs";
import {
  setupTask, taskDraft, textItem, duringInputRead,
} from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const selected = textItem("original", { revision: 9, filename: "meeting-78.txt",
  text: "会议在 14:30 开始。\nRoom B\n材料编号 <em>" + "ABCD".repeat(16) + "</em>" });
const other = textItem("other", { filename: "MODEL-result.txt", text: "not part of this request 91" });
const original = taskDraft([selected, other], "private title");
const instruction = "保留时间和地点，改写为 1 句提示。";
const inert = "<em>14:30, Room B</em>\n第二行";
const result = id => ({ format: "cyanrex.text-result", version: 1, id, text: inert });
const bytes = value => Buffer.from(JSON.stringify(value));

async function editor(t, touch = true) {
  const f = await setupTask(browser, touch ? { touch, viewport: { width: 320, height: 780 }, path: "/editor" } : {});
  t.after(async () => { try { await f.assertLocalOnly(); } finally { await f.close(); } });
  const controls = textJobControls(f.page, { touch, instruction, text: selected.text });
  const request = async () => (await controls.download()).id;
  const choose = (_format, buffer) => controls.chooseFile({ name: "input.json", mimeType: "application/json", buffer });
  await f.import(original);
  await controls.press(controls.panel.locator("summary"));
  return { ...f, ...controls, request, choose };
}

test("phone editor exports only reviewed text and appends one separately confirmed inert result", { timeout: 60000 }, async t => {
  const f = await editor(t);
  let downloads = 0;
  f.page.on("download", () => downloads++);
  assert.match(await f.control("guidance").innerText(), /只.*文本|只.*正文/);
  assert.doesNotMatch(await f.control("guidance").innerText(), /14:30|private title|meeting-78\.txt/);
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
  assert.equal(await f.dialog.getByRole("heading").innerText(), "追加为新文本");
  const description = f.dialog.locator("#safety-dialog-description");
  assert.doesNotMatch(await description.innerText(), /数字|格式变化/);
  assert.deepEqual(await f.dialog.locator("pre:visible").allTextContents(), [inert]);
  assert.match(await f.dialog.innerText(), /model-result-2\.txt/);
  const comparison = f.dialog.locator("details.safety-comparison");
  assert.deepEqual(await comparison.locator("summary").allTextContents(), ["对照要求与原文"]);
  assert.ok(await comparison.locator("summary").evaluate(el => el.getBoundingClientRect().height >= 44));
  await f.page.keyboard.press("Shift+Tab");
  assert.equal(await comparison.locator("summary:focus").count(), 1);
  await f.page.keyboard.press("Enter");
  assert.deepEqual(await f.dialog.locator("pre:visible").allTextContents(), [inert, instruction, selected.text]);
  assert.doesNotMatch(await f.dialog.innerText(), /private title|not part of|MODEL-result/);
  assert.equal(await f.dialog.locator("em").count(), 0);
  assert.ok(await f.dialog.evaluate(el => [el, ...el.querySelectorAll("pre")].every(node => node.scrollWidth <= node.clientWidth + 1)));
  for (const text of [instruction, selected.text]) {
    await f.page.keyboard.press("Tab");
    assert.deepEqual(await comparison.locator("pre:focus").allTextContents(), [text]);
  }
  await f.cancel();
  assert.deepEqual(await f.export(), original);
  const shortened = "<em>Room B</em>\n第二行";
  await f.choose("", bytes({ ...result(id), text: shortened }));
  await f.dialog.waitFor();
  assert.deepEqual(await f.dialog.locator("pre:visible").allTextContents(), [shortened]);
  assert.match(await description.innerText(), /原文中有数字未在结果中原样出现，可能只是格式变化。/);
  assert.doesNotMatch(await description.innerText(), /\p{Nd}/u);
  assert.doesNotMatch(await f.dialog.innerText(), /14:30/);
  await f.confirm();
  assert.equal(await f.control("picker").count(), 0);
  const saved = await f.export(), appended = saved.payload[2];
  assert.ok(appended.id && !["original", "other"].includes(appended.id));
  assert.deepEqual(saved, { ...original, payload: [...original.payload,
    textItem(appended.id, { filename: "model-result-2.txt", text: shortened })] });
  assert.equal(await f.item(appended.id).getAttribute("aria-pressed"), "true");
});

test("a narrow, enlarged result opens at the review instructions with cancel still in view",
  { timeout: 60000 }, t => checkNarrowReview(t, false));
test("a wider typeface keeps the number warning and both review actions visible on a small phone",
  { timeout: 60000 }, t => checkNarrowReview(t, true));

async function checkNarrowReview(t, wide) {
  const f = await editor(t);
  const id = await f.request();
  await f.page.setViewportSize({ width: 320, height: 568 });
  await f.page.addStyleTag({ content: ".safety-dialog :is(p, button, summary, pre, strong, code) { font-size: 26px !important; }" });
  if (wide) await f.page.addStyleTag({ content: '.safety-dialog, .safety-dialog * { font-family: "DejaVu Sans", monospace !important; }' });
  const dialog = f.page.getByRole("dialog");
  for (const locale of interfaceLocales) {
    await f.page.locator(".menu-toggle").tap();
    await f.page.locator(".sidebar-footer select").selectOption(locale);
    await f.page.keyboard.press("Escape");
    await f.choose("", bytes({ ...result(id), text: "文字整理结果\n".repeat(32) }));
    await dialog.waitFor();
    await f.page.waitForFunction(() => document.activeElement?.classList.contains("button-secondary"));
    assert.ok(await dialog.evaluate(el => {
      const start = el.querySelector("#safety-dialog-description").getBoundingClientRect();
      const warning = el.querySelector(".safety-comparison-note")?.getBoundingClientRect();
      const area = el.querySelector(".safety-file-info").getBoundingClientRect();
      const cancel = document.activeElement.getBoundingClientRect();
      const confirm = el.querySelector(".safety-actions .button-primary").getBoundingClientRect();
      return warning && start.top >= area.top && warning.bottom <= area.bottom + 1
        && area.bottom <= cancel.top && cancel.bottom <= innerHeight
        && area.bottom <= confirm.top && confirm.bottom <= innerHeight
        && el.scrollWidth <= el.clientWidth + 1;
    }), locale + " review hint, cancel and confirm should fit");
    await f.page.keyboard.press("Shift+Tab");
    const summary = dialog.locator(".safety-comparison summary:focus");
    assert.ok(await summary.evaluate(s => s.getBoundingClientRect().bottom
      <= s.closest("dialog").querySelector(".safety-actions").getBoundingClientRect().top + 1), locale);
    await f.page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }
  assert.deepEqual(await f.export(), original);
}

test("keyboard outlines fit the model review scroll area on desktop and an enlarged phone", { timeout: 60000 }, async t => {
  for (const touch of [false, true]) {
    const f = await editor(t, touch);
    const id = await f.request();
    if (touch) {
      await f.page.setViewportSize({ width: 320, height: 568 });
      await f.page.addStyleTag({ content: ".safety-dialog :is(p, button, summary, pre, strong, code) { font-size: 26px !important; }" });
    }
    await f.choose("", bytes({ ...result(id), text: "Room B" }));
    await f.dialog.waitFor();
    await f.page.waitForFunction(() => document.activeElement?.classList.contains("button-secondary"));
    const check = async (key, target) => {
      await f.page.keyboard.press(key);
      const fits = await target.evaluate(el => {
        const area = el.closest(".safety-file-info");
        const css = getComputedStyle(el), box = el.getBoundingClientRect(), clip = area.getBoundingClientRect();
        const width = parseFloat(css.outlineWidth), edge = width + parseFloat(css.outlineOffset);
        const left = clip.left + area.clientLeft, top = clip.top + area.clientTop;
        return el.matches(":focus-visible") && width >= 2 && box.left - edge >= left - 1 && box.top - edge >= top - 1
          && box.right + edge <= left + area.clientWidth + 1 && box.bottom + edge <= top + area.clientHeight + 1;
      });
      assert.ok(fits, "keyboard focus must be visible on all four sides of " + target);
    };
    const summary = f.dialog.locator(".safety-comparison summary");
    await check("Shift+Tab", summary);
    await check("Shift+Tab", f.dialog.locator("pre").first());
    await check("Tab", summary);
    await f.page.keyboard.press("Enter");
    await check("Tab", f.dialog.locator(".safety-comparison pre").first());
    await check("Tab", f.dialog.locator(".safety-comparison pre").last());
    await f.cancel();
    assert.deepEqual(await f.export(), original);
  }
});

test("after declining a result I can revise my instructions and the old reply stays retired", { timeout: 60000 }, async t => {
  const f = await editor(t, false);
  const active = locator => locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    return document.activeElement === el && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  await f.control("instruction").fill(instruction);
  await f.page.keyboard.press("Tab");
  assert.ok(await active(f.control("export")));
  await f.page.keyboard.press("Enter");
  await f.dialog.waitFor();
  await f.page.keyboard.press("Tab");
  const [download] = await Promise.all([f.page.waitForEvent("download"), f.page.keyboard.press("Enter")]);
  const first = /^cyanrex-request-([a-f0-9]{32})\.json$/.exec(download.suggestedFilename())?.[1];
  assert.ok(first);
  await f.dialog.waitFor({ state: "detached" });
  const next = f.panel.getByText(/请保持此页打开/);
  assert.ok(await active(next), "download should lead to the next step");
  await f.page.keyboard.press("Tab");
  assert.ok(await active(f.control("import")));
  assert.ok(await f.control("import").evaluate(el => {
    const style = getComputedStyle(el);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    return ring > 0 && el.getBoundingClientRect().bottom + ring <= innerHeight + 1;
  }), "the lower edge of the keyboard focus ring stays on screen");
  const old = bytes({ ...result(first), text: "Unrelated answer." });
  await f.choose("", old);
  await f.dialog.waitFor();
  await f.cancel();
  assert.ok(await active(f.control("import")), "cancel should return to the file picker button");
  await f.page.keyboard.press("Tab");
  assert.ok(await active(f.control("clear")));
  await f.page.keyboard.press("Enter");
  const field = f.control("instruction");
  await field.waitFor();
  assert.equal(await field.evaluate(el => document.activeElement === el), true);
  assert.equal(await field.inputValue(), instruction);
  const revised = instruction + "用中文，限一行。";
  await f.page.keyboard.insertText("用中文，限一行。");
  assert.equal(await field.inputValue(), revised);
  const edit = textJobControls(f.page, { instruction: revised, text: selected.text });
  const second = await edit.download();
  assert.notEqual(second.id, first);
  await f.choose("", old);
  await f.panel.getByRole("alert").waitFor();
  assert.equal(await f.dialog.count(), 0);
  assert.deepEqual(await f.export(), original);
  await f.choose("", bytes({ ...result(second.id), text: "会议在 14:30 于 Room B 开始。" }));
  await f.dialog.waitFor();
  await f.dialog.locator(".safety-comparison summary").click();
  assert.deepEqual(await f.dialog.locator("pre:visible").allTextContents(),
    ["会议在 14:30 于 Room B 开始。", revised, selected.text]);
  await f.confirm();
  assert.ok(await active(f.items.last()), "append should lead to the newly selected item");
  const saved = await f.export();
  assert.deepEqual(saved.payload.slice(0, 2), original.payload);
  assert.deepEqual(saved.payload.slice(2).map(item => item.text), ["会议在 14:30 于 Room B 开始。"]);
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
    assert.equal(await page.getByTestId("task-title").evaluate(el => document.activeElement === el), true);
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
