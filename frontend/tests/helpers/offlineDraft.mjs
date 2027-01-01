import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildLocalDraftPreview } from "../../scripts/build-local-draft-preview.mjs";
import { checkUnlockFeedback, checkWriteFocus, delayWriteFailure } from "./unlockFeedback.mjs";
import { interfaceLocales } from "./interfaceLocales.mjs";

const phrase = "an offline test only 123";
let chromium, directory, url;
before(async () => {
  ({ chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright"));
  directory = await mkdtemp(join(tmpdir(), "cyanrex-offline-preview-"));
  url = pathToFileURL(await buildLocalDraftPreview(directory)).href;
});
after(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

async function launch(t, mobile = false) {
  const dir = await mkdtemp(join(directory, "profile-"));
  const errors = [];
  let context;
  t.after(async () => {
    await context?.close();
    assert.deepEqual(errors, []);
  });
  async function tab() {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", () => errors.push("page error"));
    page.on("websocket", () => errors.push("network socket"));
    page.on("request", r => { if (r.url() !== url && !r.url().startsWith("blob:")) errors.push("unexpected resource"); });
    await page.goto(url);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await page.getByTestId("personal-app").waitFor();
    return page;
  }
  async function restart() {
    await context?.close();
    context = await chromium.launchPersistentContext(dir, { locale: "zh-CN", offline: true, headless: true,
      executablePath: process.env.CYANREX_CHROMIUM_PATH, acceptDownloads: true,
      viewport: mobile ? { width: 360, height: 740 } : { width: 1280, height: 800 },
      hasTouch: mobile, isMobile: mobile });
    return tab();
  }
  return { tab, restart };
}

const by = (page, name) => page.getByTestId("personal-" + name);
async function unlock(page) {
  await by(page, "key").fill(phrase);
  await by(page, "unlock").click();
}
async function protect(page) {
  await by(page, "save").click();
  await by(page, "key").fill(phrase);
  await by(page, "repeat").fill(phrase);
  await by(page, "confirm").click();
}
async function firstSave(page) {
  await protect(page);
  await by(page, "saved").waitFor();
}
async function more(page, action) {
  await by(page, "more").click();
  await by(page, action).click();
}

export async function checkDraftWriteFocus(t) {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 340 });
  await by(page, "body").fill("Book club");
  await checkWriteFocus(page, "personal", phrase);
  assert.equal(await by(page, "body").inputValue(), "Book club");
}

export async function checkSavedFocus(t) {
  const f = await launch(t, true), page = await f.restart();
  const field = by(page, "body");
  await page.setViewportSize({ width: 320, height: 340 });
  for (const revision of [1, 2, 3]) {
    await field.fill("Book club " + revision);
    if (revision === 3) {
      await field.evaluate(el => el.setSelectionRange(1, 3));
      await field.press("ControlOrMeta+s");
    } else {
      await by(page, "save").press("Enter");
      if (revision === 1) {
        for (const id of ["key", "repeat"]) await by(page, id).fill(phrase);
        await by(page, "confirm").press("Enter");
      }
    }
    await by(page, "saved").waitFor();
    assert.equal(await by(page, "saved").getAttribute("data-revision"), String(revision));
    if (revision === 3) {
      assert.ok(await field.evaluate(el => document.activeElement === el && el.selectionStart === 1 && el.selectionEnd === 3));
    } else {
      assert.ok(await by(page, "saved").evaluate(el => {
        const status = el.closest('[role="status"]'), rect = el.getBoundingClientRect();
        return document.activeElement === status && rect.top >= -1 && rect.bottom <= innerHeight + 1;
      }), "the saved revision is visible and focused");
      await page.keyboard.press("Tab");
      assert.ok(await by(page, "lock").evaluate(el => document.activeElement === el));
    }
  }
  for (const move of [false, true]) {
    await field.fill("Book club update");
    const fail = await delayWriteFailure(page, by(page, "save"));
    if (move) await by(page, "locale").focus();
    await fail();
    const alert = page.getByRole("alert");
    await alert.waitFor();
    const target = move ? by(page, "locale") : alert;
    assert.ok(await target.evaluate(el => el === document.activeElement), "respect a new selection during the write");
    assert.equal(await field.inputValue(), "Book club update");
    assert.equal(await by(page, "status").getAttribute("data-revision"), "3");
  }
}

export async function checkShortcutFailure(t) {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 258 });
  await by(page, "title").fill("读书会");
  await firstSave(page);
  const locale = by(page, "locale");
  const inView = el => {
    const r = el.getBoundingClientRect();
    return r.top >= -1 && r.bottom <= innerHeight + 1;
  };
  for (const name of ["body", "title"]) {
    const field = by(page, name);
    const text = "本周六共读" + (name === "body" ? "\n阅读议程".repeat(30) : "");
    await field.fill(text);
    await field.evaluate(el => {
      el.setSelectionRange(1, 3, "backward");
      el.scrollTop = 0;
      el.scrollIntoView({ block: "start" });
    });
    const fail = await delayWriteFailure(page, field, "ControlOrMeta+s");
    await fail();
    const alert = page.getByRole("alert");
    await alert.waitFor();
    assert.equal(await field.inputValue(), text);
    assert.equal(await by(page, "status").getAttribute("data-revision"), "1");
    assert.deepEqual(await field.evaluate(el => [
      el === document.activeElement, el.selectionStart, el.selectionEnd, el.selectionDirection, el.scrollTop,
    ]), [true, 1, 3, "backward", 0]);
    assert.ok(await alert.evaluate(inView), name + " shortcut error is fully visible");
    assert.equal(await field.getAttribute("aria-describedby"), await alert.getAttribute("id"));
    assert.ok(await field.evaluate(el => {
      const r = el.getBoundingClientRect();
      return Math.min(innerHeight, r.bottom) - Math.max(0, r.top) >= 44;
    }), name + " remains in view");
  }
  await locale.focus();
  await locale.selectOption("es");
  assert.ok(await locale.evaluate(inView), "translating the error does not scroll away from the language selector");
  const fail = await delayWriteFailure(page, by(page, "body"), "ControlOrMeta+s");
  await locale.focus();
  await fail();
  await page.getByRole("alert").waitFor();
  assert.ok(await locale.evaluate(el => el === document.activeElement));
  assert.ok(await locale.evaluate(inView), "late failure respects a new selection");
  await by(page, "body").press("ControlOrMeta+s");
  await by(page, "saved").waitFor();
  assert.equal(await by(page, "saved").getAttribute("data-revision"), "2");
  assert.equal(await page.getByRole("alert").count(), 0);
  const cold = await f.restart();
  await unlock(cold);
  assert.equal(await by(cold, "title").inputValue(), "本周六共读");
  assert.equal(await by(cold, "body").inputValue(), "本周六共读" + "\n阅读议程".repeat(30));
}

