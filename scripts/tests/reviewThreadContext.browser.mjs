// The real message center with synthetic minutes and isolated host replies.
import assert from "node:assert/strict";
import test from "node:test";
import { reachable } from "./platformMobile.mjs";
import {
  append, assertMessageStart, choose, composer, enlargedViewport, inSight, minutes, onlyReads, open,
  pair, preview, privateDraft,
} from "./helpers/reviewMessagePair.mjs";

const extra = "#comparison-extra", toggle = "#extra-toggle", finder = "#extra-find";
const result = "#extra-candidate", pinned = "#extra-reference";
const condition = "提交要等编辑签字。";
const options = async page => page.locator("#compared-messages blockquote").allTextContents();

test("while comparing two dates, catch the first of three later notes and keep it beside the unchanged pair", async t => {
  const { page, calls, compare, session, fits } = await open(t, [...minutes, condition, "书店明天闭馆。", "报销单已留存。"]);
  await page.fill(composer, privateDraft);
  await compare();
  await page.locator(pair + " label").first().click();
  await page.click(append);
  const prior = await page.inputValue(composer);
  assert.ok(await page.isHidden(extra));
  session.total = 5;
  await page.clock.fastForward(2500);
  await page.locator("#dates-newer").waitFor();
  assert.equal(await page.locator("#dates-mentions button").count(), 0);
  assert.ok(await page.isVisible(toggle), "catch up from the comparison even when the subject changed");
  assert.match(await page.innerText(toggle), /3.*新消息/);
  assert.ok(await page.isVisible(composer + ":focus"));
  await page.click("#composer-compare");
  await page.click(toggle);
  assert.equal(await page.innerText(result + " blockquote"), condition);
  assert.match(await page.innerText(result + " strong"), /所有者.*#3/);
  await page.click("#extra-next");
  assert.equal(await page.innerText(result + " blockquote"), "书店明天闭馆。");
  await page.click("#extra-prev");
  await page.click("#extra-keep");
  assert.equal(await page.innerText(pinned + " blockquote"), condition);
  assert.ok(await page.isHidden(finder));
  assert.ok(await page.isVisible("#extra-source:focus"));
  assert.equal(await page.inputValue(composer), prior);
  assert.deepEqual(await options(page), minutes);
  assert.equal(await page.locator(pair + " input:checked").count(), 1);
  await page.keyboard.press("Enter");
  assert.equal(await page.innerText("#thread-messages li:focus .message-body"), condition);
  await page.keyboard.press("Tab");
  assert.equal(await page.innerText("#thread-messages button:focus"), "返回对照");
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible("#extra-source:focus"));
  await page.locator(pair + " label").nth(2).click();
  assert.equal(await page.inputValue(composer), prior);
  await page.click(append);
  assert.equal(await page.inputValue(composer), prior.replace("周四交稿", "交稿 · 待定"));
  assert.equal(await page.innerText(pinned + " blockquote"), condition);
  assert.deepEqual(await options(page), minutes);
  assert.ok(await page.isVisible("#messages-read"));
  await fits();
  onlyReads(calls, { after: 2 });
});

