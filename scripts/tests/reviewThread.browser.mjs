// Chrome loads the actual receipt page with its CSP. All replies are local fixtures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { labels } from "../../engine/src/platform_http/review/ui/receipt-labels.js";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { entry, id, markup, opinion, pageUrl, receipt, sent, setup } from "./reviewBrowserFixture.mjs";
import {
  checkDraftDescription, choose as pickQuote, composer, enlargedViewport, inSight, minutes, onlyReads, open as openPair, privateDraft,
} from "./helpers/reviewMessagePair.mjs";

const issued = "2026-12-13T08:00:00Z", reviewed = "2026-12-13T08:20:00Z", accepted = "2026-12-13T08:30:00Z";
const incoming = { kind: "active", entry: { ...entry, review_state: "submitted" },
  issued_at: issued, reviewed_at: reviewed, accepted_at: null, unread: true };
const outgoing = { ...incoming, entry: { ...sent, review_state: "accepted" }, accepted_at: accepted };
const revoked = { kind: "revoked", delegation_id: id(9), delegation_revision: 2, reviewer_id: sent.reviewer_id,
  issued_at: issued, revoked_at: "2026-12-13T09:00:00Z" };
const listing = ({ box, offset }, items, next_offset = null) => ({ schema_version: 1, box, offset, items, next_offset });
const reply = (item, box = "inbox") => ({ schema_version: 1, box, item });
const activity = (box = "inbox", offset = 0) => ({ action: "activity",
  data: { schema_version: 1, offset, box, ...(box === "outbox" ? { reviewer_id: sent.reviewer_id } : {}) } });
const thread = (box = "inbox") => ({ action: "thread", data: { ...receipt, box } });
const mark = (box = "inbox") => ({ action: "mark-read",
  data: { ...receipt, box, message: box === "inbox" ? "share" : "review", confirm: true } });

async function choose({ page, state }, box = "inbox") {
  await page.fill("#receipt", "");
  await page.click("#activity");
  await state("chooseActivity");
  await page.click("#activity-" + box);
}

async function enter(ui) {
  const { page, state } = ui;
  await state("activity");
  assert.equal(await page.locator("#activity-items .open-thread").count(), 1);
  const open = page.locator("#activity-items .open-thread");
  await reachable(open);
  await open.click();
}

async function checkMessages(page, expected) {
  assert.ok(await page.isHidden("#activity-panel"));
  assert.ok(await page.isHidden("#start"));
  assert.ok(await page.isVisible("#thread-panel"));
  assert.ok((await page.innerText("#thread-title")).includes(markup));
  assert.equal(await page.locator("#activity-items li, #thread-panel img").count(), 0);
  const messages = page.locator("#thread-items li");
  assert.deepEqual(await messages.evaluateAll(rows => rows.map(row =>
    [row.dataset.sender, row.querySelector("time").dateTime])), expected);
  assert.equal(await page.locator("#thread-items .unread").count(), 1);
  assert.equal(await page.locator('#thread-items li[data-sender="peer"] .unread').count(), 1);
  assert.ok(await page.isVisible("#mark-read"));
}

async function checkCleared(page) {
  assert.ok(await page.isHidden("#thread-panel"));
  assert.equal(await page.locator("#thread-items li, #activity-items li, #thread-messages li").count(), 0);
  assert.equal(await page.inputValue("#message-text"), "");
  const text = await page.textContent("body");
  for (const field of [markup, entry.owner_id, sent.reviewer_id, entry.task_id, entry.delegation_id, "PRIVATE"]) {
    assert.ok(!text.includes(field));
  }
  assert.equal(page.url(), pageUrl);
}

test("the draft field describes only visible help, byte count and current errors", checkDraftDescription);

