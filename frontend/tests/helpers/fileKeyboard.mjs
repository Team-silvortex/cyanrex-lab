import assert from "node:assert/strict";
import { interfaceLocales } from "./interfaceLocales.mjs";
import { offlineProfile } from "./localHandoff.mjs";
import { checkUnlockFeedback, checkWriteFocus } from "./unlockFeedback.mjs";
import { doubleText } from "../../../scripts/tests/helpers/documentReadability.mjs";

const phrase = "temporary library fixture";

export async function checkEmptyShelf(page, url) {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  await page.goto(url + "#es");
  await page.locator('[data-testid="files-availability"][data-state="online"]').waitFor();
  const by = id => page.getByTestId("files-" + id);
  await by("add").waitFor();
  for (const locale of interfaceLocales) {
    await by("language").selectOption(locale);
    await page.locator("html[lang='" + locale + "']").waitFor({ state: "attached" });
    for (const node of [by("availability"), page.getByRole("heading", { level: 2 }), by("add"), by("open")]) {
      const box = await node.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height,
        locale + " " + node + " " + JSON.stringify(box));
    }
    await by("saver").focus();
    for (const id of ["add", "open"]) {
      await page.keyboard.press("Tab");
      assert.ok(await by(id).evaluate(button => {
        const rect = button.getBoundingClientRect(), css = getComputedStyle(button);
        const ring = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset);
        return document.activeElement === button && rect.height >= 44 && ring > 0 && rect.bottom + ring <= innerHeight;
      }), locale + " " + id + " keyboard focus");
    }
    assert.ok(await page.evaluate(() => scrollY === 0 && document.documentElement.scrollWidth <= innerWidth));
  }
}

async function library(t, names = ["minutes.txt"]) {
  const profile = await offlineProfile(t, true);
  const page = await profile.restart(true);
  const by = id => page.getByTestId("files-" + id);
  const downloads = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  t.after(() => assert.deepEqual(downloads, []));
  await by("original-input").setInputFiles(names.map(name => ({
    name, mimeType: "text/plain", buffer: Buffer.from("本周读书会\n".repeat(130)),
  })));
  async function focused(id) {
    assert.ok(await by(id).evaluate(el => document.activeElement === el && !el.matches(":disabled")), id);
  }
  async function open(id) {
    await by(id).press("Enter");
    await by("cancel").waitFor();
    await focused("cancel");
  }
  async function escape(id) {
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "detached" });
    await focused(id);
  }
  return { profile, page, by, open, escape, focused };
}

export async function checkCollectionUnlock(t) {
  const { profile, by, open } = await library(t);
  await open("persist");
  await by("key").fill(phrase);
  await by("repeat").fill(phrase);
  await by("confirm").press("Enter");
  await by("saved").waitFor();
  const locked = await profile.restart(true);
  await checkUnlockFeedback(locked, "files", "language");
  await locked.getByTestId("files-key").fill(phrase);
  await locked.getByTestId("files-key").press("Enter");
  assert.match(await locked.getByTestId("files-row").innerText(), /minutes\.txt/);
}

export async function checkCollectionWriteFocus(t) {
  const { page, by, open } = await library(t);
  await page.setViewportSize({ width: 320, height: 340 });
  await checkWriteFocus(page, "files", phrase);
  await by("language").selectOption("es");
  await page.setViewportSize({ width: 320, height: 258 });
  await checkWriteFocus(page, "files", phrase);
  await doubleText(page);
  await checkWriteFocus(page, "files", phrase);
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.setViewportSize({ width: 320, height: 340 });
  await open("persist");
  for (const id of ["key", "repeat"]) await by(id).fill(phrase);
  await by("confirm").press("Enter");
  await by("saved").waitFor();
  await selectedRow(page, 0, "minutes.txt");
}

async function selectedRow(page, index, name) {
  const row = page.getByTestId("files-row").nth(index);
  assert.equal(await row.getAttribute("aria-pressed"), "true");
  assert.equal(await row.locator("bdi").innerText(), name);
  assert.ok(await row.evaluate(button => button === document.activeElement), "selected row has focus");
  assert.ok(await row.evaluate(button => {
    const style = getComputedStyle(button);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const list = button.closest("ol").getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    return ring > 0 && rect.top - ring >= Math.max(0, list.top) - 1
      && rect.bottom + ring <= Math.min(innerHeight, list.bottom) + 1;
  }), "the focus outline fits inside the viewport and list");
  await page.keyboard.press("Enter");
  assert.equal(await page.getByRole("dialog").count(), 0);
}

