// Follow the shipped link into the message center in Chrome. The Session, roster,
// conversation pages and messages are fixtures. No worker or live server is used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { entry, id, markup, pageUrl, receipt, sent, setup } from "./reviewBrowserFixture.mjs";
import { enlargedViewport, inSight } from "./helpers/reviewMessagePair.mjs";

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

function minutes({ before = 64, box }, item = incoming) {
  const first = Math.max(1, before - 20);
  return { schema_version: 1, box, item, total: 63, first_unread: 4, read_through: 2,
    messages: Array.from({ length: before - first }, (_, index) => {
      const sequence = first + index;
      return { sequence, message_id: id(100 + sequence), sent_at: sentAt,
        text: sequence === 4 ? "Keep the original title?\n" + "Meeting notes. ".repeat(105) : "Note " + sequence,
        own: sequence === 3, unread: sequence >= 4 };
    }) };
}

test("resume from the message center finds the actual unread line and review progress without a write", async t => {
  const { page, calls, state, fits } = await center(t, {
    conversations: request => listing(request, [incoming]),
    "message-page": request => minutes(request),
  }, { width: 320, locale: "zh-CN" });
  await page.tap("#center-inbox");
  await page.locator(rows).tap();
  await state("thread");
  assert.equal(await page.locator("#thread-messages li").count(), 20);
  assert.ok(await page.isDisabled("#messages-read"));
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill("#message-text", "PRIVATE unsent notes");
  const jump = page.locator("#messages-first-unread");
  const review = page.locator("#thread-jump-review");
  const first = page.locator('#thread-messages [data-sequence="4"]');
  const translations = new Set();
  for (const code of ["zh-CN", "ko", "zh-Hant", "en"]) {
    await page.selectOption("#locale", code);
    await reachable(jump);
    translations.add(await jump.innerText());
    await jump.focus();
    await page.keyboard.press("Enter");
    await first.waitFor();
    assert.ok(await first.evaluate(row => {
      const top = row.getBoundingClientRect().top;
      const list = row.parentNode.getBoundingClientRect();
      return document.activeElement === row && top >= list.top && top < list.top + 32
        && top >= 0 && top < innerHeight - 50;
    }));
    assert.equal(await page.locator("#thread-messages li").count(), 60);
    assert.ok(await page.isEnabled("#messages-read"));
    assert.ok(await page.isVisible("#mark-read"));
    const anchor = await page.locator("#thread-messages").evaluate(node => node.scrollTop);
    await reachable(review);
    await review.tap();
    assert.ok(await page.locator("#thread-updates:focus").count());
    await page.tap("#thread-jump-messages");
    assert.ok(await page.locator("#thread-messages:focus").count());
    assert.equal(await page.locator("#thread-messages").evaluate(node => node.scrollTop), anchor);
    assert.equal(await page.inputValue("#message-text"), "PRIVATE unsent notes");
    await fits();
  }
  assert.equal(translations.size, 4);
  assert.match(await review.innerText(), /invited/i);
  assert.deepEqual(calls, [query(), thread("inbox"), ...[44, 24].map(before =>
    ({ action: "message-page", data: { ...receipt, box: "inbox", before } }))]);
  await page.tap("#clear");
  await home({ page, state });
  assert.equal(await review.textContent(), "");
  assert.equal(await page.inputValue("#message-text"), "");
});

test("typing while older unread replies arrive keeps the editor, draft and reading anchor", async t => {
  const waiting = Promise.withResolvers();
  const { page, calls, state } = await center(t, {
    conversations: request => listing(request, [incoming]),
    "message-page": request => request.before === 24 ? waiting.promise : minutes(request),
  });
  await page.tap("#center-inbox");
  await page.locator(rows).tap();
  await state("thread");
  await page.tap("#messages-first-unread");
  await page.locator('#messages-first-unread[aria-busy="true"]').waitFor();
  const top = () => page.locator('#thread-messages [data-sequence="44"]').evaluate(row =>
    row.getBoundingClientRect().top - row.parentNode.getBoundingClientRect().top);
  const before = await top();
  await page.fill("#message-text", "working");
  waiting.resolve(minutes({ before: 24, box: "inbox" }));
  await page.locator('#thread-messages [data-sequence="4"]').waitFor();
  assert.ok(await page.locator("#message-text:focus").count());
  assert.equal(await page.inputValue("#message-text"), "working");
  assert.ok(Math.abs(await top() - before) <= 1);
  assert.equal(calls.length, 4);
});

