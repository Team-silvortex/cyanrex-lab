import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { disposeEffect, holdAddEffect, holdFirstCompilation } from "./helpers/leseWasmBrowser.mjs";
import { setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const notes = textItem("notes", { revision: 4, filename: "讨论.txt", text: "再读最后一段。" });
const spare = textItem("spare", { filename: "备忘.txt", text: "下周借书。" });
const intro = textItem("intro", { revision: 2, filename: "导读.txt", text: "先读序言。" });
const original = taskDraft([notes, spare, intro], "五月读书会");
// Choose the last entry first and leave the middle one out.
const examples = {
  combine: { target: "append_assembly", filename: "读书会合稿.txt", text: "1. 导读.txt\n先读序言。\n\n2. 讨论.txt\n再读最后一段。" },
  index: { target: "append_index", filename: "本期目录.txt", text: "1. 导读.txt\n2. 讨论.txt" },
};
const field = (page, name) => page.getByTestId("lese-assembly-" + name);
const summary = page => field(page, "panel").locator(":scope > summary");
const state = (page, value) => page.locator(`[data-testid="lese-assembly-status"][data-state="${value}"]`).waitFor();
const approve = page => page.getByRole("dialog").getByRole("button", { name: /^确认/ }).click();

async function prepare(f, mode) {
  const { page } = f;
  await f.import(original);
  await page.getByTestId("editor-text").waitFor();
  const panel = field(page, "panel");
  assert.equal(await panel.count(), 1);
  if (!await panel.evaluate(el => el.open)) await summary(page).click();
  if (mode === "index") await field(page, "mode").selectOption(mode);
  await field(page, "source-intro").check();
  await field(page, "source-notes").check();
  await field(page, "name").fill(examples[mode].filename);
  await field(page, "preview").click();
  await page.getByRole("dialog").waitFor();
}

async function duringClick(f, mode, phase, check) {
  const { page } = f;
  await prepare(f, mode);
  const gate = await holdAddEffect(page, phase);
  try {
    await approve(page);
    const held = await gate.evaluate(g => g.held);
    assert.equal(held.operation, "gui.click");
    assert.equal(held.target, examples[mode].target);
    await state(page, phase === "request" ? "running" : "verifying");
    await check(() => gate.evaluate(async g => {
      g.release();
      const bytes = await g.returned;
      await new Promise(requestAnimationFrame);
      return bytes;
    }));
  } finally { await disposeEffect(gate); }
}

for (const [action, mode] of [["takeover", "combine"], ["collapse", "index"]]) {
  test(`Lese assembly ${action} before write preserves the named ${mode} proposal in selection order`,
    { timeout: 30000 }, async () => {
      const f = await setupTask(browser, { touch: true, path: "/editor" });
      const { page } = f;
      try {
        await duringClick(f, mode, "request", async release => {
          if (action === "collapse") {
            await summary(page).tap();
            assert.equal(await field(page, "panel").evaluate(el => el.open), false);
            await summary(page).tap();
          } else await field(page, "takeover").tap();
          await state(page, "stopped");
          assert.deepEqual(await f.export(), original);
          await field(page, "next").press("Enter");
          assert.equal(await field(page, "mode").inputValue(), mode);
          assert.equal(await field(page, "name").inputValue(), examples[mode].filename);
          for (const item of original.payload) {
            assert.equal(await field(page, "source-" + item.id).isChecked(), item !== spare);
          }
          assert.equal(await release(), 0);
          await field(page, "preview").tap();
          assert.equal(await page.getByRole("dialog").locator("pre").first().textContent(), examples[mode].text);
          await page.keyboard.press("Escape");
          assert.deepEqual(await f.export(), original);
        });
        await f.assertLocalOnly();
      } finally { await f.close(); }
    });
}

test("taking over after append keeps one unverified assembly and protects the reader's next edit from a late reply",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true, path: "/editor" });
    const { page } = f;
    try {
      await duringClick(f, "combine", "reply", async release => {
        await field(page, "takeover").tap();
        await state(page, "retained");
        assert.match(await field(page, "status").innerText(), /已写入.*未能核对/);
        const ids = await f.ids();
        assert.equal(ids.length, 4);
        assert.deepEqual(ids.slice(0, 3), original.payload.map(item => item.id));
        assert.equal(new Set(ids).size, 4);
        const { filename, text } = examples.combine;
        const added = textItem(ids[3], { filename, text });
        const withResult = item => taskDraft([...original.payload, item], original.title);
        assert.deepEqual(await f.export(), withResult(added));
        assert.equal(await f.item(notes.id).getAttribute("aria-pressed"), "true");
        await field(page, "edit").tap();
        assert.equal(await f.item(added.id).getAttribute("aria-pressed"), "true");
        const input = page.getByTestId("editor-text");
        assert.equal(await input.inputValue(), text);
        const edited = { ...added, text: text + "\n我来补充书目。", revision: 2 };
        await input.fill(edited.text);
        await release();
        assert.equal(await input.inputValue(), edited.text);
        assert.deepEqual(await f.export(), withResult(edited));
        assert.equal(await page.locator('[data-testid="lese-assembly-status"][data-state="verified"]').count(), 0);
      });
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("switching away and back while Lese compiles invalidates the original assembly confirmation",
  { timeout: 30000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      await prepare(f, "combine");
      const compilation = await holdFirstCompilation(page);
      try {
        await approve(page);
        await compilation.evaluate(g => g.held);
        await f.item(spare.id).tap();
        assert.equal(await f.item(spare.id).getAttribute("aria-pressed"), "true");
        await f.item(notes.id).tap();
        assert.equal(await f.item(notes.id).getAttribute("aria-pressed"), "true");
        await compilation.evaluate(async g => { g.resume(); await new Promise(requestAnimationFrame); });
        assert.deepEqual(await f.export(), original);
        assert.equal(await field(page, "takeover").count(), 0);
        await f.assertLocalOnly();
      } finally {
        await compilation.evaluate(g => g.resume());
        await compilation.dispose();
      }
    } finally { await f.close(); }
  });

