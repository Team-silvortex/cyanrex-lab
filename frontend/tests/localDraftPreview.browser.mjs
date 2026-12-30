import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import {
  by, checkCompositionShortcut, checkDraftUnlock, checkFirstSaveError, checkHandoffPreview, checkLongTitle, checkMixedLineBreaks,
  checkDraftHistory, checkDraftWriteFocus, registerDraftPickerTests, checkRejectedEdit, checkRejectedImport, checkSavedFocus, checkTouchUndo,
  checkShortcutFailure, checkUnreadableDraft, firstSave, launch, more, phrase, protect, unlock,
} from "./helpers/offlineDraft.mjs";
import { registerDraftCompositionTests } from "./helpers/draftComposition.mjs";
import { doubleText, optionFits } from "../../scripts/tests/helpers/documentReadability.mjs";
import {
  checkComparison, checkComparisonBounds, checkComparisonRestore, checkComparisonSwitch, checkComparisonZoom,
  checkIndependentCopies, checkLongDraft, interruptPromotion,
} from "./helpers/draftComparison.mjs";

test("two offline drafts can be compared before replacement without saving", { timeout: 45000 }, checkComparison);
test("two offline editors can review divergent copies exchanged as actual files", { timeout: 60000 }, checkIndependentCopies);
test("draft comparison is lazy, literal and bounded even for large changes", { timeout: 45000 }, checkComparisonBounds);
test("draft comparison keeps the selected item in view on a short touch screen", { timeout: 30000 }, checkComparisonSwitch);
test("draft comparison is readable in all six languages at double text", { timeout: 45000 }, checkComparisonZoom);
test("draft comparison and opening long documents preserve direction and every line", { timeout: 45000 }, checkLongDraft);
test("draft comparison can inspect an interrupted save without resolving it", { timeout: 45000 }, checkComparisonRestore);
test("a failed draft unlock keeps the retry field and explanation together", { timeout: 30000 }, checkDraftUnlock);
test("a short first-save dialog shows repeated errors on Enter", { timeout: 30000 }, checkFirstSaveError);
test("a refused import leaves the warning and More in view", { timeout: 30000 }, checkRejectedImport);
test("an unreadable draft offers file selection again without a storage warning", checkUnreadableDraft);
registerDraftPickerTests();
test("touch undo preserves exact separators across save, restart and export", { timeout: 30000 }, checkTouchUndo);
test("a blank line between mixed line endings survives editing, restart and export", { timeout: 30000 }, checkMixedLineBreaks);
test("a slow draft save keeps focus through failure and cancellation", checkDraftWriteFocus);
test("a draft save button returns to the revision while the shortcut preserves selection", checkSavedFocus);
test("a failed save shortcut keeps the warning and selected field in view", checkShortcutFailure);
for (const action of ["select", "replace", "title", "redo"])
  test("personal undo history stays with its owner · " + action, { timeout: 30000 }, t => checkDraftHistory(t, action));
for (const field of ["title", "body"])
  test(`oversized ${field} input explains the refusal and keeps the original selection`, { timeout: 30000 }, t => checkRejectedEdit(t, field));