test("compare two original messages across pages and return to either passage without writing", async t => {
  const texts = new Map([[4, "Thursday?\n" + "Review the minutes. ".repeat(86)], [53, "Friday? " + markup]]);
  const { page, calls, state, fits } = await center(t, {
    conversations: request => listing(request, [incoming]),
    "message-page": request => {
      const result = minutes(request);
      for (const row of result.messages) {
        if (texts.has(row.sequence)) row.text = texts.get(row.sequence);
        if (row.sequence === 53) { row.own = true; row.unread = false; }
      }
      return result;
    },
  }, { width: 320, locale: "zh-CN" });
  await page.tap("#center-inbox");
  await page.locator(rows).tap();
  await state("thread");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.fill("#message-text", "Friday is still tentative.");
  const choose = n => page.locator('#thread-messages [data-sequence="' + n + '"] .compare-pick');
  const pair = page.locator("#compared-messages article");
  const toggle = page.locator("#messages-compare");
  assert.equal(await choose(53).count(), 0);
  await reachable(toggle);
  await toggle.tap();
  await choose(53).tap();
  assert.equal(await choose(53).getAttribute("aria-pressed"), "true");
  await page.tap("#messages-first-unread");
  await choose(4).waitFor();
  assert.equal(await choose(53).getAttribute("aria-pressed"), "true");
  await choose(4).focus();
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("#comparison-heading:focus").count());
  assert.match(await page.innerText("#comparison-heading"), /3$/);
  assert.equal(await pair.count(), 2);
  assert.equal(await pair.locator("img,b").count(), 0);
  const labels = new Set();
  for (const lang of ["zh-CN", "en", "ko", "zh-Hant"]) {
    await page.selectOption("#locale", lang);
    labels.add(await toggle.innerText());
    await fits();
    await reachable(pair.first().locator(".show-original"));
    await reachable(pair.last().locator(".drop-quote"));
    assert.deepEqual(await pair.locator("blockquote").allTextContents(), [texts.get(4), texts.get(53)]);
    assert.deepEqual(await pair.evaluateAll(items => items.map(e => e.dataset.sender)), ["peer", "self"]);
    assert.deepEqual(await pair.locator("time").evaluateAll(rows => rows.map(t => t.dateTime)), [sentAt, sentAt]);
  }
  assert.equal(labels.size, 4);
  await page.locator("#message-text").evaluate(draft => draft.setSelectionRange(6, 6));
  const compose = page.locator("#comparison-reply");
  await reachable(compose);
  await compose.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#message-text:focus").evaluate(draft => draft.selectionStart), 6);
  await page.keyboard.insertText(" afternoon");
  await page.tap("#composer-compare");
  assert.ok(await page.locator("#comparison-heading:focus").count());
  assert.deepEqual(await pair.locator("blockquote").allTextContents(), [texts.get(4), texts.get(53)]);
  for (const [i, n] of [4, 53].entries()) {
    await pair.nth(i).locator(".show-original").tap();
    assert.ok(await page.locator('#thread-messages [data-sequence="' + n + '"]:focus').evaluate(row => {
      const { top } = row.getBoundingClientRect();
      return top >= 0 && top < innerHeight - 40 && top >= row.parentNode.getBoundingClientRect().top;
    }));
    await choose(n).tap();
    assert.ok(await page.locator("#comparison-heading:focus").count());
  }
  await pair.first().locator(".drop-quote").tap();
  assert.equal(await choose(4).getAttribute("aria-pressed"), "false");
  assert.equal(await choose(53).getAttribute("aria-pressed"), "true");
  await choose(53).tap();
  assert.equal(await choose(53).getAttribute("aria-pressed"), "false");
  await toggle.tap();
  assert.equal(await pair.count(), 0);
  assert.equal(await choose(53).count(), 0);
  assert.ok(await page.isHidden("#composer-compare") && await page.isHidden("#comparison-reply"));
  assert.equal(await page.inputValue("#message-text"), "Friday afternoon is still tentative.");
  assert.ok(await page.isVisible("#mark-read") && await page.isVisible("#messages-read"));
  assert.deepEqual(calls, [query(), thread("inbox"), ...[44, 24].map(before =>
    ({ action: "message-page", data: { ...receipt, box: "inbox", before } }))]);
});

