import assert from "node:assert/strict";
import { interfaceLocales } from "./interfaceLocales.mjs";

const shelf = page => id => page.getByTestId("files-" + id);
const name = "读书会纪要.txt";
const note = "本次整理的读书会纪要包含了读者提问、小组讨论和后续活动安排。".repeat(15);
const entries = [
  { name, bytes: 5, chunksSha256: "a".repeat(64), note: "校对稿 · " + note },
  { name, bytes: 5, chunksSha256: "b".repeat(64), note: "传阅版 · " + note, cover: "A".repeat(15360) },
];
const snapshot = { format: "cyanrex.references", version: 1, title: "社区读书会", entries };

async function review(page) {
  const by = shelf(page);
  await by("snapshot-input").setInputFiles({
    name: "reading.cyanrex", mimeType: "application/octet-stream", buffer: Buffer.from(JSON.stringify(snapshot)),
  });
  await by("export").press("Enter");
  await by("include").first().waitFor();
  return by;
}

async function downloadReview(page, by) {
  await by("confirm").press("Enter");
  const [copy] = await Promise.all([page.waitForEvent("download"), by("download-snapshot").press("Enter")]);
  const bytes = [];
  for await (const chunk of await copy.createReadStream()) bytes.push(chunk);
  return JSON.parse(Buffer.concat(bytes));
}

async function checkFocusedChoice(page) {
  await page.setViewportSize({ width: 320, height: 320 });
  const by = await review(page);
  for (const index of [1, 0]) {
    const choice = by("include").nth(index);
    await choice.focus();
    const bounds = await choice.evaluate(input => {
      const box = input.getBoundingClientRect();
      const panel = input.closest(".popup-content");
      const clip = panel.getBoundingClientRect();
      const title = input.closest("li").querySelector("bdi").getClientRects()[0];
      return {
        fits: panel.scrollWidth <= panel.clientWidth,
        focused: document.activeElement === input && box.top >= clip.top && box.bottom <= clip.bottom,
        named: title.top >= Math.max(0, clip.top) - 1 && title.bottom <= Math.min(innerHeight, clip.bottom) + 1,
      };
    });
    assert.deepEqual(bounds, { fits: true, focused: true, named: true }, "see the filename beside the focused checkbox");
  }
  await page.keyboard.press("Space");
  assert.deepEqual(await by("include").evaluateAll(nodes => nodes.map(el => el.checked)), [false, true]);
  assert.deepEqual((await downloadReview(page, by)).entries, [entries[1]]);
}

async function checkMetadataIme(page, field) {
  const by = shelf(page);
  const original = { ...snapshot, title: "旧清单", entries: [{ ...entries[0], name: "旧稿.txt", note: "旧备注" }] };
  await by("snapshot-input").setInputFiles({
    name: "reading.cyanrex", mimeType: "application/octet-stream", buffer: Buffer.from(JSON.stringify(original)),
  });
  if (field !== "title") await by("edit").press("Enter");
  const input = by(field);
  await input.focus();
  await input.evaluate(el => el.setSelectionRange(0, 1, "backward"));
  if (page.context().browser().browserType().name() === "chromium") {
    const ime = await page.context().newCDPSession(page);
    try {
      await ime.send("Input.imeSetComposition", { text: "jy", selectionStart: 2, selectionEnd: 2 });
      assert.equal((await input.inputValue()).slice(0, 2), "jy");
      await ime.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    } finally { await ime.detach(); }
  } else {
    // No CDP on Firefox or WebKit. Exercise the same canceled replacement
    // through DOM events, including native removal of the selected word.
    await input.evaluate(el => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "旧" }));
      for (const [text, end] of [["jy", 1], ["", 2]]) {
        el.setRangeText(text, 0, end, "end");
        el.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data: text, inputType: "insertCompositionText" }));
      }
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    });
  }
  assert.equal(await input.inputValue(), field === "title" ? original.title : original.entries[0][field]);
  assert.deepEqual(await input.evaluate(el => [document.activeElement === el, el.selectionStart, el.selectionEnd]), [true, 0, 1]);
  if (field !== "title") await by("confirm").press("Enter");
  await by("export").press("Enter");
  await by("include").first().waitFor();
  assert.deepEqual(await downloadReview(page, by), original);
}