export async function checkMoveFocus(t) {
  const { page, by, focused } = await library(t, ["a.txt", "b.txt", "c.txt"]);
  await by("down").press("Enter");
  await focused("down");
  await page.keyboard.press("Enter");
  assert.ok(await by("down").isDisabled());
  await selectedRow(page, 2, "a.txt");
  await by("up").press("Enter");
  await focused("up");
  await page.keyboard.press("Enter");
  assert.ok(await by("up").isDisabled());
  await selectedRow(page, 0, "a.txt");
}

export async function checkRemoveFocus(t) {
  const { page, by, open } = await library(t, ["a.txt", "b.txt"]);
  for (const remaining of [1, 0]) {
    await open("remove");
    await by("confirm").press("Enter");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(await by("row").count(), remaining);
    if (remaining) await selectedRow(page, 0, "b.txt");
    else {
      assert.ok(await page.getByRole("heading", { level: 2 }).evaluate(node => node === document.activeElement));
      await page.keyboard.press("Tab");
      assert.ok(await by("add").evaluate(node => node === document.activeElement));
    }
  }
}

export async function checkFileDialogs(t) {
  const { page, by, open, escape } = await library(t);
  for (const action of ["edit", "remove", "export", "save-copy"]) {
    await open(action);
    await escape(action);
  }
  await open("preview");
  await by("excerpt").waitFor();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("PageDown");
  await page.waitForFunction(() => document.querySelector(".popup-content").scrollTop > 0);
  await escape("preview");
  await open("export");
  await by("confirm").press("Enter");
  await by("download-snapshot").waitFor();
  await escape("export");
  assert.equal(await by("row").count(), 1);
}

export async function checkCollectionDialogs(t) {
  const { by, open, escape } = await library(t);
  await open("persist");
  await escape("persist");
  await open("persist");
  await by("key").fill(phrase);
  await by("repeat").fill(phrase);
  await by("confirm").press("Enter");
  await by("saved").waitFor();
  await open("manage");
  await by("delete").press("Enter");
  await by("confirm").waitFor();
  assert.ok(await by("cancel").evaluate(el => document.activeElement === el));
  await escape("manage");
  await open("lock");
  await escape("lock");
  assert.equal(await by("saved").getAttribute("data-revision"), "1");
}

export async function checkFileError(t, action) {
  const { page, by, open } = await library(t);
  await open(action);
  await page.setViewportSize({ width: 320, height: 340 });
  if (action === "edit") await by("note").fill("留到下一次讨论");
  for (const attempt of [1, 2]) {
    if (action === "edit") await by("name").fill(attempt === 1 ? "" : "  ");
    else {
      await by("key").fill(phrase);
      await by("repeat").fill(phrase + attempt);
    }
    await by("confirm").click();
    const alert = page.getByRole("dialog").getByRole("alert");
    await alert.waitFor();
    // DOM visibility alone misses errors clipped by the dialog's own scroll area.
    assert.ok(await alert.evaluate(el => {
      const viewport = el.closest(".popup-content").getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.top >= Math.max(viewport.top, 0) - 1 && rect.bottom <= Math.min(viewport.bottom, innerHeight) + 1;
    }), action + " attempt " + attempt);
    if (action === "persist") {
      assert.ok(await by("confirm").evaluate(button => {
        const viewport = button.closest("dialog").getBoundingClientRect();
        const r = button.getBoundingClientRect();
        return r.top >= viewport.top - 1 && r.bottom <= viewport.bottom + 1;
      }), "keep the focused button in view with a short mismatch message");
    }
    if (action === "edit") {
      assert.ok(await by("name").evaluate(node => {
        const viewport = node.closest(".popup-content").getBoundingClientRect();
        const r = node.getBoundingClientRect();
        return document.activeElement === node && r.top >= viewport.top - 1 && r.bottom <= viewport.bottom + 1;
      }), "the empty display name has visible keyboard focus");
      assert.equal(await by("name").getAttribute("aria-invalid"), "true");
      assert.equal(await by("name").getAttribute("aria-describedby"), await alert.getAttribute("id"));
      assert.match(await alert.innerText(), /显示名称/);
    }
    assert.equal(await by("saved").count(), 0);
  }
  await by("cancel").click();
  assert.match(await by("row").innerText(), /minutes\.txt/);
  if (action === "edit") {
    await open("edit");
    assert.equal(await by("note").inputValue(), "");
    await by("note").fill("保留的备注");
    await by("name").fill("　");
    await by("confirm").click();
    await page.getByRole("alert").waitFor();
    await by("note").fill("保留的备注 · 下周");
    assert.equal(await by("name").getAttribute("aria-invalid"), "true");
    assert.ok(await by("note").evaluate(node => node === document.activeElement));
    await by("name").focus();
    await page.keyboard.insertText("读书会.txt");
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await by("name").getAttribute("aria-invalid"), null);
    await by("confirm").click();
    assert.match(await by("row").innerText(), /读书会\.txt[\s\S]*保留的备注 · 下周/);
    await open("preview");
    assert.equal(await by("excerpt").textContent(), "本周读书会\n".repeat(130));
    await by("cancel").click();
  }
}