for (const id of ["message-send", "messages-refresh", "messages-read", "mark-read"]) {
  test("a new note preserves keyboard focus without reusing an old control · " + id, async t => {
    const { page, calls, session } = await openPair(t);
    await page.fill(composer, privateDraft);
    const selector = "#" + id;
    if (id === "message-send") await page.keyboard.press("Tab");
    else await page.focus(selector);
    assert.ok(await page.isVisible(selector + ":focus"));
    const previous = await page.locator(selector).elementHandle();
    session.total++;
    await page.clock.fastForward(2500);
    await page.locator('#thread-messages [data-sequence="3"]').waitFor();
    assert.ok(await page.isVisible(selector + ":focus"), "focus should follow the same action");
    await previous.evaluate(control => control.click());
    assert.equal(await page.inputValue(composer), privateDraft);
    assert.ok(await page.isVisible(selector + ":focus"));
    onlyReads(calls, { after: 2 });
  });
}

test("a new note filling the last slot returns focus to the unsent read-only draft", async t => {
  const { page, calls, session } = await openPair(t, [], { total: 99 });
  await page.fill(composer, privateDraft);
  await page.keyboard.press("Tab");
  assert.ok(await page.isVisible("#message-send:focus"));
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator("#messages-full").waitFor();
  assert.ok(await page.isDisabled("#message-send"));
  assert.ok(await page.isVisible(composer + ":focus:read-only"));
  assert.equal(await page.inputValue(composer), privateDraft);
  onlyReads(calls, { after: 99 });
});

// Set the starting position explicitly. Engines differ in when they scroll a
// focused editor into view. After the reply, measure without further movement.
async function focusInView(page, id) {
  await page.locator("#" + id).evaluate(el => {
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "end", behavior: "instant" });
  });
  await inSight(page, "#" + id + ":focus");
}

for (const id of ["message-text", "composer-compare"]) {
  test("an empty composer gives focus to the limit notice when the last reply arrives · " + id, async t => {
    const { page, calls, compare, session } = await openPair(t, [], { total: 99, locale: "en" });
    await enlargedViewport(page);
    if (id === "composer-compare") await compare(81, 82);
    await focusInView(page, id);
    session.total++;
    await page.clock.fastForward(2500);
    await page.locator("#messages-full").waitFor();
    assert.ok(await page.isHidden("#message-compose"));
    assert.ok(await page.isVisible("#messages-full:focus"));
    await inSight(page, "#messages-full:focus");
    assert.equal(await page.inputValue(composer), "");
    onlyReads(calls, { after: 99 });
  });
}

for (const [id, fallback] of [
  ["messages-read"], ["mark-read"], ["comparison-reply", "comparison-heading"], ["composer-compare", "message-text"],
]) {
  test("a visible review action stays within reach on a narrow screen at double text size · " + id, async t => {
    const total = fallback ? 99 : 2;
    const texts = ["A", "B", "Reading notes ".repeat(96)];
    if (fallback) [texts[80], texts[81]] = minutes;
    const { page, calls, compare, session } = await openPair(t, texts, { total, locale: "en" });
    await enlargedViewport(page);
    await page.fill(composer, privateDraft);
    if (fallback) await compare(81, 82);
    await focusInView(page, id);
    session.total++;
    await page.clock.fastForward(2500);
    await page.locator('#thread-messages [data-sequence="' + session.total + '"]').waitFor();
    const target = "#" + (fallback ?? id);
    assert.ok(await page.isVisible(target + ":focus"));
    await inSight(page, target + ":focus");
    assert.equal(await page.inputValue(composer), privateDraft);
    onlyReads(calls, { after: total });
  });
}

test("a reader who scrolled away from a focused action is not pulled back by the next reply", async t => {
  const { page, calls, session } = await openPair(t, ["A", "B", "Reading notes ".repeat(96)], { locale: "en" });
  await enlargedViewport(page);
  await page.fill(composer, privateDraft);
  await focusInView(page, "messages-read");
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.ok(await page.locator("#messages-read:focus").evaluate(el => el.getBoundingClientRect().top > innerHeight));
  session.total++;
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="3"]').waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.ok(await page.isVisible("#messages-read:focus"));
  assert.equal(await page.inputValue(composer), privateDraft);
  onlyReads(calls, { after: 2 });
});

