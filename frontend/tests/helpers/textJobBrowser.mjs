import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { confirmation } from "./taskPayloadEditorBrowser.mjs";

// Both synthetic responses and the opt-in local model go through the same visible controls.
export function textJobControls(page, { touch = false, instruction, text }) {
  const request = confirmation(page);
  const result = page.getByRole("dialog", { name: "追加为新文本", exact: true });
  const dialog = request.or(result);
  const press = button => touch ? button.tap() : button.click();
  const control = name => page.getByTestId("text-job-" + name);
  const panel = page.getByTestId("text-job");
  const confirm = async () => {
    await press(dialog.getByRole("button", { name: /^确认/ }));
    await dialog.waitFor({ state: "detached" });
  };
  const cancel = async () => { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" }); };
  const review = async () => {
    await control("instruction").fill(instruction);
    await press(control("export"));
    await request.waitFor();
    assert.deepEqual(await dialog.locator("pre").allTextContents(), [instruction, text]);
    assert.doesNotMatch(await dialog.innerText(), /not part of|private title|MODEL-result/);
  };
  const download = async () => {
    await review();
    const [file] = await Promise.all([page.waitForEvent("download"), confirm()]);
    const job = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.deepEqual(job, { format: "cyanrex.text-request", version: 1, id: job.id, text, instruction });
    assert.match(job.id, /^[a-f0-9]{32}$/);
    assert.equal(file.suggestedFilename(), "cyanrex-request-" + job.id + ".json");
    await control("import").waitFor();
    assert.ok((await panel.innerText()).includes(file.suggestedFilename()));
    return job;
  };
  const chooseFile = async file => {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), press(control("import"))]);
    assert.equal(picker.isMultiple(), false);
    await picker.setFiles(file);
  };
  return { press, control, panel, dialog, confirm, cancel, review, download, chooseFile };
}
