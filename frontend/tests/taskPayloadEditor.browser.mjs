import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { baseUrl, setupTask, taskDraft, textItem, confirmation, approve, waitForErrors } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

function taskTest(name, body, options) {
  test(name, { timeout: 60000 }, async () => {
    const fixture = await setupTask(browser, options);
    try { await body(fixture); await fixture.assertLocalOnly(); }
    finally { await fixture.close(); }
  });
}

async function keptDraft(f) {
  await f.page.getByTestId("task-title").fill("Keep this private task");
  await f.add();
  await f.page.getByTestId("editor-filename").fill("keep.txt");
  await f.setSource("Private payload must remain unchanged.");
  return f.export();
}

taskTest("a new task accepts a non-code title without inventing any payload or editor document", async f => {
  assert.deepEqual(await f.ids(), []);
  assert.equal(await f.page.locator(".monaco-editor").count(), 0);
  assert.equal(await f.page.getByTestId("task-title").inputValue(), "");
  assert.equal(await f.page.locator('nav a[href="/tasks/new"][aria-current="page"]').count(), 1);
  await f.page.getByTestId("task-title").fill("Discuss next week's reading");
  assert.deepEqual(await f.export(), taskDraft([], "Discuss next week's reading"));
  assert.ok((await f.page.getByTestId("task-draft-status").textContent()).trim());
  assert.deepEqual(await monacoResources(f.page), []);
});

const monacoResources = page => page.evaluate(() => performance.getEntriesByType("resource")
  .filter(e => e.name.includes("/monaco/vs/")).map(e => [new URL(e.name).pathname, e.initiatorType]));

function assertParallelAssets(entries) {
  for (const file of [/\/editor\.api-cyanrex-[0-9a-f]{16}\.js$/, /\/editor\/editor\.main\.js$/, /\/editor\/editor\.main\.css$/]) {
    assert.deepEqual(entries.filter(([path]) => file.test(path)).map(([, initiator]) => initiator), ["link"]);
  }
}

taskTest("Monaco cold click preloads the verified core and stylesheet once, including across new models", async f => {
  const [core, entry] = await Promise.all([
    f.page.waitForResponse(response => response.url().includes("/monaco/vs/editor.api-cyanrex-")),
    f.page.waitForResponse(response => response.url().endsWith("/monaco/vs/editor/editor.main.js")),
    f.page.getByTestId("task-payload-add").evaluate(button => button.click()),
  ]);
  await f.current(textItem("first"));
  await f.add();
  assertParallelAssets(await monacoResources(f.page));
  assert.match(core.headers()["cache-control"], /immutable/);
  assert.doesNotMatch(entry.headers()["cache-control"] ?? "", /immutable/);
});

taskTest("Monaco starts the local download on primary mouse press, without waiting for a slow hover", async f => {
  const add = f.page.getByTestId("task-payload-add");
  const hints = await add.evaluate(button => {
    const count = () => document.querySelectorAll('link[rel="preload"][href*="/monaco/vs/"]').length;
    const press = buttonIndex => button.dispatchEvent(new PointerEvent("pointerdown",
      { pointerType: "mouse", button: buttonIndex, bubbles: true }));
    press(2);
    const secondary = count();
    press(0);
    return [secondary, count()];
  });
  assert.deepEqual(hints, [0, 3]);
  assert.deepEqual(await f.ids(), []);
});

for (const intent of ["hover", "keyboard focus"]) {
  taskTest("Monaco intent loads only static files on " + intent + " until the user acts", async f => {
    const { page } = f;
    const add = page.getByTestId("task-payload-add");
    if (intent === "hover") await add.hover();
    else {
      await page.getByTestId("task-draft-reset").focus();
      await page.keyboard.press("Tab");
      assert.equal(await add.evaluate(button => button === document.activeElement), true);
    }
    await page.waitForFunction(() => performance.getEntriesByType("resource")
      .filter(e => e.name.includes("/monaco/vs/")).length >= 3);
    const entries = await monacoResources(page);
    assertParallelAssets(entries);
    assert.equal(entries.length, 3);
    assert.equal(await page.evaluate(() => !!window.monaco), false);
    assert.deepEqual(await f.ids(), []);
    await f.add();
    assertParallelAssets(await monacoResources(page));
  });
}

