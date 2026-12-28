import assert from "node:assert/strict";
import { setup, work, pin, receipt, entry, sent } from "../reviewBrowserFixture.mjs";
import { doubleText, optionFits } from "./documentReadability.mjs";

const open = () => ({ ...work, title: "Library meeting", inputs: [pin(6, "Saturday book club minutes")] });

export async function checkReviewFields(t) {
  const { page, calls, state } = await setup(t, { open }, "en", 320);
  const verdict = page.getByRole("combobox", { name: "Verdict" });
  const comment = page.getByRole("textbox", { name: "Comment" });
  await page.press("#open", "Enter");
  await state("review");
  assert.ok(await verdict.evaluate(el => el.required));
  assert.equal(await page.getByRole("combobox", { name: "Verdict (required)", exact: true }).count(), 1);
  for (const [choice, required] of [["commented", true], ["approved", false], ["changes_requested", true]]) {
    await verdict.selectOption(choice);
    assert.equal(await comment.evaluate(el => el.required), required, choice);
  }
  await verdict.press("Tab");
  assert.ok(await comment.evaluate(el => el === document.activeElement));
  await page.keyboard.insertText("Please include the meeting time.");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator("#preview").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await state("preview");
  assert.ok(await page.locator("#back").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  assert.ok(await verdict.evaluate(el => el === document.activeElement));
  assert.equal(await comment.inputValue(), "Please include the meeting time.");
  await page.press("#clear", "Enter");
  await page.fill("#receipt", JSON.stringify(receipt));
  await page.press("#open", "Enter");
  await state("review");
  assert.equal(await verdict.inputValue(), "");
  assert.equal(await comment.inputValue(), "");
  assert.deepEqual(calls.map(c => c.action), ["open", "open"]);
}

export async function checkReviewErrors(t) {
  const { page, calls, state } = await setup(t, { open }, "en", 320);
  async function check(selector, invalid, help) {
    const field = page.locator(selector);
    assert.equal(await field.getAttribute("aria-invalid"), String(invalid));
    const local = page.locator(".field-error:visible");
    assert.equal(await local.count(), invalid ? 1 : 0);
    if (invalid) {
      assert.ok(await field.evaluate(el => el === document.activeElement));
      assert.ok(await page.locator("#status[data-error]").isVisible());
      assert.equal(await local.innerText(), await page.innerText("#status"));
      assert.equal(await local.getAttribute("aria-hidden"), "true");
      assert.ok(await local.evaluate((el, id) => el.nextElementSibling === document.querySelector(id), selector));
    }
    const ids = (await field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    assert.deepEqual(ids, invalid ? ["status", ...help] : help);
  }
  await page.fill("#receipt", "");
  await page.press("#open", "Enter");
  await check("#receipt", true, ["help"]);
  await page.fill("#receipt", JSON.stringify(receipt));
  await check("#receipt", false, ["help"]);
  await page.press("#open", "Enter");
  await state("review");
  await page.press("#preview", "Enter");
  await check("#verdict", true, []);
  assert.equal(await page.innerText("#status"), "Choose a verdict.");
  await page.selectOption("#verdict", "commented");
  await check("#verdict", false, []);
  await page.press("#preview", "Enter");
  await check("#comment", true, ["comment-help", "count"]);
  assert.equal(await page.innerText("#status"), "Add a comment for this verdict.");
  await page.selectOption("#locale", "zh-CN");
  assert.equal(await page.innerText("#status"), "请填写审阅意见。");
  assert.equal(await page.innerText(".field-error:visible"), "请填写审阅意见。");
  await page.selectOption("#locale", "en");
  await page.focus("#comment");
  await page.keyboard.insertText("Please include the time.");
  await check("#comment", false, ["comment-help", "count"]);
  await page.selectOption("#verdict", "approved");
  await page.fill("#comment", "读书会".repeat(1000));
  await page.press("#preview", "Enter");
  await check("#comment", true, ["comment-help", "count"]);
  assert.match(await page.innerText("#status"), /8,192 UTF-8 bytes/);
  assert.doesNotMatch(await page.innerText("#status"), /Choose a verdict/);
  await page.fill("#comment", "");
  await check("#comment", false, ["comment-help", "count"]);
  await page.press("#preview", "Enter");
  await state("preview");
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}

export async function checkBlankReview(t) {
  const { page, calls, state } = await setup(t, { open }, "en", 360);
  await page.tap("#open");
  await state("review");
  const spaces = " \n\t\u00a0\u3000";
  for (const [locale, choice] of [["en", "commented"], ["zh-CN", "changes_requested"],
    ["ko", "commented"], ["zh-Hant", "changes_requested"]]) {
    await page.selectOption("#locale", locale);
    await page.selectOption("#verdict", choice);
    await page.fill("#comment", "");
    await page.tap("#preview");
    const required = await page.innerText("#comment-error");
    assert.ok(required);
    await page.fill("#comment", spaces);
    await page.tap("#preview");
    assert.equal(await page.innerText("#status"), required, locale);
    assert.equal(await page.innerText("#comment-error"), required);
    assert.equal(await page.inputValue("#comment"), spaces);
    assert.ok(await page.locator("#comment").evaluate(e => e === document.activeElement));
    assert.equal(await page.locator("#confirm-submit").isVisible(), false);
  }
  await page.selectOption("#verdict", "approved");
  await page.tap("#preview");
  await state("preview");
  assert.equal(await page.textContent("#preview-details pre"), spaces);
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}

export async function checkReviewKeyboardError(t) {
  const { page, state, calls } = await setup(t, { open }, "zh-CN", 411);
  await page.setViewportSize({ width: 411, height: 756 });
  await page.tap("#open");
  await state("review");
  await page.selectOption("#verdict", "commented");
  await page.tap("#preview");
  await page.setViewportSize({ width: 411, height: 528 });
  await checkVisibleError(page, "#comment");
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}

export async function checkZoomedKeyboardErrors(t) {
  const { page, state, calls, fits } = await setup(t, { open }, "en", 320);
  await doubleText(page);
  async function keyboard(selector) {
    await page.setViewportSize({ width: 320, height: 348 });
    await checkVisibleError(page, selector);
    await fits();
    await page.setViewportSize({ width: 320, height: 640 });
  }
  await page.fill("#receipt", "");
  await page.tap("#open");
  await keyboard("#receipt");
  await page.fill("#receipt", JSON.stringify(receipt));
  await page.tap("#open");
  await state("review");
  await page.tap("#preview");
  await checkVisibleError(page, "#verdict");
  await page.selectOption("#verdict", "commented");
  await page.tap("#preview");
  await keyboard("#comment");
  const long = "A".repeat(8193);
  await page.fill("#comment", long);
  await page.tap("#preview");
  await keyboard("#comment");
  assert.equal(await page.inputValue("#comment"), long);
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}

async function checkVisibleError(page, selector) {
  // Observe the result of focus and keyboard resize without scrolling it into view.
  const result = await page.evaluate(async selector => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const field = document.querySelector(selector);
    const message = document.querySelector("#status").textContent;
    const visible = el => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= visualViewport.height;
    };
    const error = document.querySelector(selector + "-error");
    return {
      field: document.activeElement === field && visible(field),
      message: !!message && error.textContent === message && visible(error),
    };
  }, selector);
  assert.deepEqual(result, { field: true, message: true }, selector);
}