registerDraftCompositionTests();
test("save waits for IME commit in title and body, then cancellation preserves focus and text", { timeout: 30000 }, checkCompositionShortcut);
test("keyboard cancellation returns to the text selection or the More disclosure without a download", { timeout: 30000 }, async t => {
  const f = await launch(t), page = await f.restart();
  const key = k => page.keyboard.press(k);
  const focused = name => by(page, name).evaluate(e => document.activeElement === e);
  const downloads = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  const text = "读书会纪要\n讨论下一期的选题。\n".repeat(36);
  await by(page, "title").fill("图书馆读书会纪要");
  await by(page, "body").fill(text);
  await page.emulateMedia({ forcedColors: "active" });
  assert.ok(await page.evaluate(() => matchMedia("(forced-colors: active)").matches));
  for (const name of ["title", "body"]) {
    const field = by(page, name);
    const cursor = () => field.evaluate(e => [e.selectionStart, e.selectionEnd, e.selectionDirection, e.scrollTop]);
    await field.focus();
    await field.evaluate((e, start) => { e.setSelectionRange(start, start + 6, "backward"); e.scrollTop = 320; }, name === "title" ? 1 : 110);
    const before = await cursor();
    await key("Control+s");
    await by(page, "cancel").waitFor();
    assert.ok(await focused("cancel"));
    await key("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.ok(await focused(name));
    assert.deepEqual(await cursor(), before);
    const [style, width] = await field.evaluate(e => [getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth]);
    assert.ok(style === "solid" && parseFloat(width) >= 2, name + " forced-color focus");
  }
  await page.emulateMedia({ forcedColors: "none" });
  await by(page, "more").focus();
  await key("Enter");
  assert.ok(await page.locator("#file-actions").evaluate(e => document.activeElement === e));
  await key("Tab");
  assert.ok(await page.locator("#file-actions button").first().evaluate(e => e === document.activeElement));
  await key("Escape");
  assert.ok(await focused("more"));
  assert.equal(await by(page, "more").getAttribute("aria-expanded"), "false");
  await key("Space");
  await key("Tab");
  await key("Tab");
  assert.ok(await focused("export"));
  await key("Enter");
  await by(page, "cancel").waitFor();
  assert.ok(await focused("cancel"));
  await key("Enter");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.ok(await focused("more"));
  assert.equal(await by(page, "body").inputValue(), text);
  assert.deepEqual(downloads, []);
});
test("the offline handoff has a keyboard-readable source and cancels to a visible control", { timeout: 30000 }, checkHandoffPreview);
test("offline minutes round-trip through the actual file after two browser restarts", { timeout: 45000 }, async t => {
  const f = await launch(t);
  const first = await f.restart();
  await by(first, "title").fill("十二月纪要");
  await by(first, "body").fill("保留一行\nsecond");
  await by(first, "save").click();
  await by(first, "key").fill(phrase);
  await by(first, "repeat").fill("another test phrase");
  await by(first, "confirm").click();
  await first.getByRole("alert").waitFor();
  await by(first, "cancel").click();
  await first.keyboard.press("Control+s");
  assert.equal(await by(first, "key").inputValue(), "");
  await by(first, "cancel").click();
  await firstSave(first);
  const second = await f.restart();
  await by(second, "key").waitFor();
  assert.doesNotMatch(await second.locator("body").innerText(), /十二月|保留/);
  assert.equal(await by(second, "body").count(), 0);
  await by(second, "key").fill("wrong fixture only");
  await by(second, "unlock").click();
  await second.getByRole("alert").waitFor();
  assert.equal(await by(second, "title").count(), 0);
  await unlock(second);
  assert.equal(await by(second, "title").inputValue(), "十二月纪要");
  assert.equal(await by(second, "body").inputValue(), "保留一行\nsecond");
  await by(second, "body").fill("second edition");
  await by(second, "save").click();
  await second.locator('[data-testid="personal-saved"][data-revision="2"]').waitFor();
  await by(second, "lock").click();
  await by(second, "key").waitFor();
  assert.equal(await by(second, "body").count(), 0);
  const third = await f.restart();
  await unlock(third);
  assert.equal(await by(third, "body").inputValue(), "second edition");
  assert.equal(await by(third, "saved").getAttribute("data-revision"), "2");
  await by(third, "title").fill("尚未确认的新标题");
  await by(third, "more").click();
  assert.equal(await by(third, "remove").isDisabled(), true);
  await by(third, "more").click();
  await by(third, "lock").click();
  await by(third, "confirm").click();
  await unlock(third);
  assert.equal(await by(third, "title").inputValue(), "十二月纪要");
  await more(third, "remove");
  assert.match(await third.getByRole("dialog").innerText(), /十二月纪要/);
  assert.match(await third.getByRole("dialog").innerText(), /2/);
  assert.equal(await by(third, "cancel").evaluate(el => document.activeElement === el), true);
  await by(third, "cancel").click();
  assert.equal(await by(third, "body").inputValue(), "second edition");
  await more(third, "remove");
  await by(third, "confirm").click();
  await by(third, "status").waitFor();
  assert.equal(await by(third, "body").inputValue(), "");
  const fresh = await f.tab();
  assert.equal(await by(fresh, "title").inputValue(), "");
});

test("a stale tab keeps its unsaved edits and offers an explicit plaintext backup", { timeout: 30000 }, async t => {
  const f = await launch(t), a = await f.restart();
  await by(a, "title").fill("First");
  await firstSave(a);
  await by(a, "title").fill("Temporary edit");
  await by(a, "title").fill("First");
  await by(a, "save").click();
  assert.equal(await by(a, "saved").getAttribute("data-revision"), "1");
  assert.equal(await a.getByRole("alert").count(), 0, "a verified unchanged draft is not an error");
  const b = await f.tab();
  await unlock(b);
  await by(b, "body").fill("old tab work");
  await by(a, "title").fill("New accepted title");
  await by(a, "save").click();
  await a.locator('[data-testid="personal-saved"][data-revision="2"]').waitFor();
  await by(b, "save").click();
  await b.getByRole("alert").waitFor();
  assert.equal(await by(b, "body").inputValue(), "old tab work");
  assert.equal(await by(b, "save").isDisabled(), true);
  await more(b, "export");
  await by(b, "cancel").click();
  await more(b, "export");
  const downloading = b.waitForEvent("download");
  await by(b, "confirm").click();
  const file = await downloading;
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.equal(backup.title, "First");
  assert.equal(backup.payload[0].text, "old tab work");
  assert.deepEqual(Object.keys(backup).sort(), ["format", "payload", "title", "version"]);
  await by(b, "lock").click();
  await by(b, "cancel").click();
  assert.equal(await by(b, "body").inputValue(), "old tab work");
  const c = await f.tab();
  await unlock(c);
  assert.equal(await by(c, "title").inputValue(), "New accepted title");
});

test("the first interrupted save is never presented as confirmed or silently discarded", { timeout: 30000 }, async t => {
  const f = await launch(t), a = await f.restart();
  await by(a, "body").fill("unconfirmed only");
  await interruptPromotion(a, 1);
  await protect(a);
  await a.getByRole("alert").waitFor();
  assert.equal(await by(a, "saved").count(), 0);
  assert.equal(await by(a, "save").isDisabled(), true);
  const b = await f.restart();
  await unlock(b);
  await by(b, "recovery").waitFor();
  assert.equal(await by(b, "keep-saved").count(), 0);
  assert.equal(await by(b, "compare").count(), 0);
  assert.equal(await by(b, "saved").count(), 0);
  await by(b, "lock").click();
  await unlock(b);
  await by(b, "use-pending").click();
  await by(b, "confirm").click();
  assert.equal(await by(b, "saved").getAttribute("data-revision"), "1");
  assert.equal(await by(b, "body").inputValue(), "unconfirmed only");
});

test("an interrupted promotion shows the saved and pending editions after offline restart", { timeout: 30000 }, async t => {
  const f = await launch(t), a = await f.restart();
  await by(a, "body").fill("confirmed text");
  await firstSave(a);
  await interruptPromotion(a, 2);
  await by(a, "body").fill("interrupted text");
  await by(a, "save").click();
  await a.getByRole("alert").waitFor();
  assert.equal(await by(a, "body").inputValue(), "interrupted text");
  const b = await f.restart();
  await unlock(b);
  await by(b, "recovery").waitFor();
  assert.match(await by(b, "recovery").innerText(), /confirmed text/);
  assert.match(await by(b, "recovery").innerText(), /interrupted text/);
  assert.equal(await by(b, "save").count(), 0);
  for (const [index, expected] of ["confirmed text", "interrupted text"].entries()) {
    const panel = by(b, "recovery").getByRole("region", { name: new RegExp("第 " + (index + 1) + " 版") });
    assert.equal(await panel.count(), 1);
    assert.match(await panel.innerText(), new RegExp(expected));
    const action = index ? "export-pending" : "export-saved";
    await by(b, action).click();
    assert.match(await b.getByRole("dialog").innerText(), new RegExp("第 " + (index + 1) + " 版"));
    await by(b, "cancel").click();
    await by(b, action).click();
    const transfer = b.waitForEvent("download");
    await by(b, "confirm").click();
    const file = await transfer;
    assert.equal(file.suggestedFilename(), "cyanrex-task-draft-r" + (index + 1) + ".json");
    const copy = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.equal(copy.payload[0].text, expected);
    assert.deepEqual(Object.keys(copy).sort(), ["format", "payload", "title", "version"]);
    assert.equal(await by(b, "recovery").getByRole("article").count(), 2);
  }
  await by(b, "use-pending").click();
  await by(b, "cancel").click();
  await by(b, "use-pending").click();
  await by(b, "confirm").click();
  assert.equal(await by(b, "body").inputValue(), "interrupted text");
  assert.equal(await by(b, "saved").getAttribute("data-revision"), "2");
});

test("history restoration clears private DOM before showing the page and requires a fresh unlock", { timeout: 30000 }, async t => {
  const f = await launch(t), page = await f.restart();
  await by(page, "body").fill("private page");
  await firstSave(page);
  assert.deepEqual(await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    const hidden = [document.documentElement.hidden, document.querySelectorAll("textarea,input").length];
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return [...hidden, document.querySelectorAll("textarea").length];
  }), [true, 0, 0]);
  await by(page, "key").waitFor();
  assert.equal(await by(page, "key").inputValue(), "");
  await unlock(page);
  assert.equal(await by(page, "body").inputValue(), "private page");
  await page.goto("about:blank");
  await page.goBack();
  await by(page, "key").waitFor();
  assert.equal(await by(page, "body").count(), 0);
});