taskTest("Monaco intent ignores transient focus, touch and data saver, and still honors keyboard activation", async f => {
  const { page } = f;
  // Playwright's virtual clock replaces Performance with an empty resource timeline.
  const requests = [];
  page.on("request", request => {
    if (request.url().includes("/monaco/vs/")) requests.push(new URL(request.url()).pathname);
  });
  await page.clock.install();
  const add = page.getByTestId("task-payload-add");
  await add.evaluate(button => {
    button.focus(); button.blur();
    button.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "touch" }));
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
  });
  await page.clock.fastForward(500);
  const hints = () => page.locator('link[rel="preload"][href*="/monaco/vs/"]').count();
  assert.equal(await hints(), 0);
  await page.evaluate(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  await add.hover(); await add.focus();
  await add.dispatchEvent("pointerdown", { pointerType: "mouse", button: 0 });
  await page.clock.fastForward(500);
  assert.equal(await hints(), 0);
  assert.deepEqual(requests, []);
  await page.keyboard.press("Enter");
  await f.current(textItem("first"));
  assert.equal(await hints(), 3);
  assert.equal(requests.filter(path => path.includes("/editor.api-cyanrex-")).length, 1);
});

taskTest("Monaco accepted text is read once per edit and preserves undo and revision ownership", async f => {
  const id = await f.add();
  const reads = await f.page.evaluate(async () => {
    const editor = window.monaco.editor.getEditors()[0], model = editor.getModel();
    let calls = 0;
    const original = model.getValue;
    model.getValue = function (...args) { calls++; return original.apply(this, args); };
    try {
      editor.executeEdits("typing", [{ range: model.getFullModelRange(), text: "edited" }]);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return calls;
    } finally { model.getValue = original; }
  });
  assert.deepEqual((await f.export()).payload, [textItem(id, { text: "edited", revision: 2 })]);
  await f.page.evaluate(() => window.monaco.editor.getModels()[0].undo());
  await f.current(textItem(id));
  assert.deepEqual((await f.export()).payload, [textItem(id, { revision: 3 })]);
  assert.equal(reads, 1);
});

taskTest("the editor compatibility route renders the same empty task container and adds plain text explicitly", async f => {
  assert.deepEqual(await f.ids(), []);
  const id = await f.add();
  await f.current({ filename: "untitled.txt", language: "plaintext", text: "" });
  assert.deepEqual((await f.export()).payload, [textItem(id)]);
}, { path: "/editor" });

taskTest("multiple payloads preserve their independent language, filename and text across repeated selection", async f => {
  await f.page.getByTestId("task-title").fill("Writing and implementation");
  const expected = [];
  for (const value of [
    { filename: "plan.md", language: "markdown", text: "# Plan\n\nDiscuss a document, not a lab." },
    { filename: "lib.rs", language: "rust", text: "fn main() { println!(\"local only\"); }" },
    { filename: "settings.json", language: "json", text: '{"enabled":true}' },
  ]) {
    const id = await f.add();
    await f.current({ filename: "untitled.txt", language: "plaintext", text: "" });
    await f.language(value.language);
    await f.page.getByTestId("editor-filename").fill(value.filename);
    await f.setSource(value.text);
    expected.push({ id, ...value });
  }
  for (const value of [...expected, ...expected].reverse()) {
    await f.item(value.id).click();
    await f.current(value);
  }
  const exported = await f.export();
  assert.equal(exported.title, "Writing and implementation");
  assert.deepEqual(exported.payload.map(({ id, filename, language, text }) => ({ id, filename, language, text })), expected);
  assert.ok(exported.payload.every(item => item.kind === "text" && Number.isSafeInteger(item.revision) && item.revision >= 1));
});

taskTest("payload removal names the selected target, cancels safely and removes only that item after confirmation", async f => {
  const first = await f.add();
  await f.page.getByTestId("editor-filename").fill("keep-first.txt");
  await f.setSource("First payload stays.");
  const second = await f.add();
  await f.page.getByTestId("editor-filename").fill("remove-second.txt");
  await f.setSource("Second payload is the selected removal target.");
  const before = await f.export();
  await f.page.getByTestId("task-payload-remove").click();
  await confirmation(f.page).getByText("remove-second.txt", { exact: true }).waitFor();
  assert.deepEqual(await f.ids(), [first, second]);
  await confirmation(f.page).getByRole("button", { name: "取消", exact: true }).click();
  assert.deepEqual(await f.export(), before);
  await f.page.getByTestId("task-payload-remove").click();
  await confirmation(f.page).getByText("remove-second.txt", { exact: true }).waitFor();
  await approve(f.page).click();
  await confirmation(f.page).waitFor({ state: "detached" });
  assert.deepEqual(await f.ids(), [first]);
  assert.deepEqual((await f.export()).payload, [before.payload[0]]);
});

