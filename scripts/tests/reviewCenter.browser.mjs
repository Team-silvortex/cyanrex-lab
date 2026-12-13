// Follow the shipped link into the message center in Chrome. The Session, roster,
// conversation pages and messages are fixtures. No worker or live server is used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { entry, id, markup, pageUrl, receipt, sent, setup } from "./reviewBrowserFixture.mjs";

const centerUrl = new URL("messages", pageUrl).href;
const issued = "2026-12-13T08:00:00Z", sentAt = "2026-12-13T08:01:00Z";
const incoming = { kind: "active", entry, issued_at: issued, reviewed_at: null, accepted_at: null,
  unread: true, text_unread: true };
const outgoing = { ...incoming, entry: { ...sent, review_state: "invited" }, unread: false };
const read = (item, n) => ({ ...item, unread: false, text_unread: false,
  entry: { ...item.entry, delegation_id: id(n), title: "Read item " + n } });
const listing = ({ box, offset }, items, next_offset = null) => ({
  schema_version: 1, box, offset, next_offset, items: items.map(item => ({ ...item, last_message_at: sentAt })),
});
const history = (box, item) => ({ schema_version: 1, box, item, total: 1, first_unread: 1, read_through: 0,
  messages: [{ sequence: 1, message_id: id(50), sent_at: sentAt, text: "PRIVATE reply", own: false, unread: true }] });
const query = (offset = 0, box = "inbox") => ({ action: "conversations",
  data: { schema_version: 1, offset, box, ...(box === "outbox" ? { reviewer_id: sent.reviewer_id } : {}) } });
const thread = box => ({ action: "message-page", data: { ...receipt, box } });
const rows = "#conversation-items .open-thread:visible";

async function home({ page, state }) {
  await state("draft");
  await page.locator("#center-inbox").waitFor();
  assert.equal(page.url(), centerUrl);
  assert.ok(await page.isHidden("#start") && await page.isHidden("#mail-actions"));
  assert.ok(await page.isVisible("#center-inbox") && await page.isVisible("#center-outbox"));
  assert.equal(await page.locator("#conversation-items li, #thread-messages li").count(), 0);
}

async function center(t, replies, { listed = false, locale = "en", width = 390 } = {}) {
  const ui = await setup(t, replies, locale, width, listed, true, true, true);
  const { page, calls, fits } = ui;
  const link = page.locator("#center-link");
  assert.equal(await link.evaluate(node => node.href), centerUrl);
  await Promise.all([page.waitForURL(centerUrl), link.tap()]);
  await home(ui);
  await page.clock.install({ time: new Date(issued) });
  await page.clock.pauseAt(new Date(sentAt));
  await mobileViewport(page);
  await fits();
  await page.clock.fastForward(10000);
  assert.deepEqual(calls, []);
  return ui;
}

async function openThread({ page, state }) {
  await page.locator(rows).tap();
  await state("thread");
  assert.ok(await page.isHidden("#center-inbox") && await page.isHidden("#center-outbox"));
  assert.equal(await page.textContent("#thread-messages .message-body"), "PRIVATE reply");
  await page.tap("#thread-back");
  await state("conversations");
  assert.equal(await page.getAttribute("#center-unread", "aria-pressed"), "true");
  assert.equal(await page.locator(rows).count(), 1);
  assert.ok(!(await page.textContent("body")).includes("PRIVATE reply"));
}

test("the receipt does not offer the center on a host without messaging", async t => {
  const { page, calls } = await setup(t, {}, "en", 390, false, true);
  assert.ok(await page.isHidden("#center-link"));
  assert.deepEqual(calls, []);
});

