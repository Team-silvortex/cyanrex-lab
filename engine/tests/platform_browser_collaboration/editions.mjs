import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {bookmarkServer, browserProfile} from "../../../frontend/tests/helpers/personalBrowser.mjs";
import {thirdEdition} from "../../../scripts/tests/helpers/thirdEdition.mjs";

// In the combined gate the workspace file chooser receives the exact file
// exported by a different, offline browser. Never use the author profile to log in.
export async function prepareEditions(t, directory) {
  const editor = "/personal/draft.html", worker = "/personal/offline.js";
  const by = (page, name) => page.getByTestId("personal-" + name);
  const phrase = "temporary offline minutes fixture";
  const fourth = "Private fourth edition\nBudget: 9,500\nCopy: Sunday";
  const { site, stop } = await bookmarkServer(t, editor, worker);
  const { launch } = await browserProfile(t);
  const bookmark = site + editor + "#en";
  const initial = await (await launch()).newPage();
  await initial.goto(bookmark);
  await initial.locator('[data-testid="personal-availability"][data-state="ready"]').waitFor();
  await stop();

  async function offline() {
    const page = await (await launch(true)).newPage();
    assert.equal((await page.goto(bookmark)).fromServiceWorker(), true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    return page;
  }
  const page = await offline();
  const draft = { format: "cyanrex.task-draft", version: 1, title: "Private author title", payload: [
    { id: "minutes", revision: 1, kind: "text", filename: thirdEdition.filename,
      language: thirdEdition.language, text: "First private draft" },
  ] };
  await by(page, "more").click();
  await by(page, "import").setInputFiles({ name: "minutes.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(draft)) });
  await by(page, "confirm").click();
  await by(page, "save").click();
  await by(page, "key").fill(phrase);
  await by(page, "repeat").fill(phrase);
  await by(page, "confirm").click();
  await page.locator('[data-testid="personal-saved"][data-revision="1"]').waitFor();
  async function revise(revision, value) {
    await by(page, "body").fill(value);
    await by(page, "save").click();
    await page.locator('[data-testid="personal-saved"][data-revision="' + revision + '"]').waitFor();
  }
  await revise(2, "Second private draft");
  await revise(3, thirdEdition.text);
  await by(page, "more").click();
  await by(page, "handoff").click();
  assert.equal(await by(page, "copy-preview").textContent(), thirdEdition.text);
  const [download] = await Promise.all([page.waitForEvent("download"), by(page, "confirm").click()]);
  assert.equal(download.suggestedFilename(), "cyanrex-handoff-r3.json");
  const file = join(directory, download.suggestedFilename());
  await download.saveAs(file);
  await revise(4, fourth);
  assert.deepEqual(await readFile(file), Buffer.from(JSON.stringify(thirdEdition)));
  await page.context().close();
  return {
    file,
    async checkPrivateEdition() {
      const reopened = await offline();
      await by(reopened, "key").fill(phrase);
      await by(reopened, "unlock").click();
      await reopened.locator('[data-testid="personal-saved"][data-revision="4"]').waitFor();
      assert.equal(await by(reopened, "body").inputValue(), fourth);
      assert.deepEqual(await readFile(file), Buffer.from(JSON.stringify(thirdEdition)));
      await reopened.context().close();
    },
  };
}