test("an earlier return from the original cannot select it after one of the quotes is removed", async t => {
  const { page, compare, calls } = await openPair(t, [...minutes, "Copy due next week"], { total: 3 });
  await page.fill(composer, privateDraft);
  await compare();
  await page.click("#extra-toggle");
  await page.click("#extra-keep");
  await page.click("#extra-source");
  const back = await page.locator(pickQuote(3)).evaluateHandle(control => control.onclick);
  await page.locator(".drop-quote").last().click();
  await page.focus(composer);
  await back.evaluate(handler => handler());
  assert.equal(await page.locator("#compared-messages blockquote").count(), 0);
  assert.ok(await page.isVisible(composer + ":focus"));
  assert.equal(await page.getAttribute(pickQuote(1), "aria-pressed"), "true");
  assert.equal(await page.getAttribute(pickQuote(3), "aria-pressed"), "false");
  await page.click(pickQuote(3));
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), [minutes[0], "Copy due next week"]);
  assert.equal(await page.inputValue(composer), privateDraft);
  onlyReads(calls);
});

test("previous comparison callbacks have no say in a fresh opening of the same minutes", async t => {
  const { page, compare, calls, state } = await openPair(t, [...minutes, "Copy due next week"], { total: 3 });
  await compare();
  const previous = await page.evaluateHandle(() =>
    ["comparison-reply", "composer-compare", "messages-compare"].map(id => document.getElementById(id).onclick));
  await page.click("#thread-back");
  await state("conversations");
  await page.click("#conversation-items .open-thread");
  await state("thread");
  await page.fill(composer, privateDraft);
  await compare();
  await page.click("#extra-toggle");
  await page.fill("#extra-find", "Copy due");
  const focused = await previous.evaluate(actions => actions.map(action => { action(); return document.activeElement.id; }));
  assert.deepEqual(focused, ["extra-find", "extra-find", "extra-find"]);
  assert.equal(await page.inputValue("#extra-find"), "Copy due");
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), minutes);
  await page.click("#comparison-reply");
  assert.ok(await page.isVisible(composer + ":focus"));
  assert.equal(await page.inputValue(composer), privateDraft);
  await page.click("#composer-compare");
  assert.ok(await page.isVisible("#comparison-heading:focus"));
  await page.click("#messages-compare");
  assert.ok(await page.isHidden("#message-comparison"));
  assert.deepEqual(calls.map(call => call.action), ["conversations", "message-page", "conversations", "message-page"]);
});

test("mobile inbox keeps the invitation unread across four languages until explicit acknowledgement", async t => {
  const seen = { ...incoming, unread: false };
  let current = incoming;
  const ui = await setup(t, {
    activity: data => listing(data, [current]),
    thread: () => reply(current),
    "mark-read": () => { current = seen; return reply(current); },
  }, "zh-CN", 320, false, true);
  const { page, state, calls, fits } = ui;
  await mobileViewport(page);
  await choose(ui);
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread").count(), 1);
  assert.match(await page.innerText("#activity-unread"), /1/);
  await fits();
  await enter(ui);
  await state("thread");
  assert.ok(await page.isHidden("#message-text"));
  const labels = new Set();
  for (const code of ["ko", "zh-Hant", "en", "zh-CN"]) {
    await page.selectOption("#locale", code);
    await checkMessages(page, [["peer", issued], ["self", reviewed]]);
    labels.add(await page.innerText("#mark-read"));
    await reachable(page.locator("#mark-read"));
    await reachable(page.locator("#thread-back"));
    await fits();
  }
  assert.equal(labels.size, 4);
  assert.deepEqual(calls, [activity(), thread()]);
  await page.tap("#mark-read");
  await state("thread");
  assert.ok(await page.isHidden("#mark-read"));
  assert.equal(await page.locator("#thread-items .unread").count(), 0);
  await page.tap("#thread-back");
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread, #thread-items li").count(), 0);
  await page.reload();
  await state("draft");
  await checkCleared(page);
  await choose(ui);
  await enter(ui);
  await state("thread");
  assert.ok(await page.isHidden("#mark-read"));
  assert.equal(await page.locator("#thread-items .unread").count(), 0);
  await page.tap("#clear");
  await state("draft");
  await checkCleared(page);
  assert.deepEqual(calls, [activity(), thread(), mark(), activity(), activity(), thread()]);
});

