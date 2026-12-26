// Shipped receipt UI and CSP in Chrome. Both participants and all Session replies
// are synthetic. No worker, network service, or real database is involved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { entry, id, markup, pageUrl, receipt, sent, setup } from "./reviewBrowserFixture.mjs";

const issued = "2026-12-13T08:00:00Z", sentAt = "2026-12-13T08:01:00Z";
const incoming = { kind: "active", entry, issued_at: issued, reviewed_at: null, accepted_at: null,
  unread: true, text_unread: true };
const outgoing = { ...incoming, entry: { ...sent, review_state: "invited" }, unread: false, text_unread: false };
const listing = ({ box, offset }, item, next_offset = null, last_message_at = sentAt) =>
  ({ schema_version: 1, box, offset, next_offset, items: item ? [{ ...item, last_message_at }] : [] });
const listCall = (box = "inbox", offset = 0) => ({ action: "conversations", data: { schema_version: 1, box, offset } });
const pageCall = (cursor = {}, box = "inbox") => ({ action: "message-page", data: { ...receipt, box, ...cursor } });

// Advance the sync timer explicitly, independently of Chrome and CI machine speed.
async function controlTime(page) {
  await page.clock.install({ time: new Date(issued) });
  await page.clock.pauseAt(new Date(sentAt));
}

async function choose(t, replies, box = "inbox") {
  const ui = await setup(t, replies, "en", 390, false, true, true, true);
  const { page, state, calls } = ui;
  await controlTime(page);
  await mobileViewport(page);
  await page.fill("#receipt", "");
  assert.ok(await page.isVisible("#conversations"));
  await reachable(page.locator("#conversations"));
  await page.tap("#conversations");
  await state("chooseActivity");
  assert.match(await page.innerText("#activity-" + box), /conversation/i);
  assert.deepEqual(calls, []);
  await page.tap("#activity-" + box);
  await state("conversations");
  assert.deepEqual(calls, [listCall(box)]);
  return ui;
}

async function open({ page, state }) {
  const button = page.locator("#conversation-items .open-thread");
  await reachable(button);
  await button.tap();
  await state("thread");
}

test("outbox pages open an empty conversation on demand and return to the same offset", async t => {
  const { page, state, calls, fits } = await choose(t, {
    conversations: request => request.offset ? listing(request, outgoing, null, null) : listing(request, null, 4),
    "message-page": ({ box }) => ({ schema_version: 1, box, item: outgoing, messages: [],
      total: 0, read_through: 0, first_unread: null }),
  }, "outbox");
  assert.ok(await page.isDisabled("#conversations-prev"));
  await page.tap("#conversations-next");
  await state("conversations");
  assert.ok(await page.isDisabled("#conversations-next"));
  assert.ok((await page.innerText("#conversation-items")).includes(markup));
  assert.equal(await page.locator("#conversation-items img").count(), 0);
  await fits();
  await open({ page, state });
  assert.ok(await page.isVisible("#messages-empty"));
  await page.fill("#message-text", "PRIVATE draft");
  await page.tap("#thread-back");
  await state("conversations");
  assert.equal(await page.inputValue("#message-text"), "");
  await page.tap("#conversations-refresh");
  await state("conversations");
  await page.tap("#conversations-prev");
  await state("conversations");
  assert.deepEqual(calls, [listCall("outbox"), listCall("outbox", 4), pageCall({}, "outbox"),
    listCall("outbox", 4), listCall("outbox", 4), listCall("outbox")]);
});

const transcript = Array.from({ length: 25 }, (_, index) => ({
  sequence: index + 1, text: "PRIVATE #" + (index + 1), message_id: id(100 + index),
  sent_at: sentAt, own: false, unread: true,
}));
const history = (messages, total = 24) => ({ schema_version: 1, box: "inbox", item: incoming,
  messages, total, first_unread: 1, read_through: 0 });
const inbox = request => listing(request, incoming);
const bodies = "#thread-messages .message-body";

