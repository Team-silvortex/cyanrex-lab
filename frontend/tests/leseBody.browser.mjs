import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";
import { disposeEffect, holdAddEffect, holdFirstCompilation } from "./helpers/leseWasmBrowser.mjs";
import { textJobControls } from "./helpers/textJobBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const first = textItem("minutes", { revision: 8, filename: "minutes.txt", text: "开会 📝\r\n周三 · 14:30\n周三交稿" });
const second = textItem("notes", { text: "Private sibling", revision: 3 });
const original = taskDraft([first, second], "Private title");
const expected = (text, revision = 9) => taskDraft([{ ...first, text, revision }, second], original.title);
const field = (page, name) => page.getByTestId("lese-body-" + name);
const state = (page, name) => page.locator('[data-testid="lese-body-status"][data-state="' + name + '"]').waitFor();
const dialog = page => page.getByRole("dialog", { name: /Lese/ });
const approve = page => dialog(page).getByRole("button", { name: /^确认/ });
async function start(f, draft = original) {
  await f.import(draft);
  const { page } = f;
  await page.locator(".monaco-editor, [data-testid=editor-text]").first().waitFor();
  const panel = field(page, "panel");
  assert.equal(await panel.count(), 1, "a selected entry offers a one-time Lese body revision");
  if (!await panel.evaluate(el => el.open)) await panel.locator("summary").click();
}
async function preview(page, find = "周三", replacement = "周四") {
  await field(page, "mode").selectOption("replace");
  await field(page, "find").fill(find);
  await field(page, "value").fill(replacement);
  await field(page, "preview").click();
  await dialog(page).waitFor();
}