export async function checkMailboxSpeech(t) {
  const mailbox = item => () => ({ schema_version: 1, offset: 0, next_offset: null, items: [item] });
  const { page, state, calls } = await setup(t, { inbox: mailbox(entry), outbox: mailbox(sent) }, "en", 390);
  const session = await page.context().newCDPSession(page);
  async function check(button, item, peer) {
    await button.focus();
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const current = nodes.find(n => n.role.value === "button" && n.properties?.some(p => p.name === "focused" && p.value.value));
    const description = current?.description?.value ?? "";
    assert.ok(description.includes(item.title) && description.includes("Revision " + item.task_revision));
    assert.ok(description.includes(peer), "the other participant must remain identifiable");
    assert.ok(!description.includes(item.task_id) && !description.includes(item.delegation_id),
      "a row action must not read the full receipt");
  }
  for (const [box, item, peer] of [["inbox", entry, entry.owner_id], ["outbox", sent, sent.reviewer_id]]) {
    await page.click("#" + box);
    await state(box);
    const row = page.locator("#" + box + "-items li");
    await check(row.locator(".open-work"), item, peer);
    await row.locator("summary").click();
    assert.ok((await row.locator("details").innerText()).includes(item.task_id));
    await check(row.locator(".open-work"), item, peer);
    if (box === "outbox") await check(row.locator(".revoke-share"), item, peer);
    await page.click("#clear");
  }
  await session.detach();
  assert.deepEqual(calls.map(c => c.action), ["inbox", "outbox"]);
}