export async function checkSnapshotWarning(page, acceptDownloads) {
  const by = id => page.getByTestId("files-" + id);
  const warnsOnLeave = () => page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  });
  await by("original-input").setInputFiles({ name: "minutes.txt", mimeType: "text/plain", buffer: Buffer.from("Book club") });
  await by("title").fill("Reading list");
  assert.equal(await warnsOnLeave(), true);
  await by("export").click();
  await by("confirm").click();
  const [download] = await Promise.all([page.waitForEvent("download"), by("download-snapshot").click()]);
  assert.equal(download.suggestedFilename(), "collection.cyanrex");
  assert.equal((await download.failure()) === null, acceptDownloads);
  await by("handoff-hint").waitFor();
  assert.equal(await by("saved").count(), 0);
  assert.equal(await warnsOnLeave(), true, "dispatching a full snapshot is not a receipt for the list");
  assert.equal(await by("title").inputValue(), "Reading list");
  await by("persist").click();
  for (const id of ["key", "repeat"]) await by(id).fill(phrase);
  await by("confirm").click();
  await by("saved").waitFor();
  assert.equal(await by("saved").getAttribute("data-revision"), "1");
  assert.equal(await warnsOnLeave(), false, "a confirmed local save releases the warning");
}

export async function checkCollectionCommit(page) {
  const by = id => page.getByTestId("files-" + id);
  await by("original-input").setInputFiles({ name: "minutes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
  await by("persist").click();
  assert.ok(await by("cancel").isEnabled());
  await by("cancel").click();
  assert.equal(await by("saved").count(), 0);
  const choosing = page.waitForEvent("filechooser");
  await by("add").click();
  const paused = await choosing;
  await by("persist").click();
  for (const id of ["key", "repeat"]) await by(id).fill(phrase);
  await page.evaluate(() => {
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    crypto.subtle.encrypt = async (...args) => {
      await new Promise(resolve => { window.finishLocalWrite = resolve; });
      return encrypt(...args);
    };
  });
  await by("confirm").click();
  await page.waitForFunction(() => !!window.finishLocalWrite);
  const dialog = page.getByRole("dialog");
  assert.ok(await by("confirm").isDisabled());
  assert.ok(await by("cancel").isDisabled());
  assert.equal(await dialog.getAttribute("aria-busy"), "true");
  await paused.setFiles({ name: "late.txt", mimeType: "text/plain", buffer: Buffer.from("not in the review") });
  assert.equal(await by("row").count(), 1);
  await page.keyboard.press("Escape");
  assert.ok(await dialog.isVisible());
  assert.equal(await by("saved").count(), 0);
  await page.evaluate(() => window.finishLocalWrite());
  await by("saved").waitFor();
  assert.equal(await by("saved").getAttribute("data-revision"), "1");
  assert.equal(await by("row").count(), 1);
  assert.ok(await by("persist").isDisabled());
  await by("title").fill("Updated");
  await by("persist").click();
  await page.evaluate(() => { crypto.subtle.encrypt = () => Promise.reject(new Error("local fixture")); });
  await by("confirm").click();
  await by("local-error").waitFor();
  assert.ok(await by("cancel").isEnabled());
  assert.notEqual(await dialog.getAttribute("aria-busy"), "true");
  await by("cancel").click();
  assert.equal(await by("title").inputValue(), "Updated");
  assert.equal(await by("saved").getAttribute("data-revision"), "1");
}