test("roster opinion thread returns to the same page and never opens revoked work", async t => {
  let current = outgoing;
  const ui = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(11), label: "Other person" }, { reviewer_id: sent.reviewer_id, label: "Min" },
    ] }),
    activity: data => data.offset ? listing(data, [revoked, current]) : listing(data, [], 4),
    thread: () => reply(current, "outbox"),
    "mark-read": () => { current = { ...current, unread: false }; return reply(current, "outbox"); },
  }, "zh-Hant", 320, true, true);
  const { page, calls, state, fits } = ui;
  await choose(ui, "outbox");
  await page.selectOption("#reviewer-choice", sent.reviewer_id);
  await page.tap("#open-outbox");
  await state("activity");
  await page.tap("#activity-next");
  await state("activity");
  assert.equal(await page.locator('#activity-items li[data-state="revoked"] button').count(), 0);
  assert.equal(await page.locator("#activity-items .unread").count(), 1);
  await enter(ui);
  await state("thread");
  await checkMessages(page, [["self", issued], ["peer", reviewed], ["self", accepted]]);
  assert.ok(!(await page.textContent("body")).includes("Other person"));
  await fits();
  await page.tap("#mark-read");
  await state("thread");
  assert.ok(await page.isHidden("#mark-read"));
  await page.tap("#thread-back");
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread").count(), 0);
  assert.ok((await page.innerText("#activity-peer")).includes(sent.reviewer_id));
  assert.deepEqual(calls, [{ action: "reviewers", data: { schema_version: 1 } },
    activity("outbox"), activity("outbox", 4), thread("outbox"), mark("outbox"), activity("outbox", 4)]);
});

test("the incoming review message opens its exact opinion only on demand and keeps its unread badge", async t => {
  const ui = await setup(t, {
    activity: data => listing(data, [outgoing]),
    thread: () => reply(outgoing, "outbox"),
    opinion: () => opinion,
  }, "zh-CN", 320, false, true);
  const { page, state, calls } = ui;
  await choose(ui, "outbox");
  await enter(ui);
  await state("thread");
  const open = page.locator('#thread-items [data-sender="peer"] button');
  assert.equal(await open.count(), 1);
  assert.equal(await page.locator('#thread-items [data-sender="self"] button').count(), 0);
  await reachable(open);
  await open.tap();
  await state("opinion");
  assert.ok(await page.isHidden("#prepare-accept"));
  assert.ok((await page.innerText("#opinion-details")).includes(markup));
  assert.equal(await page.locator("#thread-items li").count(), 0);
  await page.tap("#return-list");
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread").count(), 1);
  assert.deepEqual(calls.map(c => c.action), ["activity", "thread", "opinion", "activity"]);
});

test("a revoked or changed thread clears the old activity without acknowledging any message", async t => {
  const ui = await setup(t, {
    activity: data => listing(data, [incoming]),
    thread: () => reply(revoked),
  }, "ko", 1100, false, true);
  await choose(ui);
  await enter(ui);
  await ui.state("error");
  assert.equal(await ui.page.innerText("#status"), labels.threadFailed[2]);
  await checkCleared(ui.page);
  assert.deepEqual(ui.calls, [activity(), thread()]);
});

