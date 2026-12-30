import assert from "node:assert/strict";
import test from "node:test";
import { reachable } from "./platformMobile.mjs";
import {
  append, choose, composer, minutes, onlyReads, open, pair, preview, privateDraft, radios,
} from "./helpers/reviewMessagePair.mjs";

test("a date preview distinguishes a pending change from the unsent draft and keeps other lines", async t => {
  const { page, calls, compare, fits } = await open(t, minutes, { width: 320 });
  await page.fill(composer, privateDraft);
  await compare();
  const status = page.locator("#dates-status");
  assert.match(await page.innerText("#comparison-hint"), /审阅进度.*收到审阅邀请/);
  await page.locator(pair + " label").first().tap();
  assert.match(await status.innerText(), /预览.*草稿.*发送/);
  assert.equal(await page.inputValue(composer), privateDraft);
  await page.tap(append);
  const first = privateDraft + "\n周四交稿\n排版：周二\n进场：周六";
  assert.equal(await page.inputValue(composer), first);
  await page.tap("#composer-compare");
  await page.locator(pair + " label").nth(2).tap();
  for (const [lang, expected] of [["en", /Preview.*draft.*remain/i], ["ko", /미리 보기.*초안.*유지/],
    ["zh-Hant", /預覽.*草稿.*保留/], ["zh-CN", /预览.*草稿.*保留/]]) {
    await page.selectOption("#locale", lang);
    assert.match(await status.innerText(), expected);
    assert.equal(await page.inputValue(composer), first);
    await fits();
  }
  await page.tap(append);
  assert.match(await status.innerText(), /草稿尚未发送/);
  assert.equal(await page.inputValue(composer), first.replace("周四交稿", "交稿 · 待定"));
  onlyReads(calls);
});

for (const locale of ["zh-CN", "zh-Hant", "en", "ko"]) {
  test("the focused draft button describes exactly the dates about to change in " + locale, async t => {
    const { page, calls, compare } = await open(t, minutes, { width: 320, locale });
    const session = await page.context().newCDPSession(page);
    const check = async lines => {
      assert.equal(await page.innerText(preview), lines);
      await page.focus(append);
      const { nodes } = await session.send("Accessibility.getFullAXTree");
      const button = nodes.find(n => n.role.value === "button" &&
        n.properties?.some(p => p.name === "focused" && p.value.value));
      assert.equal(button?.name.value, await page.innerText(append));
      const status = await page.innerText("#dates-status");
      // The title of a named preview group can hide its text from a button's description.
      const words = value => value.replace(/\s+/gu, " ").trim();
      assert.equal(words(button.description?.value ?? ""), words(status + " " + lines));
    };
    await page.fill(composer, privateDraft);
    await compare();
    await page.locator(pair + " label").first().click();
    await check("周四交稿\n排版：周二\n进场：周六");
    assert.equal(await page.inputValue(composer), privateDraft);
    await page.keyboard.press("Enter");
    await page.click("#composer-compare");
    await page.locator(pair + " label").nth(1).click();
    await check("交稿：周五");
    assert.equal(await page.inputValue(composer), privateDraft + "\n周四交稿\n排版：周二\n进场：周六");
    onlyReads(calls);
    await session.detach();
  });
}

test("reach a disputed date across already loaded history without rereading 63 notes or fetching on compare", async t => {
  const texts = [];
  [texts[3], texts[52]] = minutes;
  const { page, calls, fits } = await open(t, texts, { total: 63, width: 320 });
  await page.fill(composer, privateDraft);
  await page.click("#messages-compare");
  const shortcut = page.locator("#date-pairs button");
  assert.equal(await shortcut.count(), 0);
  onlyReads(calls);
  await page.click("#messages-first-unread");
  await page.locator(choose(4)).waitFor();
  assert.equal(await shortcut.count(), 1);
  assert.match(await shortcut.innerText(), /交稿.*周四.*#4.*周五.*#53/s);
  assert.doesNotMatch(await shortcut.innerText(), /预算|通过/);
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await fits();
  await reachable(shortcut);
  await shortcut.focus();
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.equal(await shortcut.count(), 0);
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), minutes);
  assert.match(await page.innerText("#dates-title"), /#4.*#53/);
  assert.ok(await page.isDisabled(append));
  await page.locator(pair + " label").nth(1).click();
  await page.tap(append);
  assert.equal(await page.inputValue(composer), privateDraft + "\n交稿：周五\n排版：周二\n进场：周六");
  await page.tap("#messages-compare");
  assert.equal(await page.textContent("#date-pairs"), "");
  onlyReads(calls, { before: 44 }, { before: 24 }, { before: 4 });
});

