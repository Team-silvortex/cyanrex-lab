import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setupTask, confirmation, approve, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

async function confirmReplacement(page, reset, filename, text) {
  if (reset) await page.getByTestId("editor-reset").click();
  else await page.getByTestId("editor-import").setInputFiles({
    name: filename, mimeType: "text/plain", buffer: Buffer.from(text),
  });
  await approve(page).click();
  await confirmation(page).waitFor({ state: "detached" });
}

for (const field of ["task-title", "editor-filename"]) {
  for (const result of ["canceled", "refused"]) {
    test(`a ${result} IME replacement preserves the ${field} selection and revision`, async () => {
      const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 740 } });
      try {
        const { page } = f;
        const title = field === "task-title";
        const draft = taskDraft([textItem("minutes", { filename: "旧稿.txt", revision: 7 })], "旧" + "a".repeat(251));
        await f.import(draft);
        const input = page.getByTestId(field);
        const original = title ? draft.title : draft.payload[0].filename;
        await input.focus();
        await input.evaluate(el => el.setSelectionRange(0, 1, "backward"));
        const ime = await page.context().newCDPSession(page);
        const compose = text => ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
        try {
          await compose("jy");
          assert.equal((await input.inputValue()).slice(0, 2), "jy");
          if (result === "canceled") await compose("");
          else {
            await ime.send("Input.insertText", { text: title ? "纪要" : "/" });
            await page.locator(title ? ".task-draft-notice[role=alert]" : ".editor-notice[role=alert]").waitFor();
          }
          assert.equal(await input.inputValue(), original);
          assert.deepEqual(await input.evaluate(el => [el === document.activeElement,
            el.selectionStart, el.selectionEnd, el.selectionDirection]), [true, 0, 1, "backward"]);
          assert.deepEqual(await f.export(), draft);
          await input.focus();
          await compose("x");
          await compose("xin");
          await ime.send("Input.insertText", { text: "新" });
        } finally { await ime.detach(); }
        const changed = "新" + original.slice(1);
        assert.deepEqual(await f.export(), title ? { ...draft, title: changed }
          : taskDraft([{ ...draft.payload[0], filename: changed, revision: 8 }], draft.title));
        await f.assertLocalOnly();
      } finally { await f.close(); }
    });
  }
}