test("compare keeps the chosen originals through foreground refresh but clears on exit and denial", async t => {
  let denied = false;
  const { page, calls, state } = await center(t, {
    conversations: request => listing(request, [incoming]),
    "message-page": request => {
      if (denied) return Response.json({ schema_version: 1, error: { code: "not_found", outcome: "unconfirmed" } }, { status: 404 });
      const result = minutes(request);
      if (request.after) {
        result.messages = [{ ...result.messages.at(-1), sequence: 64, message_id: id(164), text: "New note" }];
        result.total = 64;
      }
      return result;
    },
  });
  await page.tap("#center-inbox");
  const compare = async () => {
    await page.locator(rows).tap();
    await state("thread");
    assert.equal(await page.getAttribute("#messages-compare", "aria-expanded"), "false");
    await page.tap("#messages-compare");
    await page.locator(".compare-pick").first().tap();
    await page.locator(".compare-pick").last().tap();
    assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), ["Note 44", "Note 63"]);
  };
  await compare();
  await page.locator(".show-original").first().focus();
  await page.clock.fastForward(2500);
  await page.locator('#thread-messages [data-sequence="64"]').waitFor();
  assert.ok(await page.locator(".show-original:focus").count());
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), ["Note 44", "Note 63"]);
  await page.tap("#thread-back");
  await state("conversations");
  assert.ok(!(await page.textContent("body")).includes("Note 44"));
  assert.ok(!(await page.textContent("#comparison-heading")).includes("3"));
  await compare();
  denied = true;
  await page.clock.fastForward(2500);
  await state("error");
  await page.selectOption("#locale", "ko");
  assert.equal(await page.locator("#compared-messages").textContent(), "");
  assert.ok(!(await page.textContent("body")).includes("Note 63"));
  assert.ok(calls.every(req => ["conversations", "message-page"].includes(req.action)));
});

test("compare stays read-only when all 100 messages have been used", async t => {
  const { page, calls, state } = await center(t, {
    conversations: request => listing(request, [incoming]),
    "message-page": ({ box }) => ({ ...minutes({ before: 101, box }), total: 100 }),
  });
  await page.tap("#center-inbox");
  await page.locator(rows).tap();
  await state("thread");
  await page.tap("#messages-compare");
  await page.locator(".compare-pick").first().tap();
  await page.locator(".compare-pick").last().tap();
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(), ["Note 81", "Note 100"]);
  assert.ok(await page.isVisible("#messages-full"));
  assert.ok(await page.isHidden("#comparison-reply") && await page.isHidden("#composer-compare"));
  assert.ok(await page.isHidden("#message-send"));
  assert.deepEqual(calls, [query(), thread("inbox")]);
});