export async function checkDraftHistory(t, action) {
  const f = await launch(t, true), page = await f.restart();
  const entry = (id, text) => ({ kind: "text", id, revision: 2, filename: id + ".txt", language: "plaintext", text });
  const input = { format: "cyanrex.task-draft", version: 1, title: "A",
    payload: [entry("first", "A"), entry("next", action === "redo" ? "A" : "AB")] };
  async function importCopy(draft, button) {
    await by(page, "more").click();
    await by(page, "import").setInputFiles({ name: "minutes.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(draft)) });
    await by(page, button).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
  }
  await importCopy(input, "confirm");
  const field = by(page, action === "title" ? "title" : "body");
  await field.press("End");
  await field.pressSequentially("B");
  assert.equal(await field.inputValue(), "AB");
  // Rejecting a replacement must preserve the current editor's undo and redo history.
  await importCopy(input, "cancel");
  await field.press("ControlOrMeta+z");
  assert.equal(await field.inputValue(), "A");
  if (action !== "redo") {
    await field.press("ControlOrMeta+Shift+z");
    assert.equal(await field.inputValue(), "AB");
  }
  const expected = structuredClone(input);
  if (action === "title") expected.title = "AB";
  else {
    expected.payload[0].text = action === "redo" ? "A" : "AB";
    expected.payload[0].revision += action === "redo" ? 2 : 3;
  }
  if (action === "select" || action === "redo") await by(page, "items").selectOption("next");
  else await importCopy(expected, "confirm");
  await field.press(action === "redo" ? "ControlOrMeta+Shift+z" : "ControlOrMeta+z");
  assert.equal(await field.inputValue(), action === "redo" ? "A" : "AB");
  await firstSave(page);
  const cold = await f.restart();
  await unlock(cold);
  await more(cold, "export");
  const download = cold.waitForEvent("download");
  await by(cold, "confirm").click();
  assert.deepEqual(JSON.parse(await readFile(await (await download).path(), "utf8")), expected);
}

function draftFile(text) {
  const payload = [{ kind: "text", id: "minutes", revision: 1, filename: "notes.txt", language: "plaintext", text }];
  return { name: "minutes.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "cyanrex.task-draft", version: 1, title: "Meeting", payload })) };
}

async function pickDraft(page) {
  await by(page, "more").tap();
  const pending = page.waitForEvent("filechooser");
  await page.locator("#file-actions button").first().tap();
  return pending;
}

export async function openLargeDraft(page, payload, replacement) {
  const text = JSON.stringify({ format: "cyanrex.task-draft", version: 1, title: "Large", payload });
  const bytes = Buffer.byteLength(text), limit = 8 * 1024 * 1024;
  assert.ok(bytes <= limit);
  assert.ok(bytes - Buffer.byteLength(payload[0].text) + Buffer.byteLength(replacement) > limit);

  // Keep the full document on disk, outside the browser automation message.
  const file = join(await mkdtemp(join(directory, "import-")), "large.json");
  await writeFile(file, text, { flag: "wx", mode: 0o600 });
  await by(page, "more").click();
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "打开 JSON 草稿" }).click(),
  ]);
  await picker.setFiles(file);
  await by(page, "confirm").click();
  assert.equal(await by(page, "body").inputValue(), payload[0].text);
  assert.equal(await by(page, "items").locator("option").count(), payload.length);
}