test("revisit an earlier note under a different name without assigning it a vote or fetching more history", async t => {
  const third = "提交：周六\n校对：周日\n<签字> [a+b]";
  const { page, calls, fits, compare } = await open(t, [third, "无关提醒", ...minutes], { total: 4, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill(composer, privateDraft);
  await compare(3, 4);
  assert.ok(await page.isVisible(toggle), "look up other messages already on screen");
  await page.click(toggle);
  await page.fill(finder, "未找到");
  assert.ok(await page.isHidden("#extra-keep") || await page.isDisabled("#extra-keep"));
  assert.ok(await page.isHidden(result));
  await page.fill(finder, "[a+b]");
  await page.press(finder, "Enter");
  assert.equal(await page.innerText(result + " blockquote"), third);
  await page.click("#extra-keep");
  assert.equal(await page.innerText(pinned + " blockquote"), third);
  assert.deepEqual(await options(page), minutes);
  assert.equal(await page.locator(pair + " input:checked").count(), 0);
  assert.equal(await page.locator(pinned + " blockquote *").count(), 0);
  assert.equal(await page.textContent(preview), "排版：周二\n进场：周六");
  await fits();
  await page.click("#extra-remove");
  assert.ok(await page.isHidden(pinned));
  assert.ok(await page.isVisible(toggle + ":focus"));
  assert.equal(await page.inputValue(composer), privateDraft);
  onlyReads(calls);
});

async function keep(page, term = "") {
  await page.click(toggle);
  if (term) await page.fill(finder, term);
  await page.click("#extra-keep");
}

test("switching or removing a reference retires only its own way back, even after visiting the original", async t => {
  const { page, compare, calls } = await open(t, [...minutes, condition, "另一份录音"], { total: 4 });
  await compare();
  await keep(page);
  await page.click("#extra-source");
  const stale = await page.locator(choose(3)).evaluateHandle(button => button.onclick);
  await page.click(choose(3));
  await keep(page, "录音");
  assert.equal(await page.textContent(pinned + " blockquote"), "另一份录音");
  assert.equal(await page.locator(choose(3)).count(), 0);
  await page.focus("#extra-remove");
  await stale.evaluate(fn => fn());
  assert.ok(await page.isVisible("#extra-remove:focus"));
  await page.click("#extra-source");
  await page.click(choose(4));
  await page.click("#extra-remove");
  assert.equal(await page.locator(".compare-pick").count(), 2);
  assert.equal(await page.textContent(pinned + " blockquote"), "");
  await page.click(choose(2));
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.deepEqual(await options(page), minutes);
  onlyReads(calls);
});

test("the new message count is a fact about the discussion, independent of which message I pin", async t => {
  const { page, compare, calls, session } = await open(t, [...minutes, condition, "排期另定", "请查收"]);
  await compare();
  session.total = 5;
  await page.clock.fastForward(2500);
  await page.locator(toggle).waitFor();
  await keep(page);
  assert.match(await page.innerText(toggle), /换一条参考.*3.*新消息/);
  await page.click(toggle);
  assert.match(await page.innerText("#extra-editor [role=status]"), /共 2 条/);
  assert.equal(await page.textContent(result + " blockquote"), "排期另定");
  await page.click(toggle);
  await page.click("#extra-remove");
  assert.match(await page.innerText(toggle), /找补充原话.*3.*新消息/);
  onlyReads(calls, { after: 2 });
});

test("a new note outside the filter does not repeat announcements, reset the reader or take over the search", async t => {
  const long = "补充 " + "正文无空格".repeat(110) + " · 末尾";
  const { page, compare, calls, session } = await open(t, [...minutes, long, "另见下周", "补充 2"], { total: 3 });
  await compare();
  await page.click(toggle);
  await page.fill(finder, "补充");
  await page.locator(finder).evaluate(input => input.setSelectionRange(0, 1));
  const block = page.locator(result + " blockquote");
  const position = await block.evaluate(node => {
    node.scrollTop = 77;
    const status = document.querySelector("#extra-editor [role=status]");
    window.updates = new MutationObserver(records => { window.changes = (window.changes ?? 0) + records.length; });
    window.updates.observe(status, { childList: true, subtree: true, characterData: true });
    return node.scrollTop;
  });
  assert.ok(position > 0);
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="4"]').waitFor();
  assert.equal(await page.evaluate(() => window.changes ?? 0), 0);
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="5"]').waitFor();
  assert.ok(await page.evaluate(() => { window.updates.disconnect(); return window.changes > 0; }));
  assert.ok(await page.isVisible(finder + ":focus"));
  assert.deepEqual(await page.locator(finder).evaluate(el => [el.value, el.selectionStart, el.selectionEnd]), ["补充", 0, 1]);
  assert.equal(await block.evaluate(el => el.scrollTop), position);
  assert.equal(await block.textContent(), long);
  await page.locator("#extra-next").focus();
  await page.keyboard.press("Enter");
  assert.equal(await block.textContent(), "补充 2");
  assert.equal(await block.evaluate(el => el.scrollTop), 0);
  assert.ok(await page.isVisible("#extra-prev:focus"));
  onlyReads(calls, { after: 3 }, { after: 4 });
});