test("a mobile inbox counts each unread conversation once and filters locally across languages", async t => {
  const ui = await center(t, {
    conversations: data => data.offset ? listing(data, [read(incoming, 11)]) : listing(data, [incoming, read(incoming, 8)], 4),
    "message-page": ({ box }) => history(box, incoming),
  }, { locale: "zh-CN", width: 320 });
  const { page, state, calls, fits } = ui;
  for (const control of ["#center-inbox", "#center-outbox"]) await reachable(page.locator(control));
  await page.tap("#center-inbox");
  await state("conversations");
  assert.equal(await page.locator(rows).count(), 2);
  assert.equal(await page.getAttribute("#center-unread", "aria-pressed"), "false");
  assert.equal(await page.locator("#center-unread #center-count").textContent(), "1");
  await reachable(page.locator("#center-unread"));
  await page.tap("#center-unread");
  const labels = new Set();
  for (const code of ["zh-Hant", "ko", "en", "zh-CN"]) {
    await page.selectOption("#locale", code);
    labels.add(await page.innerText("#center-unread"));
    assert.equal(await page.getAttribute("#center-unread", "aria-pressed"), "true");
    assert.match(await page.innerText("#center-count"), /\b1\b/);
    assert.equal(await page.locator(rows).count(), 1);
    assert.ok((await page.locator(rows).innerText()).includes(markup));
    assert.equal(await page.locator("#conversation-items img").count(), 0);
    await fits();
  }
  assert.ok(labels.size >= 3);
  assert.deepEqual(calls, [query()]);
  await openThread(ui);
  await page.tap("#center-unread");
  assert.equal(await page.locator(rows).count(), 2);
  assert.ok(await page.isVisible("#center-find"));
  await page.tap("#conversations-next");
  await state("conversations");
  assert.ok(await page.isHidden("#center-find"));
  assert.ok((await page.locator(rows).innerText()).includes("Read item 11"));
  assert.match(await page.innerText("#center-count"), /\b0\b/);
  await page.tap("#conversations-prev");
  await state("conversations");
  assert.equal(await page.locator(rows).count(), 2);
  await page.tap("#clear");
  await home(ui);
  assert.deepEqual(calls, [query(), thread("inbox"), query(), query(4), query()]);
});

test("the active unread filter updates on schedule and a new reviewer starts with all rows", async t => {
  let current = outgoing;
  const { page, state, calls } = await center(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: sent.reviewer_id, label: "Min" }, { reviewer_id: id(17), label: "Lee" },
    ] }),
    conversations: data => listing(data, data.reviewer_id === sent.reviewer_id ? [current] : [
      { ...read(outgoing, 6), entry: { ...outgoing.entry, title: "Updated list", delegation_id: id(6), reviewer_id: id(17) } },
    ]),
  }, { listed: true });
  await page.tap("#center-outbox");
  await page.selectOption("#reviewer-choice", sent.reviewer_id);
  await page.tap("#open-outbox");
  await state("conversations");
  await page.clock.fastForward(2000);
  await page.tap("#center-unread");
  await page.selectOption("#locale", "zh-Hant");
  current = { ...outgoing, text_unread: false };
  await page.clock.fastForward(500);
  await page.locator("#center-empty").waitFor();
  assert.equal(await page.locator(rows).count(), 0);
  assert.equal(await page.textContent("#center-count"), "0");
  await page.tap("#center-switch");
  await state("chooseReviewer");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.ok(await page.isDisabled("#open-outbox"));
  await page.selectOption("#reviewer-choice", id(17));
  await page.tap("#open-outbox");
  await state("conversations");
  assert.equal(await page.getAttribute("#center-unread", "aria-pressed"), "false");
  assert.ok((await page.locator(rows).innerText()).includes("Updated list"));
  assert.ok(!(await page.textContent("body")).includes(sent.reviewer_id));
  assert.deepEqual(calls.map(call => call.action), ["reviewers", "conversations", "conversations", "reviewers", "conversations"]);
  assert.equal(calls.at(-1).data.reviewer_id, id(17));
});