async function checkDuplicateChoices(page) {
  const by = await review(page);
  const labels = await by("include").evaluateAll(nodes => nodes.map(el => el.getAttribute("aria-label")));
  assert.equal(new Set(labels).size, 2, "same-name entries need distinct accessible labels");
  for (const [i, label] of labels.entries()) {
    assert.ok(label.includes(name));
    assert.ok(label.includes(String(i + 1)));
    assert.ok(await by("include").nth(i).evaluate((input, text) =>
      (input.getAttribute("aria-describedby") || "").split(/\s+/).some(id =>
        document.getElementById(id)?.textContent.includes(text)), entries[i].note), "describe the correct note");
  }
  await page.keyboard.press("Escape");
  assert.equal(await by("row").count(), 2);
}

async function checkCollectionName(page) {
  const by = shelf(page);
  await by("original-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("notes") });
  await page.setViewportSize({ width: 320, height: 340 });
  const messages = new Set();
  for (const language of interfaceLocales) {
    await by("language").selectOption(language);
    for (const value of ["  ", "A\u200bB"]) {
      await by("title").fill("Book club");
      await by("title").press("End");
      await by("title").fill(value);
      assert.ok(await by("persist").isDisabled() && await by("export").isDisabled());
      const result = await by("title").evaluate(input => {
        const alert = document.getElementById(input.getAttribute("aria-describedby"));
        const box = input.getBoundingClientRect();
        return {
          invalid: input.getAttribute("aria-invalid"),
          visible: document.activeElement === input && box.top >= 0 && box.bottom <= innerHeight &&
            alert?.getBoundingClientRect().bottom <= innerHeight && alert.getBoundingClientRect().top >= 0,
          message: alert?.innerText,
        };
      });
      assert.equal(result.invalid, "true", "the invalid collection title must identify itself");
      assert.ok(result.visible && result.message, language + " keeps the focused title and its correction in view");
      messages.add(result.message);
    }
    await by("title").fill("Book club");
    assert.ok(await by("persist").isEnabled() && await by("export").isEnabled());
    assert.equal(await by("title").getAttribute("aria-describedby"), null);
    assert.equal(await page.getByRole("alert").count(), 0);
  }
  assert.equal(messages.size, 2 * interfaceLocales.length);
}

async function checkEntryCorrection(page, field) {
  const by = shelf(page);
  await by("original-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("notes") });
  await page.setViewportSize({ width: 320, height: 320 });
  const other = field === "name" ? "note" : "name";
  const messages = new Set();
  for (const language of interfaceLocales) {
    await by("language").selectOption(language);
    await by("edit").press("Enter");
    const bad = field === "name" ? "June/July.txt" : "Review\u200b draft";
    await by(field).fill(bad);
    await by("confirm").press("Enter");
    const dialog = page.getByRole("dialog");
    const error = dialog.getByRole("alert");
    await error.waitFor();
    const reason = await error.innerText();
    messages.add(reason);
    assert.equal(await by(field).getAttribute("aria-invalid"), "true", "identify the rejected " + field);
    assert.equal(await by(other).getAttribute("aria-invalid"), null);
    const id = await error.getAttribute("id");
    assert.ok(id && await by(field).getAttribute("aria-describedby") === id);
    assert.ok(await by(field).evaluate(el => {
      const panel = el.closest(".popup-content").getBoundingClientRect();
      const alert = document.getElementById(el.getAttribute("aria-describedby"));
      const shown = rect => rect.top >= Math.max(panel.top, 0) - 1 && rect.bottom <= Math.min(panel.bottom, innerHeight) + 1;
      return el === document.activeElement && shown(el.getBoundingClientRect()) && shown(alert.getBoundingClientRect());
    }), language + " shows both the correction and its field");
    await by(other).fill("Keep " + language);
    assert.equal(await error.count(), 1);
    assert.ok(await by(other).evaluate(el => el === document.activeElement));
    await by(field).fill(field === "name" ? ".." : "draft\u200b");
    assert.equal(await by(field).getAttribute("aria-invalid"), "true");
    await by(field).fill("Reviewed " + language);
    assert.equal(await error.count(), 0);
    assert.equal(await by(field).getAttribute("aria-describedby"), null);
    await by("confirm").press("Enter");
    await dialog.waitFor({ state: "detached" });
    const row = await by("row").innerText();
    assert.ok(row.includes("Reviewed " + language) && row.includes("Keep " + language));
  }
  assert.equal(messages.size, interfaceLocales.length);
}

async function checkBothCorrections(page) {
  const by = shelf(page);
  await by("original-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("notes") });
  const original = await by("row").innerText();
  await by("edit").press("Enter");
  await by("name").fill("April\\May");
  await by("note").fill("draft\u200b");
  await by("confirm").press("Enter");
  const alerts = page.getByRole("dialog").getByRole("alert");
  assert.equal(await alerts.count(), 2);
  assert.ok(await by("name").evaluate(el => el === document.activeElement));
  await by("name").fill("April and May");
  assert.equal(await alerts.count(), 1);
  assert.ok(await by("name").evaluate(el => el === document.activeElement));
  await by("confirm").press("Enter");
  assert.ok(await by("note").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  assert.equal(await by("row").innerText(), original);
  assert.ok(await by("edit").evaluate(el => el === document.activeElement));
}

async function checkLongRead(page, stage) {
  const by = shelf(page);
  await page.setViewportSize({ width: 320, height: 400 });
  await by("original-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from("本周选书\n".repeat(120)) });
  if (stage === "preview") {
    await by("preview").press("Enter");
    await by("excerpt").waitFor();
  } else {
    await by("snapshot-input").setInputFiles({
      name: "reading.cyanrex", mimeType: "application/octet-stream", buffer: Buffer.from(JSON.stringify(snapshot)),
    });
    await by("confirm").waitFor();
    if (stage === "prepared") {
      await by("confirm").press("Enter");
      await by("export").press("Enter");
      await by("confirm").press("Enter");
      await by("download-snapshot").waitFor();
    }
  }
  assert.ok(await by("cancel").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Shift+Tab");
  const panel = page.locator("dialog .popup-content");
  assert.ok(await panel.evaluate(el => el === document.activeElement && el.scrollTop === 0),
    "reverse Tab enters the reading area at the first line");
  await page.keyboard.press("PageDown");
  await page.waitForFunction(() => document.querySelector("dialog .popup-content").scrollTop > 0);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await by("row").count(), stage === "prepared" ? 2 : 1);
  if (stage !== "replace") assert.ok(await by(stage === "prepared" ? "export" : "preview")
    .evaluate(el => document.activeElement === el));
}

export const fileReviewCases = [
  ["Apply focuses the first invalid field and Escape discards both edits", checkBothCorrections],
  ...["name", "note"].map(field =>
    ["an invalid entry points to the field that needs correction · " + field, page => checkEntryCorrection(page, field)]),
  ...["title", "name", "note"].map(field =>
    ["canceling input leaves snapshot metadata intact · " + field, page => checkMetadataIme(page, field)]),
  ...["preview", "replace", "prepared"].map(stage =>
    ["keyboard can read a long file dialog before deciding · " + stage, page => checkLongRead(page, stage)]),
  ["long notes keep the export choice and the filename together", checkFocusedChoice],
  ["same-name export choices can be distinguished without sight", checkDuplicateChoices],
  ["an invalid collection title explains both disabled actions at the field", checkCollectionName],
];
