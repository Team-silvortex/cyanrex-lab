import assert from "node:assert/strict";
import { setupTask, taskDraft, textItem, confirmation, approve } from "./taskPayloadEditorBrowser.mjs";

export const original = taskDraft([textItem("old", { filename: "kept.txt", revision: 7, text: "Keep my text." })], "Existing draft");
export const privateValues = /private-check-label|private-evidence-directory|private_new_stage|private-follow-up/;

export async function catalogWorkspace(browser, t, touch = false) {
  const f = await setupTask(browser, touch ? { touch, viewport: { width: 390, height: 844 } } : {});
  t.after(async () => {
    try { await f.assertLocalOnly(); } finally { await f.close(); }
  });
  const { page } = f;
  const press = button => touch ? button.tap() : button.click();
  const dialog = confirmation(page);
  async function pick(button, name, buffer) {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), press(button)]);
    assert.equal(picker.isMultiple(), false);
    await picker.setFiles({ name, mimeType: "application/json", buffer });
  }
  async function choose(format, buffer) {
    const button = page.getByTestId("task-payload-import-" + format);
    if (!await button.isVisible()) await press(page.getByTestId("task-payload-import-toggle"));
    await pick(button, "input.json", buffer);
  }
  async function review(format, buffer, expected) {
    await choose(format, buffer);
    await dialog.waitFor();
    const preview = await dialog.innerText();
    assert.ok(preview.includes(expected.title));
    for (const item of expected.payload) {
      assert.ok(preview.includes(item.filename));
      assert.ok(preview.includes(item.text), "preview includes the full text of " + item.filename);
    }
    assert.doesNotMatch(await dialog.textContent(), privateValues);
    assert.equal(await page.getByTestId("task-title").inputValue(), original.title);
    assert.deepEqual(await f.ids(), ["old"]);
  }
  async function confirm() {
    await press(approve(page));
    await dialog.waitFor({ state: "detached" });
  }
  async function reopen(expected) {
    const exported = await f.export();
    assert.deepEqual(exported, expected);
    await press(page.getByTestId("task-draft-reset"));
    await confirm();
    assert.deepEqual(await f.ids(), []);
    await f.chooseImport(exported);
    await confirm();
    assert.deepEqual(await f.export(), expected);
  }
  await f.import(original);
  return { ...f, press, pick, choose, review, confirm, reopen };
}