test("changing a pair, leaving and losing access retire the reference, filter and every old control", async t => {
  const { page, compare, calls, state, session } = await open(t, [...minutes, condition, "补充说明"], { total: 4 });
  await compare();
  await keep(page);
  const oldSource = await page.locator("#extra-source").evaluateHandle(button => button.onclick);
  await page.click(toggle);
  await page.fill(finder, "补充说明");
  const oldKeep = await page.locator("#extra-keep").evaluateHandle(button => button.onclick);
  await page.locator(".drop-quote").last().click();
  assert.equal(await page.textContent(extra), "");
  await page.click(choose(2));
  await oldSource.evaluate(fn => fn());
  await oldKeep.evaluate(fn => fn());
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.ok(await page.isHidden(pinned));
  await page.click(toggle);
  assert.equal(await page.inputValue(finder), "");
  await page.click("#extra-keep");
  await page.click("#thread-back");
  await state("conversations");
  assert.equal(await page.textContent(extra), "");
  await page.click("#conversation-items .open-thread");
  await state("thread");
  await compare();
  assert.ok(await page.isHidden(pinned));
  await keep(page);
  await page.click(toggle);
  await page.fill(finder, "补充说明");
  session.denied = true;
  await page.clock.fastForward(2500);
  await state("error");
  assert.equal(await page.textContent(extra), "");
  assert.ok(!(await page.textContent("body")).includes(condition));
  assert.equal(await page.locator(finder).count(), 0);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  onlyReads(calls.slice(0, 2));
  onlyReads(calls.slice(2), { after: 4 });
});

test("the search works on a plain pair, respects composition and forgets a private query on page hide", async t => {
  const texts = ["请校对目录", "还差一幅插图", "附录见编辑部来信", "附录另印"];
  const { page, compare, calls } = await open(t, texts, { total: 4 });
  await compare();
  assert.ok(await page.isHidden(pair));
  await page.focus(toggle);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  assert.ok(await page.isVisible(finder + ":focus"));
  await page.dispatchEvent(finder, "keydown", { key: "Escape", isComposing: true });
  assert.ok(await page.isVisible(finder));
  await page.keyboard.press("Escape");
  assert.ok(await page.isVisible(toggle + ":focus"));
  await keep(page, "编辑部");
  await page.click(toggle);
  await page.fill(finder, "私人待确认 × 先别发");
  assert.ok(await page.isHidden(result));
  assert.equal(await page.textContent(pinned + " blockquote"), texts[2]);
  assert.ok(!page.url().includes("?") && !page.url().includes("#"));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  assert.equal(await page.textContent(extra), "");
  assert.equal(await page.locator(finder).count(), 0);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  onlyReads(calls);
});

test("older pages can add matches without changing the selected result or counting history as a new reply", async t => {
  const texts = [];
  texts[0] = "编辑部最早提出签字。";
  texts[5] = condition;
  [texts[22], texts[23]] = minutes;
  const { page, compare, calls } = await open(t, texts, { total: 24 });
  await compare(23, 24);
  await page.click(toggle);
  await page.fill(finder, "签字");
  assert.equal(await page.textContent(result + " blockquote"), condition);
  assert.ok(await page.isDisabled("#extra-prev"));
  onlyReads(calls);
  await page.click("#messages-older");
  await page.locator('#thread-messages [data-sequence="1"]').waitFor();
  assert.equal(await page.inputValue(finder), "签字");
  assert.equal(await page.textContent(result + " blockquote"), condition);
  assert.ok(await page.isEnabled("#extra-prev"));
  await page.click("#extra-prev");
  await page.click("#extra-keep");
  assert.equal(await page.textContent(pinned + " blockquote"), texts[0]);
  assert.doesNotMatch(await page.innerText(toggle), /新消息/);
  assert.deepEqual(await options(page), minutes);
  onlyReads(calls, { before: 5 });
});