export async function checkUnreadableDraft(t) {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 258 });
  await by(page, "body").fill("初稿");
  await firstSave(page);
  await by(page, "body").fill("尚未保存的纪要");
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      throw new DOMException("synthetic unreadable file", "NotReadableError");
    };
  });
  await (await pickDraft(page)).setFiles(draftFile("新纪要"));
  const alert = page.getByRole("alert");
  await alert.waitFor();
  assert.match(await alert.innerText(), /无法读取.*文件/);
  assert.ok(await by(page, "more").evaluate(el => el === document.activeElement));
  assert.equal(await by(page, "status").getAttribute("data-revision"), "1");
  assert.equal(await by(page, "body").inputValue(), "尚未保存的纪要");
  const labels = new Set();
  for (const locale of interfaceLocales) {
    await by(page, "locale").selectOption(locale);
    labels.add(await alert.innerText());
  }
  assert.equal(labels.size, interfaceLocales.length);
  await (await pickDraft(page)).setFiles(draftFile("新纪要"));
  await by(page, "compare").waitFor();
  await by(page, "cancel").click();
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(await by(page, "body").inputValue(), "尚未保存的纪要");
}

export function registerDraftPickerTests() {
  test("a late draft picker cannot read into an accepted replacement", { timeout: 30000 }, checkLateDraft);
  for (const decision of ["new picker canceled", "save canceled", "return to first item", "close More"]) {
    test("a late draft picker no longer owns the document · " + decision, { timeout: 30000 },
      t => checkRetiredPicker(t, decision));
  }
}

