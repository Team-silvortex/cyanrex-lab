import assert from "node:assert/strict";
import { baseUrl, engineUrl, setupWorkspace } from "./workspaceBrowser.mjs";

export { baseUrl, engineUrl };
export const confirmation = page => page.getByRole("dialog", { name: "确认操作", exact: true });
export const approve = page => confirmation(page).getByRole("button", { name: /^确认/ });
export const textItem = (id, overrides = {}) => ({
  id, revision: 1, kind: "text", filename: "untitled.txt", language: "plaintext", text: "", ...overrides,
});
export const taskDraft = (payload = [], title = "") => ({ format: "cyanrex.task-draft", version: 1, title, payload });

export async function setupTask(browser, { path = "/tasks/new", uiBaseUrl = baseUrl, ...options } = {}) {
  const workspace = await setupWorkspace(browser, { ...options, uiBaseUrl });
  const { page } = workspace;
  try {
    await page.goto(`${uiBaseUrl}${path}`);
    await page.getByTestId("task-title").waitFor();
    const items = page.getByTestId("task-payload-list").locator("button[data-payload-id]");
    const fixture = {
      ...workspace, items,
      ids: () => items.evaluateAll(buttons => buttons.map(button => button.dataset.payloadId)),
      item: id => page.getByTestId("task-payload-list").locator(`button[data-payload-id=${JSON.stringify(id)}]`),
      source: () => page.evaluate(() => window.monaco.editor.getModels()[0]?.getValue()),
      async add() {
        const before = await fixture.ids();
        await page.getByTestId("task-payload-add").click();
        await page.waitForFunction(count => document.querySelectorAll('[data-testid="task-payload-list"] button[data-payload-id]').length === count, before.length + 1);
        await page.locator(".monaco-editor").waitFor();
        await page.waitForFunction(() => window.monaco?.editor.getModels().length === 1);
        const id = (await fixture.ids()).find(value => !before.includes(value));
        assert.ok(id, "adding text creates a fresh payload identity");
        return id;
      },
      async setSource(text) {
        await page.evaluate(value => {
          const editor = window.monaco.editor.getEditors()[0];
          editor.setValue(value);
          editor.setPosition(editor.getModel().getPositionAt(value.length));
        }, text);
        await page.waitForFunction(value => window.monaco.editor.getModels()[0]?.getValue() === value, text);
      },
      async language(language) {
        await page.getByTestId("language-select").selectOption(language);
        await page.waitForFunction(value => window.monaco.editor.getModels()[0]?.getLanguageId() === value, language);
      },
      async current({ filename, language, text }) {
        await page.waitForFunction(expected => {
          const model = window.monaco?.editor.getModels()[0];
          return model?.getValue() === expected.text && model.getLanguageId() === expected.language
            && document.querySelector('[data-testid="editor-filename"]')?.value === expected.filename;
        }, { filename, language, text });
        assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 1);
      },
      async export() {
        const button = page.getByTestId("task-draft-export");
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          options.touch ? button.tap() : button.click(),
        ]);
        const chunks = [];
        for await (const chunk of await download.createReadStream()) chunks.push(chunk);
        assert.match(download.suggestedFilename(), /\.json$/i);
        return JSON.parse(Buffer.concat(chunks).toString("utf8"));
      },
      async chooseImport(value) {
        const buffer = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
        await page.getByTestId("task-draft-import").setInputFiles({ name: "task-fixture.json", mimeType: "application/json", buffer });
      },
      async import(value) {
        await fixture.chooseImport(value);
        await confirmation(page).waitFor();
        await approve(page).click();
        await confirmation(page).waitFor({ state: "detached" });
      },
      async rejectImport(value) {
        await fixture.chooseImport(value);
        await confirmation(page).waitFor();
        await approve(page).click();
        await confirmation(page).getByRole("alert").waitFor();
        await confirmation(page).getByRole("button", { name: "关闭", exact: true }).click();
        await confirmation(page).waitFor({ state: "detached" });
      },
    };
    return fixture;
  } catch (error) { await workspace.close(); throw error; }
}

export async function waitForErrors(page, expected) {
  await page.waitForFunction(value => {
    const monaco = window.monaco, model = monaco.editor.getModels()[0];
    return monaco.editor.getModelMarkers({ resource: model.uri })
      .some(marker => marker.severity === monaco.MarkerSeverity.Error) === value;
  }, expected);
}

async function whilePending(page, held, begin, act) {
  try {
    await begin();
    await page.waitForFunction(state => Boolean(state.release), held);
    await act();
    await held.evaluate(state => state.release());
  } finally {
    await held.evaluate(state => state.restore());
    await held.dispose();
  }
}

export async function duringInputRead(f, format, input, act) {
  // Delay one actual local read, leaving the native result, parser and UI intact.
  const held = await f.page.evaluateHandle(() => {
    const read = FileReader.prototype.readAsArrayBuffer;
    const state = { release: null, restore() { FileReader.prototype.readAsArrayBuffer = read; } };
    FileReader.prototype.readAsArrayBuffer = function (file) {
      if (file.name !== "input.json") return read.call(this, file);
      state.restore();
      state.release = () => new Promise(resolve => {
        this.addEventListener("loadend", () => requestAnimationFrame(() => resolve()), { once: true });
        read.call(this, file);
      });
    };
    return state;
  });
  await whilePending(f.page, held, () => f.choose(format, input), act);
}

export async function duringManifestHash(f, bytes, act) {
  const held = await f.page.evaluateHandle(() => {
    const subtle = crypto.subtle, digest = subtle.digest;
    const state = { release: null, restore() { delete subtle.digest; } };
    subtle.digest = function (...args) {
      state.restore();
      return new Promise(resolve => {
        state.release = async () => {
          resolve(await digest.apply(subtle, args));
          await new Promise(requestAnimationFrame);
        };
      });
    };
    return state;
  });
  await whilePending(f.page, held, () => f.check(bytes), act);
}