test("a comparison keeps recorded review activity in sight when both messages suggest acceptance", async t => {
  const item = { ...outgoing, entry: { ...sent, review_state: "changes_requested" }, reviewed_at: sentAt };
  const { page, calls, state, fits } = await center(t, {
    conversations: request => listing(request, [item]),
    "message-page": ({ box }) => {
      const reply = history(box, item);
      reply.messages[0].text = "You accepted this revision";
      reply.total = 2;
      reply.messages.push({ ...reply.messages[0], sequence: 2, message_id: id(51), text: "Approved!" });
      return reply;
    },
  }, { width: 320 });
  await page.tap("#center-outbox");
  await page.locator(rows).tap();
  await state("thread");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.tap("#messages-compare");
  await page.tap('[data-sequence="1"] .compare-pick');
  await page.tap('[data-sequence="2"] .compare-pick');
  assert.deepEqual(await page.locator("#compared-messages blockquote").allTextContents(),
    ["You accepted this revision", "Approved!"]);
  const info = page.locator("#comparison-hint");
  assert.ok(await info.isVisible());
  assert.match(await info.innerText(), /reviewer requested changes/i);
  assert.ok(await info.evaluate(el => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  }));
  assert.match(await page.getAttribute("#comparison-heading", "aria-describedby"), /\bcomparison-hint\b/);
  for (const lang of ["zh-CN", "ko", "zh-Hant", "en"]) {
    await page.selectOption("#locale", lang);
    assert.equal(await info.innerText(), await page.innerText("#thread-jump-review"));
    assert.doesNotMatch(await info.innerText(), /[Aa]ccepted|Approved/);
    await fits();
  }
  await page.tap("#messages-compare");
  assert.equal(await info.textContent(), "");
  assert.deepEqual(calls.map(c => c.action), ["conversations", "message-page"]);
});

test("an owner can distinguish requests, approval and acceptance from chat on the same revision", async t => {
  let review = "changes_requested";
  const current = () => ({ ...outgoing, entry: { ...sent, review_state: review },
    reviewed_at: sentAt, accepted_at: review === "accepted" ? sentAt : null });
  const { page, calls, state, fits } = await center(t, {
    conversations: request => listing(request, [current()]),
    "message-page": ({ box }) => {
      const reply = history(box, current());
      reply.messages[0].text = "You accepted this revision";
      return reply;
    },
  });
  await page.tap("#center-outbox");
  for (const [i, [decision, label]] of [
    ["changes_requested", /requested changes/i], ["approved", /reviewer approved/i],
    ["accepted", /you accepted/i],
  ].entries()) {
    review = decision;
    if (i) {
      await page.tap("#thread-back");
      await state("conversations");
    }
    await page.locator(rows).tap();
    await state("thread");
    assert.match(await page.innerText("#thread-jump-review"), label);
    await page.tap("#thread-jump-review");
    assert.equal(await page.locator("#thread-progress .open-work").count(), 1);
    assert.ok(await page.isHidden("#confirm-accept"));
    await fits();
  }
  assert.deepEqual(calls.map(c => c.action), Array(3).fill(["conversations", "message-page"]).flat());
});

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

for (const remaining of [0, 1]) {
  test("a focused conversation leaving the unread filter returns to the heading · " + remaining + " left", async t => {
    const minutes = { ...incoming, entry: { ...entry, title: "Minutes" } };
    const agenda = { ...incoming, entry: { ...entry, title: "Agenda", delegation_id: id(9) } };
    const others = remaining ? [agenda] : [];
    let items = [minutes, ...others];
    const { page, state, calls } = await center(t, { conversations: data => listing(data, items) });
    await page.tap("#center-inbox");
    await state("conversations");
    await enlargedViewport(page);
    await page.focus("#center-unread");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.match(await page.innerText(rows + ":focus"), /Minutes/);
    await inSight(page, rows + ":focus");
    assert.ok(await page.locator(rows + ":focus").evaluate(row => {
      const style = getComputedStyle(row), rect = row.getBoundingClientRect();
      const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      return ring > 0 && rect.top >= ring - 1 && rect.bottom + ring <= innerHeight + 1;
    }), "Tab should reveal the unread row and its focus outline");
    items = [{ ...minutes, unread: false, text_unread: false }, ...others];
    await page.clock.fastForward(2500);
    await page.locator("#center-count").getByText(String(remaining)).waitFor();
    if (remaining) assert.match(await page.innerText(rows), /Agenda/);
    else assert.ok(await page.isVisible("#center-empty"));
    assert.ok(await page.isVisible("#conversations-heading:focus"));
    await inSight(page, "#conversations-heading:focus");
    await page.keyboard.press("Enter");
    await state("conversations");
    assert.deepEqual(calls, [query(), query()]);
  });
}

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