async function checkRetiredPicker(t, decision) {
  const f = await launch(t, true), page = await f.restart();
  const draft = JSON.parse(draftFile("First").buffer);
  draft.payload.push({ ...draft.payload[0], id: "next", filename: "agenda.txt", text: "Next" });
  await by(page, "import").setInputFiles({ ...draftFile(""), buffer: Buffer.from(JSON.stringify(draft)) });
  await by(page, "confirm").click();
  const old = await pickDraft(page);
  if (decision === "new picker canceled") {
    const pending = page.waitForEvent("filechooser");
    await page.locator("#file-actions button").first().tap();
    await (await pending).setFiles([]);
  } else if (decision === "save canceled") {
    await by(page, "save").tap();
    await by(page, "cancel").tap();
  } else if (decision === "return to first item") {
    await by(page, "items").selectOption("next");
    await by(page, "items").selectOption("minutes");
  } else {
    await page.locator("#file-actions button").first().press("Escape");
    assert.equal(await by(page, "more").getAttribute("aria-expanded"), "false");
  }
  const body = by(page, "body");
  await body.focus();
  await body.evaluate(el => el.setSelectionRange(1, 4));
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    window.reads = 0;
    File.prototype.arrayBuffer = function () { window.reads++; return read.call(this); };
  });
  await old.setFiles(draftFile("Stale"));
  assert.equal(await page.evaluate(() => window.reads), 0, "never start a superseded import");
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(await body.evaluate(el => [document.activeElement === el, el.value, el.selectionStart, el.selectionEnd]),
    [true, "First", 1, 4]);
  if (await by(page, "more").getAttribute("aria-expanded") === "true") await by(page, "more").tap();
  await (await pickDraft(page)).setFiles(draftFile("Current"));
  await by(page, "confirm").click();
  assert.equal(await page.evaluate(() => window.reads), 1);
  assert.equal(await body.inputValue(), "Current");
}

async function checkLateDraft(t) {
  const f = await launch(t, true), page = await f.restart();
  await by(page, "body").fill("First");
  const old = await pickDraft(page);
  await by(page, "import").setInputFiles(draftFile("Accepted"));
  await by(page, "confirm").click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    window.reads = 0;
    File.prototype.arrayBuffer = function () { window.reads++; return read.call(this); };
  });
  await old.setFiles(draftFile("Stale"));
  assert.equal(await page.evaluate(() => window.reads), 0);
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await by(page, "body").inputValue(), "Accepted");
  await (await pickDraft(page)).setFiles(draftFile("Current"));
  await by(page, "confirm").click();
  assert.equal(await page.evaluate(() => window.reads), 1);
  assert.equal(await by(page, "body").inputValue(), "Current");
}

export async function checkTouchUndo(t) {
  const f = await launch(t, true), page = await f.restart();
  const text = "甲\r乙\n丙\r\n末";
  await by(page, "import").setInputFiles(draftFile(text));
  await by(page, "confirm").click();
  const field = by(page, "body");
  await field.evaluate(el => { el.focus(); el.setSelectionRange(3, 4); });
  await field.press("Backspace");
  assert.equal(await field.inputValue(), "甲\n乙丙\n末");
  await field.press("ControlOrMeta+z");
  assert.equal(await field.inputValue(), "甲\n乙\n丙\n末");
  await firstSave(page);
  const cold = await f.restart();
  await unlock(cold);
  await more(cold, "export");
  const download = cold.waitForEvent("download");
  await by(cold, "confirm").click();
  const restored = JSON.parse(await readFile(await (await download).path(), "utf8"));
  assert.equal(restored.payload[0].text, text);
  assert.equal(restored.payload[0].revision, 3);
}

export async function checkLongTitle(page) {
  const field = by(page, "title"), title = "社区图书馆 · 周六读书会纪要";
  await field.fill(title);
  await field.press("Tab");
  assert.ok(await by(page, "body").evaluate(el => el === document.activeElement));
  assert.equal(await field.evaluate(el => getComputedStyle(el).textOverflow), "ellipsis");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await field.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Home");
  assert.ok(await field.evaluate(el => el.selectionStart === 0 && el.scrollLeft === 0));
  await page.keyboard.press("End");
  assert.ok(await field.evaluate(el => el.selectionStart === el.value.length && el.scrollLeft > 0));
  assert.equal(await field.inputValue(), title);
}

export async function checkDraftUnlock(t) {
  const f = await launch(t, true), page = await f.restart();
  await by(page, "body").fill("读书会纪要");
  await firstSave(page);
  const locked = await f.restart();
  await checkUnlockFeedback(locked, "personal", "locale");
  await unlock(locked);
  assert.equal(await by(locked, "body").inputValue(), "读书会纪要");
}

