import assert from "node:assert/strict";
import { setup, work, pin, receipt, entry, sent, id, markup, opinion } from "../reviewBrowserFixture.mjs";
import { doubleText, optionFits } from "./documentReadability.mjs";

const open = () => ({ ...work, title: "Library meeting", inputs: [pin(6, "Saturday book club minutes")] });

export const minutes = "社区图书馆 · 读书会\n\t" + markup + "\n" + "阅读区安排与志愿者分组。\n".repeat(64);
export function meetingNotes() {
  const inputs = [pin(10, minutes), pin(12, "讨论提纲\n" + minutes), pin(14, "后续安排")];
  const workspace = { authority_id: id(30), workspace_id: id(31) };
  const payload = inputs.map(({ artifact_id, revision_id, sha256 }, index) => ({
    kind: "text", language: "plaintext", filename: ["纪要.txt", "提纲.txt", "安排.txt"][index],
    artifact: { artifact_id, revision_id, sha256, workspace },
  }));
  return { ...work, inputs, manifest: { schema_version: 1, title: work.title, payload } };
}

// Inspect the glyphs before any action can scroll the page. A visible region
// can still start halfway through the comment or hide its first line.
async function outOfSight(container, phrases) {
  return container.evaluate(async (root, phrases) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const missing = new Set(phrases);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (const phrase of missing) {
        const at = text.data.indexOf(phrase);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + phrase.length);
        const lines = Array.from(range.getClientRects());
        if (lines.length && lines.every(r => r.height > 0 && r.top >= -1 && r.bottom <= visualViewport.height + 1
          && r.left >= -1 && r.right <= visualViewport.width + 1
          && text.parentElement.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))) {
          missing.delete(phrase);
        }
      }
    }
    return [...missing];
  }, phrases);
}

export async function checkLongPreview(t, width) {
  const doc = { ...meetingNotes(), task_revision: 47 };
  const { page, calls, state, fits } = await setup(t, { open: () => doc }, "zh-CN", width);
  if (width === 320) await doubleText(page);
  else await page.setViewportSize({ width, height: width === 390 ? 640 : 900 });
  await page.click("#open");
  await state("review");
  await page.locator("#inputs summary").nth(1).click();
  await page.locator("#inputs pre").waitFor();
  const first = "先核对书单。", last = "请保留日期。";
  const comment = first + "\n\n" + "请分别列出借阅与归还的时间。\n\n".repeat(20) + last;
  await page.selectOption("#verdict", "commented");
  await page.fill("#comment", comment);
  await page.click("#preview");
  await state("preview");
  const card = page.locator(".decision"), body = page.locator("#preview-details pre");
  assert.ok(await page.isVisible("#back:focus"));
  assert.equal(await body.textContent(), comment);
  assert.equal((await card.innerText()).split(first).length, 2, "only one copy of the opinion");
  const expected = ["仅评论", first, await page.innerText("#back")];
  if (width !== 320) expected.push(doc.title, String(doc.task_revision));
  const opening = await outOfSight(card, expected);
  await page.keyboard.press("Shift+Tab");
  assert.ok(await body.evaluate(el => el === document.activeElement));
  const reading = await outOfSight(body, [first]);
  await page.keyboard.press("End");
  await page.waitForFunction(() => {
    const el = document.querySelector("#preview-details pre");
    return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  });
  const end = await outOfSight(body, [last]);
  await page.keyboard.press("Tab");
  assert.ok(await page.isVisible("#back:focus"));
  const context = await page.locator("#confirm-submit").evaluate(button =>
    button.ariaDescribedByElements?.map(el => el.innerText).join(" ") ?? "");
  for (const value of [doc.title, "共享版本 47", "仅评论", "每次邀请只能提交一次"]) {
    assert.ok(context.includes(value), "missing submission context: " + value);
  }
  assert.ok(!context.includes(doc.task_id) && !context.includes(first));
  assert.ok((await page.innerText("#identity")).includes(doc.task_id));
  assert.ok((await page.innerText("#identity")).includes(doc.policy.name));
  await page.keyboard.press("Enter");
  await state("review");
  assert.equal(await page.inputValue("#comment"), comment);
  assert.equal(await page.getAttribute("#back", "aria-describedby"), null);
  assert.equal(await page.getAttribute("#confirm-submit", "aria-describedby"), null);
  await fits();
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
  assert.deepEqual({ opening, reading, end }, { opening: [], reading: [], end: [] }, "text outside the viewport");
}

export async function checkOpinionLanguage(t, view) {
  const first = "核对书单。", last = "请保留日期。";
  const comment = first + "\n" + "请分别列出借阅与归还的时间。\n\n".repeat(35) + last;
  const preview = view === "preview", action = preview ? "open" : "opinion";
  const { page, calls, state } = await setup(t, {
    [action]: preview ? meetingNotes : () => ({ ...opinion, verdict: "commented", comment }),
  }, "zh-CN", 390);
  const body = page.locator("#" + view + "-details pre");
  async function read() {
    await page.click("#" + action);
    if (preview) {
      await state("review");
      await page.selectOption("#verdict", "commented");
      await page.fill("#comment", comment);
      await page.click("#preview");
    }
    await state(view);
    await body.focus();
    assert.deepEqual(await outOfSight(body, [first]), []);
  }
  await read();
  await page.keyboard.press("End");
  await page.waitForFunction(sel => {
    const el = document.querySelector(sel);
    return el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  }, "#" + view + "-details pre");
  assert.deepEqual(await outOfSight(body, [last]), []);
  for (const language of ["ko", "en", "zh-Hant", "zh-CN"]) {
    await page.selectOption("#locale", language);
    await body.focus();
    assert.equal(await body.textContent(), comment);
    assert.deepEqual(await outOfSight(body, [last]), [], "return to the line being read after switching to " + language);
  }
  if (preview) {
    await page.click("#back");
    await state("review");
    assert.equal(await page.inputValue("#comment"), comment);
    assert.equal(await page.inputValue("#verdict"), "commented");
  }
  await page.click("#clear");
  await state("draft");
  await page.fill("#receipt", JSON.stringify(receipt));
  await read();
  assert.deepEqual(calls, [{ action, data: receipt }, { action, data: receipt }]);
}

export async function checkAttachmentOpening(t) {
  const { page, calls, state, fits } = await setup(t, { open: meetingNotes }, "zh-CN", 390);
  await page.click("#open");
  await state("review");
  await page.locator("#inputs summary").first().click();
  await page.locator("#inputs pre").waitFor();
  const panel = page.locator("#inputs > details").nth(1);
  const summary = panel.locator("summary"), body = panel.locator("pre");
  await summary.focus();
  assert.ok(await summary.evaluate(el => {
    window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight);
    return Math.abs(el.getBoundingClientRect().bottom - innerHeight) <= 1;
  }), "place the second attachment at the bottom of the screen");
  await page.keyboard.press("Enter");
  await body.waitFor();
  const opening = await outOfSight(panel, ["提纲.txt", "讨论提纲"]);
  assert.ok(await summary.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await body.evaluate(el => el === document.activeElement));
  await body.evaluate(el => { el.scrollTop = 240; });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible("#verdict:focus"));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await page.isVisible("#return-to-text:focus"));
  await page.keyboard.press("Enter");
  assert.ok(await body.evaluate(el => el === document.activeElement));
  assert.equal(await body.evaluate(el => el.scrollTop), 240);
  await fits();
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
  assert.deepEqual(opening, [], "text outside the viewport on expansion");
}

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