test("a roster list keeps the chosen reviewer and focused share when a reply changes the order", async t => {
  const { reviewer_id } = sent;
  const first = { ...outgoing, last_message_at: sentAt };
  const second = { ...outgoing, entry: { ...outgoing.entry, title: "Agenda", delegation_id: id(9) },
    last_message_at: null };
  let items = [first, second];
  const { page, calls, state, fits } = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(11), label: "Other person" }, { reviewer_id, label: "Min" },
    ] }),
    conversations: data => ({ ...listing(data, null), items }),
    "message-page": ({ box }) => ({ schema_version: 1, box, item: outgoing, total: 1,
      messages: [{ ...transcript[0], own: true, unread: false }], read_through: 0, first_unread: null }),
  }, "zh-Hant", 320, true, true, true, true);
  await controlTime(page);
  await page.tap("#conversations");
  await page.tap("#activity-outbox");
  await state("chooseReviewer");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.ok(await page.isDisabled("#open-outbox"));
  await page.selectOption("#reviewer-choice", reviewer_id);
  await page.tap("#open-outbox");
  await state("conversations");
  const buttons = page.locator("#conversation-items .open-thread");
  await buttons.first().focus();
  items = [{ ...second, last_message_at: "2026-12-13T08:02:00Z", text_unread: true }, first];
  await page.clock.fastForward(2500);
  await buttons.first().locator(".unread").waitFor();
  assert.ok((await buttons.first().innerText()).includes("Agenda"));
  assert.ok(await buttons.last().evaluate(node => document.activeElement === node));
  await fits();
  await buttons.last().tap();
  await state("thread");
  assert.ok((await page.innerText("#thread-peer")).includes("Min"));
  await page.selectOption("#locale", "ko");
  await page.tap("#thread-back");
  await state("conversations");
  assert.ok((await page.innerText("#conversation-peer")).includes("Min"));
  assert.ok(!(await page.textContent("body")).includes("Other person"));
  await fits();
  const scoped = { action: "conversations", data: { ...listCall("outbox").data, reviewer_id } };
  assert.deepEqual(calls, [{ action: "reviewers", data: { schema_version: 1 } },
    scoped, scoped, pageCall({}, "outbox"), scoped]);
});