test("storage denial or invalid data cannot open an empty editor or disclose error details", { timeout: 30000 }, async t => {
  const f = await launch(t), page = await f.restart();
  await by(page, "title").fill("local only");
  await firstSave(page);
  await page.evaluate(() => {
    const original = window.indexedDB;
    window.restoreStorage = () => Object.defineProperty(window, "indexedDB", { configurable: true, value: original });
    Object.defineProperty(window, "indexedDB", { configurable: true, get() { throw new Error("internal detail"); } });
  });
  await by(page, "lock").click();
  await page.getByRole("alert").waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /internal detail|local only/);
  assert.equal(await by(page, "body").count(), 0);
  await page.evaluate(() => { window.restoreStorage(); });
  await by(page, "check").click();
  await by(page, "key").waitFor();
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const db = indexedDB.open("cyanrex.personal-draft");
      db.onerror = reject;
      db.onsuccess = () => {
        const tx = db.result.transaction("revisions", "readwrite");
        tx.objectStore("revisions").put({ version: 55, arbitrary: "damaged record" }, "personal");
        tx.oncomplete = resolve;
        tx.onabort = reject;
        db.result.close();
      };
    });
  });
  const reopened = await f.restart();
  await reopened.getByRole("alert").waitFor();
  assert.doesNotMatch(await reopened.locator("body").innerText(), /damaged record/);
  assert.equal(await by(reopened, "save").count(), 0);
  assert.equal(await by(reopened, "unlock").count(), 0);
  assert.deepEqual(await reopened.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
});