taskTest("whole-task reset preserves everything on cancel and clears title and all payloads only after approval", async f => {
  const before = await keptDraft(f);
  await f.page.getByTestId("task-draft-reset").click();
  await confirmation(f.page).waitFor();
  await f.page.keyboard.press("Escape");
  assert.deepEqual(await f.export(), before);
  await f.page.getByTestId("task-draft-reset").click();
  await approve(f.page).click();
  await confirmation(f.page).waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), taskDraft());
  assert.equal(await f.page.locator(".monaco-editor").count(), 0);
  assert.equal(await f.page.evaluate(() => window.monaco?.editor.getModels().length || 0), 0);
});

taskTest("whole-task JSON round-trips exact identities and local revisions without runtime or owner fields", async f => {
  const before = await keptDraft(f);
  const imported = taskDraft([
    textItem("notes_v1", { revision: 7, filename: "notes.md", language: "markdown", text: "# 私人计划\n\n保留引号：\"hello\"。\n" }),
    textItem("draft_code", { revision: 4, filename: "draft.ts", language: "typescript", text: "const count: number = 7;\n" }),
  ], "Mixed text task");
  await f.chooseImport(imported);
  await confirmation(f.page).waitFor();
  await confirmation(f.page).getByRole("button", { name: "取消", exact: true }).click();
  assert.deepEqual(await f.export(), before);
  await f.import(imported);
  assert.deepEqual(await f.ids(), imported.payload.map(item => item.id));
  for (const item of imported.payload) { await f.item(item.id).click(); await f.current(item); }
  assert.deepEqual(await f.export(), imported);
  const stored = await f.page.evaluate(() => [...Object.values(localStorage), ...Object.values(sessionStorage)]);
  assert.ok(stored.every(value => !value.includes("Mixed text task") && !value.includes("私人计划")));
});

taskTest("unknown language hints use plain text without changing the draft, model or undo history", async f => {
  const imported = JSON.parse(await readFile(new URL("../../engine/tests/fixtures/task-draft-publication/future-language.json", import.meta.url), "utf8"));
  const item = imported.payload[0];
  await f.import(imported);
  await f.current({ ...item, language: "plaintext" });
  assert.equal(await f.page.getByTestId("language-select").inputValue(), item.language);
  assert.equal(await f.page.getByTestId("language-select").locator("option:checked").textContent(), item.language);
  assert.ok((await f.page.getByTestId("editor-unsupported-hint").textContent()).includes(item.language));
  assert.equal(await f.page.locator(".language-editor-tools").isVisible(), false);
  for (const id of ["editor-completion", "editor-format", "editor-symbols"]) {
    assert.equal(await f.page.getByTestId(id).isDisabled(), true);
  }
  assert.deepEqual(await f.export(), imported, "displaying a fallback consumes no revision");
  const originalModel = await f.page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  try {
    const suffix = "A plain-text edit, not a language conversion.";
    await f.page.evaluate(text => {
      const editor = window.monaco.editor.getEditors()[0], model = editor.getModel();
      const end = model.getPositionAt(model.getValueLength());
      editor.pushUndoStop();
      editor.executeEdits("fixture", [{ range: new window.monaco.Range(end.lineNumber, end.column, end.lineNumber, end.column), text }]);
      editor.pushUndoStop();
    }, suffix);
    await f.current({ ...item, language: "plaintext", text: item.text + suffix });
    assert.deepEqual(await f.export(), taskDraft([{ ...item, text: item.text + suffix, revision: item.revision + 1 }], imported.title));
    assert.equal(await originalModel.evaluate(model => model === window.monaco.editor.getModels()[0]), true);
    assert.equal(await originalModel.evaluate(model => model.canUndo()), true);
    await originalModel.evaluate(model => model.undo());
    await f.current({ ...item, language: "plaintext" });
    assert.deepEqual(await f.export(), taskDraft([{ ...item, revision: item.revision + 2 }], imported.title));
    assert.equal(await originalModel.evaluate(model => model === window.monaco.editor.getModels()[0]), true);
  } finally { await originalModel.dispose(); }
});