export async function checkLargeVerdicts(t) {
  const { page, calls, state, fits } = await setup(t, { open }, "en", 320);
  await doubleText(page);
  await page.press("#open", "Enter");
  await state("review");
  const verdict = page.locator("#verdict");
  for (const [lang, label] of Object.entries({
    en: "Verdict (required)", "zh-Hant": "審閱結論（必選）", ko: "검토 결과 (필수)", "zh-CN": "审阅结论（必选）",
  })) {
    await page.selectOption("#locale", lang);
    assert.equal(await page.getByRole("combobox", { name: label, exact: true }).count(), 1);
    for (const value of ["", "commented", "changes_requested", "approved"]) {
      await verdict.selectOption(value);
      await optionFits(verdict);
      await fits();
    }
  }
  // Linux system fonts differ across hosts. Exercise wider glyphs even on a narrow default font.
  await page.selectOption("#locale", "en");
  for (const family of ['"DejaVu Sans", sans-serif', "monospace"]) {
    await verdict.evaluate((el, family) => { el.style.fontFamily = family; }, family);
    assert.equal(await verdict.evaluate(el => getComputedStyle(el).fontSize), "32px");
    for (const value of ["commented", "changes_requested", "approved"]) {
      await verdict.selectOption(value);
      await optionFits(verdict);
      await fits();
    }
  }
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}

export async function checkReviewMetadata(t) {
  const { page, calls, state, fits } = await setup(t, { open }, "en", 320);
  await doubleText(page);
  await page.tap("#open");
  await state("review");
  await page.tap("#identifiers summary");
  const labels = page.locator("#identity dt, #pins dt");
  assert.deepEqual(await labels.allTextContents(),
    ["Task ID", "Revision", "Review policy", "Delegation ID", "Delegation revision"]);
  for (const lang of ["en", "zh-CN", "zh-Hant", "ko"]) {
    await page.selectOption("#locale", lang);
    const broken = await labels.evaluateAll(nodes => nodes.flatMap(label => {
      const range = document.createRange();
      return Array.from(label.textContent.matchAll(/\S+/gu), match => {
        range.setStart(label.firstChild, match.index);
        range.setEnd(label.firstChild, match.index + match[0].length);
        return range.getClientRects().length === 1 ? null : match[0];
      }).filter(Boolean);
    }));
    assert.deepEqual(broken, [], lang);
    await fits();
  }
  await page.setViewportSize({ width: 1150, height: 800 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.selectOption("#locale", "en");
  assert.ok(await labels.evaluateAll(nodes => nodes.every(label =>
    label.getBoundingClientRect().right <= label.nextElementSibling.getBoundingClientRect().left)));
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
}