for (const [problem, answer] of [
  ["lost", null], ["mismatched", reply({ ...incoming, unread: false, entry: { ...incoming.entry, title: "PRIVATE" } })],
]) {
  test("a " + problem + " acknowledgement stays unconfirmed without replay on locale changes", async t => {
    const ui = await setup(t, {
      activity: data => listing(data, [incoming]),
      thread: () => reply(incoming),
      "mark-read": () => answer,
    }, "en", 1100, false, true);
    await choose(ui);
    await enter(ui);
    await ui.state("thread");
    await ui.page.click("#mark-read");
    await ui.state("error");
    assert.equal(await ui.page.innerText("#status"), labels.markUnknown[0]);
    await checkCleared(ui.page);
    await ui.page.selectOption("#locale", "ko");
    await ui.state("error");
    assert.equal(await ui.page.innerText("#status"), labels.markUnknown[2]);
    assert.ok(await ui.page.isHidden("#mark-read"));
    assert.deepEqual(ui.calls, [activity(), thread(), mark()]);
  });
}

test("pagehide clears a pending acknowledgement and a delayed reply cannot restore the thread", async t => {
  const pending = Promise.withResolvers();
  const ui = await setup(t, {
    activity: data => listing(data, [incoming]),
    thread: () => reply(incoming),
    "mark-read": () => pending.promise,
  }, "en", 390, false, true);
  await choose(ui);
  await enter(ui);
  await ui.state("thread");
  await Promise.all([
    ui.page.waitForRequest(request => request.url().endsWith("/platform/v1/reviews/mark-read")),
    ui.page.tap("#mark-read"),
  ]);
  await ui.state("marking");
  assert.ok(await ui.page.isHidden("#start"));
  assert.ok(await ui.page.isHidden("#clear"));
  await ui.page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await ui.state("draft");
  pending.resolve(reply({ ...incoming, unread: false }));
  await ui.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await checkCleared(ui.page);
  assert.deepEqual(ui.calls, [activity(), thread(), mark()]);
});

const peerText = { sequence: 1, own: false, message_id: id(20), sent_at: reviewed, unread: true,
  text: "PRIVATE\t<img src=/private>\n" + "長".repeat(200) };
const active = { ...incoming, text_unread: true };
const chat = (messages, item = active, box = "inbox") => ({ ...reply(item, box), messages });

test("a short phone conversation fits a first reply and the composer with its revision and peer visible", async t => {
  const item = { ...active, entry: { ...active.entry, title: "星空观测夜" } };
  const ui = await setup(t, {
    activity: data => listing(data, [item]),
    thread: () => chat([{ ...peerText, text: "在哪里集合？" }], item),
  }, "zh-CN", 390, false, true, true);
  const { page, state, calls, fits } = ui;
  await choose(ui);
  await enter(ui);
  await state("thread");
  await page.evaluate(() => scrollTo(0, 0));
  await fits();
  for (const target of ["#status", "#thread-title", "#thread-peer", "#messages-help", ".message-body", "#message-text"]) {
    const bounds = await page.locator(target).boundingBox();
    assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= page.viewportSize().height, target);
  }
  assert.match(await page.innerText("#thread-title"), /星空观测夜/);
  assert.ok((await page.innerText("#thread-peer")).includes(item.entry.owner_id));
  assert.deepEqual(calls, [activity(), thread()]);
});