taskTest("unknown hints survive rejected edits and payload selection until an explicit language change", async f => {
  const unknown = textItem("unknown_hint", { language: "future-lang+v2", filename: "notes.data", text: "Keep this accepted text." });
  const known = textItem("known_hint", { language: "typescript", filename: "notes.ts", text: "const count: number = 1;" });
  const imported = taskDraft([unknown, known], "Independent content hints");
  await f.import(imported);
  await f.current({ ...unknown, language: "plaintext" });
  const originalModel = await f.page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  try {
    await f.page.evaluate(() => window.monaco.editor.getEditors()[0].setValue("rejected\0content"));
    await f.page.locator(".editor-notice[role='alert']").waitFor();
    await f.current({ ...unknown, language: "plaintext" });
    assert.deepEqual(await f.export(), imported, "rejected text cannot rewrite a hint or consume its revision");
    assert.equal(await originalModel.evaluate(model => model === window.monaco.editor.getModels()[0]), true);
    await f.item(known.id).click(); await f.current(known);
    assert.equal(await originalModel.evaluate(model => model.isDisposed()), true);
    assert.equal(await f.page.getByTestId("editor-unsupported-hint").count(), 0);
    for (const id of ["editor-completion", "editor-format", "editor-symbols"]) {
      assert.equal(await f.page.getByTestId(id).isEnabled(), true);
    }
    await f.item(unknown.id).click(); await f.current({ ...unknown, language: "plaintext" });
    assert.equal(await f.page.getByTestId("language-select").inputValue(), unknown.language);
    assert.deepEqual(await f.export(), imported, "selection and fallback reconciliation are not edits");
    await f.language("markdown");
    assert.equal(await f.page.getByTestId("editor-unsupported-hint").count(), 0);
    assert.deepEqual(await f.export(), taskDraft([{ ...unknown, language: "markdown", revision: 2 }, known], imported.title));
  } finally { await originalModel.dispose(); }
});

taskTest("rejected live text edits restore accepted content without consuming a payload revision", async f => {
  const before = await keptDraft(f), accepted = before.payload[0];
  for (const rejected of ["x".repeat(256 * 1024 + 1), "injected\0control", "injected\u0085control"]) {
    // The setter represents editor input, not a shortcut to the parent's draft state.
    await f.page.evaluate(text => window.monaco.editor.getEditors()[0].setValue(text), rejected);
    await f.page.waitForFunction(text => window.monaco.editor.getModels()[0]?.getValue() === text, accepted.text);
    await f.page.getByRole("alert").first().waitFor();
    assert.deepEqual(await f.export(), before);
  }
  await f.setSource("A subsequent valid edit is accepted once.");
  const next = await f.export();
  assert.equal(next.payload[0].text, "A subsequent valid edit is accepted once.");
  assert.equal(next.payload[0].revision, accepted.revision + 1);
  assert.equal(next.payload[0].id, accepted.id);
});

taskTest("whole-task replacement with identical payload identities and revisions disposes the old model", async f => {
  const first = taskDraft([textItem("same_identity", {
    revision: 9, filename: "same.ts", language: "typescript", text: 'const count: number = "old error";',
  })], "Old draft");
  await f.import(first);
  await f.current(first.payload[0]);
  await waitForErrors(f.page, true);
  const old = await f.page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  try {
    const replacement = taskDraft([{ ...first.payload[0], text: "const count: number = 7;" }], "Replacement draft");
    await f.import(replacement);
    await f.current(replacement.payload[0]);
    const previous = await old.evaluate(model => ({ disposed: model.isDisposed(), uri: model.uri.toString() }));
    assert.equal(previous.disposed, true);
    const current = await f.page.evaluate(async () => {
      const monaco = window.monaco, model = monaco.editor.getModels()[0];
      const worker = await (await monaco.typescript.getTypeScriptWorker())(model.uri);
      return { uri: model.uri.toString(), diagnostics: await worker.getSemanticDiagnostics(model.uri.toString()) };
    });
    assert.notEqual(current.uri, previous.uri);
    assert.deepEqual(current.diagnostics, []);
    await waitForErrors(f.page, false);
    assert.deepEqual(await f.export(), replacement);
    await f.setSource("const count: number = 8;");
    assert.deepEqual(await f.export(), taskDraft([{ ...replacement.payload[0], revision: 10, text: "const count: number = 8;" }], replacement.title));
  } finally { await old.dispose(); }
});