test("a third position retires a shortcut without silently picking two or moving the keyboard", async t => {
  const { page, calls, session } = await open(t, [...minutes, "交稿：周六"]);
  await page.click("#messages-compare");
  const shortcut = page.locator("#date-pairs button");
  assert.equal(await shortcut.count(), 1);
  const old = await shortcut.evaluateHandle(control => control.onclick);
  await page.fill(composer, privateDraft);
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator(choose(3)).waitFor();
  assert.equal(await shortcut.count(), 0);
  await old.evaluate(fn => fn());
  assert.equal(await page.locator("#compared-messages article").count(), 0);
  assert.ok(await page.isVisible(composer + ":focus"));
  assert.equal(await page.inputValue(composer), privateDraft);
  await page.click(choose(2));
  await page.click(choose(3));
  assert.ok(await page.isVisible(pair));
  onlyReads(calls, { after: 2 });
});

test("retiring a shortcut preserves a different keyboard choice and gives the last one a way back", async t => {
  const texts = ["周四交稿", "周五交稿", "周四进场", "周五进场", "周一交稿？", "进场：周六"];
  const { page, calls, session } = await open(t, texts, { total: 4 });
  await page.click("#messages-compare");
  const shortcuts = page.locator("#date-pairs button");
  assert.equal(await shortcuts.count(), 2);
  await shortcuts.last().focus();
  for (const n of [5, 6]) {
    session.total = n;
    await page.clock.fastForward(2500);
    await page.locator(choose(n)).waitFor();
    assert.equal(await shortcuts.count(), 6 - n);
    if (n === 5) {
      assert.ok(await page.isVisible("#date-pairs button:focus"));
      assert.match(await shortcuts.first().innerText(), /进场/);
    }
  }
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.ok(await page.isHidden("#date-pairs-title"));
  assert.ok(await page.isHidden(pair));
  onlyReads(calls, { after: 4 }, { after: 5 });
});

