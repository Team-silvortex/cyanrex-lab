import assert from "node:assert/strict";

const shelfBy = page => id => page.getByTestId("files-" + id);
const original = name => ({ name, mimeType: "text/plain", buffer: Buffer.from("notes") });
const snapshot = title => JSON.stringify({ format: "cyanrex.references", version: 1, title,
  entries: [{ name: "reading.txt", bytes: 5, chunksSha256: "a".repeat(64), note: "" }] });
const librarySample = { name: "minutes.cyanrex", mimeType: "application/octet-stream", buffer: Buffer.from(snapshot("Book club")) };
const noteFile = original("reading.txt");

const png = async (page, color) => ({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from(await page.evaluate(fill => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 8, 8);
  return canvas.toDataURL().split(",")[1];
}, color), "base64") });

async function openPicker(page, action) {
  const [pending] = await Promise.all([page.waitForEvent("filechooser"), shelfBy(page)(action).press("Enter")]);
  return pending;
}

async function checkFirstPicker(page, action) {
  const by = shelfBy(page);
  await (await openPicker(page, action)).setFiles(action === "add" ? noteFile : librarySample);
  await by("row").waitFor();
  assert.ok(await by("row").evaluate(row => document.activeElement === row && row.getAttribute("aria-pressed") === "true"));
  await page.keyboard.press("Tab");
  assert.ok(await by(action === "add" ? "preview" : "link").evaluate(el => el === document.activeElement));
}

async function checkLateLink(page) {
  const by = shelfBy(page);
  await by("snapshot-input").setInputFiles(librarySample);
  const pending = await openPicker(page, "link");
  await by("edit").press("Enter");
  const note = "Keep the opening paragraph";
  await by("note").fill(note);
  await pending.setFiles(noteFile);
  assert.ok(await by("note").isVisible(), "a late original may not replace the note editor");
  assert.equal(await by("note").inputValue(), note);
  assert.ok(await by("note").evaluate(el => el === document.activeElement));
  await by("confirm").press("Enter");
  assert.match(await by("row").innerText(), /Keep the opening paragraph/);
  await (await openPicker(page, "link")).setFiles(noteFile);
  assert.ok(await by("confirm").isVisible());
  await page.keyboard.press("Escape");
  assert.ok(await by("link").evaluate(el => el === document.activeElement));
}

async function checkLateCover(page) {
  const by = shelfBy(page);
  const red = await png(page, "red"), blue = await png(page, "blue");
  await by("original-input").setInputFiles(red);
  const pending = await openPicker(page, "choose-cover");
  await by("use-cover").press("Enter");
  const cover = by("row").locator("canvas");
  // The cover is painted by a React effect after the canvas mounts.
  const waitForPaint = () => page.waitForFunction(() =>
    document.querySelector('[data-testid="files-row"] canvas')?.getContext("2d").getImageData(48, 30, 1, 1).data[3] === 255);
  await waitForPaint();
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    window.coverReads = 0;
    Blob.prototype.arrayBuffer = function () { window.coverReads++; return read.call(this); };
  });
  await pending.setFiles(blue);
  assert.equal(await page.evaluate(() => window.coverReads), 0);
  const channels = () => cover.evaluate(el => Array.from(el.getContext("2d").getImageData(48, 30, 1, 1).data).slice(0, 3));
  assert.deepEqual(await channels(), [255, 0, 0]);
  await by("remove-cover").press("Enter");
  assert.ok(await by("row").evaluate(row => document.activeElement === row));
  await (await openPicker(page, "choose-cover")).setFiles(blue);
  await waitForPaint();
  assert.deepEqual(await channels(), [0, 0, 255]);
}

async function checkPausedPicker(page) {
  const by = shelfBy(page);
  await by("original-input").setInputFiles(noteFile);
  const pending = await openPicker(page, "add");
  await by("persist").press("Enter");
  await by("cancel").press("Enter");
  await pending.setFiles({ ...noteFile, name: "late.txt" });
  assert.equal(await by("row").count(), 1);
  await (await openPicker(page, "add")).setFiles({ ...noteFile, name: "current.txt" });
  assert.equal(await by("row").count(), 2);
}

async function checkSupersededPicker(page, second) {
  const by = shelfBy(page);
  await by("original-input").setInputFiles(noteFile);
  const pending = await openPicker(page, "add");
  const current = await openPicker(page, second);
  await current.setFiles([]);
  await by("title").fill("Tuesday reading");
  await pending.setFiles(original("old.txt"));
  assert.equal(await by("row").count(), 1, "canceling the later choice must not revive an earlier one");
  assert.ok(await by("title").evaluate(input => document.activeElement === input));
  assert.equal(await by("title").inputValue(), "Tuesday reading");
  await (await openPicker(page, "add")).setFiles(original("current.txt"));
  assert.equal(await by("row").count(), 2);
  assert.equal(await by("row").last().locator("bdi").innerText(), "current.txt");
}

async function checkLatePicker(page, action) {
  const by = shelfBy(page);
  const click = id => by(id).click();
  const whole = ["add", "open", "link"].includes(action);
  if (whole) {
    await by("snapshot-input").setInputFiles({ name: "reading.cyanrex", mimeType: "application/octet-stream",
      buffer: Buffer.from(snapshot("First")) });
    await by("row").waitFor();
  } else {
    await by("original-input").setInputFiles([original("minutes.txt"), original("agenda.txt")]);
  }
  const cover = await png(page, "transparent");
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

export const filePickerCases = [
  ...["add", "open", "choose-cover"].map(action =>
    ["a canceled newer picker supersedes a pending add · " + action, page => checkSupersededPicker(page, action)]),
  ...["switch", "remove", "return", "suspend", "add", "link", "open"].map(action =>
    ["a late file choice cannot change a different selection · " + action, page => checkLatePicker(page, action)]),
  ...["add", "open"].map(action =>
    ["first keyboard choice focuses the selected row · " + action, page => checkFirstPicker(page, action)]),
  ["a later note editor survives a pending original choice", checkLateLink],
  ["a later cover decision cannot be replaced by a pending choice on the same row", checkLateCover],
  ["a pending add expires on entering a local save prompt, even after cancellation", checkPausedPicker],
];