test("mobile chat sends on explicit tap, preserves an unsent draft on refresh, and reads only displayed replies", async t => {
  let messages = [peerText], item = active;
  const ui = await setup(t, {
    activity: data => listing(data, [item]),
    thread: () => chat(messages, item),
    "send-message": ({ message_id, text }) => {
      messages.push({ sequence: 2, message_id, text, own: true, sent_at: accepted, unread: false });
      return chat(messages, item);
    },
    "mark-read": () => { item = { ...item, unread: false }; return chat(messages, item); },
    "mark-messages-read": ({ through }) => {
      messages = messages.map(row => row.sequence <= through ? { ...row, unread: false } : row);
      if (through === 1) messages.push({ ...peerText, sequence: 3, message_id: id(21), text: "More" });
      item = { ...item, text_unread: messages.some(row => row.unread) };
      return chat(messages, item);
    },
  }, "zh-CN", 320, false, true, true);
  const { page, state, calls, fits } = ui;
  await choose(ui);
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread").count(), 1);
  assert.match(await page.innerText("#activity-unread"), /1/);
  assert.ok(!(await page.textContent("body")).includes("PRIVATE"));
  await enter(ui);
  await state("thread");
  const field = page.locator("#message-text"), send = page.locator("#message-send");
  const read = page.locator("#messages-read"), refresh = page.locator("#messages-refresh");
  const panel = await page.locator("#message-panel").boundingBox();
  assert.ok(panel.y + panel.height <= (await page.locator("#thread-progress").boundingBox()).y);
  assert.equal(await page.locator(".message-peer.message-unread .message-body").textContent(), peerText.text);
  assert.equal(await page.locator("#thread-messages img").count(), 0);
  assert.ok(await send.isDisabled());
  for (const invalid of ["  \n", "🙂".repeat(501), "x\u001f"]) {
    await field.fill(invalid);
    assert.ok(await send.isDisabled());
    assert.equal(await field.getAttribute("aria-invalid"), "true");
  }
  const text = "  봤어요\n可以继续吗？🙂 ";
  await field.fill(text);
  const choices = new Set();
  for (const code of ["ko", "zh-Hant", "en", "zh-CN"]) {
    await page.selectOption("#locale", code);
    assert.equal(await field.inputValue(), text);
    assert.ok(await send.isEnabled());
    choices.add(await send.innerText());
    for (const control of [read, refresh, field, send]) await reachable(control);
    await fits();
  }
  assert.equal(choices.size, 4);
  await field.focus();
  await page.setViewportSize({ width: 320, height: 350 });
  await reachable(field, { afterResize: true });
  await page.setViewportSize({ width: 320, height: 812 });
  const staleSend = await send.elementHandle();
  const staleRead = await read.elementHandle();
  await refresh.tap();
  await state("thread");
  await staleSend.evaluate(button => button.click());
  await staleRead.evaluate(button => button.click());
  assert.equal(await field.inputValue(), text);
  assert.deepEqual(calls, [activity(), thread(), thread()]);
  await send.tap();
  await state("thread");
  assert.equal(await field.inputValue(), "");
  assert.equal(await page.locator(".message-own .message-body").textContent(), text);
  assert.ok(await read.isVisible() && await page.isVisible("#mark-read"));
  const { message_id } = messages[1];
  assert.deepEqual(calls.at(-1), { action: "send-message",
    data: { ...receipt, box: "inbox", message_id, text, confirm: true } });
  await field.fill("PRIVATE draft");
  await page.tap("#mark-read");
  await state("thread");
  assert.equal(await field.inputValue(), "PRIVATE draft");
  assert.ok(await page.isHidden("#mark-read") && await read.isVisible());
  await read.tap();
  await state("thread");
  assert.equal(await page.locator(".message-unread .message-body").textContent(), "More");
  assert.deepEqual(calls.at(-1), { action: "mark-messages-read", data: { ...receipt, box: "inbox", through: 1, confirm: true } });
  await page.tap("#thread-back");
  await state("activity");
  assert.equal(await page.locator("#activity-items .unread").count(), 1);
  assert.equal(await field.inputValue(), "");
  assert.ok(!(await page.textContent("body")).includes("PRIVATE"));
  await enter(ui);
  await state("thread");
  await read.tap();
  await state("thread");
  assert.ok(await read.isHidden());
  assert.equal(calls.at(-1).data.through, 3);
  await page.tap("#thread-back");
  await state("activity");
  assert.ok(await page.isHidden("#activity-unread"));
  await page.tap("#clear");
  await checkCleared(page);
});