export async function checkRejectedImport(t) {
  const f = await launch(t, true), page = await f.restart();
  await by(page, "body").fill("会议纪要");
  await firstSave(page);
  await page.setViewportSize({ width: 320, height: 258 });
  const moreButton = by(page, "more");
  for (const [locale, buffer] of [["en", Buffer.from("not JSON")], ["zh-CN", Buffer.alloc(8 * 1024 * 1024 + 1)]]) {
    await by(page, "locale").selectOption(locale);
    await moreButton.evaluate(button => button.scrollIntoView({ block: "start" }));
    await moreButton.tap();
    const choosing = page.waitForEvent("filechooser");
    await page.locator("#file-actions button").first().tap();
    await (await choosing).setFiles({ name: "notes.json", mimeType: "application/json", buffer });
    const alert = page.getByRole("alert");
    await alert.waitFor();
    assert.equal(await by(page, "body").inputValue(), "会议纪要");
    assert.equal(await by(page, "saved").getAttribute("data-revision"), "1");
    assert.ok(await moreButton.evaluate(node => node === document.activeElement));
    for (const control of [alert, moreButton]) {
      assert.ok(await control.evaluate(node => {
        const r = node.getBoundingClientRect();
        return r.top >= -1 && r.bottom <= innerHeight + 1;
      }), "import error and launcher in view · " + locale);
    }
  }
  // A slow picker result must not reclaim focus from a new user selection.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      await new Promise(resolve => { window.finishDraftRead = resolve; });
      return read.call(this);
    };
  });
  await moreButton.click();
  await by(page, "import").setInputFiles({
    name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("not JSON"),
  });
  await page.waitForFunction(() => !!window.finishDraftRead);
  await by(page, "locale").focus();
  await page.evaluate(() => window.finishDraftRead());
  await page.getByRole("alert").waitFor();
  assert.ok(await by(page, "locale").evaluate(node => node === document.activeElement));
  assert.equal(await by(page, "body").inputValue(), "会议纪要");
}

export async function checkFirstSaveError(t) {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 340 });
  await by(page, "locale").selectOption("es");
  await by(page, "body").fill("Notas del encuentro");
  await by(page, "save").click();
  for (const attempt of [1, 2]) {
    await by(page, "key").fill(phrase);
    await by(page, "repeat").fill(phrase + attempt);
    await by(page, "repeat").press("Enter");
    const alert = page.getByRole("dialog").getByRole("alert");
    await alert.waitFor();
    assert.ok(await alert.evaluate(node => {
      const r = node.getBoundingClientRect(), d = node.closest("dialog").getBoundingClientRect();
      return r.top >= Math.max(d.top, 0) - 1 && r.bottom <= Math.min(d.bottom, innerHeight) + 1;
    }), "the whole error fits after attempt " + attempt);
    assert.equal(await by(page, "key").inputValue(), "");
    assert.equal(await by(page, "repeat").inputValue(), "");
    assert.equal(await by(page, "saved").count(), 0);
  }
  await page.keyboard.press("Escape");
  assert.equal(await by(page, "body").inputValue(), "Notas del encuentro");
}

export async function checkHandoffPreview(t) {
  const f = await launch(t, true), page = await f.restart();
  const text = "图书馆共读活动记录\n".repeat(60);
  await by(page, "body").fill(text);
  await firstSave(page);
  await more(page, "handoff");
  const preview = page.getByRole("dialog").getByRole("region", { name: /第 1 版/ });
  assert.equal(await preview.count(), 1);
  await page.keyboard.press("Shift+Tab");
  assert.ok(await preview.evaluate(e => e === document.activeElement && e.scrollHeight > e.clientHeight));
  assert.equal(await preview.textContent(), text);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.ok(await by(page, "more").evaluate(e => document.activeElement === e));
  assert.equal(await by(page, "more").getAttribute("aria-expanded"), "false");
  assert.equal(await by(page, "saved").getAttribute("data-revision"), "1");
}