test("a full discussion still allows local reading while preserving the last unsent draft", async t => {
  const texts = [];
  [texts[80], texts[81]] = minutes;
  texts[99] = condition;
  const { page, compare, calls, session } = await open(t, texts, { total: 99 });
  await page.fill(composer, privateDraft);
  await compare(81, 82);
  await page.click(toggle);
  await page.fill(finder, "签字");
  assert.ok(await page.isHidden(result));
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator("#messages-full").waitFor();
  assert.ok(await page.isVisible(finder + ":focus"));
  assert.ok(await page.isHidden(pair));
  assert.ok(await page.isHidden("#comparison-reply"));
  await page.click("#extra-keep");
  assert.equal(await page.textContent(pinned + " blockquote"), condition);
  assert.equal(await page.inputValue(composer), privateDraft);
  assert.ok(await page.locator(composer).evaluate(node => node.readOnly));
  assert.ok(await page.isDisabled("#message-send"));
  assert.deepEqual(await options(page), minutes);
  onlyReads(calls, { after: 99 });
});

test("four locales keep the same result, source and unsent reply at 320 CSS pixels and double text size", async t => {
  const rtl = "سياق " + "س".repeat(530);
  const { page, compare, calls, fits } = await open(t, [...minutes, condition, rtl, "周一"], { total: 5, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill(composer, privateDraft);
  await compare();
  await keep(page);
  await page.click(toggle);
  await page.fill(finder, "سياق");
  const translations = new Set();
  for (const locale of ["zh-CN", "en", "ko", "zh-Hant"]) {
    await page.selectOption("#locale", locale);
    const label = await page.locator(finder).evaluate(node => node.labels[0]?.innerText);
    assert.ok(label);
    translations.add(label);
    assert.equal(await page.inputValue(finder), "سياق");
    assert.equal(await page.textContent(result + " blockquote"), rtl);
    assert.equal(await page.textContent(pinned + " blockquote"), condition);
    assert.equal(await page.locator(result + " blockquote").evaluate(node => getComputedStyle(node).direction), "rtl");
    for (const selector of [toggle, finder, "#extra-source", "#extra-remove", "#extra-keep"])
      await reachable(page.locator(selector));
    await fits();
  }
  assert.equal(translations.size, 4);
  await page.tap("#extra-keep");
  assert.equal(await page.textContent(pinned + " blockquote"), rtl);
  assert.equal(await page.inputValue(composer), privateDraft);
  assert.deepEqual(await options(page), minutes);
  onlyReads(calls);
});

const lookup = "#comparison-find";

test("choose two of three proposals by their own words across 63 loaded messages, then check the remaining one", async t => {
  const texts = [];
  [texts[3], texts[52]] = minutes;
  texts[35] = "交稿：周六\n要先请编辑签字。";
  const { page, calls, fits } = await open(t, texts, { width: 320, total: 63 });
  await page.fill(composer, privateDraft);
  await page.click("#messages-first-unread");
  await page.locator('#thread-messages [data-sequence="1"]').waitFor();
  await page.click("#messages-compare");
  assert.equal(await page.locator("#date-pairs button").count(), 0);
  assert.ok(await page.isVisible(lookup), "the reader needs an alternative to scanning all 63 individual choices");
  await page.click(toggle);
  await page.fill(finder, "交稿");
  assert.match(await page.innerText("#extra-editor [role=status]"), /共 3 条/);
  assert.equal(await page.textContent(result + " blockquote"), texts[3]);
  await page.click("#extra-next");
  assert.equal(await page.textContent(result + " blockquote"), texts[35]);
  await page.click("#extra-next");
  assert.match(await page.innerText("#extra-keep"), /第 53 条/);
  const oldPick = await page.locator("#extra-keep").evaluateHandle(node => node.onclick);
  await page.click("#extra-keep");
  assert.ok(await page.isVisible(finder + ":focus"));
  assert.match(await page.innerText("#comparison-hint"), /已选第 53 条/);
  assert.equal(await page.inputValue(finder), "交稿");
  assert.match(await page.innerText("#extra-editor [role=status]"), /共 2 条/);
  await oldPick.evaluate(fn => fn());
  assert.equal(await page.locator("#compared-messages article").count(), 0);
  await page.fill(finder, "周四交稿");
  await page.locator("#extra-keep").focus();
  await page.keyboard.press("Enter");
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  assert.equal(await page.textContent(lookup), "");
  assert.equal(await page.inputValue(finder), "");
  assert.deepEqual(await options(page), minutes);
  assert.equal(await page.locator(pair + " input:checked").count(), 0);
  await keep(page, "签字");
  assert.equal(await page.textContent(pinned + " blockquote"), texts[35]);
  assert.equal(await page.inputValue(composer), privateDraft);
  assert.deepEqual(await options(page), minutes);
  const labels = page.locator(pair + " label");
  assert.equal(await labels.count(), 4);
  assert.match(await labels.nth(0).innerText(), /周四.*#4/);
  assert.match(await labels.nth(1).innerText(), /周五.*#53/);
  assert.equal(await page.locator(pair + " input:checked").count(), 0);
  await labels.first().tap();
  const plan = "周四交稿\n排版：周二\n进场：周六";
  assert.equal(await page.textContent(preview), plan);
  await page.tap(append);
  assert.equal(await page.inputValue(composer), privateDraft + "\n" + plan);
  await fits();
  onlyReads(calls, { before: 44 }, { before: 24 }, { before: 4 });
});

test("two differently worded quotes can be located without treating unlike dates as a dispute", async t => {
  const texts = ["演示手册：周四", "校对完稿。", "预订会场：周五", "后勤：周一"];
  const { page, compare, calls } = await open(t, texts, { total: 4, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.click("#messages-compare");
  assert.ok(await page.isVisible(lookup));
  await page.tap(toggle);
  await page.fill(finder, "手册");
  await reachable(page.locator("#extra-keep"));
  await page.tap("#extra-keep");
  await page.fill(finder, "会场");
  await page.selectOption("#locale", "en");
  assert.equal(await page.inputValue(finder), "会场");
  assert.match(await page.innerText("#extra-keep"), /Select #3/);
  await page.tap("#extra-keep");
  assert.deepEqual(await options(page), [texts[0], texts[2]]);
  assert.equal(await page.locator(pair + " fieldset").count(), 0);
  assert.equal(await page.textContent(preview), texts[0] + "\n" + texts[2]);
  assert.equal(await page.inputValue(composer), "");
  await page.click("#messages-compare");
  await compare(2, 4);
  assert.deepEqual(await options(page), [texts[1], texts[3]]);
  assert.ok(await page.isHidden(pair));
  onlyReads(calls);
});

test("locating one quote never fetches older pages and accepts no late choice after closing or starting over", async t => {
  const texts = [];
  [texts[0], texts[19]] = minutes;
  const { page, calls } = await open(t, texts, { total: 21 });
  await page.click("#messages-compare");
  assert.ok(await page.isVisible(lookup));
  await page.click(toggle);
  await page.fill(finder, "周四交稿");
  assert.ok(await page.isHidden(result));
  onlyReads(calls);
  await page.click("#messages-older");
  await page.locator(result).waitFor();
  assert.match(await page.innerText("#extra-keep"), /第 1 条/);
  const stale = await page.locator("#extra-keep").evaluateHandle(node => node.onclick);
  await page.click("#messages-compare");
  assert.equal(await page.textContent(lookup), "");
  await page.click("#messages-compare");
  await stale.evaluate(fn => fn());
  assert.equal(await page.locator(".compare-pick[aria-pressed=true]").count(), 0);
  await page.click(toggle);
  assert.equal(await page.inputValue(finder), "");
  await page.fill(finder, "周四交稿");
  await page.click("#date-pairs button");
  assert.deepEqual(await options(page), minutes);
  assert.equal(await page.textContent(lookup), "");
  assert.equal(await page.inputValue(finder), "");
  onlyReads(calls, { before: 2 });
});

test("enlarged conversation headings fit the device even if the browser expands its layout viewport", async t => {
  const { page, calls } = await open(t, minutes, { width: 320, locale: "en" });
  await enlargedViewport(page);
  const root = page.locator("html");
  assert.ok(await root.evaluate(el => el.scrollWidth <= el.clientWidth));
  onlyReads(calls);
});

test("opening reference search keeps its focused toggle and field fully visible with enlarged English text", async t => {
  const { page, compare, calls, fits } = await open(t, [...minutes, condition, "Sign-off on Friday"], {
    total: 4, width: 320, locale: "en",
  });
  await enlargedViewport(page);
  await compare();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await inSight(page, toggle + ":focus");
  await inSight(page, finder);
  await page.keyboard.press("Tab");
  await inSight(page, finder + ":focus");
  await page.keyboard.press("Escape");
  await inSight(page, toggle + ":focus");
  assert.ok(await page.isHidden(finder));
  await fits();
  onlyReads(calls);
});

for (const locale of ["zh-CN", "zh-Hant", "en", "ko"]) {
  test("returning to the source shows the first line under the enlarged byline in " + locale, async t => {
    const { page, compare, calls } = await open(t, [...minutes, condition + "补充条件。".repeat(95)], {
      total: 3, width: 320, locale,
    });
    await enlargedViewport(page);
    await compare();
    await keep(page);
    await page.keyboard.press("Enter");
    await assertMessageStart(page, 3);
    await inSight(page, choose(3));
    onlyReads(calls);
  });
}

test("changing a long reference reveals the search before the old quote without focusing the field", async t => {
  const old = condition + "补充条件。".repeat(100);
  const { page, compare, calls, fits } = await open(t, [...minutes, old, "另见附件"], { total: 4, width: 320 });
  await enlargedViewport(page);
  await page.fill(composer, privateDraft);
  await compare();
  await keep(page);
  assert.equal(await page.textContent(pinned + " blockquote"), old);
  await page.tap(toggle);
  // No actionability helper or implicit scrolling before these checks.
  await inSight(page, finder);
  assert.ok(!(await page.locator(finder).evaluate(el => el === document.activeElement)));
  await page.keyboard.press("Tab");
  await inSight(page, finder + ":focus");
  await page.keyboard.type("other");
  assert.ok(await page.isHidden(result));
  await page.fill(finder, "");
  await page.keyboard.press("Escape");
  await inSight(page, toggle + ":focus");
  assert.equal(await page.textContent(pinned + " blockquote"), old);
  assert.equal(await page.inputValue(composer), privateDraft);
  await fits();
  onlyReads(calls);
});

test("a late long reply keeps the focused reference return button on screen, even at the previous end", async t => {
  const { page, calls, compare, session } = await open(t, [...minutes, condition, "附注".repeat(300)], { total: 3 });
  await compare();
  await keep(page);
  await page.click("#extra-source");
  await page.keyboard.press("Tab");
  await inSight(page, choose(3) + ":focus");
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="4"]').waitFor();
  await inSight(page, choose(3) + ":focus");
  assert.ok(await page.isVisible("#messages-latest"));
  await page.keyboard.press("Enter");
  await inSight(page, "#extra-source:focus");
  onlyReads(calls, { after: 3 });
});

test("returning to a reference shows both the context I kept and the focused control at double size", async t => {
  const { page, compare, calls } = await open(t, [...minutes, condition], { total: 3, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await compare();
  await keep(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await inSight(page, "#extra-source:focus");
  await inSight(page, pinned + " strong");
  await inSight(page, pinned + " blockquote");
  onlyReads(calls);
});

test("earlier pages keep keyboard focus and the final page leads back to the current search", async t => {
  const { page, calls } = await open(t, ["待确认的尾注"], { total: 41 });
  await page.click("#messages-compare");
  await page.click(toggle);
  await page.fill(finder, "待确认的尾注");
  await page.focus("#messages-older");
  await page.keyboard.press("Enter");
  await page.locator(choose(2)).waitFor();
  await inSight(page, "#messages-older:focus");
  await page.keyboard.press("Enter");
  await page.locator(choose(1)).waitFor();
  await inSight(page, finder + ":focus");
  assert.equal(await page.textContent(result + " blockquote"), "待确认的尾注");
  onlyReads(calls, { before: 22 }, { before: 2 });
});

test("a late result must not take the focus back from a writer or include the query in a live read", async t => {
  const { page, calls, session } = await open(t, ["先别发"], { total: 21 });
  await page.click("#messages-compare");
  await page.click(toggle);
  await page.fill(finder, "这一句只是我的查找词");
  await page.clock.fastForward(2500);
  await page.locator("#messages-older").focus();
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  session.onOlder = () => { started.resolve(); return release.promise; };
  const older = page.waitForRequest(req => req.url().endsWith("/message-page") && !!req.postDataJSON().before);
  await page.keyboard.press("Enter");
  await older;
  await started.promise;
  try {
    await page.fill(composer, privateDraft);
  } finally { release.resolve(); }
  await page.locator(choose(1)).waitFor();
  assert.ok(await page.isVisible(composer + ":focus"));
  assert.equal(await page.inputValue(composer), privateDraft);
  assert.equal(await page.inputValue(finder), "这一句只是我的查找词");
  onlyReads(calls, { after: 21 }, { before: 2 });
});

test("a literal match near the end of a long note is readable inside the result while the original stays whole", async t => {
  const term = "<签字> [a+b]";
  const note = "目录第一句。\n" + "第二章的补充。\n".repeat(70) + term + " 是待确认的项目。";
  const { page, compare, calls, fits } = await open(t, [...minutes, note, "原稿"], { total: 4, width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await compare();
  await page.click(toggle);
  await page.fill(finder, term);
  const body = page.locator(result + " blockquote");
  assert.equal(await body.textContent(), note);
  assert.ok(await body.evaluate(node => node.scrollTop > 0), "do not leave the only match below the clip");
  assert.ok(await body.evaluate(node => {
    const hit = node.querySelector("mark")?.getClientRects()[0];
    const rect = node.getBoundingClientRect();
    return hit && hit.top >= rect.top - 1 && hit.bottom <= rect.bottom + 1;
  }));
  assert.equal(await body.locator("mark").textContent(), term);
  assert.equal(await body.locator("*").count(), 1);
  assert.match(await page.innerText("#extra-editor [role=status]"), /匹配/);
  assert.ok(await page.isVisible(finder + ":focus"));
  await page.fill(finder, "第一句");
  assert.equal(await body.evaluate(node => node.scrollTop), 0);
  await page.fill(finder, term);
  await page.click("#extra-keep");
  assert.equal(await page.textContent(pinned + " blockquote"), note);
  assert.equal(await page.locator(pinned + " blockquote *").count(), 0);
  assert.equal(await page.locator(pinned + " blockquote").evaluate(node => node.scrollTop), 0);
  await page.click("#extra-source");
  assert.equal(await page.textContent("#thread-messages li:focus .message-body"), note);
  await fits();
  onlyReads(calls);
});