test("Lese changes only the reviewed current body, preserves mixed endings, then accepts a human handback",
  { timeout: 60000 }, async () => {
    for (const touch of [false, true]) {
      const f = await setupTask(browser, touch ? { touch, viewport: { width: 320, height: 740 }, path: "/editor" } : {});
      const { page } = f;
      try {
        const loads = [];
        page.on("request", r => { if (r.url().endsWith("/lese/registered.wasm")) loads.push(r.url()); });
        await start(f);
        await preview(page);
        const revised = first.text.replaceAll("周三", "周四");
        assert.deepEqual(await dialog(page).locator("pre").allTextContents(), [revised, first.text]);
        assert.doesNotMatch(await dialog(page).innerText(), /Private/);
        await page.keyboard.press("Escape");
        assert.deepEqual(await f.export(), original);
        assert.equal(loads.length, 0);
        await field(page, "preview").click();
        await approve(page).evaluate(el => el.click());
        assert.ok(await dialog(page).isVisible(), "only a trusted confirmation may authorize the edit");
        await approve(page).click();
        await state(page, "verified");
        assert.equal(loads.length, 1);
        assert.deepEqual(await f.export(), expected(revised));
        const report = JSON.parse(await field(page, "report").textContent());
        assert.equal(report.task, "revise_text");
        assert.equal(report.status, "verified");
        assert.ok(report.effects > 0);
        assert.doesNotMatch(JSON.stringify(report), /Private|minutes|周三|周四|14:30|开会/);
        await field(page, "edit").click();
        if (touch) assert.equal(await page.getByTestId("editor-text").evaluate(el => el === document.activeElement), true);
        else assert.equal(await page.evaluate(() => window.monaco.editor.getEditors()[0].hasTextFocus()), true);
        await page.keyboard.press("Control+End");
        // Monaco and a native textarea can batch a multi-character insertion differently.
        const note = " · 手写";
        for (const character of note) await page.keyboard.insertText(character);
        const byHand = revised + note, edited = 9 + note.length;
        assert.deepEqual(await f.export(), expected(byHand, edited));
        assert.equal(await field(page, "restore").count(), 0);
        const panel = field(page, "panel");
        if (!await panel.evaluate(el => el.open)) await panel.locator("summary").click();
        await preview(page, "交稿", "定稿");
        assert.equal(await dialog(page).locator("pre").last().textContent(), byHand);
        await approve(page).click();
        await state(page, "verified");
        assert.deepEqual(await f.export(), expected(byHand.replace("交稿", "定稿"), edited + 1));
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
  });

test("one fresh restore can return to a blank original without reverting the revision", { timeout: 35000 }, async () => {
  const f = await setupTask(browser, { touch: true });
  const { page } = f;
  try {
    const item = textItem("plain");
    await start(f, taskDraft([item, second]));
    assert.equal(await field(page, "mode").inputValue(), "append");
    const body = "会议纪要 📝\n" + "星期一".repeat(2200);
    await field(page, "value").fill(body);
    await field(page, "preview").tap();
    await approve(page).tap();
    await state(page, "verified");
    const submitted = taskDraft([{ ...item, revision: 2, text: body }, second]);
    assert.deepEqual(await f.export(), submitted);
    const confirmation = page.getByRole("dialog");
    await field(page, "restore").tap();
    assert.deepEqual(await confirmation.locator("pre").allTextContents(), ["", body]);
    await page.keyboard.press("Escape");
    assert.deepEqual(await f.export(), submitted);
    await field(page, "restore").tap();
    await confirmation.getByRole("button", { name: /^确认/ }).tap();
    await state(page, "restored");
    assert.deepEqual(await f.export(), taskDraft([{ ...item, revision: 3 }, second]));
    assert.equal(await field(page, "restore").count(), 0);
    await field(page, "next").tap();
    assert.equal(await field(page, "value").inputValue(), "");
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

async function hold(page, phase) {
  const gate = await holdAddEffect(page, phase);
  await preview(page);
  await approve(page).click();
  const held = await gate.evaluate(g => g.held);
  assert.equal(held.operation, "gui.click");
  assert.equal(held.target, "apply_revision");
  await state(page, phase === "request" ? "running" : "verifying");
  return gate;
}
async function finish(gate) {
  await gate.evaluate(async g => {
    g.release();
    await g.returned;
    await new Promise(requestAnimationFrame);
  });
}

for (const phase of ["request", "reply"]) {
  test("taking over during a real Wasm " + phase + " retains exactly the committed work and allows a fresh handback",
    { timeout: 40000 }, async () => {
      const f = await setupTask(browser, { touch: true });
      const { page } = f;
      let gate;
      try {
        await start(f);
        gate = await hold(page, phase);
        const committed = phase === "reply";
        const afterStop = committed ? "retained" : "stopped";
        const body = committed ? first.text.replaceAll("周三", "周四") : first.text;
        await field(page, "takeover").tap();
        await state(page, afterStop);
        assert.deepEqual(await f.export(), committed ? expected(body) : original);
        assert.equal(await field(page, "report").count(), 0);
        await field(page, "next").tap();
        await preview(page, "交稿", "交给编辑");
        await approve(page).tap();
        await state(page, "verified");
        const result = expected(body.replace("交稿", "交给编辑"), committed ? 10 : 9);
        assert.deepEqual(await f.export(), result);
        await finish(gate);
        await state(page, "verified");
        assert.deepEqual(await f.export(), result);
        await f.assertLocalOnly();
      } finally { await disposeEffect(gate); await f.close(); }
    });
}

test("a matched model file offers a separate, opt-in review, with numbers, original and instruction kept in context",
  { timeout: 40000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 740 }, path: "/editor" });
    const { page } = f;
    const instruction = "只列议题，不包含时间";
    const { panel, control, download, chooseFile } = textJobControls(page, { instruction, text: first.text, touch: true });
    try {
      await f.import(original);
      await panel.locator("summary").tap();
      const { id } = await download();
      const text = "<em>议题</em>\napply_revision(); $&";
      const choose = requestId => chooseFile({ name: "reply.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ format: "cyanrex.text-result", version: 1, id: requestId, text })) });
      const opt = control("revise");
      assert.equal(await opt.isChecked(), false);
      await opt.check();
      await choose((id[0] === "a" ? "b" : "a").repeat(32));
      await panel.getByRole("alert").waitFor();
      assert.equal(await dialog(page).count(), 0);
      assert.deepEqual(await f.export(), original);
      await choose(id);
      await dialog(page).waitFor();
      assert.ok(await dialog(page).locator(".safety-comparison-note").isVisible());
      assert.deepEqual(await dialog(page).locator("pre").allTextContents(), [text, instruction, first.text]);
      assert.equal(await dialog(page).locator("em").count(), 0);
      await page.keyboard.press("Escape");
      assert.deepEqual(await f.export(), original);
      await choose(id);
      await approve(page).tap();
      await state(page, "verified");
      assert.deepEqual(await f.export(), expected(text));
      assert.equal(await control("picker").count(), 0);
      assert.equal(await page.getByTestId("editor-text").inputValue(), text);
      await textJobControls(page, { instruction, text, touch: true }).download();
      assert.equal(await opt.isChecked(), false);
      await opt.check();
      await choose(id);
      await panel.getByRole("alert").waitFor();
      assert.deepEqual(await f.export(), expected(text));
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a delayed revision cannot cross edits, re-selection, an identical import, a surface change or departure",
  { timeout: 65000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      for (const event of ["edit", "reselect", "import", "surface", "departure", "collapse"]) {
        await start(f);
        const gate = await hold(page, "request");
        try {
          let result = original;
          if (event === "edit") {
            await page.getByTestId("editor-text").fill("我来改");
            result = expected("我来改");
          } else if (event === "reselect") {
            await f.item("notes").click();
            await f.item("minutes").click();
          } else if (event === "import") {
            await f.import(original);
          } else if (event === "surface") {
            await page.getByTestId("editor-switch").tap();
            await page.getByTestId("editor-switch").tap();
          } else if (event === "collapse") {
            await field(page, "panel").locator("summary").first().tap();
          } else {
            await page.evaluate(() => {
              window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
              window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
            });
          }
          const bytes = await gate.evaluate(async g => { g.release(); return g.returned; });
          assert.equal(bytes, 0, event + " must retire the held exchange");
          assert.deepEqual(await f.export(), result);
          assert.equal(await field(page, "report").count(), 0);
        } finally { await disposeEffect(gate); }
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a later editor mismatch never turns a committed edit into a verified one", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { touch: true });
  const { page } = f;
  let gate;
  try {
    await start(f);
    gate = await hold(page, "reply");
    // Change the actual surface only. No input event means the parent still holds the approved draft.
    await page.getByTestId("editor-text").evaluate(el => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "different display");
    });
    await finish(gate);
    await state(page, "retained");
    assert.equal(await field(page, "report").count(), 0);
    assert.equal(await field(page, "restore").count(), 0);
    assert.deepEqual(await f.export(), expected(first.text.replaceAll("周三", "周四")));
    await f.assertLocalOnly();
  } finally { await disposeEffect(gate); await f.close(); }
});

test("unavailable JSPI or a failed module check never falls back to direct replacement", { timeout: 40000 }, async () => {
  for (const reason of ["jspi", "digest"]) {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      await start(f);
      if (reason === "jspi") await page.evaluate(() => { WebAssembly.Suspending = undefined; });
      else await page.route("**/lese/registered.wasm", async route => {
        const response = await route.fetch();
        const body = Buffer.concat([await response.body(), Buffer.from([0, 2, 1, 120])]);
        assert.ok(WebAssembly.validate(body));
        await route.fulfill({ response, body });
      });
      await preview(page);
      await approve(page).click();
      await state(page, "failed");
      if (reason === "jspi") assert.match(await field(page, "status").textContent(), /WebAssembly/);
      assert.equal(await field(page, "report").count(), 0);
      assert.deepEqual(await f.export(), original);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  }
});

test("late compilation and a pending IME composition cannot replace human text", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { touch: true });
  const { page } = f;
  try {
    await start(f);
    const gate = await holdFirstCompilation(page);
    await preview(page);
    await approve(page).click();
    await gate.evaluate(g => g.held);
    const input = page.getByTestId("editor-text");
    await input.focus();
    await input.dispatchEvent("compositionstart", { data: "" });
    await gate.evaluate(g => g.resume());
    await gate.dispose();
    await state(page, "failed");
    assert.equal(await input.evaluate(el => el === document.activeElement), true);
    await input.dispatchEvent("compositionend", { data: "" });
    assert.deepEqual(await f.export(), original);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("a pre-write stop returns the local proposal and keyboard to the user; later edits clear old validation",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    let gate;
    try {
      await start(f);
      gate = await hold(page, "request");
      await field(page, "takeover").tap();
      await state(page, "stopped");
      await field(page, "next").press("Enter");
      const find = field(page, "find");
      assert.equal(await find.inputValue(), "周三");
      assert.equal(await field(page, "value").inputValue(), "周四");
      assert.equal(await find.evaluate(el => document.activeElement === el), true);
      await finish(gate);
      await find.fill("周二");
      await field(page, "preview").tap();
      const error = field(page, "panel").getByRole("alert");
      await error.waitFor();
      await page.getByTestId("editor-text").fill("周二");
      assert.equal(await error.count(), 0);
      assert.equal(await find.inputValue(), "周二");
      assert.deepEqual(await f.export(), expected("周二"));
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });

test("interrupting a restore before commit keeps the previous body available for a fresh review",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    let gate;
    try {
      await start(f);
      await preview(page);
      await approve(page).tap();
      await state(page, "verified");
      gate = await holdAddEffect(page, "request");
      await field(page, "restore").tap();
      const restore = page.getByRole("dialog");
      await restore.getByRole("button", { name: /^确认/ }).tap();
      await gate.evaluate(g => g.held);
      await field(page, "takeover").tap();
      await state(page, "stopped");
      assert.equal(await field(page, "restore").count(), 1);
      await finish(gate);
      await field(page, "next").tap();
      await field(page, "restore").tap();
      assert.deepEqual(await restore.locator("pre").allTextContents(), [first.text, first.text.replaceAll("周三", "周四")]);
      await restore.getByRole("button", { name: /^确认/ }).tap();
      await state(page, "restored");
      assert.deepEqual(await f.export(), expected(first.text, 10));
      await f.assertLocalOnly();
    } finally { await disposeEffect(gate); await f.close(); }
  });

test("an unavailable Lese runtime leaves the model reply reviewable with no automatic fallback or second request",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    const t = textJobControls(page, { touch: true, instruction: "提炼成一句话", text: first.text });
    try {
      await f.import(original);
      await t.panel.locator("summary").tap();
      const { id } = await t.download();
      const text = "周三交稿";
      const choose = () => t.chooseFile({ name: "reply.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ format: "cyanrex.text-result", version: 1, id, text })) });
      await t.control("revise").check();
      await page.evaluate(() => { WebAssembly.Suspending = undefined; });
      await choose();
      await approve(page).tap();
      await state(page, "failed");
      assert.deepEqual(await f.export(), original);
      assert.equal(await t.control("picker").count(), 1);
      await t.control("revise").uncheck();
      await choose();
      await t.confirm();
      const appended = await f.export();
      assert.deepEqual(appended.payload.slice(0, 2), original.payload);
      assert.equal(appended.payload.length, 3);
      assert.equal(appended.payload[2].text, text);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("from the existing assistant keyboard users reach the selected item, with a separate confirmation in every locale",
  { timeout: 60000 }, async () => {
    const labels = new Set();
    for (const initialLocale of ["zh-CN", "zh-Hant", "en", "es", "ja", "ko"]) {
      const f = await setupTask(browser, { initialLocale, viewport: { width: 320, height: 725 }, touch: true });
      const { page } = f;
      try {
        const loaded = [];
        page.on("request", request => { if (request.url().endsWith("/lese/registered.wasm")) loaded.push(request.url()); });
        await page.getByTestId("task-payload-add").tap();
        await page.getByTestId("editor-text").waitFor();
        await page.getByTestId("lese-toggle").tap();
        const jump = page.getByTestId("lese-go-to-body");
        assert.equal(await jump.count(), 1, initialLocale);
        await jump.press("Enter");
        const panel = field(page, "panel");
        labels.add(await panel.locator("summary").first().innerText());
        assert.ok(await panel.evaluate(el => el.open && document.activeElement === el.querySelector("summary")));
        assert.equal(await page.getByTestId("lese-toggle").getAttribute("aria-expanded"), "false");
        await page.keyboard.press("Tab");
        assert.ok(await field(page, "mode").evaluate(el => el === document.activeElement));
        await page.keyboard.press("Tab");
        await page.keyboard.insertText("Book club · June");
        await field(page, "preview").press("Enter");
        const review = page.getByRole("dialog");
        await review.waitFor();
        assert.equal(loaded.length, 0);
        assert.doesNotMatch(await review.innerText(), /bodyRevision\.|safety\./);
        const buttons = review.getByRole("button");
        assert.equal(await buttons.count(), 2);
        assert.ok(await buttons.first().evaluate(el => el === document.activeElement));
        for (const target of [review, buttons.first(), buttons.last()]) {
          assert.ok(await target.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.x >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && r.height >= 44
              && el.scrollWidth <= el.clientWidth + 1;
          }), initialLocale + " review");
        }
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await state(page, "verified");
        assert.equal(loaded.length, 1);
        assert.ok(await field(page, "edit").evaluate(el => el === document.activeElement));
        assert.equal(await page.getByTestId("editor-text").inputValue(), "Book club · June");
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
    assert.equal(labels.size, 6);
  });

test("using the body shortcut after preparing a draft retires the title grant without submitting another task",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser);
    const { page } = f;
    try {
      await page.getByTestId("lese-toggle").click();
      const jump = page.getByTestId("lese-go-to-body");
      assert.equal(await jump.count(), 0);
      await page.getByTestId("lese-title").fill("Reading notes");
      await page.getByTestId("lese-grant").click();
      await page.getByTestId("lese-run").click();
      await page.locator('[data-testid=lese-status][data-state=verified]').waitFor();
      assert.equal(await jump.count(), 1);
      await jump.click();
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      const [id] = await f.ids();
      assert.deepEqual(await f.export(), taskDraft([textItem(id)], "Reading notes"));
      await f.current(textItem(id));
      await field(page, "value").fill("Opening section");
      await field(page, "preview").click();
      await approve(page).click();
      await state(page, "verified");
      assert.deepEqual(await f.export(), taskDraft([textItem(id, { text: "Opening section", revision: 2 })], "Reading notes"));
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("a long revision brings the first difference into each pane without jumping focus or trimming either text",
  { timeout: 35000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 736 }, path: "/editor" });
    const { page } = f;
    const lines = Array.from({ length: 360 }, (_, i) => "读书会 · 第 " + (i + 1) + " 条。");
    lines[299] = "下次讨论定在周三，周三收齐意见。";
    const text = lines.join("\r\n");
    const draft = taskDraft([{ ...first, text }, second]);
    try {
      await start(f, draft);
      await preview(page);
      const review = dialog(page);
      const panes = review.locator(".safety-text-preview pre");
      const withinPane = async (index, expected) => {
        const pane = panes.nth(index);
        const visible = await pane.evaluate(el => {
          const mark = el.querySelector("mark");
          if (!mark) return false;
          const rect = mark.getBoundingClientRect(), box = el.getBoundingClientRect();
          return el.scrollTop > 0 && rect.top >= box.top && rect.bottom <= box.bottom && el.scrollWidth <= el.clientWidth + 1;
        });
        assert.ok(visible, "first change in view");
        assert.match(await pane.getAttribute("aria-label"), /首处差异.*第 300 行/);
        assert.equal(await pane.locator("mark").textContent(), expected);
      };
      await withinPane(0, "四");
      assert.ok(await review.getByRole("button", { name: "取消" }).evaluate(el => el === document.activeElement));
      await panes.first().focus();
      await page.keyboard.press("Control+Home");
      await page.waitForFunction(() => document.querySelector("dialog pre")?.scrollTop === 0);
      const summary = review.locator("details.safety-comparison > summary");
      await summary.press("Enter");
      await page.waitForFunction(() => document.querySelector("dialog details pre")?.scrollTop > 0, null, { timeout: 3000 });
      await withinPane(1, "三");
      assert.equal(await panes.first().evaluate(el => el.scrollTop), 0, "leave the reader's new position alone");
      assert.ok(await summary.evaluate(el => el === document.activeElement));
      assert.deepEqual(await panes.allTextContents(), [text.replaceAll("周三", "周四"), text]);
      await page.keyboard.press("Escape");
      assert.deepEqual(await f.export(), draft);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("the default picker and discard stay first; keyboard users can opt into a reviewed revision and back out",
  { timeout: 35000 }, async () => {
    const f = await setupTask(browser);
    const { page } = f;
    const t = textJobControls(page, { instruction: "提炼成一句话", text: first.text });
    const active = (name) => t.control(name).evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.activeElement === el && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    try {
      await f.import(original);
      await t.panel.locator("summary").click();
      await t.download();
      const opt = t.control("revise"), picker = t.control("import");
      for (const action of ["import", "clear", "revise"]) {
        await page.keyboard.press("Tab");
        assert.ok(await active(action), "expected focus on " + action);
      }
      assert.equal(await opt.isChecked(), false);
      await page.keyboard.press("Space");
      assert.equal(await opt.isChecked(), true);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      assert.ok(await active("import"));
      const description = el => document.getElementById(el.getAttribute("aria-describedby"))?.textContent;
      assert.match(await picker.evaluate(description), /Lese.*原文/);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      assert.equal(await opt.isChecked(), false);
      assert.equal(await picker.evaluate(description), undefined);
      assert.deepEqual(await f.export(), original);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("opening the original on a phone reveals both changes above the confirmation buttons",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 320, height: 700 }, path: "/editor" });
    const { page } = f;
    const source = taskDraft([{ ...first, text: "四月读书会\n\n周三 14:30，桂花厅。\n周三上午收齐书单，散会前确认五月书目。" }]);
    try {
      await start(f, source);
      await preview(page);
      const review = dialog(page);
      await review.locator(".safety-comparison > summary").tap();
      await page.waitForFunction(() => {
        const marks = [...document.querySelectorAll("dialog .safety-text-preview mark")];
        return marks.length === 2 && marks.every(mark => {
          const box = mark.getBoundingClientRect();
          return mark === document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        });
      }, null, { timeout: 3000 });
      assert.deepEqual(await review.locator("mark").allTextContents(), ["四", "三"]);
      await review.getByRole("button", { name: "取消" }).tap();
      assert.deepEqual(await f.export(), source);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