test("a pending index cannot survive a handwritten change, identical re-import or page departure",
  { timeout: 45000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      for (const event of ["edit", "import", "pagehide"]) {
        await duringClick(f, "index", "request", async release => {
          let expected = original;
          if (event === "edit") {
            const edited = { ...notes, text: "先讨论序言。", revision: notes.revision + 1 };
            await page.getByTestId("editor-text").fill(edited.text);
            expected = taskDraft([edited, spare, intro], original.title);
          } else if (event === "import") await f.import(original);
          else await page.evaluate(() => {
            window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
          });
          assert.equal(await release(), 0, event + " must retire the pending click");
          assert.deepEqual(await f.export(), expected, event);
        });
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });

test("an unverified new item stays visible when the writer switches sources or types during readback",
  { timeout: 45000 }, async () => {
    const f = await setupTask(browser, { touch: true });
    const { page } = f;
    try {
      for (const event of ["switch", "edit", "pagehide"]) {
        await duringClick(f, "combine", "reply", async release => {
          const input = page.getByTestId("editor-text");
          const id = (await f.ids()).at(-1);
          if (event === "switch") await f.item(spare.id).tap();
          else if (event === "edit") await input.fill("留下我的改动。");
          else await page.evaluate(() => {
            window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
          });
          assert.equal(await field(page, "status").getAttribute("data-state", { timeout: 1500 }), "retained", event);
          assert.ok((await field(page, "status").innerText()).includes(examples.combine.filename));
          assert.equal(await field(page, "preview").count(), 0);
          await release();
          assert.equal(await field(page, "status").getAttribute("data-state"), "retained");
          assert.equal(await field(page, "report").count(), 0);
          const saved = await f.export();
          assert.equal(saved.payload.length, 4);
          assert.equal(saved.payload[0].text, event === "edit" ? "留下我的改动。" : notes.text);
          assert.equal(saved.payload[3].text, examples.combine.text);
          if (event === "switch") {
            await f.item(id).tap();
            await field(page, "edit").tap();
            assert.equal(await field(page, "status").count(), 0);
            assert.ok(await input.evaluate(el => el === document.activeElement));
            assert.equal(await input.inputValue(), examples.combine.text);
          } else if (event === "pagehide") {
            await f.import(saved);
            await summary(page).tap();
            assert.equal(await field(page, "status").count(), 0, "same IDs in another draft carry no reminder");
          } else {
            await field(page, "next").press("Enter");
            assert.equal(await field(page, "status").count(), 0);
            assert.notEqual(await field(page, "name").inputValue(), examples.combine.filename);
          }
          assert.deepEqual(await f.export(), saved);
        });
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
