import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { by, draftFile, firstSave, launch, more, pickDraft, unlock } from "./offlineDraft.mjs";

// Only temporary offline HTML and synthetic Chromium IME input. No Engine or worker.
export function registerDraftCompositionTests() {
  for (const field of ["title", "body"]) {
    test(`oversized IME commit preserves the saved ${field} instead of the preedit`, { timeout: 30000 },
      t => checkRejectedComposition(t, field));
  }
  test("IME cancellation and undo preserve mixed line endings and revisions", { timeout: 30000 }, checkCompositionHistory);
  test("IME completion stays with its field through blur and item selection", { timeout: 30000 }, checkCompositionOwner);
}

async function checkRejectedComposition(t, name) {
  const f = await launch(t, true), page = await f.restart();
  const field = by(page, name), limit = name === "title" ? 256 : 256 * 1024;
  const source = "旧" + "a".repeat(limit - 5);
  await field.fill(source);
  await firstSave(page);
  const ime = await page.context().newCDPSession(page);
  try {
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(0, 1, "backward"));
    // A short phonetic preview fits. The two-character conversion exceeds the limit.
    await ime.send("Input.imeSetComposition", { text: "jy", selectionStart: 2, selectionEnd: 2 });
    assert.equal((await field.inputValue()).slice(0, 3), "jya");
    await ime.send("Input.insertText", { text: "纪要" });
    await page.getByRole("alert").filter({ hasText: "256" }).waitFor();
    assert.equal((await field.inputValue()).slice(0, 2), "旧a");
    assert.ok((await field.inputValue()) === source);
    assert.equal(await by(page, "saved").getAttribute("data-revision"), "1");
    assert.deepEqual(await field.evaluate(el => [
      document.activeElement === el, el.selectionStart, el.selectionEnd, el.selectionDirection,
    ]), [true, 0, 1, "backward"]);
    await ime.send("Input.imeSetComposition", { text: "xinzeng", selectionStart: 7, selectionEnd: 7 });
    await ime.send("Input.insertText", { text: "新" });
    assert.equal(await page.getByRole("alert").count(), 0);
    await by(page, "save").click();
    await by(page, "saved").waitFor();
  } finally { await ime.detach(); }
  const reopened = await f.restart();
  await unlock(reopened);
  assert.ok((await by(reopened, name).inputValue()) === "新" + source.slice(1));
}

async function checkCompositionHistory(t) {
  const f = await launch(t, true), page = await f.restart();
  const text = "读\r\n书\r会\n尾";
  await (await pickDraft(page)).setFiles(draftFile(text));
  await by(page, "confirm").tap();
  await firstSave(page);
  const field = by(page, "body");
  const ime = await page.context().newCDPSession(page);
  const compose = text => ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  try {
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(2, 5));
    await compose("quxiao");
    await compose("");
    assert.equal(await field.inputValue(), "读\n书\n会\n尾");
    assert.ok(await by(page, "save").isDisabled());
    await compose("h");
    await compose("hui");
    await ime.send("Input.insertText", { text: "绘" });
    await field.evaluate(el => el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" })));
    assert.equal(await field.inputValue(), "读\n绘\n尾");
    await field.press("ControlOrMeta+z");
    assert.equal(await field.inputValue(), "读\n书\n会\n尾");
  } finally { await ime.detach(); }
  await more(page, "export");
  const transfer = page.waitForEvent("download");
  await by(page, "confirm").tap();
  const copy = JSON.parse(await readFile(await (await transfer).path(), "utf8"));
  assert.equal(copy.payload[0].text, text);
  assert.equal(copy.payload[0].revision, 3, "only the commit and undo change the revision");
}

async function checkCompositionOwner(t) {
  const f = await launch(t, true), page = await f.restart();
  const draft = JSON.parse(draftFile("一").buffer);
  draft.payload.push({ ...draft.payload[0], id: "second", filename: "next.txt", text: "二" });
  await (await pickDraft(page)).setFiles({ ...draftFile(""), buffer: Buffer.from(JSON.stringify(draft)) });
  await by(page, "confirm").tap();
  const body = by(page, "body"), items = by(page, "items");
  const ime = await page.context().newCDPSession(page);
  try {
    await body.press("End");
    await ime.send("Input.imeSetComposition", { text: "号", selectionStart: 1, selectionEnd: 1 });
    await items.focus(); // Chromium commits the conversion when the user moves focus.
    assert.equal(await body.inputValue(), "一号");
    await items.selectOption("second");
    assert.equal(await body.inputValue(), "二");
    await body.press("End");
    await ime.send("Input.imeSetComposition", { text: "wei", selectionStart: 3, selectionEnd: 3 });
    const oldField = await body.elementHandle();
    // A queued selection can replace the control before a conversion has finished.
    await items.selectOption("minutes");
    await oldField.evaluate(el => el.dispatchEvent(new CompositionEvent("compositionend", { data: "尾", bubbles: true })));
    assert.equal(await body.inputValue(), "一号");
    await items.selectOption("second");
    assert.equal(await body.inputValue(), "二");
    await body.press("End");
    await page.keyboard.insertText("号");
    assert.equal(await body.inputValue(), "二号");
  } finally { await ime.detach(); }
}