export async function checkRejectedEdit(t, name) {
  const f = await launch(t, true), page = await f.restart();
  await page.setViewportSize({ width: 320, height: 340 });
  const field = by(page, name);
  const intro = name === "body" ? "读书会\n".repeat(14) : "会议";
  const source = intro + "待定" + (name === "body" ? "\n下期选题\n".repeat(40) : "议程");
  await field.fill(source);
  await firstSave(page);
  await field.tap();
  await field.evaluate((node, start) => {
    node.scrollIntoView({ block: "end" });
    node.setSelectionRange(start, start + 2, "backward");
    if (node.tagName === "TEXTAREA") node.scrollTop = 320;
  }, intro.length);
  const selection = () => field.evaluate(node => [
    node === document.activeElement, node.selectionStart, node.selectionEnd, node.selectionDirection, node.scrollTop,
  ]);
  const before = await selection();
  for (const attempt of [1, 2]) {
    await page.keyboard.insertText("大".repeat(name === "body" ? 90000 : 90));
    const alert = page.getByRole("alert").filter({ hasText: "256" });
    await alert.waitFor();
    assert.equal(await field.inputValue(), source);
    assert.equal(await by(page, "saved").getAttribute("data-revision"), "1");
    assert.deepEqual(await selection(), before, "selection after refusal " + attempt);
    assert.ok(await alert.evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.top >= -1 && r.bottom <= innerHeight + 1;
    }), "visible error after refusal " + attempt);
  }
  await page.keyboard.insertText("共读");
  assert.equal(await page.getByRole("alert").count(), 0);
  const corrected = source.replace("待定", "共读");
  assert.equal(await field.inputValue(), corrected);
  await by(page, "save").click();
  await by(page, "saved").waitFor();
  const reopened = await f.restart();
  await unlock(reopened);
  assert.equal(await by(reopened, name).inputValue(), corrected);
}

export async function checkMixedLineBreaks(t) {
  const f = await launch(t, true), page = await f.restart();
  const item = { kind: "text", id: "minutes", revision: 1, filename: "minutes.txt",
    language: "plaintext", text: "甲\r待删\n乙\r\n末尾" };
  const draft = { format: "cyanrex.task-draft", version: 1, title: "读书会", payload: [item] };
  await by(page, "more").tap();
  await by(page, "import").setInputFiles({
    name: "meeting.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(draft)),
  });
  await by(page, "confirm").tap();
  const body = by(page, "body");
  assert.equal(await body.inputValue(), "甲\n待删\n乙\n末尾");
  await body.tap();
  await body.evaluate(node => node.setSelectionRange(2, 4));
  await page.keyboard.press("Backspace");
  const edited = await body.inputValue();
  await firstSave(page);
  const reopened = await f.restart();
  await unlock(reopened);
  await by(reopened, "saved").waitFor();
  const restored = await by(reopened, "body").inputValue();
  await more(reopened, "export");
  const transfer = reopened.waitForEvent("download");
  await by(reopened, "confirm").tap();
  const copy = JSON.parse(await readFile(await (await transfer).path(), "utf8"));
  const wanted = "甲\n\n乙\n末尾";
  assert.deepEqual([edited, restored, copy.payload[0].text.replace(/\r\n?/g, "\n")], [wanted, wanted, wanted]);
  assert.ok(copy.payload[0].text.endsWith("乙\r\n末尾"));
  assert.equal(copy.payload[0].revision, 2);
}

export async function checkCompositionShortcut(t) {
  const f = await launch(t, true), page = await f.restart();
  const ime = await page.context().newCDPSession(page);
  const dialog = page.getByRole("dialog");
  const focused = field => field.evaluate(el => el === document.activeElement);
  try {
    for (const name of ["title", "body"]) {
      const field = by(page, name);
      await field.tap();
      const status = await by(page, "status").getAttribute("data-dirty");
      await ime.send("Input.imeSetComposition", { text: "qu", selectionStart: 2, selectionEnd: 2 });
      await ime.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
      assert.equal(await field.inputValue(), "");
      assert.equal(await by(page, "status").getAttribute("data-dirty"), status);
      await ime.send("Input.imeSetComposition", { text: "yijian", selectionStart: 6, selectionEnd: 6 });
      await page.keyboard.press("Control+s");
      assert.equal(await dialog.count(), 0);
      assert.ok(await focused(field));
      assert.equal(await field.inputValue(), "yijian");
      await ime.send("Input.insertText", { text: "意见" });
      assert.equal(await field.inputValue(), "意见");
      assert.equal(await dialog.count(), 0);
      await page.keyboard.press("Control+s");
      await by(page, "cancel").waitFor();
      assert.ok(await focused(by(page, "cancel")));
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      assert.ok(await focused(field));
      assert.equal(await field.inputValue(), "意见");
    }
  } finally { await ime.detach(); }
}

export { by, draftFile, firstSave, launch, more, phrase, pickDraft, protect, unlock };
