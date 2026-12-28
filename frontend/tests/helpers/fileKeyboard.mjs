import assert from "node:assert/strict";
import { offlineProfile } from "./localHandoff.mjs";
import { checkUnlockFeedback, checkWriteFocus } from "./unlockFeedback.mjs";
import { doubleText } from "../../../scripts/tests/helpers/documentReadability.mjs";

const phrase = "temporary library fixture";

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
  await page.context().setOffline(true);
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

export async function checkLatePicker(page, action) {
  const by = id => page.getByTestId("files-" + id);
  const click = id => by(id).click();
  const original = name => ({ name, mimeType: "text/plain", buffer: Buffer.from("notes") });
  const snapshot = title => JSON.stringify({ format: "cyanrex.references", version: 1, title,
    entries: [{ name: "reading.txt", bytes: 5, chunksSha256: "a".repeat(64), note: "" }] });
  const whole = ["add", "open", "link"].includes(action);
  if (whole) {
    await by("snapshot-input").setInputFiles({ name: "reading.cyanrex", mimeType: "application/octet-stream",
      buffer: Buffer.from(snapshot("First")) });
    await by("row").waitFor();
  } else {
    await by("original-input").setInputFiles([original("minutes.txt"), original("agenda.txt")]);
  }
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 6;
    return canvas.toDataURL().split(",")[1];
  });
  const cover = { name: "page.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") };
  const picker = page.waitForEvent("filechooser");
  await click(whole ? action : "choose-cover");
  const pending = await picker;
  if (whole) {
    // Accept another shelf with the same list length, position and display name.
    await page.locator("main").evaluate((area, data) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([data], "new.cyanrex"));
      area.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    }, snapshot("New"));
    await click("confirm");
    assert.equal(await by("title").inputValue(), "New");
  } else if (action === "remove") {
    await click("remove");
    await click("confirm");
  } else if (action === "suspend") {
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await by("row").first().waitFor();
  } else {
    await by("row").last().click();
    if (action === "return") await by("row").first().click();
  }
  const before = await by("row").allTextContents();
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    window.chosenReads = 0;
    Blob.prototype.arrayBuffer = function () { window.chosenReads++; return read.call(this); };
  });
  const late = action === "open" ? { name: "late.cyanrex", mimeType: "application/octet-stream",
    buffer: Buffer.from(snapshot("Old response")) } : whole ? original("late.txt") : cover;
  await pending.setFiles(late);
  await by("work").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.chosenReads), 0);
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(await by("row").allTextContents(), before);
  assert.equal(await by("cover").count(), 0);
  if (whole) assert.equal(await by("title").inputValue(), "New");
  // A new decision for the visible entry still works, including after a page restore.
  const fresh = page.waitForEvent("filechooser");
  await click("choose-cover");
  await (await fresh).setFiles(cover);
  await page.locator('[data-testid="files-row"][aria-pressed="true"] canvas').waitFor();
  await click("export");
  await click("confirm");
  const copy = page.waitForEvent("download");
  await click("download-snapshot");
  const chunks = [];
  for await (const chunk of await (await copy).createReadStream()) chunks.push(chunk);
  const entries = JSON.parse(Buffer.concat(chunks)).entries;
  assert.deepEqual(entries.map(entry => !!entry.cover), await by("row").evaluateAll(nodes =>
    nodes.map(row => row.getAttribute("aria-pressed") === "true")));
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