taskTest("a scripted edit during child file confirmation is rejected and cannot silently enter the task", async f => {
  const before = await keptDraft(f);
  await f.page.getByTestId("editor-import").setInputFiles({
    name: "candidate.txt", mimeType: "text/plain", buffer: Buffer.from("Explicitly reviewed replacement."),
  });
  await confirmation(f.page).waitFor();
  assert.equal(await f.page.evaluate(() => {
    const monaco = window.monaco;
    return monaco.editor.getEditors()[0].getOption(monaco.editor.EditorOption.readOnly);
  }), true);
  // Normal typing is read-only; probe the parent guard even if a script bypasses that UI option.
  await f.page.evaluate(() => window.monaco.editor.getEditors()[0].setValue("Unreviewed scripted replacement."));
  await f.page.waitForFunction(text => window.monaco.editor.getModels()[0]?.getValue() === text, before.payload[0].text);
  const notice = f.page.locator(".language-workspace .editor-notice[role=alert]");
  await notice.waitFor();
  assert.ok((await notice.textContent()).trim());
  assert.doesNotMatch(await notice.textContent(), /taskDraft\./);
  await confirmation(f.page).getByRole("button", { name: "取消", exact: true }).click();
  assert.deepEqual(await f.export(), before);
  await f.current(before.payload[0]);
});

taskTest("a delayed child file read cannot update a new task after history navigation disposes its owner", async f => {
  // Give browser Back a real same-document Next route, without using application internals.
  await f.page.locator('nav a[href="/account"]').click();
  await f.page.waitForURL(`${baseUrl}/account`);
  await f.page.locator('nav a[href="/tasks/new"]').click();
  await f.page.waitForURL(`${baseUrl}/tasks/new`);
  await keptDraft(f);
  const held = await f.page.evaluateHandle(() => {
    const descriptor = Object.getOwnPropertyDescriptor(File.prototype, "arrayBuffer");
    const original = File.prototype.arrayBuffer;
    const state = {
      started: false, release: null,
      restore() {
        if (descriptor) Object.defineProperty(File.prototype, "arrayBuffer", descriptor);
        else delete File.prototype.arrayBuffer;
      },
    };
    Object.defineProperty(File.prototype, "arrayBuffer", { configurable: true, writable: true, value: function () {
      if (this.name !== "delayed-child.txt") return original.call(this);
      state.started = true;
      return new Promise((resolve, reject) => {
        state.release = async () => {
          try { resolve(await original.call(this)); } catch (error) { reject(error); }
        };
      });
    } });
    return state;
  });
  try {
    await f.page.getByTestId("editor-import").setInputFiles({
      name: "delayed-child.txt", mimeType: "text/plain", buffer: Buffer.from("Late old-owner bytes must not publish."),
    });
    await confirmation(f.page).waitFor();
    await approve(f.page).click();
    await f.page.waitForFunction(state => state.started, held);
    await f.page.goBack();
    await f.page.waitForURL(`${baseUrl}/account`);
    await f.page.waitForFunction(() => window.monaco.editor.getModels().length === 0);
    await f.page.locator('nav a[href="/tasks/new"]').click();
    await f.page.waitForURL(`${baseUrl}/tasks/new`);
    await f.page.getByTestId("task-title").fill("A newly owned task");
    await f.add();
    await f.setSource("New task content must survive a late old read.");
    const before = await f.export();
    await held.evaluate(async state => { await state.release(); state.restore(); });
    assert.deepEqual(await f.export(), before);
    await f.current(before.payload[0]);
  } finally {
    await held.evaluate(state => state.restore());
    await held.dispose();
  }
});

// Keep genuine native JSON bytes pending; do not inject draft state or replace Monaco workers.
// setupTask uses real Next routes/models and mocks only Engine identity/unread reads, not server authorization.
async function heldTaskJsonRead(page) {
  return page.evaluateHandle(() => {
    const descriptor = Object.getOwnPropertyDescriptor(File.prototype, "arrayBuffer");
    const original = File.prototype.arrayBuffer;
    const state = {
      calls: 0, completed: 0, pending: null,
      restore() {
        if (descriptor) Object.defineProperty(File.prototype, "arrayBuffer", descriptor);
        else delete File.prototype.arrayBuffer;
      },
      async release() {
        const pending = state.pending; state.pending = null;
        if (pending) await pending();
      },
    };
    Object.defineProperty(File.prototype, "arrayBuffer", { configurable: true, writable: true, value: function () {
      if (this.name !== "task-fixture.json") return original.call(this);
      state.calls++;
      return new Promise((resolve, reject) => {
        state.pending = async () => {
          try { const bytes = await original.call(this); state.completed++; resolve(bytes); }
          catch (error) { reject(error); }
        };
      });
    } });
    return state;
  });
}