test("portable input is reviewed before replacement and survives native editing on a narrow viewport", { timeout: 35000 }, async t => {
  const f = await launch(t, true), p = await f.restart();
  const original = { format: "cyanrex.task-draft", version: 1, title: "Résumé", payload: [
    { kind: "text", id: "alpha", revision: 2, filename: "notes.md", language: "markdown", text: "台北\r\n서울\r\nA" },
    { kind: "text", id: "beta", revision: 9, filename: "future.txt", language: "future.v3", text: "保留" },
  ] };
  await by(p, "title").fill("new idea");
  const upload = async item => {
    await by(p, "more").click();
    await by(p, "import").setInputFiles({ name: "sample.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(item)) });
  };
  await upload(original);
  await by(p, "cancel").tap();
  assert.ok(await by(p, "more").evaluate(e => e === document.activeElement));
  assert.equal(await by(p, "title").inputValue(), "new idea");
  await upload({ ...original, extra: "rejected" });
  await p.getByRole("alert").waitFor();
  assert.equal(await by(p, "title").inputValue(), "new idea");
  await upload({ ...original, payload: Array.from({ length: 33 }, (_, i) => ({ ...original.payload[0], id: String(i) })) });
  await p.getByRole("alert").filter({ hasText: "32" }).waitFor();
  assert.equal(await by(p, "title").inputValue(), "new idea");
  await upload(original);
  await by(p, "confirm").tap();
  await by(p, "body").fill("台北\n서울\nB");
  await firstSave(p);
  await more(p, "export");
  const transfer = p.waitForEvent("download");
  await by(p, "confirm").tap();
  const result = JSON.parse(await readFile(await (await transfer).path(), "utf8"));
  original.payload[0].text = "台北\r\n서울\r\nB";
  original.payload[0].revision++;
  assert.deepEqual(result, original);
  await by(p, "items").selectOption("beta");
  assert.equal(await by(p, "body").inputValue(), "保留");
  const labels = new Set();
  await p.setViewportSize({ width: 320, height: 390 });
  for (const locale of interfaceLocales) {
    await by(p, "locale").selectOption(locale);
    labels.add(await by(p, "save").innerText());
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.ok(await p.locator(".local-label").isVisible(), locale + " offline indicator");
    assert.equal(await by(p, "body").inputValue(), "保留");
    assert.ok(await by(p, "save").evaluate(el => el.getBoundingClientRect().height >= 40));
    assert.ok(await by(p, "save").evaluate(el => {
      const right = el.closest("main").getBoundingClientRect().right;
      return Math.abs(el.getBoundingClientRect().right - right) <= 1;
    }), locale + " save action stays on the right when the toolbar wraps");
  }
  assert.equal(labels.size, 6);
});

test("edits cannot strand a draft above the portable size limit", { timeout: 35000 }, async t => {
  const f = await launch(t), page = await f.restart();
  const payload = Array.from({ length: 32 }, (_, i) => ({
    id: "part" + i, revision: 1, kind: "text", language: "plaintext", filename: "part.txt",
    text: i ? "a".repeat(256 * 1024) : "before",
  }));
  const text = JSON.stringify({ format: "cyanrex.task-draft", version: 1, title: "Large", payload });
  await by(page, "more").click();
  await by(page, "import").setInputFiles({ name: "large.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await by(page, "confirm").click();
  await by(page, "body").fill("b".repeat(256 * 1024));
  await page.getByRole("alert").filter({ hasText: "8 MiB" }).waitFor();
  assert.equal(await by(page, "body").inputValue(), "before");
  await by(page, "body").fill("after");
  await firstSave(page);
  const next = await f.restart();
  await unlock(next);
  assert.equal(await by(next, "body").inputValue(), "after");
  assert.equal(await by(next, "items").locator("option").count(), 32);
  await by(next, "items").selectOption("part31");
  assert.equal((await by(next, "body").inputValue()).length, 256 * 1024);
});

test("an offline third-edition copy keeps only one text while the private fourth edition survives restart", { timeout: 45000 }, async t => {
  const f = await launch(t, true), page = await f.restart();
  const { thirdEdition } = await import("../../scripts/tests/helpers/thirdEdition.mjs");
  const original = { format: "cyanrex.task-draft", version: 1, title: "Private title", payload: [
    { id: "sibling", revision: 1, kind: "text", filename: "private.md", language: "markdown", text: "Sibling stays here" },
    { id: "selected", revision: 9, kind: "text", filename: thirdEdition.filename, language: thirdEdition.language, text: "first" },
  ] };
  await by(page, "more").click();
  await by(page, "import").setInputFiles({ name: "draft.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(original)) });
  await by(page, "confirm").click();
  await firstSave(page);
  await by(page, "items").selectOption({ index: 1 });
  await by(page, "body").fill("second edition");
  await by(page, "save").click();
  await page.locator('[data-testid="personal-saved"][data-revision="2"]').waitFor();
  const text = thirdEdition.text;
  await by(page, "body").fill(text);
  await by(page, "more").click();
  assert.ok(await by(page, "handoff").isDisabled());
  await by(page, "more").click();
  await by(page, "save").click();
  await page.locator('[data-testid="personal-saved"][data-revision="3"]').waitFor();
  const downloads = [];
  page.on("download", value => downloads.push(value));
  await more(page, "handoff");
  assert.equal(await by(page, "copy-preview").textContent(), text);
  assert.ok(await by(page, "items").isDisabled());
  // A queued change behind the modal must never switch the reviewed text to a private sibling.
  await by(page, "items").evaluate(select => {
    select.selectedIndex = 0;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await by(page, "copy-preview").textContent(), text);
  assert.equal(await page.locator("dialog script").count(), 0);
  assert.ok(await by(page, "cancel").evaluate(el => el === document.activeElement));
  assert.doesNotMatch(await page.locator("dialog").innerText(), /Private title|Sibling/);
  await by(page, "cancel").click();
  assert.equal(downloads.length, 0);
  assert.equal(await by(page, "items").inputValue(), "selected");
  await more(page, "handoff");
  const [download] = await Promise.all([page.waitForEvent("download"), by(page, "confirm").click()]);
  assert.equal(download.suggestedFilename(), "cyanrex-handoff-r3.json");
  const bytes = await readFile(await download.path());
  await by(page, "body").fill("fourth edition");
  await by(page, "save").click();
  await page.locator('[data-testid="personal-saved"][data-revision="4"]').waitFor();
  const { decodeTextHandoff } = await import("../../engine/src/bin/cyanrex-platform/session_ui/task-save/taskTextHandoff.js");
  assert.deepEqual(bytes, Buffer.from(JSON.stringify(thirdEdition)));
  const copy = await decodeTextHandoff(bytes.toString("utf8"));
  assert.equal(copy.text, text); assert.equal(copy.revision, 3);
  assert.doesNotMatch(bytes.toString("utf8"), /Sibling|fourth edition|Private title|local-|secret|phrase/);
  assert.equal(downloads.length, 1);
  const next = await f.restart();
  await unlock(next);
  await next.locator('[data-testid="personal-saved"][data-revision="4"]').waitFor();
  assert.equal(await by(next, "body").inputValue(), "Sibling stays here");
  await by(next, "items").selectOption({ index: 1 });
  assert.equal(await by(next, "body").inputValue(), "fourth edition");
});

test("a separate tab saving before handoff confirmation causes no stale download", { timeout: 30000 }, async t => {
  const f = await launch(t), a = await f.restart();
  await by(a, "body").fill("saved in first tab");
  await firstSave(a);
  const b = await f.tab();
  await unlock(b);
  await by(b, "body").waitFor();
  let downloads = 0;
  a.on("download", () => { downloads++; });
  await more(a, "handoff");
  await by(b, "body").fill("another tab");
  await by(b, "save").click();
  await b.locator('[data-testid="personal-saved"][data-revision="2"]').waitFor();
  await by(a, "confirm").click();
  await a.getByRole("alert").waitFor();
  assert.equal(downloads, 0);
  assert.equal(await by(a, "body").inputValue(), "saved in first tab");
  assert.equal(await a.locator("dialog").count(), 0);
});

test("an import invalidated by pagehide cannot decode old bytes or release the next import", { timeout: 30000 }, async t => {
  const f = await launch(t), page = await f.restart();
  await page.evaluate(() => {
    window.reads = [];
    window.decoded = [];
    const read = File.prototype.arrayBuffer;
    const decode = TextDecoder.prototype.decode;
    File.prototype.arrayBuffer = async function () {
      const bytes = await read.call(this);
      await new Promise(resolve => window.reads.push({ bytes, resolve }));
      return bytes;
    };
    TextDecoder.prototype.decode = function (input, ...options) {
      const index = window.reads.findIndex(entry => entry.bytes === input?.buffer);
      if (index >= 0) window.decoded.push(index);
      return decode.call(this, input, ...options);
    };
  });
  const begin = async index => {
    await by(page, "more").click();
    await by(page, "import").setInputFiles({
      name: "draft.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ format: "cyanrex.task-draft", version: 1, title: "copy " + index, payload: [] })),
    });
    await page.waitForFunction(i => !!window.reads[i], index);
  };
  await begin(0);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await begin(1);
  await page.evaluate(async () => {
    window.reads[0].resolve();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await by(page, "more").isDisabled(), true);
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.evaluate(() => window.reads[1].resolve());
  await by(page, "confirm").click();
  assert.equal(await by(page, "title").inputValue(), "copy 1");
  assert.deepEqual(await page.evaluate(() => window.decoded), [1]);
});

test("locking during handoff preparation retires the download until a fresh confirmation", { timeout: 30000 }, async t => {
  const f = await launch(t), page = await f.restart();
  await by(page, "body").fill("local handoff fixture");
  await firstSave(page);
  const downloads = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async (...args) => {
      crypto.subtle.digest = digest;
      const result = await digest(...args);
      await new Promise(resolve => { window.finishCopy = resolve; });
      return result;
    };
  });
  await more(page, "handoff");
  await by(page, "confirm").click();
  await page.waitForFunction(() => !!window.finishCopy);
  assert.equal(await by(page, "confirm").isDisabled(), true);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await unlock(page);
  await by(page, "saved").waitFor();
  await more(page, "handoff");
  await page.evaluate(async () => {
    window.finishCopy();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await by(page, "copy-preview").textContent(), "local handoff fixture");
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.deepEqual(downloads, []);
  const [file] = await Promise.all([page.waitForEvent("download"), by(page, "confirm").click()]);
  assert.equal(await file.failure(), null);
  assert.deepEqual(downloads, ["cyanrex-handoff-r1.json"]);
});

test("a filled draft exposes stable field names in each language in keyboard order", { timeout: 30000 }, async t => {
  const f = await launch(t, true), page = await f.restart();
  const names = {
    en: ["Draft title", "Draft text"], es: ["Título del borrador", "Texto del borrador"],
    ja: ["下書きのタイトル", "下書きの本文"], ko: ["초안 제목", "초안 본문"],
    "zh-CN": ["草稿标题", "草稿正文"], "zh-Hant": ["草稿標題", "草稿內文"],
  };
  await by(page, "title").fill("周六读书会");
  await by(page, "body").fill("一楼阅读区集合。");
  for (const lang of interfaceLocales) {
    await by(page, "locale").selectOption(lang);
    await by(page, "save").focus();
    for (const name of names[lang]) {
      await page.keyboard.press("Tab");
      const box = page.getByRole("textbox", { name, exact: true });
      assert.equal(await box.count(), 1, name);
      assert.ok(await box.evaluate(el => el === document.activeElement));
    }
  }
});

test("double text preserves title navigation and the selected language at 320px", { timeout: 30000 }, async t => {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 640 });
  await by(page, "title").fill("图书馆纪要");
  const titleSize = () => by(page, "title").evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const normal = await titleSize();
  await doubleText(page);
  assert.equal(await titleSize(), normal * 2);
  await checkLongTitle(page);
  for (const lang of interfaceLocales) {
    await by(page, "locale").selectOption(lang);
    await optionFits(by(page, "locale"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test("double text keeps the handoff filename and language readable at 320px", { timeout: 30000 }, async t => {
  const f = await launch(t, true), page = await f.restart();
  await by(page, "body").fill("Saturday book club minutes");
  await firstSave(page);
  await doubleText(page);
  for (const lang of interfaceLocales) {
    await by(page, "locale").selectOption(lang);
    await more(page, "handoff");
    const dialog = page.getByRole("dialog");
    const labels = dialog.locator("#review-target bdi");
    assert.deepEqual(await labels.allTextContents(), ["untitled.txt", "plaintext"]);
    assert.ok(await labels.evaluateAll(elements => elements.every(el =>
      el.offsetHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)), lang + " short identifiers wrap by character");
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press("Shift+Tab");
    assert.ok(await dialog.getByRole("region").evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await by(page, "more").evaluate(el => el === document.activeElement));
  }
});