test("a hidden list pauses reads and resumes with the current participant's unread status", async t => {
  let item = incoming;
  const { page, calls } = await choose(t, { conversations: request => listing(request, item) });
  const badge = page.locator("#conversation-items .unread");
  await badge.waitFor();
  // Simulate switching tabs without relying on the headless window manager.
  const visibility = hidden => page.evaluate(value => {
    Object.defineProperty(document, "hidden", { value, configurable: true });
    Object.defineProperty(document, "visibilityState", { value: value ? "hidden" : "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await visibility(true);
  item = { ...incoming, unread: false, text_unread: false };
  await page.clock.fastForward(10000);
  assert.ok(await badge.isVisible());
  assert.deepEqual(calls, [listCall()]);
  await visibility(false);
  await page.clock.runFor(16);
  await badge.waitFor({ state: "detached" });
  assert.ok(await page.isVisible("#conversation-items .open-thread"));
  assert.deepEqual(calls, [listCall(), listCall()]);
});

test("existing message hosts keep manual refresh until live reads are enabled", async t => {
  const { page, state, calls } = await setup(t, {
    activity: ({ box, offset }) => ({ schema_version: 1, box, offset, items: [incoming], next_offset: null }),
    thread: ({ box }) => ({ schema_version: 1, box, item: incoming, messages: transcript.slice(0, 1) }),
  }, "en", 390, false, true, true);
  await controlTime(page);
  assert.ok(await page.isHidden("#conversations"));
  await page.tap("#activity");
  await state("chooseActivity");
  await page.tap("#activity-inbox");
  await state("activity");
  await page.tap("#activity-items .open-thread");
  await state("thread");
  await page.clock.fastForward(10000);
  assert.ok(await page.isHidden("#messages-older"));
  assert.equal(await page.textContent(bodies), transcript[0].text);
  assert.deepEqual(calls.map(call => call.action), ["activity", "thread"]);
});

async function cleared(page) {
  assert.ok(await page.isHidden("#thread-panel"));
  assert.equal(await page.locator("#thread-items li, #thread-messages li, #conversation-items li").count(), 0);
  assert.equal(await page.inputValue("#message-text"), "");
  const text = await page.textContent("body");
  for (const value of ["PRIVATE", markup, entry.owner_id, entry.delegation_id]) assert.ok(!text.includes(value));
  assert.equal(page.url(), pageUrl);
}

test("older messages preserve the reading position and an incoming update preserves the active draft", async t => {
  const waiting = Promise.withResolvers();
  const ui = await choose(t, {
    conversations: inbox,
    "message-page": ({ before, after }) => {
      if (after !== undefined) return waiting.promise;
      return history(before ? transcript.slice(0, 4) : transcript.slice(4, 24));
    },
  });
  const { page, calls, state, fits } = ui;
  assert.ok(!(await page.textContent("body")).includes("PRIVATE"));
  await open(ui);
  const rows = page.locator(bodies), read = page.locator("#messages-read"), field = page.locator("#message-text");
  const texts = transcript.map(row => row.text);
  assert.deepEqual(await rows.allTextContents(), texts.slice(4, 24));
  assert.ok(await read.isVisible() && await read.isDisabled());
  await field.fill("PRIVATE draft");
  await reachable(page.locator("#messages-older"));
  const list = page.locator("#thread-messages");
  await list.evaluate(node => { node.scrollTop = node.children[1].offsetTop - 10; });
  const anchor = () => page.getByText(texts[5], { exact: true }).evaluate(node =>
    node.getBoundingClientRect().top - node.closest("ol").getBoundingClientRect().top);
  const top = await anchor();
  await page.tap("#messages-older");
  await rows.nth(23).waitFor();
  assert.deepEqual(await rows.allTextContents(), texts.slice(0, 24));
  assert.ok(Math.abs(await anchor() - top) <= 2, "the same message stays in view after prepending");
  assert.ok(await read.isEnabled());
  assert.ok(await page.isHidden("#messages-latest"));
  assert.equal(await field.inputValue(), "PRIVATE draft");
  await field.focus();
  await field.evaluate(node => node.setSelectionRange(2, 5));
  await Promise.all([
    page.waitForRequest(req => req.url().endsWith("/message-page") && req.postDataJSON().after === 24),
    page.clock.fastForward(2500),
  ]);
  await page.clock.fastForward(2500);
  waiting.resolve(history(transcript.slice(24), 25));
  await rows.nth(24).waitFor();
  assert.equal(calls.length, 4, "only one sync request may be in flight");
  assert.deepEqual(await rows.allTextContents(), texts);
  assert.equal(await field.inputValue(), "PRIVATE draft");
  assert.ok(await field.evaluate(node => document.activeElement === node && node.selectionStart === 2 && node.selectionEnd === 5));
  assert.ok(await page.isEnabled("#message-send"));
  assert.ok(Math.abs(await anchor() - top) <= 2, "a live reply does not move the reader");
  await reachable(page.locator("#messages-latest"));
  await page.tap("#messages-latest");
  assert.ok(await page.isHidden("#messages-latest"));
  assert.ok(await list.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight < 2));
  assert.equal(await field.inputValue(), "PRIVATE draft");
  assert.equal(await rows.count(), await list.locator(".message-unread").count());
  await fits();
  await page.tap("#clear");
  await state("draft");
  await page.clock.fastForward(10000);
  await cleared(page);
  assert.deepEqual(calls, [listCall(), pageCall(), pageCall({ before: 5 }), pageCall({ after: 24 })]);
});

test("a backlog drains in order and then returns to the normal interval", async t => {
  const ui = await choose(t, {
    conversations: inbox,
    "message-page": ({ after }) => {
      if (after === undefined) return history(transcript.slice(0, 1), 1);
      return history(transcript.slice(after, after + 20), 25);
    },
  });
  const { page, calls } = ui;
  await open(ui);
  const rows = page.locator(bodies);
  await page.clock.fastForward(2500);
  await rows.nth(20).waitFor();
  await page.clock.fastForward(249);
  assert.equal(calls.length, 3);
  await page.clock.fastForward(1);
  await rows.nth(24).waitFor();
  assert.deepEqual(await rows.allTextContents(), transcript.map(row => row.text));
  assert.ok(await page.isHidden("#messages-latest"));
  await page.clock.fastForward(2499);
  assert.deepEqual(calls, [listCall(), pageCall(), pageCall({ after: 1 }), pageCall({ after: 21 })]);
});

const revoked = { kind: "revoked", delegation_id: entry.delegation_id, delegation_revision: 2,
  reviewer_id: sent.reviewer_id, issued_at: issued, revoked_at: "2026-12-13T08:02:00Z" };
for (const [failure, reply] of [["lost", null], ["revoked", { ...history([], 1), item: revoked }]]) {
  test("a " + failure + " sync reply clears the conversation and stops automatic reads", async t => {
    const ui = await choose(t, {
      conversations: inbox,
      "message-page": ({ after }) => after === undefined ? history(transcript.slice(0, 1), 1) : reply,
    });
    const { page, state, calls } = ui;
    await open(ui);
    assert.equal(await page.textContent(bodies), transcript[0].text);
    await page.fill("#message-text", "PRIVATE draft");
    await page.clock.fastForward(2500);
    await state("error");
    await cleared(page);
    await page.selectOption("#locale", "ko");
    await page.clock.fastForward(10000);
    await state("error");
    await cleared(page);
    assert.deepEqual(calls, [listCall(), pageCall(), pageCall({ after: 1 })]);
  });
}

for (const box of ["inbox", "outbox"]) test("direct workspace discussion from the " + box + " keeps its pair and returns to the entry", async t => {
  const outgoingBox = box === "outbox";
  const row = outgoingBox ? outgoing : { ...incoming, text_unread: false };
  const peer = outgoing.entry.reviewer_id;
  const { page, state, fits, calls } = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [{ reviewer_id: peer, label: "Ming" }] }),
    [box]: ({ offset }) => ({ schema_version: 1, offset, items: [row.entry], next_offset: null }),
    "message-page": () => ({ schema_version: 1, box, item: row, total: 0, messages: [], read_through: 0, first_unread: null }),
  }, "en", 360, true, true, true, true, true);
  await controlTime(page);
  await mobileViewport(page);
  assert.ok(await page.isHidden("#receipt"));
  await page.click("#receipt-access summary");
  assert.ok(await page.isVisible("#receipt"));
  await page.click("#receipt-access summary");
  await page.click("#" + box);
  if (outgoingBox) {
    await page.selectOption("#reviewer-choice", peer);
    await page.click("#open-outbox");
  }
  await state(box);
  const discuss = page.locator("#" + box + "-items .open-thread");
  await reachable(discuss);
  const before = calls.length;
  await discuss.tap();
  await state("thread");
  assert.equal(calls.length, before + 1);
  assert.deepEqual(calls.at(-1), pageCall({}, box));
  assert.ok((await page.innerText("#thread-title")).includes(markup));
  assert.ok(await page.isVisible("#message-text"));
  await fits();
  const previous = await page.innerText("#thread-back");
  assert.ok(previous.toLowerCase().includes(box));
  await page.click("#thread-back");
  await state(box);
  assert.deepEqual(calls.at(-1), { action: box, data: { schema_version: 1, offset: 0,
    ...(outgoingBox ? { reviewer_id: peer } : {}) } });
  assert.equal(calls.filter(row => row.action === "reviewers").length, Number(outgoingBox));
  assert.ok(await discuss.isVisible());
  await page.click("#clear");
  await state("draft");
  assert.ok(await page.isHidden("#receipt"));
  await fits();
});

test("mobile workspace starts with two balanced rows and no automatic personal reads", async t => {
  const { page, calls, fits } = await setup(t, {}, "zh-CN", 390, true, true, true, true, true);
  for (const width of [320, 390, 480]) {
    await page.setViewportSize({ width, height: 812 });
    for (const language of ["zh-CN", "zh-Hant", "en", "ko"]) {
      await page.selectOption("#locale", language);
      const buttons = await page.locator("#mail-actions button").evaluateAll(nodes => nodes.map(button => {
        const { width, height, top } = button.getBoundingClientRect();
        return { id: button.id, width, height, top };
      }));
      assert.deepEqual(buttons.map(b => b.id), ["inbox", "outbox", "conversations", "activity"]);
      assert.ok(buttons.every(b => b.width >= 120 && b.height >= 44 && b.height <= 72));
      assert.equal(buttons[0].top, buttons[1].top);
      assert.equal(buttons[2].top, buttons[3].top);
      assert.ok(buttons[0].top < buttons[2].top);
      await fits();
    }
  }
  assert.deepEqual(calls, []);
});