for (const transition of ["same-owner anchor and edits", "owner navigation"]) {
  taskTest(`late confirmed whole-task JSON cannot replace a draft after ${transition}`, async f => {
    const original = await keptDraft(f);
    const candidate = taskDraft([textItem("late_json_candidate", {
      filename: "late.md", language: "markdown", revision: 17, text: "# Late whole-task replacement\n",
    })], "This old reviewed import must never publish");
    const model = await f.page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
    const held = await heldTaskJsonRead(f.page);
    try {
      await f.chooseImport(candidate);
      await confirmation(f.page).waitFor();
      assert.equal(await held.evaluate(state => state.calls), 0, "preview does not read JSON bytes");
      await approve(f.page).click();
      await f.page.waitForFunction(state => state.calls === 1 && state.pending !== null, held);
      assert.deepEqual(await f.ids(), original.payload.map(item => item.id));
      assert.equal(await f.source(), original.payload[0].text, "the pending import has not replaced the editor");
      if (transition === "same-owner anchor and edits") {
        const authBefore = f.engineRequests.filter(request => request.path === "/auth/me").length;
        await f.page.evaluate(() => window.next.router.push("/tasks/new#json-import-dismissed"));
        await f.page.waitForURL(`${baseUrl}/tasks/new#json-import-dismissed`);
        await confirmation(f.page).waitFor({ state: "detached" });
        assert.equal(await model.evaluate(value => !value.isDisposed()
          && value === window.monaco.editor.getModels()[0]), true);
        assert.equal(f.engineRequests.filter(request => request.path === "/auth/me").length, authBefore);
        await f.page.getByTestId("task-title").fill("Current owner edited after cancelling the import");
        await f.setSource("Current owner has a newer payload revision, not the reviewed JSON.");
      } else {
        await f.page.evaluate(() => window.next.router.push("/account"));
        await f.page.waitForURL(`${baseUrl}/account`);
        await f.page.waitForFunction(() => window.monaco.editor.getModels().length === 0);
        assert.equal(await model.evaluate(value => value.isDisposed()), true);
        await f.page.locator('nav a[href="/tasks/new"]').click();
        await f.page.waitForURL(`${baseUrl}/tasks/new`);
        await f.page.getByTestId("task-title").fill("A newly owned task after pending JSON");
        await f.add();
        await f.setSource("New owner content survives the old reviewed import.");
      }
      const before = await f.export();
      await held.evaluate(async state => { await state.release(); });
      assert.deepEqual(await held.evaluate(state => ({ calls: state.calls, completed: state.completed })),
        { calls: 1, completed: 1 }, "the delayed result contains one completed native File read");
      assert.deepEqual(await f.export(), before, "late whole-task bytes cannot replace the current owner's exact draft");
      await f.current(before.payload[0]);
      if (transition === "same-owner anchor and edits") {
        assert.equal(before.payload[0].id, original.payload[0].id);
        assert.equal(before.payload[0].revision, original.payload[0].revision + 1);
        assert.equal(await model.evaluate(value => !value.isDisposed()
          && value === window.monaco.editor.getModels()[0]), true);
      }
    } finally {
      try { await held.evaluate(async state => { state.restore(); await state.release(); }); }
      finally { await held.dispose(); await model.dispose(); }
    }
  });
}

for (const [label, invalid] of [
  ["unsupported payload kind", taskDraft([textItem("unknown", { kind: "code" })], "Rejected kind")],
  ["duplicate payload identities", taskDraft([textItem("duplicate"), textItem("duplicate", { text: "different" })])],
  ["invalid UTF-8 bytes", Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x7d])],
]) {
  taskTest(`task import rejects ${label} and leaves the entire previous draft unchanged`, async f => {
    const before = await keptDraft(f);
    await f.rejectImport(invalid);
    assert.deepEqual(await f.export(), before);
    await f.current(before.payload[0]);
  });
}

