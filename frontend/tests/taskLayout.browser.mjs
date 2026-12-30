import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { registerHooks } from "node:module";
import { approve, confirmation, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

const localeRoot = new URL("../src/i18n/", import.meta.url).href;
const resolver = registerHooks({ resolve(specifier, context, next) {
  return context.parentURL?.startsWith(localeRoot) && specifier.startsWith(".")
    && !/\.[cm]?[jt]sx?$/.test(specifier)
    ? next(new URL(`${specifier}.ts`, context.parentURL).href, context) : next(specifier, context);
} });
let translations;
try { ({ translations } = await import("../src/i18n/translations.ts")); }
finally { resolver.deregister(); }
const translated = (locale, key) => {
  const value = key.split(".").reduce((dict, part) => dict?.[part], translations[locale]);
  assert.equal(typeof value, "string", `${locale}.${key} is explicit, not fallback`);
  return value;
};

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

function layoutTest(name, body, options) {
  test(name, { timeout: 90000 }, async () => {
    const f = await setupTask(browser, options);
    let failure;
    const record = error => { failure = failure ? new AggregateError([failure, error], "Layout behavior and cleanup failed") : error; };
    try { await body(f); } catch (error) { record(error); }
    finally {
      try { await f.assertLocalOnly(); } catch (error) { record(error); }
      finally { try { await f.close(); } catch (error) { record(error); } }
    }
    if (failure) throw failure;
  });
}
const sourceSurface = page => page.locator(".language-editor-surface");
async function box(locator, label) {
  const value = await locator.boundingBox();
  assert.ok(value && value.width > 0 && value.height > 0, `${label} has actual nonzero geometry`);
  return value;
}
async function layoutReady(page) {
  await page.waitForFunction(() => {
    const surface = document.querySelector(".language-editor-surface");
    const editor = window.monaco?.editor.getEditors()[0];
    return surface && editor && editor.getLayoutInfo().width > 0
      && Math.abs(editor.getLayoutInfo().width - surface.clientWidth) <= 2;
  });
}
async function fitAndHit(page, locator, label) {
  await locator.scrollIntoViewIfNeeded();
  const actual = await locator.evaluate(element => {
    const r = element.getBoundingClientRect();
    return { x: r.x, right: r.right, height: r.height, width: r.width, viewport: innerWidth,
      hit: element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
  });
  assert.ok(actual.width > 0 && actual.height >= 40, `${label} is at least 40px high`);
  assert.ok(actual.x >= 0 && actual.right <= actual.viewport + 1, `${label} fits horizontally`);
  assert.equal(actual.hit, true, `${label} center is not clipped or covered`);
}

const phone = { width: 360, height: 760 };
const touchscreen = { touch: true, viewport: phone };
async function visibleWithoutScroll(field) {
  // A scroll from the test itself would mask a field lost behind the landscape IME.
  await field.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return field.evaluate(node => {
    const r = node.getBoundingClientRect(), x = r.left + r.width / 2;
    return r.height >= 72 && r.top >= 0 && r.bottom <= innerHeight + 1
      && [r.top + 3, r.bottom - 3].every(y => document.elementFromPoint(x, y) === node);
  });
}

layoutTest("tapping add on a phone reveals the editor without opening the keyboard or changing the draft", async f => {
  const { page } = f;
  await page.getByTestId("task-payload-add").tap();
  const body = page.getByTestId("editor-text");
  assert.equal(await visibleWithoutScroll(body), true);
  assert.equal(await body.evaluate(node => node === document.activeElement), false);
  assert.deepEqual((await f.export()).payload, [textItem((await f.ids())[0])]);
}, touchscreen);

layoutTest("touch drafts use native composition, survive a shorter viewport and load Monaco only on demand", async f => {
  const { page } = f;
  const monaco = [];
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/monaco/")) monaco.push(request.url()); });
  await page.getByTestId("task-payload-add").tap();
  const body = page.getByTestId("editor-text");
  await body.waitFor();
  assert.equal(await body.getAttribute("aria-label"), translated("zh-CN", "editor.touchText"));
  await body.tap();
  const ime = await page.context().newCDPSession(page);
  try {
    await ime.send("Input.imeSetComposition", { text: "gong", selectionStart: 4, selectionEnd: 4 });
    await ime.send("Input.insertText", { text: "共创" });
  } finally { await ime.detach(); }
  assert.equal(await body.inputValue(), "共创");
  for (const viewport of [{ width: 360, height: 305 }, { width: 740, height: 240 },
    { width: 802, height: 121 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    assert.equal(await visibleWithoutScroll(body), true, JSON.stringify(viewport));
    assert.equal(await body.evaluate(node => document.activeElement === node), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await page.keyboard.insertText("\n두 번째 줄 📝");
  const draft = await f.export();
  assert.equal(draft.payload[0].text, "共创\n두 번째 줄 📝");
  assert.deepEqual(monaco, []);
  const toggle = page.getByTestId("editor-switch");
  await toggle.tap();
  await f.current(draft.payload[0]);
  assert.ok(monaco.length > 0);
  await f.setSource("改过的正文");
  await toggle.tap();
  await body.waitFor();
  assert.equal(await body.inputValue(), "改过的正文");
  assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 0);
  assert.deepEqual((await f.export()).payload, [{ ...draft.payload[0], text: "改过的正文", revision: draft.payload[0].revision + 1 }]);
}, touchscreen);

for (const action of ["cancel", "exceed the byte limit"]) {
  layoutTest(`touch edits that ${action} discard only the IME preview`, async f => {
    const { page } = f;
    await page.getByTestId("task-payload-add").tap();
    const body = page.getByTestId("editor-text");
    const source = action === "cancel" ? "旧稿\n第二段" : "旧" + "a".repeat(256 * 1024 - 5);
    await body.fill(source);
    const [original] = (await f.export()).payload;
    assert.ok(original.text === source);
    await body.focus();
    await body.evaluate(node => node.setSelectionRange(0, 1, "backward"));
    const ime = await page.context().newCDPSession(page);
    const compose = text => ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    try {
      await compose("jy");
      assert.equal((await body.inputValue()).slice(0, 2), "jy");
      if (action === "cancel") await compose("");
      else {
        await ime.send("Input.insertText", { text: "纪要" });
        await page.locator(".editor-notice[role=alert]").waitFor();
      }
      assert.ok((await body.inputValue()) === source, "the original selection survives");
      assert.deepEqual(await body.evaluate(node => [node === document.activeElement,
        node.selectionStart, node.selectionEnd, node.selectionDirection]), [true, 0, 1, "backward"]);
      const [unchanged] = (await f.export()).payload;
      assert.ok(unchanged.text === source);
      assert.equal(unchanged.revision, original.revision);
      await body.focus();
      await compose("x");
      await compose("xin");
      await ime.send("Input.insertText", { text: "新" });
      assert.equal(await page.locator(".editor-notice[role=alert]").count(), 0);
      const [converted] = (await f.export()).payload;
      assert.ok(converted.text === "新" + source.slice(1));
      assert.equal(converted.revision, original.revision + 1, "one conversion makes one revision");
    } finally { await ime.detach(); }
  }, touchscreen);
}

layoutTest("touch input keeps a draft across all six locales and a stalled Monaco startup", async f => {
  const { page } = f;
  await page.getByTestId("task-payload-add").tap();
  const body = page.getByTestId("editor-text"), toggle = page.getByTestId("editor-switch");
  await body.fill("小组纪要 📝");
  const initial = await f.export();
  for (const locale of interfaceLocales) {
    const menu = page.locator(".menu-toggle");
    await menu.tap();
    await page.locator(".sidebar-footer select").selectOption(locale);
    await page.waitForFunction(value => document.documentElement.lang === value, locale);
    await menu.tap();
    assert.equal(await body.getAttribute("aria-label"), translated(locale, "editor.touchText"));
    assert.equal(await toggle.innerText(), translated(locale, "editor.useMonaco"));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await fitAndHit(page, toggle, locale);
  }
  let release;
  const stalled = new Promise(resolve => { release = resolve; });
  await page.route("**/monaco/vs/loader.js", async route => { await stalled; await route.continue(); });
  try {
    const loading = page.waitForRequest("**/monaco/vs/loader.js");
    await toggle.tap();
    await loading;
    assert.equal(await toggle.innerText(), translated("zh-CN", "editor.useTouch"));
    await toggle.tap();
    assert.equal(await body.inputValue(), initial.payload[0].text);
    assert.deepEqual(await f.export(), initial);
    await body.fill("继续输入");
  } finally { release(); }
  await page.waitForFunction(() => Boolean(window.monaco?.editor));
  assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 0);
  assert.equal(await body.inputValue(), "继续输入");
  assert.equal((await f.export()).payload[0].text, "继续输入");
}, { touch: true, viewport: { width: 320, height: 800 } });

layoutTest("touch file operations confirm replacement, keep mixed line endings and reject oversized edits", async f => {
  const { page } = f;
  const pick = async (button, text, multiple = false) => {
    const chooser = page.waitForEvent("filechooser");
    await button.tap();
    const picker = await chooser;
    assert.equal(picker.isMultiple(), multiple);
    // Chrome on Android may request camera access for an unrestricted file picker.
    const input = picker.element();
    const accept = await input.getAttribute("accept");
    assert.ok(accept?.split(",").includes("text/*"), "both actions must request text files");
    assert.equal(accept, await page.getByTestId("task-text-import").getAttribute("accept"));
    assert.doesNotMatch(accept, /\*\/\*|(?:image|audio|video)\//i);
    assert.equal(await input.getAttribute("capture"), null);
    await picker.setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
    await confirmation(page).waitFor();
  };
  await pick(page.getByTestId("task-text-import-open"), "第一行\r\n第二行\r末尾\n", true);
  await approve(page).tap();
  const body = page.getByTestId("editor-text");
  await body.waitFor();
  await body.tap();
  await body.evaluate(node => node.setSelectionRange(4, 7));
  await page.keyboard.insertText(" новая ");
  const raw = "第一行\r\n новая \r末尾\n";
  const accepted = await f.export();
  assert.equal(accepted.payload[0].text, raw);
  await body.fill("大".repeat(90000));
  await page.locator(".editor-notice[role=alert]").waitFor();
  assert.equal(await body.inputValue(), raw.replace(/\r\n?/g, "\n"));
  await page.getByTestId("task-payload-add").tap();
  assert.equal(await body.inputValue(), "");
  await f.items.first().tap();
  const replace = page.locator(".language-editor-buttons button").first();
  await pick(replace, "替换");
  await confirmation(page).getByRole("button", { name: "取消", exact: true }).tap();
  assert.deepEqual((await f.export()).payload[0], accepted.payload[0]);
  const pending = page.waitForEvent("download");
  await page.getByTestId("editor-download").tap();
  const download = await pending, chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.equal(download.suggestedFilename(), "notes.txt");
  assert.equal(Buffer.concat(chunks).toString("utf8"), raw);
  await body.tap();
  await body.evaluate(node => {
    const start = node.value.indexOf("末尾");
    node.setSelectionRange(start, start + 2);
  });
  await page.keyboard.press("Backspace");
  assert.equal(await body.inputValue(), "第一行\n новая \n\n");
  assert.equal((await f.export()).payload[0].text, "第一行\r\n новая \r\n\n");
  await pick(replace, "替换");
  await approve(page).tap();
  await confirmation(page).waitFor({ state: "detached" });
  assert.equal(await body.inputValue(), "替换");
  await page.getByTestId("editor-reset").tap();
  await approve(page).tap();
  await confirmation(page).waitFor({ state: "detached" });
  assert.equal(await body.inputValue(), "");
}, touchscreen);

layoutTest("a refused touch paste keeps the selection for the next replacement", async f => {
  const { page } = f;
  await page.getByTestId("task-payload-add").tap();
  const body = page.getByTestId("editor-text");
  await body.fill("开会前\n待定\n会议结束");
  await page.setViewportSize({ width: 360, height: 305 });
  assert.ok(await visibleWithoutScroll(body));
  await body.evaluate(node => {
    node.scrollIntoView({ block: "end" });
    node.setSelectionRange(4, 6, "backward");
  });
  await page.keyboard.insertText("大".repeat(90000));
  const notice = page.locator(".editor-notice[role=alert]");
  await notice.waitFor();
  assert.ok(await notice.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.top >= -1 && r.bottom <= innerHeight + 1;
  }), "visible size warning");
  assert.equal(await body.inputValue(), "开会前\n待定\n会议结束");
  assert.deepEqual(await body.evaluate(node => [node.selectionStart, node.selectionEnd, node.selectionDirection]),
    [4, 6, "backward"]);
  await page.keyboard.insertText("小组讨论");
  assert.equal((await f.export()).payload[0].text, "开会前\n小组讨论\n会议结束");
}, touchscreen);

async function seed(f, overrides = {}, title = "Layout task") {
  const item = textItem("layout_owned_text", { revision: 7, filename: "kept.ts", language: "typescript",
    text: "const count: number = 7;\n", ...overrides });
  const draft = taskDraft([item], title);
  await f.import(draft); await f.current(item); await layoutReady(f.page);
  return draft;
}
async function remember(page) {
  const model = await page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  let editor;
  try {
    editor = await page.evaluateHandle(() => window.monaco.editor.getEditors()[0]);
    const initial = await model.evaluate(value => ({ uri: value.uri.toString(), version: value.getVersionId(),
      text: value.getValue(), language: value.getLanguageId(), undo: value.canUndo() }));
    const sameOwner = async () => {
      assert.equal(await model.evaluate(value => !value.isDisposed() && value === window.monaco.editor.getModels()[0]), true);
      assert.equal(await editor.evaluate(value => value === window.monaco.editor.getEditors()[0]), true);
      assert.equal(await model.evaluate(value => value.uri.toString()), initial.uri);
      assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 1);
    };
    return {
      sameOwner,
      async unchanged() {
        await sameOwner();
        assert.deepEqual(await model.evaluate(value => ({ uri: value.uri.toString(), version: value.getVersionId(),
          text: value.getValue(), language: value.getLanguageId(), undo: value.canUndo() })), initial);
      },
      async close() { try { await editor.dispose(); } finally { await model.dispose(); } },
    };
  } catch (error) { await editor?.dispose(); await model.dispose(); throw error; }
}

// Watch just the controlled inputs during a single edit. Always restore React's own descriptors.
function unrelatedInputReads(page, target) {
  return page.evaluate(async target => {
    const counts = {};
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const originals = ["editor-filename", "lese-title"].map(id => {
      const field = document.querySelector('[data-testid="' + id + '"]');
      const descriptor = Object.getOwnPropertyDescriptor(field, "value");
      const base = descriptor ?? native;
      counts[id] = 0;
      Object.defineProperty(field, "value", { ...base, get() { counts[id]++; return base.get.call(this); } });
      return () => descriptor ? Object.defineProperty(field, "value", descriptor) : delete field.value;
    });
    try {
      if (target === "title") {
        const title = document.querySelector('[data-testid="task-title"]');
        native.set.call(title, "Updated");
        title.dispatchEvent(new Event("input", { bubbles: true }));
      } else {
        const editor = window.monaco.editor.getEditors()[0];
        editor.executeEdits("typing", [{ range: editor.getModel().getFullModelRange(), text: "new text" }]);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      return counts;
    } finally { for (const restore of originals) restore(); }
  }, target);
}

layoutTest("body edits leave filename and draft agent fields alone without losing the latest revision", async f => {
  const id = await f.add();
  await layoutReady(f.page);
  const reads = await unrelatedInputReads(f.page, "body");
  await f.page.getByTestId("editor-filename").fill("notes.txt");
  await f.language("markdown");
  assert.deepEqual((await f.export()).payload, [
    textItem(id, { filename: "notes.txt", language: "markdown", text: "new text", revision: 4 }),
  ]);
  assert.deepEqual(reads, { "editor-filename": 0, "lese-title": 0 });
});

layoutTest("body edits leave the import control alone and download still uses the latest text", async f => {
  const id = await f.add();
  await layoutReady(f.page);
  const rewrites = await f.page.getByTestId("editor-import").evaluate(async input => {
    let writes = 0;
    const observer = new MutationObserver(entries => { writes += entries.length; });
    observer.observe(input, { attributeFilter: ["type", "name"] });
    try {
      const editor = window.monaco.editor.getEditors()[0];
      editor.executeEdits("typing", [{ range: editor.getModel().getFullModelRange(), text: "latest text" }]);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return writes;
    } finally { observer.disconnect(); }
  });
  const pending = f.page.waitForEvent("download");
  await f.page.getByTestId("editor-download").click();
  const download = await pending, chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString("utf8"), "latest text");
  assert.deepEqual((await f.export()).payload, [textItem(id, { text: "latest text", revision: 2 })]);
  assert.equal(rewrites, 0, "body edits must not rewrite the file input attributes");
});

layoutTest("title edits leave the editor controls alone and same-name payloads remain independent", async f => {
  const payload = Array.from({ length: 32 }, (_, i) => textItem(`item_${i}`, { text: String(i) }));
  await f.import(taskDraft(payload)); await f.current(payload[0]); await layoutReady(f.page);
  const title = f.page.getByTestId("task-title");
  await title.focus();
  const reads = await unrelatedInputReads(f.page, "title");
  assert.equal(await title.evaluate(field => document.activeElement === field), true);
  assert.deepEqual(await f.export(), taskDraft(payload, "Updated"));
  assert.deepEqual(reads, { "editor-filename": 0, "lese-title": 0 });
  await f.item("item_31").click(); await f.current(payload[31]);
  await f.page.getByTestId("editor-filename").fill("renamed.txt");
  assert.equal(await f.item("item_31").locator(".task-payload-filename").innerText(), "renamed.txt");
  assert.equal(await f.item("item_0").locator(".task-payload-filename").innerText(), payload[0].filename);
  assert.equal(await f.item("item_31").getAttribute("aria-pressed"), "true");
  await f.page.getByTestId("task-payload-remove").click();
  await f.page.getByRole("dialog").waitFor();
  assert.equal(await f.items.evaluateAll(items => items.every(item => item.disabled)), true);
  await f.page.keyboard.press("Escape");
  await f.page.getByRole("dialog").waitFor({ state: "detached" });
  assert.deepEqual(await f.ids(), payload.map(item => item.id));
  await f.item("item_0").click(); await f.current(payload[0]);
});

layoutTest("desktop task editing starts compactly and responsive resizing preserves the real model editor and undo", async f => {
  assert.equal(await f.page.locator(".monaco-editor").count(), 0);
  const original = await seed(f);
  await f.page.evaluate(() => window.scrollTo(0, 0));
  const summary = await box(f.page.locator(".task-draft-summary"), "task summary");
  const surface = await box(sourceSurface(f.page), "editor surface");
  assert.ok(summary.height <= 130, `desktop summary is ${summary.height}px, not compact`);
  assert.ok(surface.y <= 440, `desktop source begins at ${surface.y}px`);
  const capabilities = await box(f.page.getByTestId("editor-capabilities"), "capability explanation");
  assert.ok(capabilities.y >= surface.y + surface.height - 1, "capability explanation follows the source surface");
  await f.page.evaluate(() => {
    const editor = window.monaco.editor.getEditors()[0];
    editor.pushUndoStop();
    editor.executeEdits("task-layout-test", [{ range: new window.monaco.Range(1, 1, 1, 1), text: "// undoable edit\n" }]);
    editor.pushUndoStop();
  });
  await f.current({ ...original.payload[0], text: "// undoable edit\n" + original.payload[0].text });
  const previous = await f.export(), identity = await remember(f.page);
  try {
    assert.equal(await f.page.evaluate(() => window.monaco.editor.getModels()[0].canUndo()), true);
    for (const width of [1440, 960, 390, 320, 1440]) {
      await f.page.setViewportSize({ width, height: 900 });
      await layoutReady(f.page); await identity.unchanged();
      assert.deepEqual(await f.export(), previous);
    }
    await f.page.evaluate(() => window.monaco.editor.getEditors()[0].trigger("task-layout-test", "undo", null));
    await f.current(original.payload[0]);
    assert.deepEqual(await f.export(), { ...previous, payload: [{ ...previous.payload[0],
      revision: previous.payload[0].revision + 1, text: original.payload[0].text }] });
    await identity.sameOwner();
  } finally { await identity.close(); }
});

layoutTest("compact mobile task controls remain reachable and the normal Chinese source starts within the first 900px", async f => {
  const original = await seed(f, {}, "短任务");
  for (const width of [390, 320]) {
    await f.page.setViewportSize({ width, height: 900 });
    await layoutReady(f.page);
    await f.page.evaluate(() => window.scrollTo(0, 0));
    const surface = await box(sourceSurface(f.page), `${width}px source`);
    assert.ok(surface.y <= 900, `${width}px source starts at ${surface.y}px`);
    assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const id of ["task-title", "task-payload-add", "task-text-import-open", "task-draft-export",
      "task-draft-reset", "editor-filename", "language-select", "editor-download", "editor-reset"]) {
      await fitAndHit(f.page, f.page.getByTestId(id), `${width}px ${id}`);
    }
    for (const button of await f.page.locator(".task-draft-actions button").all()) await fitAndHit(f.page, button, `${width}px task action`);
    assert.equal(await f.page.getByText(translated("zh-CN", "taskDraft.localOnly"), { exact: true }).isVisible(), true);
    assert.equal(await f.page.getByTestId("editor-capabilities").isVisible(), true);
    await f.current(original.payload[0]);
  }
  assert.deepEqual(await f.export(), original);
}, { viewport: { width: 390, height: 900 } });

layoutTest("a full 32-item long-filename collection scrolls independently on mobile without losing items or selection", async f => {
  const original = taskDraft(Array.from({ length: 32 }, (_, index) => textItem(`collection_${index}`, {
    revision: 3, filename: `${String(index).padStart(2, "0")}-${"n".repeat(122)}.ts`,
    language: "typescript", text: `const count: number = ${index};\n`,
  })), "Keep all 32 local text items");
  assert.ok(original.payload.every(item => item.filename.length === 128));
  await f.import(original); await f.current(original.payload[0]); await layoutReady(f.page);
  const list = f.page.getByTestId("task-payload-list");
  const geometry = await box(list, "mobile collection");
  assert.ok(geometry.height <= 210, `mobile collection takes ${geometry.height}px`);
  assert.equal(await list.evaluate(element => element.scrollHeight > element.clientHeight), true);
  assert.deepEqual(await f.ids(), original.payload.map(item => item.id));
  const last = original.payload.at(-1), target = f.item(last.id);
  await target.scrollIntoViewIfNeeded();
  assert.equal(await list.evaluate(element => element.scrollTop > 0), true, "the collection itself scrolls to the last item");
  await fitAndHit(f.page, target, "last long-filename item");
  assert.equal(await target.locator(".task-payload-filename").textContent(), last.filename);
  await target.click(); await f.current(last);
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  assert.equal(await list.locator('button[aria-pressed="true"]').count(), 1);
  for (const id of ["task-payload-add", "task-text-import-open", "task-text-import"]) {
    assert.equal(await f.page.getByTestId(id).isDisabled(), true, id);
  }
  assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(await f.export(), original, "scrolling and selecting consume no payload revision");
}, { viewport: { width: 390, height: 900 } });

layoutTest("all six locales fit long task metadata and the short mobile menu keeps its close button visible without replacing the model", async f => {
  const original = await seed(f, { filename: `${"p".repeat(125)}.ts` }, `Long task title ${"t".repeat(180)}`);
  const identity = await remember(f.page);
  try {
    for (const locale of interfaceLocales) {
      await f.page.setViewportSize({ width: 390, height: 900 });
      const menu = f.page.locator(".menu-toggle");
      await menu.click();
      await f.page.locator(".sidebar-footer select").selectOption(locale);
      await f.page.waitForFunction(value => document.documentElement.lang === value, locale);
      assert.equal(await f.item(original.payload[0].id).locator(".meta").textContent(), translated(locale, "taskDraft.textItem"));
      await f.page.locator(".sidebar-footer select").focus();
      await f.page.keyboard.press("Escape");
      assert.equal(await menu.getAttribute("aria-expanded"), "false");
      assert.equal(await menu.getAttribute("aria-label"), translated(locale, "layout.menu"));
      assert.equal(await menu.getAttribute("aria-controls"), "workspace-navigation");
      assert.equal(await menu.evaluate(element => element === document.activeElement), true);
      for (const width of [390, 320]) {
        await f.page.setViewportSize({ width, height: 900 }); await layoutReady(f.page);
        assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale);
        for (const id of ["task-title", "task-text-import-open", "task-draft-export", "editor-filename", "language-select", "editor-download"]) {
          await fitAndHit(f.page, f.page.getByTestId(id), `${locale} ${width}px ${id}`);
        }
        assert.equal(await f.page.getByTestId("task-draft-export").textContent(), translated(locale, "taskDraft.export"));
        assert.equal(await f.page.getByText(translated(locale, "taskDraft.localOnly"), { exact: true }).isVisible(), true);
        assert.doesNotMatch(await f.page.locator("main").innerText(), /\b(?:taskDraft|editorIntelligence|editor|layout)\.[A-Za-z][\w.]*/);
        await identity.unchanged();
      }
      await f.page.setViewportSize({ width: 390, height: 420 });
      await f.page.evaluate(() => window.scrollTo(0, 0));
      await menu.click();
      assert.equal(await menu.getAttribute("aria-expanded"), "true");
      const language = f.page.locator(".sidebar-footer select");
      await language.scrollIntoViewIfNeeded();
      await language.focus();
      const navigation = f.page.locator("#workspace-navigation");
      assert.equal(await navigation.evaluate(element => element.scrollHeight > element.clientHeight && element.scrollTop > 0), true,
        "the opened navigation body scrolls rather than moving its close control off-screen");
      const close = await box(menu, `${locale} short-viewport menu toggle`);
      assert.ok(close.y >= 0 && close.y + close.height <= 80, `${locale}: menu close control remains within the first 80px`);
      await fitAndHit(f.page, menu, `${locale} short-viewport menu toggle`);
      await f.page.keyboard.press("Escape");
      assert.equal(await menu.getAttribute("aria-expanded"), "false");
      assert.equal(await menu.evaluate(element => element === document.activeElement), true);
      await layoutReady(f.page); await identity.unchanged();
      assert.deepEqual(await f.export(), original, `${locale}: layout changes are not edits`);
    }
  } finally { await identity.close(); }
}, { viewport: { width: 390, height: 900 } });