test("a roster search skips sparse pages and returns to the selected reviewer's exact unread page", async t => {
  const { reviewer_id } = sent;
  const ui = await center(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(12), label: "Other person" }, { reviewer_id, label: "Min" },
    ] }),
    conversations: data => {
      if (data.box === "inbox") return listing(data, [incoming]);
      if (data.offset === 0) return listing(data, [read(outgoing, 9)], 4);
      if (data.offset === 4) return listing(data, [], 8);
      return listing(data, [outgoing, read(outgoing, 10)], 12);
    },
    "message-page": ({ box }) => history(box, outgoing),
  }, { listed: true, locale: "zh-Hant", width: 320 });
  const { page, state, calls, fits } = ui;
  await page.tap("#center-inbox");
  await state("conversations");
  await page.tap("#center-outbox");
  await state("chooseReviewer");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.ok(await page.isDisabled("#open-outbox"));
  await page.selectOption("#reviewer-choice", reviewer_id);
  await page.tap("#open-outbox");
  await state("conversations");
  await page.tap("#center-unread");
  assert.ok(await page.isVisible("#center-empty"));
  await reachable(page.locator("#center-find"));
  await page.tap("#center-find");
  await page.locator(rows).waitFor();
  await state("conversations");
  assert.ok((await page.innerText("#conversation-peer")).includes("Min"));
  assert.ok(!(await page.textContent("body")).includes("Other person"));
  await fits();
  await openThread(ui);
  await page.tap("#center-inbox");
  await state("conversations");
  assert.ok(!(await page.textContent("body")).includes(reviewer_id));
  assert.deepEqual(calls, [query(), { action: "reviewers", data: { schema_version: 1 } },
    query(0, "outbox"), query(4, "outbox"), query(8, "outbox"), thread("outbox"), query(8, "outbox"), query()]);
});

test("one explicit search reads at most three more pages and another tap continues the search", async t => {
  const { page, state, calls } = await center(t, {
    conversations: data => data.offset === 16 ? listing(data, [incoming])
      : listing(data, [read(incoming, 10 + data.offset)], data.offset + 4),
  });
  await page.tap("#center-inbox");
  await state("conversations");
  await page.tap("#center-unread");
  await page.tap("#center-find");
  await state("conversations");
  assert.ok(await page.isVisible("#center-empty"));
  assert.equal(await page.locator(rows).count(), 0);
  assert.deepEqual(calls, [0, 4, 8, 12].map(offset => query(offset)));
  await page.tap("#center-find");
  await page.locator(rows).waitFor();
  assert.deepEqual(calls, [0, 4, 8, 12, 16].map(offset => query(offset)));
});

test("clearing an in-flight search retires the late page without reading the following one", async t => {
  const pending = Promise.withResolvers();
  const ui = await center(t, {
    conversations: data => data.offset ? pending.promise : listing(data, [read(incoming, 9)], 4),
  });
  const { page, state, calls } = ui;
  await page.tap("#center-inbox");
  await state("conversations");
  await page.tap("#center-unread");
  await Promise.all([page.waitForRequest(req => req.url().endsWith("/conversations")), page.tap("#center-find")]);
  await state("loading");
  await page.tap("#clear");
  await home(ui);
  pending.resolve(listing(query(4).data, [read(incoming, 10)], 8));
  await page.clock.fastForward(10000);
  await home(ui);
  assert.deepEqual(calls, [query(), query(4)]);
});

test("lost authorization clears private messages and the unsent draft and stops polling", async t => {
  const { page, state, calls } = await center(t, {
    conversations: data => listing(data, [incoming]),
    "message-page": ({ box, after }) => after === undefined ? history(box, incoming)
      : Response.json({ schema_version: 1, error: { code: "not_found", outcome: "unconfirmed" } }, { status: 404 }),
  });
  await page.tap("#center-inbox");
  await state("conversations");
  await page.locator(rows).tap();
  await state("thread");
  await page.fill("#message-text", "PRIVATE unfinished");
  await page.clock.fastForward(2500);
  await state("error");
  await page.selectOption("#locale", "ko");
  await page.clock.fastForward(10000);
  await state("error");
  assert.ok(await page.isHidden("#start") && await page.isHidden("#mail-actions"));
  assert.equal(await page.inputValue("#message-text"), "");
  const text = await page.textContent("body");
  for (const value of [markup, entry.owner_id, "PRIVATE", "not_found"]) assert.ok(!text.includes(value));
  assert.deepEqual(calls, [query(), thread("inbox"), { action: "message-page", data: { ...receipt, box: "inbox", after: 1 } }]);
});