taskTest("task import enforces item, text and JSON byte bounds and rejects additional authority fields", async f => {
  const before = await keptDraft(f);
  for (const invalid of [
    taskDraft(Array.from({ length: 33 }, (_, index) => textItem(`item_${index}`))),
    taskDraft([textItem("oversized", { text: "你".repeat(87382) })]),
    { ...taskDraft(), owner: "not-client-authority" },
    taskDraft([textItem("invalid_language", { language: "not a language" })]),
    taskDraft([textItem("invalid_language", { language: "rust\n" })]),
  ]) {
    await f.rejectImport(invalid);
    assert.deepEqual(await f.export(), before);
  }
  await f.chooseImport(Buffer.alloc(8 * 1024 * 1024 + 1, 0x20));
  await f.page.locator(".task-draft-notice[role='alert']").waitFor();
  assert.equal(await confirmation(f.page).count(), 0);
  assert.deepEqual(await f.export(), before);
});

taskTest("switching payloads disposes old models and prevents stale diagnostics from contaminating another document", async f => {
  const bad = await f.add();
  await f.language("typescript");
  await f.setSource('const count: number = "wrong";');
  await waitForErrors(f.page, true);
  const badFilename = await f.page.getByTestId("editor-filename").inputValue();
  const oldModel = await f.page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  try {
    const good = await f.add();
    await f.language("json");
    await f.setSource('{"safe":true}');
    assert.equal(await oldModel.evaluate(model => model.isDisposed()), true);
    for (let index = 0; index < 2; index++) {
      await f.item(bad).click();
      await f.current({ filename: badFilename, language: "typescript", text: 'const count: number = "wrong";' });
      await waitForErrors(f.page, true);
      await f.item(good).click();
      await f.page.waitForFunction(() => window.monaco.editor.getModels()[0]?.getLanguageId() === "json");
      const diagnostics = await f.page.evaluate(async () => {
        const monaco = window.monaco, model = monaco.editor.getModels()[0];
        const worker = await (await monaco.json.getWorker())(model.uri);
        const validated = await worker.doValidation(model.uri.toString());
        return { uri: model.uri.toString(), validated, markers: monaco.editor.getModelMarkers({}).map(marker => ({
          uri: marker.resource.toString(), code: typeof marker.code === "object" ? marker.code.value : marker.code,
        })) };
      });
      assert.deepEqual(diagnostics.validated, []);
      assert.ok(diagnostics.markers.every(marker => marker.uri === diagnostics.uri && String(marker.code) !== "2322"));
      assert.equal(await f.source(), '{"safe":true}');
      assert.equal(await f.page.evaluate(() => window.monaco.editor.getModels().length), 1);
    }
    f.page.once("dialog", dialog => { void dialog.accept(); });
    await f.page.locator('nav a[href="/account"]').click();
    await f.page.waitForURL(`${baseUrl}/account`);
    await f.page.waitForFunction(() => window.monaco.editor.getModels().length === 0);
  } finally { await oldModel.dispose(); }
});

taskTest("task and payload controls fit narrow screens in all six interface languages without raw translation keys", async f => {
  const unknown = textItem("narrow_unknown_hint", { language: "future-lang+v2" });
  await f.import(taskDraft([unknown], "A writing task with independently editable content"));
  await f.current({ ...unknown, language: "plaintext" });
  await f.page.getByTestId("editor-filename").fill("a-long-but-valid-payload-filename.md");
  await f.setSource("A private writing payload, not a program.");
  for (const locale of interfaceLocales) {
    await f.page.locator(".menu-toggle").click();
    await f.page.locator(".sidebar-footer select").selectOption(locale);
    await f.page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
    await f.page.keyboard.press("Escape");
    assert.equal(await f.page.locator(".menu-toggle").getAttribute("aria-expanded"), "false");
    await f.page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
    assert.doesNotMatch(await f.page.locator("main").innerText(), /\b(?:tasks?|taskDraft|editor|layout)\.[A-Za-z][\w.]*/);
    assert.ok((await f.page.getByTestId("editor-unsupported-hint").textContent()).includes(unknown.language));
    assert.equal(await f.page.getByTestId("language-select").inputValue(), unknown.language);
    for (const id of ["task-title", "task-payload-add", "task-draft-export", "editor-filename"]) {
      const box = await f.page.getByTestId(id).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 320, `${locale}: ${id} must fit the viewport`);
    }
    assert.equal(await f.source(), "A private writing payload, not a program.");
  }
}, { viewport: { width: 320, height: 844 } });