for (const [earlier, newer] of [["append", "append"], ["replace", "replace"], ["draft", "draft"],
  ["append", "replace"], ["replace", "draft"], ["draft", "append"]]) {
  test(`a canceled second workspace chooser supersedes the first · ${earlier} then ${newer}`, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 740 } });
    try {
      const { page } = f;
      const draft = taskDraft([textItem("minutes", { text: "Reading group" })], "May");
      await f.import(draft);
      const pick = async which => {
        const wait = page.waitForEvent("filechooser");
        const button = which === "draft" ? page.locator('[data-testid="task-draft-import"] + button')
          : which === "append" ? page.getByTestId("task-text-import-open")
          : page.locator(".language-editor-buttons button").first();
        await button.tap();
        return wait;
      };
      const file = earlier === "draft" ? { name: "old.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(taskDraft([], "April"))) }
        : { name: "old.txt", mimeType: "text/plain", buffer: Buffer.from("April") };
      const pending = await pick(earlier);
      await (await pick(newer)).setFiles([]);
      await page.getByTestId("task-title").focus();
      await pending.setFiles(file);
      assert.equal(await confirmation(page).count(), 0, "the obsolete choice must not open a prompt");
      assert.ok(await page.getByTestId("task-title").evaluate(el => el === document.activeElement));
      assert.deepEqual(await f.export(), draft);
      await (await pick(earlier)).setFiles(file);
      await approve(page).tap();
      await confirmation(page).waitFor({ state: "detached" });
      const changed = await f.export();
      if (earlier === "draft") assert.deepEqual(changed, taskDraft([], "April"));
      else {
        assert.equal(changed.payload.length, earlier === "replace" ? 1 : 2);
        assert.equal(changed.payload.at(-1).text, "April");
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

for (const action of ["append", "replace"]) {
  test("a late text file picker cannot target a replacement · " + action, async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 740 } });
    try {
      const { page } = f;
      const draft = taskDraft([textItem("minutes", { text: "Meeting" })]);
      await f.import(draft);
      async function choose() {
        const pending = page.waitForEvent("filechooser");
        const button = action === "append" ? page.getByTestId("task-text-import-open")
          : page.locator(".language-editor-buttons button").first();
        await button.tap();
        return pending;
      }
      const old = await choose();
      if (action === "append") await f.import(draft);
      else await confirmReplacement(page, true);
      const expected = await f.export();
      const file = { name: "agenda.txt", mimeType: "text/plain", buffer: Buffer.from("April meeting") };
      await old.setFiles(file);
      assert.equal(await confirmation(page).count(), 0);
      assert.deepEqual(await f.export(), expected);
      await (await choose()).setFiles(file);
      await approve(page).click();
      await confirmation(page).waitFor({ state: "detached" });
      const current = await f.export();
      assert.equal(current.payload.length, action === "append" ? 2 : 1);
      assert.equal(current.payload.at(-1).text, "April meeting");
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

for (const [source, start, joined] of [
  ["A\rB\nC\r\nD", 3, "A\rBC\r\nD"],
  ["A\r\n\nB", 1, "A\nB"],
  ["A\r\nB", 1, "AB"],
]) {
  test("touch undo restores the selected line ending · " + JSON.stringify(source), async () => {
    const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 740 } });
    try {
      const item = textItem("minutes", { text: source });
      await f.import(taskDraft([item]));
      const field = f.page.getByTestId("editor-text");
      await field.evaluate((el, at) => { el.focus(); el.setSelectionRange(at, at + 1); }, start);
      for (const [key, text, revision] of [
        ["Backspace", joined, 2], ["ControlOrMeta+z", source, 3],
        ["ControlOrMeta+Shift+z", joined, 4], ["ControlOrMeta+z", source, 5],
      ]) {
        await field.press(key);
        assert.equal(await field.inputValue(), text.replace(/\r\n?/g, "\n"));
        assert.deepEqual((await f.export()).payload, [{ ...item, text, revision }]);
      }
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

test("a multiline replacement keeps its own style through touch undo and redo", async () => {
  const f = await setupTask(browser, { touch: true, viewport: { width: 360, height: 740 } });
  try {
    const item = textItem("minutes", { text: "A\r\nB\nC\rD" });
    await f.import(taskDraft([item]));
    const field = f.page.getByTestId("editor-text");
    await field.evaluate(el => { el.focus(); el.setSelectionRange(2, el.value.length); });
    await f.page.keyboard.insertText("X\nY\nZ");
    const check = async (text, revision) => assert.deepEqual((await f.export()).payload, [{ ...item, text, revision }]);
    await check("A\r\nX\r\nY\r\nZ", 2);
    await field.press("ControlOrMeta+z");
    await check(item.text, 3);
    await field.press("ControlOrMeta+Shift+z");
    await check("A\r\nX\r\nY\r\nZ", 4);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

for (const action of ["title", "filename", "body", "reset"]) {
  test("workspace undo history stops at explicit replacement · " + action, async () => {
    const f = await setupTask(browser, { touch: true });
    try {
      const field = f.page.getByTestId(action === "title" ? "task-title"
        : action === "filename" ? "editor-filename" : "editor-text");
      await f.import(taskDraft([textItem("minutes", { filename: "A", text: "A" })], "A"));
      await field.press("End");
      if (action === "reset") await field.press("Backspace");
      else await field.pressSequentially("B");
      const value = action === "reset" ? "" : "AB";
      assert.equal(await field.inputValue(), value);
      const before = await f.export();
      if (action === "title") await f.import(before);
      else await confirmReplacement(f.page, action === "reset", before.payload[0].filename, before.payload[0].text);
      const replaced = await f.export();
      assert.equal(replaced.payload[0].revision, before.payload[0].revision + Number(action !== "title"));
      await field.press("ControlOrMeta+z");
      assert.equal(await field.inputValue(), value);
      assert.deepEqual(await f.export(), replaced);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

for (const action of ["import", "reset"]) {
  test("Monaco undo history stops at explicit replacement · " + action, async () => {
    const f = await setupTask(browser);
    try {
      await f.add();
      const text = action === "reset" ? "" : "AB";
      await f.setSource("A");
      await f.page.evaluate(value => {
        const editor = window.monaco.editor.getEditors()[0];
        editor.executeEdits("typing", [{ range: editor.getModel().getFullModelRange(), text: value }]);
        editor.pushUndoStop();
      }, text);
      assert.ok(await f.page.evaluate(() => window.monaco.editor.getModels()[0].canUndo()));
      const before = await f.export();
      assert.equal(before.payload[0].text, text);
      await confirmReplacement(f.page, action === "reset", "minutes.txt", text);
      const replaced = await f.export();
      assert.equal(replaced.payload[0].revision, before.payload[0].revision + 1);
      assert.equal(replaced.payload[0].text, text);
      await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
      assert.deepEqual(await f.export(), replaced);
      assert.deepEqual(await f.page.evaluate(() => window.monaco.editor.getModels().map(m => [m.canUndo(), m.canRedo()])),
        [[false, false]]);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

for (const [label, source, edited] of [
  ["mixed", "甲\r乙\n丙\r\n末", "甲!\r乙\n丙\r\n末?"],
  ["CR", "A\rB\rC\rD", "A!\rB\rC\rD?"],
  ["CRLF", "A\r\nB\r\nC\r\nD", "A!\r\nB\r\nC\r\nD?"],
  ["draft prefix", "\uFEFF甲\r\n乙\n丙\r丁", "\uFEFF甲!\r\n乙\n丙\r丁?"],
]) {
  test("Monaco keeps untouched source bytes through a multi-cursor edit · " + label, async () => {
    const f = await setupTask(browser);
    try {
      const item = textItem("minutes", { text: source });
      await f.import(taskDraft([item]));
      await f.page.waitForFunction(() => window.monaco?.editor.getEditors().length === 1);
      assert.deepEqual((await f.export()).payload, [item]);
      await f.page.evaluate(() => {
        const editor = window.monaco.editor.getEditors()[0];
        editor.pushUndoStop();
        editor.executeEdits("typing", [[1, "!"], [4, "?"]].map(([line, text]) => {
          const end = editor.getModel().getLineMaxColumn(line);
          return { text, range: new window.monaco.Range(line, end, line, end) };
        }));
        editor.pushUndoStop();
      });
      async function check(text, revision) {
        assert.deepEqual((await f.export()).payload, [{ ...item, text, revision }]);
        const download = f.page.waitForEvent("download");
        await f.page.getByTestId("editor-download").click();
        const chunks = [];
        for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
        assert.deepEqual(Buffer.concat(chunks), Buffer.from(text));
      }
      await check(edited, 2);
      await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
      await check(source, 3);
      await f.page.evaluate(() => window.monaco.editor.getModels()[0].redo());
      await check(edited, 4);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  });
}

test("Monaco rejects an inconsistent line count without advancing the draft", async () => {
  const f = await setupTask(browser);
  try {
    const item = textItem("minutes", { text: "甲\r乙\n丙" });
    await f.import(taskDraft([item]));
    await f.page.waitForFunction(() => window.monaco?.editor.getEditors().length === 1);
    const initial = await f.source();
    // Simulate just one inconsistent read of a mixed document, not a normal Monaco event.
    await f.page.evaluate(() => {
      const editor = window.monaco.editor.getEditors()[0];
      const model = editor.getModel(), original = model.getValue;
      model.getValue = function (...args) { return original.apply(this, args) + model.getEOL() + "extra"; };
      try { editor.executeEdits("typing", [{ range: new window.monaco.Range(1, 2, 1, 2), text: "!" }]); }
      finally { model.getValue = original; }
    });
    assert.deepEqual((await f.export()).payload, [item]);
    assert.equal(await f.source(), initial);
    assert.equal(await f.page.locator(".editor-notice[role=alert]").count(), 1);
    await f.page.evaluate(() => window.monaco.editor.getEditors()[0].executeEdits("typing",
      [{ range: new window.monaco.Range(1, 2, 1, 2), text: "?" }]));
    assert.deepEqual((await f.export()).payload, [{ ...item, text: "甲?\r乙\n丙", revision: 2 }]);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("Monaco restores a removed separator when undo returns to an intermediate revision", async () => {
  const f = await setupTask(browser);
  try {
    const source = "甲\r乙\n丙\r\n末", edited = "甲!\r乙\n丙\r\n末", joined = "甲!\r乙丙\r\n末";
    const item = textItem("minutes", { text: source });
    await f.import(taskDraft([item]));
    await f.page.waitForFunction(() => window.monaco?.editor.getEditors().length === 1);
    async function edit(range, text) {
      await f.page.evaluate(({ range, text }) => {
        const editor = window.monaco.editor.getEditors()[0];
        editor.pushUndoStop();
        editor.executeEdits("typing", [{ range: new window.monaco.Range(...range), text }]);
        editor.pushUndoStop();
      }, { range, text });
    }
    await edit([1, 2, 1, 2], "!");
    await edit([2, 2, 3, 1], "");
    const check = async (text, revision) => assert.deepEqual((await f.export()).payload, [{ ...item, text, revision }]);
    await check(joined, 3);
    await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
    await check(edited, 4);
    await f.page.evaluate(() => window.monaco.editor.getModels()[0].redo());
    await check(joined, 5);
    await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
    await edit([3, 2, 4, 1], "");
    await check("甲!\r乙\n丙末", 7);
    await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
    await check(edited, 8);
    assert.equal(await f.page.evaluate(() => window.monaco.editor.getModels().length), 1);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("text imports safely bound supplementary filename characters without rejecting valid content", { timeout: 60000 }, async () => {
  const f = await setupTask(browser);
  try {
    await f.add();
    const cases = [
      { filename: `${"a".repeat(127)}😀.txt`, bounded: "a".repeat(127), text: "Exact imported text: 中文 ☕\r\n" },
      { filename: `${"a".repeat(126)}😀.txt`, bounded: `${"a".repeat(126)}😀`, text: "The complete final character remains.\n" },
    ];
    for (const { filename, bounded, text } of cases) {
      const before = await f.export();
      await f.page.getByTestId("editor-import").setInputFiles({
        name: filename, mimeType: "text/plain", buffer: Buffer.from(text),
      });
      await confirmation(f.page).waitFor();
      await approve(f.page).click();
      await f.page.waitForFunction(() => !document.querySelector(".safety-dialog")
        || Boolean(document.querySelector(".safety-dialog [role=alert]")));
      const failure = confirmation(f.page).getByRole("alert");
      assert.equal(await failure.count(), 0, "a valid filename must not cause the content import to fail");
      await confirmation(f.page).waitFor({ state: "detached" });
      await f.current({ filename: bounded, language: "plaintext", text });
      const exported = await f.export();
      assert.deepEqual(exported.payload, [{
        ...before.payload[0], revision: before.payload[0].revision + 1,
        filename: bounded, language: "plaintext", text,
      }]);
      const pending = f.page.waitForEvent("download");
      await f.page.getByTestId("editor-download").click();
      const download = await pending, chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      // Chromium may add the Blob's .txt extension after truncation removed the original extension.
      assert.ok([bounded, `${bounded}.txt`].includes(download.suggestedFilename()));
      assert.deepEqual(Buffer.concat(chunks), Buffer.from(text));
    }
    await f.assertLocalOnly();
  } finally { await f.close(); }
});