test("desktop owner can start a conversation and update a full thread without enabling another send", async t => {
  const item = { ...outgoing, text_unread: false, unread: false };
  let messages = [];
  const ui = await setup(t, {
    activity: data => listing(data, [item]),
    thread: () => chat(messages, item, "outbox"),
    "send-message": ({ message_id, text }) => {
      messages.push({ ...peerText, sequence: 1, message_id, text, own: true, unread: false });
      return chat(messages, item, "outbox");
    },
  }, "en", 1100, false, true, true);
  const { page, state, calls, fits } = ui;
  await choose(ui, "outbox");
  await enter(ui);
  await state("thread");
  assert.ok(await page.isVisible("#messages-empty") && await page.isHidden("#messages-read"));
  const panel = await page.locator("#message-panel").boundingBox();
  assert.ok(panel.x + panel.width <= (await page.locator("#thread-progress").boundingBox()).x);
  await page.fill("#message-text", "🙂".repeat(500));
  await page.click("#message-send");
  await state("thread");
  assert.equal(calls.at(-1).data.box, "outbox");
  assert.equal(await page.locator(".message-own .message-body").textContent(), messages[0].text);
  await page.fill("#message-text", "unsent");
  for (let i = 2; i <= 100; i++) messages.push({ ...messages[0], sequence: i, message_id: id(i + 100) });
  await page.click("#messages-refresh");
  await state("thread");
  await fits();
  assert.equal(await page.locator("#thread-messages li").count(), 100);
  assert.ok(await page.isVisible("#messages-full"));
  assert.ok(await page.isDisabled("#message-send"));
  assert.ok(await page.isVisible("#message-text") && !(await page.isEditable("#message-text")));
  assert.equal(await page.inputValue("#message-text"), "unsent");
  assert.deepEqual(calls.map(({ action }) => action), ["activity", "thread", "send-message", "thread"]);
});

test("an unconfirmed send drops private content, and never retries after a language change", async t => {
  const ui = await setup(t, {
    activity: data => listing(data, [active]),
    thread: () => chat([peerText]),
    "send-message": () => chat([peerText]),
  }, "en", 1100, false, true, true);
  await choose(ui);
  await enter(ui);
  await ui.state("thread");
  await ui.page.fill("#message-text", "PRIVATE draft");
  await ui.page.click("#message-send");
  await ui.state("error");
  await ui.page.selectOption("#locale", "ko");
  assert.equal(await ui.page.innerText("#status"), labels.messageUnknown[2]);
  await checkCleared(ui.page);
  assert.deepEqual(ui.calls.map(c => c.action), ["activity", "thread", "send-message"]);
});

test("pagehide isolates an outstanding send from another opening of the conversation", async t => {
  const pending = Promise.withResolvers();
  const ui = await setup(t, {
    activity: data => listing(data, [active]),
    thread: () => chat([peerText]),
    "send-message": () => pending.promise,
  }, "ko", 390, false, true, true);
  const { page, calls, state } = ui;
  await choose(ui);
  await enter(ui);
  await state("thread");
  await page.fill("#message-text", "PRIVATE draft");
  await Promise.all([page.waitForRequest(req => req.url().endsWith("/send-message")), page.tap("#message-send")]);
  await state("sendingMessage");
  assert.ok(await page.isHidden("#clear"));
  assert.equal(await page.inputValue("#message-text"), "");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await state("draft");
  await checkCleared(page);
  const { message_id, text } = calls.at(-1).data;
  await choose(ui);
  await enter(ui);
  await state("thread");
  pending.resolve(chat([peerText, { ...peerText, sequence: 2, message_id, text, own: true, unread: false }]));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator("#thread-messages li").count(), 1);
  assert.deepEqual(calls.map(c => c.action), ["activity", "thread", "send-message", "activity", "thread"]);
});