test("only one date needs a choice and the rest follows into an editable unsent reply", async t => {
  const { page, calls, compare, fits } = await open(t, minutes, { width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill(composer, privateDraft);
  await compare();
  assert.equal(await page.locator(pair + " fieldset").count(), 1);
  assert.equal(await page.innerText(pair + " legend"), "交稿");
  assert.match(await page.innerText("#dates-status"), /1/);
  assert.equal(await page.locator(radios + ":checked").count(), 0);
  assert.equal(await page.textContent(preview), "排版：周二\n进场：周六");
  assert.ok(await page.isDisabled(append));
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), minutes);
  const labels = page.locator(pair + " label");
  assert.match(await labels.nth(0).innerText(), /周四.*#1/s);
  assert.match(await labels.nth(1).innerText(), /周五.*#2/s);
  await reachable(labels.nth(1));
  await labels.nth(1).tap();
  assert.equal(await page.textContent(preview), "交稿：周五\n排版：周二\n进场：周六");
  assert.equal(await page.inputValue(composer), privateDraft);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.textContent(preview), "交稿 · 待定\n排版：周二\n进场：周六");
  await labels.last().tap();
  assert.equal(await page.textContent(preview), "周四交稿\n交稿：周五\n排版：周二\n进场：周六");
  await labels.first().tap();
  await fits();
  await reachable(page.locator(append));
  await page.focus(append);
  await page.keyboard.press("Enter");
  const result = privateDraft + "\n周四交稿\n排版：周二\n进场：周六";
  assert.ok(await page.isVisible(composer + ":focus"));
  assert.equal(await page.inputValue(composer), result);
  assert.ok(await page.locator(composer).evaluate(input =>
    input.selectionStart === input.value.length && input.selectionEnd === input.value.length
    && input.scrollHeight - input.scrollTop <= input.clientHeight + 1), "show the last appended line");
  assert.ok(await page.isEnabled("#message-send"));
  assert.match(await page.innerText("#message-count"), new RegExp("^" + Buffer.byteLength(result) + " / 2000"));
  assert.ok(await page.isVisible("#mark-read") && await page.isVisible("#messages-read"));
  assert.ok(await page.isHidden("#confirm-submit") && await page.isHidden("#confirm-accept"));
  await page.tap("#composer-compare");
  assert.ok(await page.isDisabled(append));
  await page.tap("#messages-compare");
  assert.equal(await page.textContent(pair), "");
  assert.equal(await page.inputValue(composer), result);
  onlyReads(calls);
});

test("a short proposal keeps the existing budget and all three dates in view", async t => {
  const { page, calls, compare, fits } = await open(t, minutes, { width: 1280 });
  const draft = page.locator(composer);
  const idle = await draft.evaluate(field => field.clientHeight);
  await draft.fill("预算维持 9,500 元。");
  await compare();
  assert.equal(await draft.evaluate(field => field.clientHeight), idle, "no empty rows before adding dates");
  await page.locator(pair + " label").nth(2).click();
  await page.click(append);
  assert.equal(await draft.inputValue(), "预算维持 9,500 元。\n交稿 · 待定\n排版：周二\n进场：周六");
  assert.ok(await draft.evaluate(field => field.scrollHeight <= field.clientHeight + 1),
    "see the unchanged budget as well as the last date without scrolling");
  await fits();
  onlyReads(calls);
});

test("a changed date above the fold is visible after returning to a long reply at 200% text", async t => {
  const notes = ["排版：周二\n交稿：周四", "交稿：周五\n进场：周六\n配音：周一\n剪辑：周四\n签到：周一\n布展：周三\n检查：周一"];
  const { page, calls, compare, fits } = await open(t, notes, { width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const draft = page.locator(composer);
  await draft.fill("预算照旧。");
  await compare();
  const options = page.locator(pair + " label");
  await options.first().tap();
  await page.tap(append);
  const original = await draft.inputValue();
  assert.ok(await draft.evaluate(field => field.scrollTop > 0), "the long draft starts at the last date");
  async function keyboard(height) {
    // Observe the native resize without moving the conversation polling clock
    // or asking a locator to scroll the field on our behalf.
    const probe = await page.evaluateHandle(() => {
      const flag = { resized: false };
      window.addEventListener("resize", () => { flag.resized = true; }, { once: true });
      return flag;
    });
    try {
      await page.setViewportSize({ width: 320, height });
      await page.waitForFunction(flag => flag.resized, probe, { timeout: 3000 });
    } finally {
      await probe.dispose();
    }
    assert.ok(await draft.evaluate(field => {
      const rect = field.getBoundingClientRect();
      return field === document.activeElement && rect.top >= -1 && rect.bottom <= innerHeight + 1;
    }));
  }
  await keyboard(348);
  assert.ok(await draft.evaluate(field => field.scrollHeight - field.scrollTop <= field.clientHeight + 1),
    "the last appended date remains visible when the keyboard opens");
  await draft.evaluate(field => { field.scrollTop = 0; });
  await keyboard(290);
  assert.equal(await draft.evaluate(field => field.scrollTop), 0, "do not pull a reader away from their budget");
  await keyboard(812);
  await draft.evaluate(field => { field.scrollTop = field.scrollHeight; });
  await page.tap("#composer-compare");
  await options.nth(1).tap();
  await page.tap(append);
  assert.equal(await draft.inputValue(), original.replace("交稿：周四", "交稿：周五"));
  const seesChange = () => draft.evaluate(field => {
    const style = getComputedStyle(field), line = parseFloat(style.lineHeight);
    // All lines here fit without wrapping. The editor itself scrolls
    // independently of the page, even with focus and the right caret.
    const top = parseFloat(style.paddingTop) + 2 * line - field.scrollTop;
    return field === document.activeElement && field.selectionEnd === field.value.indexOf("\n进场")
      && top >= 0 && top + line <= field.clientHeight + 1;
  });
  assert.ok(await seesChange(), "show the whole revised line inside the focused composer");
  await keyboard(290);
  assert.ok(await seesChange(), "the revised line stays visible above the keyboard");
  await fits();
  onlyReads(calls);
});

test("at twice the text size readers can collapse the dates and return without choosing again", async t => {
  const { page, calls, compare, fits } = await open(t, minutes, { width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await compare();
  await page.locator(pair + " label").nth(1).tap();
  const disclosure = page.locator("#dates-toggle");
  await reachable(disclosure);
  const staleWhileHidden = await page.locator(append).evaluateHandle(button => button.onclick);
  await disclosure.focus();
  await page.keyboard.press("Enter");
  assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
  assert.ok(await page.isHidden(append));
  await staleWhileHidden.evaluate(fn => fn());
  assert.equal(await page.inputValue(composer), "");
  await page.keyboard.press("Tab");
  assert.ok(await page.isVisible("#compared-messages .show-original:focus"));
  await page.click("#composer-compare");
  assert.ok(await page.locator("#compared-messages blockquote").first().evaluate(el =>
    el.getBoundingClientRect().top < innerHeight - 48));
  await disclosure.tap();
  assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
  assert.ok(await page.locator(radios).nth(1).isChecked());
  assert.equal(await page.textContent(preview), "交稿：周五\n排版：周二\n进场：周六");
  await fits();
  onlyReads(calls);
});

test("different subjects go straight to a preview, never replace an existing date or overflow UTF-8", async t => {
  const { page, calls, compare } = await open(t, ["周四交稿", "周五进场"], { width: 1050 });
  await compare();
  assert.equal(await page.locator(radios).count(), 0);
  const additions = "周四交稿\n周五进场";
  assert.equal(await page.textContent(preview), additions);
  assert.ok(await page.isEnabled(append));
  await page.fill(composer, "交稿：周日");
  assert.ok(await page.isDisabled(append));
  assert.match(await page.innerText("#dates-status"), /已有/);
  const limit = "文".repeat(650) + "a".repeat(49 - Buffer.byteLength(additions));
  await page.fill(composer, limit + "b");
  assert.ok(await page.isDisabled(append));
  assert.match(await page.innerText("#dates-status"), /2,?000/);
  assert.equal(await page.inputValue(composer), limit + "b");
  await page.fill(composer, limit);
  await page.click(append);
  const exact = limit + "\n" + additions;
  assert.equal(await page.inputValue(composer), exact);
  assert.match(await page.innerText("#message-count"), /^2000 /);
  assert.ok(await page.isEnabled("#message-send"));
  await page.click("#messages-compare");
  await compare();
  assert.ok(await page.isDisabled(append));
  onlyReads(calls);
});

test("reconsider one date after adding the draft, while a hand-edited line remains personal", async t => {
  const notes = ["交稿：周一\n排版：周二\n进场：周三", "交稿：周四\n排版：星期二\n进场：周五"];
  const { page, compare, calls } = await open(t, notes);
  const original = "预算照旧 · 9,500 元\n";
  const text = page.locator(composer);
  await text.fill(original);
  await compare();
  const copy = page.locator(pair + " fieldset").first(), room = page.locator(pair + " fieldset").last();
  await copy.locator("label").first().click();
  await room.locator("label").first().click();
  await page.click(append);
  assert.equal(await text.inputValue(), original + notes[0]);
  // The first decision belongs to the person now, even if they change it
  // back to exactly what it was. The second decision may still be revised.
  await text.evaluate((input, start) => input.setSelectionRange(start, start + 2), original.length + 3);
  await page.keyboard.insertText("周日");
  await text.evaluate((input, start) => input.setSelectionRange(start, start + 2), original.length + 3);
  await page.keyboard.insertText("周一");
  await text.evaluate(input => input.setSelectionRange(0, 0));
  await page.keyboard.insertText("随后讨论\n");
  await text.evaluate(input => input.setSelectionRange(input.value.length, input.value.length));
  await page.keyboard.insertText("\n我负责送印。");
  const manual = "随后讨论\n" + original + notes[0] + "\n我负责送印。";
  assert.equal(await text.inputValue(), manual);
  await page.click("#composer-compare");
  assert.ok(await copy.locator("input").first().isDisabled());
  assert.ok(await copy.locator("label").first().isHidden());
  assert.match(await copy.innerText(), /草稿/);
  assert.ok(await room.locator("input").first().isEnabled());
  await room.locator("label").nth(1).click();
  assert.equal(await page.textContent(preview), "进场：周五");
  assert.equal(await page.inputValue(composer), manual);
  assert.match(await page.innerText(append), /更新/);
  await page.click(append);
  assert.equal(await page.inputValue(composer), manual.replace("进场：周三", "进场：周五"));
  assert.ok(await page.isDisabled(append));
  await room.locator("label").last().click();
  await page.click(append);
  assert.equal(await text.inputValue(), manual.replace("进场：周三", "进场：周三\n进场：周五"));
  await room.locator("label").nth(2).click();
  await page.click(append);
  assert.equal(await text.inputValue(), manual.replace("进场：周三", "进场 · 待定"));
  onlyReads(calls);
});

test("after adding dates only the same comparison can revise a generated line, never a pasted lookalike", async t => {
  const { page, compare, calls } = await open(t);
  await compare();
  await page.locator(pair + " label").first().tap();
  await page.click(append);
  const before = await page.inputValue(composer);
  await page.locator(pair + " label").nth(1).tap();
  assert.ok(await page.isEnabled(append));
  await page.focus(composer);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(before);
  assert.ok(await page.isDisabled(append));
  assert.equal(await page.inputValue(composer), before);
  assert.doesNotMatch(await page.innerText("#dates-status"), /已加入/);
  assert.match(await page.innerText("#dates-status"), /草稿尚未发送/);
  await page.click("#messages-compare");
  await compare();
  await page.locator(pair + " label").nth(1).tap();
  assert.ok(await page.isDisabled(append));
  assert.equal(await page.inputValue(composer), before);
  onlyReads(calls);
});

test("clearing an assembled draft discards its choices instead of offering the old decisions again", async t => {
  const { page, calls, compare } = await open(t);
  await compare();
  await page.locator(pair + " label").first().click();
  await page.click(append);
  assert.ok(await page.inputValue(composer));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  assert.equal(await page.inputValue(composer), "");
  assert.equal(await page.locator(radios + ":checked").count(), 0);
  assert.equal(await page.textContent(preview), "排版：周二\n进场：周六");
  assert.ok(await page.isDisabled(append));
  assert.ok(await page.isVisible(composer + ":focus"));
  await page.locator(pair + " label").nth(1).click();
  await page.click(append);
  assert.equal(await page.inputValue(composer), "交稿：周五\n排版：周二\n进场：周六");
  onlyReads(calls);
});

test("revising several dates observes the combined byte budget and updates in one explicit step", async t => {
  const notes = ["Due: Friday\nRoom: Sunday", "Due: Wednesday\nRoom: Saturday"];
  const { page, compare, calls } = await open(t, notes, { locale: "en" });
  const prefix = "x".repeat(1999 - Buffer.byteLength(notes[0])) + "\n";
  await page.fill(composer, prefix);
  await compare();
  const disputes = page.locator(pair + " fieldset");
  for (const dispute of await disputes.all()) await dispute.locator("label").first().tap();
  await page.click(append);
  for (const dispute of await disputes.all()) await dispute.locator("label").nth(1).tap();
  assert.ok(await page.isDisabled(append));
  assert.equal(await page.inputValue(composer), prefix + notes[0]);
  assert.match(await page.innerText("#dates-status"), /2,000/);
  await page.focus(composer);
  await page.locator(composer).evaluate(input => input.setSelectionRange(0, 12));
  await page.keyboard.press("Backspace");
  assert.equal(await page.textContent(preview), notes[1]);
  await page.click(append);
  assert.equal(await page.inputValue(composer), prefix.slice(12) + notes[1]);
  onlyReads(calls);
});

test("no calendar decision is inferred from prose and a full conversation has no draft action", async t => {
  const { page, calls, compare } = await open(t, ["交稿：周四？\n预算不变", "周五交稿"]);
  await compare();
  assert.ok(await page.isHidden(pair));
  assert.equal(await page.locator("#compared-messages article").count(), 2);
  onlyReads(calls);
  const full = await open(t, [...Array(98), ...minutes], { total: 100 });
  await full.compare(99, 100);
  assert.ok(await full.page.isHidden(append));
  assert.ok(await full.page.isHidden("#message-send"));
  onlyReads(full.calls);
});

test("an arrival at the conversation limit keeps the draft for copying and retires even a stale update", async t => {
  const { page, calls, compare, session } = await open(t, [...Array(97), ...minutes], { total: 99 });
  await compare(98, 99);
  await page.locator(pair + " label").first().click();
  await page.click(append);
  const prior = await page.inputValue(composer);
  await page.locator(pair + " label").nth(1).click();
  const stale = await page.locator(append).evaluateHandle(button => button.onclick);
  session.total++;
  await page.clock.fastForward(2500);
  // Only the two selected messages have a back-to-comparison button.
  await page.locator('#thread-messages [data-sequence="100"]').waitFor();
  await stale.evaluate(fn => fn());
  assert.equal(await page.textContent(pair), "");
  assert.equal(await page.inputValue(composer), prior);
  assert.ok(await page.isVisible(composer));
  assert.ok(await page.locator(composer).evaluate(el => el.readOnly));
  assert.ok(await page.isDisabled("#message-send"));
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  onlyReads(calls, { after: 99 });
});

test("keep independent choices through translation and a new arrival, then forget them on deselection", async t => {
  const { page, calls, compare, session, fits } = await open(t,
    ["Copy: Monday\nDesign: Tuesday", "Copy: Friday\nDesign: Thursday"], { width: 320 });
  await compare();
  const groups = page.locator(pair + " fieldset");
  assert.equal(await groups.count(), 2);
  await groups.first().locator("label").nth(1).click();
  assert.equal(await page.textContent(preview), "Copy: Friday");
  assert.ok(await page.isDisabled(append));
  const captions = new Set();
  for (const lang of ["zh-CN", "en", "ko", "zh-Hant"]) {
    await page.selectOption("#locale", lang);
    captions.add(await page.innerText(append));
    assert.ok(await groups.first().locator("input").nth(1).isChecked());
    assert.equal(await page.textContent(preview), "Copy: Friday");
    await fits();
  }
  assert.equal(captions.size, 4);
  await groups.last().locator("input").first().focus();
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="3"]').waitFor();
  assert.equal(await page.locator(radios + ":focus").count(), 1);
  assert.ok(await page.isVisible("#dates-newer"));
  await page.keyboard.press("Space");
  assert.equal(await page.textContent(preview), "Copy: Friday\nDesign: Tuesday");
  const stale = await page.locator(append).evaluateHandle(button => button.onclick);
  await page.locator(".drop-quote").last().click();
  assert.equal(await page.textContent(pair), "");
  await page.click(choose(2));
  assert.equal(await page.locator(radios + ":checked").count(), 0);
  await stale.evaluate(fn => fn());
  assert.equal(await page.inputValue(composer), "");
  onlyReads(calls, { after: 2 });
});

test("leaving the page disposes of the selected dates, shortcut and pending edits", async t => {
  const { page, calls } = await open(t);
  await page.click("#messages-compare");
  const oldPair = await page.locator("#date-pairs button").evaluateHandle(button => button.onclick);
  await page.click("#date-pairs button");
  await page.locator(pair + " label").first().click();
  await page.click(append);
  await page.locator(pair + " label").last().click();
  const oldUpdate = await page.locator(append).evaluateHandle(button => button.onclick);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await oldPair.evaluate(fn => fn());
  await oldUpdate.evaluate(fn => fn());
  for (const selector of ["#date-pairs", pair, "#compared-messages"]) {
    assert.equal(await page.textContent(selector), "");
  }
  assert.equal(await page.inputValue(composer), "");
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  onlyReads(calls);
});

test("a former pair cannot update a reopened draft, survive denied access or leak into storage", async t => {
  const { page, calls, compare, state, session } = await open(t);
  await compare();
  await page.locator(pair + " label").first().click();
  const stale = await page.locator(append).evaluateHandle(button => button.onclick);
  await page.click("#thread-back");
  await state("conversations");
  assert.equal(await page.textContent(pair), "");
  await page.click("#conversation-items .open-thread");
  await state("thread");
  await page.fill(composer, privateDraft);
  await compare();
  await stale.evaluate(fn => fn());
  assert.equal(await page.inputValue(composer), privateDraft);
  assert.equal(await page.locator(radios + ":checked").count(), 0);
  await page.locator(pair + " label").first().click();
  session.denied = true;
  await page.clock.fastForward(2500);
  await state("error");
  assert.equal(await page.textContent(pair), "");
  assert.ok(!(await page.textContent("body")).includes("周四交稿"));
  assert.equal(await page.inputValue(composer), "");
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  onlyReads(calls.slice(0, 2));
  onlyReads(calls.slice(2), { after: 2 });
});

test("a condition outside the selected pair is reachable without turning it into a vote", async t => {
  const extra = "补充一下，交稿需要等编辑签字后再定。";
  const { page, calls, fits } = await open(t, [...minutes, extra, "预算照旧"], { total: 4, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill(composer, privateDraft);
  await page.click("#messages-compare");
  await page.click("#date-pairs button");
  const summary = page.locator("#dates-mentions summary");
  assert.equal(await summary.count(), 1);
  assert.match(await summary.innerText(), /交稿/);
  await summary.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("#dates-mentions button").count(), 1);
  assert.match(await page.innerText("#dates-mentions button:focus"), /交稿.*#3/s);
  await fits();
  await page.keyboard.press("Enter");
  assert.equal(await page.innerText("#thread-messages li:focus .message-body"), extra);
  await page.keyboard.press("Tab");
  assert.equal(await page.innerText(choose(3) + ":focus"), "返回对照");
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), minutes);
  assert.equal(await page.locator(radios + ":checked").count(), 0);
  assert.equal(await page.textContent(preview), "排版：周二\n进场：周六");
  assert.equal(await page.inputValue(composer), privateDraft);
  onlyReads(calls);
});

test("new literal mentions preserve the focused link, never survive a change of pair or rewrite a choice", async t => {
  const lines = [...minutes, "交稿和排版需签字", "交稿：周六"];
  const { page, compare, session, calls } = await open(t, lines, { total: 3 });
  await compare();
  await page.locator(pair + " label").first().click();
  const prior = await page.textContent(preview);
  assert.equal(await page.locator("#dates-mentions summary").count(), 1);
  await page.click("#dates-mentions summary");
  const links = page.locator("#dates-mentions button");
  assert.equal(await links.count(), 1);
  await links.first().focus();
  const original = await links.first().evaluateHandle(button => button.onclick);
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator("#dates-newer").waitFor();
  assert.equal(await links.count(), 2);
  assert.match(await page.innerText("#dates-mentions button:focus"), /#3/);
  assert.equal(await page.textContent(preview), prior);
  await page.locator(".drop-quote").first().click();
  await original.evaluate(fn => fn());
  assert.equal(await links.count(), 0);
  assert.ok(await page.isVisible('#thread-messages [data-sequence="1"]:focus'));
  assert.equal(await page.inputValue(composer), "");
  onlyReads(calls, { after: 3 });
});
