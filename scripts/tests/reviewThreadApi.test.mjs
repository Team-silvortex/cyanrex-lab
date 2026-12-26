import assert from "node:assert/strict";
import test from "node:test";
import { checkedConversations, checkedMessagePage, request } from "../../engine/src/platform_http/review/ui/receipt-api.js";

const id = n => "00000000-0000-4000-8000-00000000000" + n;
const selector = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const task = { ...selector, task_id: id(2), task_revision: 3, title: "Minutes" };
const sent = { ...task, reviewer_id: id(3), review_state: "approved" };
const issue = "2026-12-13T01:00:00Z", review = "2026-12-13T01:00:05Z";
const outgoing = { kind: "active", entry: sent, issued_at: issue, reviewed_at: review, accepted_at: null, unread: true };
const incoming = { ...outgoing, entry: { ...task, owner_id: id(4), review_state: "invited" }, reviewed_at: null };
const revoked = { kind: "revoked", delegation_id: id(5), delegation_revision: 2, reviewer_id: id(3),
  issued_at: issue, revoked_at: review };
const withThreads = (action, data, current) => request(action, data, undefined, current, false, true);
const start = { schema_version: 1, box: "outbox", offset: 0 };
const outbox = { ...selector, box: "outbox" };
const mark = { ...outbox, message: "review", confirm: true };
const reply = (item, box = "outbox") => ({ schema_version: 1, box, item });
const json = value => new Response(typeof value === "string" ? value : JSON.stringify(value), {
  headers: { "Content-Type": "application/json" },
});
const rejected = promise => assert.rejects(promise, { message: "Review request failed" });

test("thread capability requires personal unread flags on active rows and never on revocations", async t => {
  let page = { ...start, next_offset: null, items: [outgoing, revoked] };
  t.mock.method(globalThis, "fetch", async () => json(page));
  await rejected(request("activity", start));
  assert.deepEqual(await withThreads("activity", start), page);
  const without = { ...outgoing, unread: undefined };
  page.items = [without];
  await request("activity", start);
  for (const bad of [without, { ...revoked, unread: false }, { ...outgoing, unread: 1 },
    { ...outgoing, unread: null }, { ...outgoing, unread: "false" }, { ...outgoing, read_by: id(7) }]) {
    page.items = [bad];
    await rejected(withThreads("activity", start));
  }
  for (const state of ["invited", "read_only"]) {
    const waiting = { ...outgoing, entry: { ...sent, review_state: state }, reviewed_at: null };
    page.items = [waiting];
    await rejected(withThreads("activity", start));
    page.items = [{ ...waiting, unread: false }];
    assert.deepEqual(await withThreads("activity", start), page);
  }
});

test("thread reads and acknowledgements send only a selector, side and deliberate incoming message", async t => {
  const calls = [];
  let current;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push([path, JSON.parse(init.body)]);
    assert.equal(init.method, "POST");
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    return json(current);
  });
  for (const [box, item, message] of [["inbox", incoming, "share"], ["outbox", outgoing, "review"]]) {
    const query = { ...selector, box };
    current = reply(item, box);
    assert.deepEqual(await withThreads("thread", query, item), current);
    current = reply({ ...item, unread: false }, box);
    const ack = { ...query, message, confirm: true };
    assert.deepEqual(await withThreads("mark-read", ack, item), current);
    assert.deepEqual(calls.splice(0), [
      ["/platform/v1/reviews/thread", query], ["/platform/v1/reviews/mark-read", ack],
    ]);
  }
});

test("old hosts, forged acknowledgements and unbound selectors never dispatch a request", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => json(null));
  await rejected(request("thread", outbox, undefined, outgoing));
  await rejected(request("mark-read", mark, undefined, outgoing));
  for (const bad of [selector, mark, { ...outbox, reviewer_id: id(3) }, { ...outbox, offset: 0 },
    { ...outbox, box: "inbox" }, { ...outbox, box: "other" }, { ...outbox, delegation_id: id(2) },
    { ...outbox, delegation_revision: 2 }, { ...outbox, schema_version: 2 }]) {
    await rejected(withThreads("thread", bad, outgoing));
  }
  for (const bad of [outbox, { ...mark, confirm: "true" }, { ...mark, confirm: false },
    { ...mark, message: "share" }, { ...mark, message: "other" }, { ...mark, actor: id(1) }]) {
    await rejected(withThreads("mark-read", bad, outgoing));
  }
  for (const bad of [undefined, revoked, incoming, { ...outgoing, unread: false },
    { ...outgoing, reviewed_at: null, entry: { ...sent, review_state: "invited" } }]) {
    await rejected(withThreads("mark-read", mark, bad));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("an acknowledged thread must match the observed activity, even if caller data changes in flight", async t => {
  const read = { ...outgoing, unread: false };
  const expected = reply(read);
  let body;
  t.mock.method(globalThis, "fetch", async () => json(body));
  for (const bad of [reply(revoked), { ...expected, box: "inbox" }, { ...expected, schema_version: 2 },
    { ...expected, extra: true }, reply({ ...read, issued_at: review }), reply({ ...read, comment: "PRIVATE" }),
    ...[{ title: "Other" }, { reviewer_id: id(9) }, { review_state: "commented" }, { task_id: id(8) },
      { task_revision: 4 }, { delegation_id: id(6) }].map(change => reply({ ...read, entry: { ...sent, ...change } })),
    JSON.stringify(expected).replace('"unread":false', '"unread":true,"unread":false')]) {
    body = bad;
    await rejected(withThreads("thread", outbox, outgoing));
    await rejected(withThreads("mark-read", mark, outgoing));
  }
  body = reply(outgoing);
  await rejected(withThreads("mark-read", mark, outgoing));
  await rejected(withThreads("thread", outbox, read));
  const copy = structuredClone(outgoing);
  body = reply({ ...read, entry: { ...sent, title: "Changed" } });
  const pending = withThreads("mark-read", mark, copy);
  copy.entry.title = "Changed";
  await rejected(pending);
});

const active = { ...outgoing, text_unread: true };
const peerText = { sequence: 1, message_id: id(6), own: false, text: "hello", sent_at: review, unread: true };
const myText = { ...peerText, sequence: 2, message_id: id(7), own: true, text: "  你好\t🙂\n ", unread: false };
const nextText = { ...peerText, sequence: 3, message_id: id(8), sent_at: issue };
const send = { ...outbox, message_id: myText.message_id, text: myText.text, confirm: true };
const through = { ...outbox, through: 1, confirm: true };
const dialogue = (messages, item = active) => ({ ...reply(item), messages });
const withMessages = (action, data, history, item = active) =>
  request(action, data, undefined, item, false, true, { messages: true, history });

test("message capability adds just the unread bit to active rows and a bounded transcript to threads", async t => {
  let body = { ...start, next_offset: null, items: [active, revoked] };
  t.mock.method(globalThis, "fetch", async () => json(body));
  await rejected(withThreads("activity", start));
  assert.deepEqual(await withMessages("activity", start), body);
  for (const bad of [outgoing, { ...active, text_unread: 1 }, { ...active, preview: "PRIVATE" },
    { ...revoked, text_unread: false }]) {
    body.items = [bad];
    await rejected(withMessages("activity", start));
  }
  body = dialogue([peerText, myText, nextText]);
  assert.deepEqual(await withMessages("thread", outbox), body);
  await rejected(withThreads("thread", outbox, outgoing));
  const full = Array.from({ length: 100 }, (_, i) => ({ ...peerText, sequence: i + 1,
    message_id: "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"), text: '"'.repeat(2000) }));
  body = dialogue(full);
  assert.deepEqual(await withMessages("thread", outbox), body);
  full.push({ ...peerText, sequence: 101, message_id: "00000000-0000-4000-8000-000000000101" });
  await rejected(withMessages("thread", outbox));
});

test("malformed, inconsistent or leaking transcripts fail closed", async t => {
  let body;
  t.mock.method(globalThis, "fetch", async () => json(body));
  for (const problem of [reply(active), dialogue(null), dialogue([]), dialogue([peerText], { ...active, text_unread: false }),
    dialogue([peerText, nextText]), dialogue([peerText, { ...myText, message_id: peerText.message_id }]),
    dialogue([peerText, { ...myText, unread: true }]), dialogue([peerText, { ...myText, own: false }]),
    ...[{ sequence: 0 }, { sequence: "1" }, { message_id: "00000000-0000-0000-0000-000000000000" },
      { message_id: "x" }, { own: "false" }, { own: true }, { text: "" }, { text: " \n\t　" },
      { text: "x\r" }, { text: "x\u007f" }, { text: "🙂".repeat(501) }, { text: "\ud800" },
      { sent_at: "2026-12-13T00:00:00Z" }, { sent_at: "2026-12-33T00:00:00Z" }, { unread: 1 },
      { read_by: id(2) }].map(change => dialogue([{ ...peerText, ...change }]))]) {
    body = problem;
    await rejected(withMessages("thread", outbox));
  }
});

test("sends and acknowledgements are scoped to the displayed transcript before dispatch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => json(null));
  for (const [action, data] of [["send-message", send], ["mark-messages-read", through]]) {
    await rejected(withThreads(action, data, outgoing));
    await rejected(request(action, data, undefined, active, false, false, { messages: true, history: [peerText] }));
    await rejected(withMessages(action, data));
    for (const change of [{ confirm: false }, { confirm: "true" }, { delegation_id: id(3) },
      { box: "inbox" }, { reviewer_id: id(3) }]) {
      await rejected(withMessages(action, { ...data, ...change }, [peerText]));
    }
  }
  for (const change of [{ text: " " }, { text: "x\u001f" }, { text: "🙂".repeat(501) }, { text: null },
    { message_id: "x" }, { message_id: peerText.message_id }]) {
    await rejected(withMessages("send-message", { ...send, ...change }, [peerText]));
  }
  for (const value of [0, 2, 3, "1"]) {
    await rejected(withMessages("mark-messages-read", { ...through, through: value }, [peerText, myText]));
  }
  await rejected(withMessages("mark-messages-read", through, [peerText, myText, nextText]));
  assert.equal(fetch.mock.callCount(), 0);
});

test("verified sends preserve system and text unread, and a text acknowledgement only covers displayed letters", async t => {
  let body;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return json(body);
  });
  body = dialogue([peerText, myText, nextText]);
  assert.deepEqual(await withMessages("send-message", send, [peerText]), body);
  body = dialogue([{ ...peerText, unread: false }, myText, nextText]);
  assert.deepEqual(await withMessages("mark-messages-read", through, [peerText, myText]), body);
  body = dialogue([peerText, myText], { ...active, unread: false });
  assert.deepEqual(await withMessages("mark-read", mark, [peerText, myText]), body);
  assert.deepEqual(calls, [
    ["/platform/v1/reviews/send-message", send], ["/platform/v1/reviews/mark-messages-read", through],
    ["/platform/v1/reviews/mark-read", mark],
  ]);
  for (const bad of [[peerText], [peerText, { ...myText, text: myText.text.trim() }],
    [peerText, { ...myText, message_id: id(9) }], [peerText, { ...myText, own: false, unread: true }],
    [{ ...peerText, text: "changed" }, myText]]) {
    body = dialogue(bad);
    await rejected(withMessages("send-message", send, [peerText]));
  }
  body = dialogue([peerText, myText]);
  await rejected(withMessages("mark-messages-read", through, [peerText, myText]));
  await rejected(withMessages("thread", outbox, [peerText, myText, nextText]));
  await rejected(withMessages("thread", outbox, [{ ...peerText, unread: false }], { ...active, text_unread: false }));
});

const sync = (action, data, item = active, options = {}, listed = false) =>
  request(action, data, undefined, item, listed, true, { messages: true, live: true, ...options });
const conversation = { ...active, last_message_at: review };
const query = (cursor = {}, item, history) => sync("message-page", { ...outbox, ...cursor }, item, { history });
const transcript = length => Array.from({ length }, (_, i) => ({
  ...peerText, sequence: i + 1, message_id: "10000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
}));
function windowReply(rows, start, end, read_through = 0, first_unread = 1) {
  return { ...dialogue(rows.slice(start, end), { ...active, text_unread: first_unread !== null }),
    total: rows.length, read_through, first_unread };
}

test("conversation lists use the scoped activity request and only active summaries in text time order", async t => {
  const second = { ...conversation, entry: { ...sent, delegation_id: id(7) } };
  const earlier = { ...conversation, entry: { ...sent, delegation_id: id(6) }, last_message_at: null, text_unread: false };
  const listed = { ...start, reviewer_id: sent.reviewer_id };
  const body = { ...start, items: [conversation, second, earlier], next_offset: null };
  const fetch = t.mock.method(globalThis, "fetch", async () => json(body));
  assert.deepEqual(await sync("conversations", listed, undefined, {}, true), body);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, "/platform/v1/reviews/conversations");
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(init.body), listed);
  for (const items of [[revoked], [{ ...revoked, last_message_at: null }], [active],
    [{ ...conversation, text: "private" }], [{ ...conversation, last_message_at: null }],
    [{ ...conversation, last_message_at: "2026-12-12T00:00:00Z" }], [{ ...conversation, last_message_at: "invalid" }],
    [earlier, second], [second, conversation], [conversation, conversation],
    [{ ...conversation, entry: { ...sent, reviewer_id: id(9) } }]]) {
    body.items = items;
    await rejected(sync("conversations", listed, undefined, {}, true));
  }
  body.items = [conversation];
  await rejected(sync("activity", start));
  body.box = "inbox";
  body.items = [{ ...incoming, text_unread: false, last_message_at: null }];
  assert.deepEqual(await sync("conversations", { ...start, box: "inbox" }), body);
});

test("live actions require explicit support, an exact selector and a single optional cursor", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => json(null));
  for (const [action, data] of [["conversations", start], ["message-page", outbox]]) {
    await rejected(withMessages(action, data));
    await rejected(sync(action, data, active, { live: "true" }));
    await rejected(sync(action, data, active, { messages: false }));
    await rejected(request(action, data, undefined, active, false, false, { live: true, messages: true }));
  }
  await rejected(sync("conversations", start, undefined, {}, true));
  await rejected(sync("conversations", { ...start, reviewer_id: id(3) }));
  for (const bad of [{ before: 2, after: 0 }, { before: 1 }, { before: null }, { before: 2.5 }, { before: 101 },
    { after: "0" }, { after: -0 }, { after: -1 }, { after: 101 }, { after: undefined }, { offset: 0 },
    { confirm: true }, { reviewer_id: id(3) }, { box: "inbox" }, { delegation_id: id(8) }, { schema_version: 2 }]) {
    await rejected(query(bad));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("pages cover exact sequence windows, including both cursor boundaries and large quoted texts", async t => {
  const rows = transcript(100).map(row => ({ ...row, text: '"'.repeat(2000) }));
  let body;
  const fetch = t.mock.method(globalThis, "fetch", async () => json(body));
  for (const [cursor, from, end] of [[{}, 80, 100], [{ before: 100 }, 79, 99], [{ before: 2 }, 0, 1],
    [{ after: 0 }, 0, 20], [{ after: 79 }, 79, 99], [{ after: 99 }, 99, 100], [{ after: 100 }, 100, 100]]) {
    body = windowReply(rows, from, end);
    assert.deepEqual(await query(cursor, conversation), body);
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, "/platform/v1/reviews/message-page");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { ...outbox, ...cursor });
  }
  body = windowReply([], 0, 0, 0, null);
  assert.deepEqual(await query({}, { ...active, text_unread: false }), body);
  await rejected(query({}, conversation));
  await rejected(query({ after: 1 }));
  body = windowReply(rows.slice(0, 1), 0, 1);
  await rejected(query({ before: 2 }));
});

test("message pages validate global positions independently of each slice and reject inconsistent rows", async t => {
  const rows = transcript(25);
  rows.slice(0, 5).forEach(row => { row.unread = false; });
  rows[5].own = true;
  rows[5].unread = false;
  const page = windowReply(rows, 5, 25, 5, 7);
  let body = page;
  t.mock.method(globalThis, "fetch", async () => json(body));
  assert.deepEqual(await query(), page);
  body = windowReply(rows, 0, 5, 5, 7);
  assert.deepEqual(await query({ before: 6 }, active, page.messages), body);
  for (const bad of [
    { total: 101 }, { total: "25" }, { total: 24 }, { total: 25.5 }, { total: 26 },
    { read_through: 6 }, { read_through: -1 }, { read_through: "5" }, { read_through: 26 },
    { first_unread: undefined }, { first_unread: null }, { first_unread: 6 }, { first_unread: 5 },
    { first_unread: 8 }, { first_unread: 26 }, { first_unread: "7" }, { item: conversation },
    { item: { ...active, text_unread: false } }, { item: revoked }, { box: "inbox" }, { schema_version: 2 },
    { extra: true }, { messages: rows }, { messages: rows.slice(6) }, { messages: rows.slice(4, 24) },
    ...[{ own: false }, { unread: true }, { sequence: 5 }, { message_id: rows[6].message_id },
      { text: " " }].map(change => ({ messages: [{ ...rows[5], ...change }, ...rows.slice(6)] })),
  ]) {
    body = { ...page, ...bad };
    await rejected(query());
  }
});

test("incremental replies preserve overlapping bodies, known receipts and visible sequence identity", async t => {
  const rows = transcript(25);
  const history = rows.slice(3, 23);
  let body = windowReply(rows, 21, 25);
  t.mock.method(globalThis, "fetch", async () => json(body));
  assert.deepEqual(await query({ after: 21 }, active, history), body);
  for (const bad of [{ text: "changed" }, { message_id: id(8) }, { sent_at: issue }, { own: true, unread: false }]) {
    body = windowReply(rows, 21, 25);
    body.messages[0] = { ...body.messages[0], ...bad };
    await rejected(query({ after: 21 }, active, history));
  }
  body = windowReply(rows, 23, 25);
  body.messages[0] = { ...body.messages[0], message_id: history[0].message_id };
  await rejected(query({ after: 23 }, active, history));
  body = windowReply(rows.slice(0, 22), 2, 22);
  await rejected(query({}, active, history));
  body = windowReply(rows, 23, 25);
  await rejected(query({ after: 23 }, active, [{ ...history[0], unread: false }, ...history.slice(1)]));
  body = windowReply(rows, 23, 25, 23, 24);
  assert.deepEqual(await query({ after: 23 }, active, history), body);
  body = windowReply(rows, 23, 25, 22, 24);
  await rejected(query({ after: 23 }, active, history));
});

test("live pages and writes admit new system events on the same work only", async t => {
  const invitation = { ...active, entry: { ...sent, review_state: "invited" }, reviewed_at: null, unread: false };
  const accepted = { ...active, entry: { ...sent, review_state: "accepted" }, accepted_at: review };
  const page = windowReply([peerText], 0, 1);
  let body = page;
  t.mock.method(globalThis, "fetch", async () => json(body));
  assert.deepEqual(await query({}, invitation), page);
  body = { ...page, item: accepted };
  assert.deepEqual(await query({}, active), body);
  assert.deepEqual(await query({}, invitation), body);
  body = { ...page, box: "inbox", item: { ...incoming, entry: { ...incoming.entry, review_state: "submitted" },
    text_unread: true, reviewed_at: review } };
  assert.deepEqual(await query({ box: "inbox" }, { ...incoming, text_unread: true }), body);
  for (const item of [invitation, { ...active, reviewed_at: issue }, { ...active, issued_at: review },
    ...[{ title: "Changed" }, { reviewer_id: id(9) }, { task_id: id(9) }, { task_revision: 4 },
      { review_state: "commented" }, { delegation_id: id(8) }].map(change => ({ ...active, entry: { ...sent, ...change } }))]) {
    body = { ...page, item };
    await rejected(query());
  }
  body = page;
  await rejected(query({}, accepted));
  await rejected(query({}, { ...active, unread: false }));
  await rejected(query({}, { ...invitation, entry: { ...sent, review_state: "read_only" } }));
  body = dialogue([peerText, myText], accepted);
  assert.deepEqual(await sync("send-message", send, active, { history: [peerText] }), body);
  await rejected(withMessages("send-message", send, [peerText]));
  await rejected(sync("mark-read", mark, active, { history: [peerText] }));
  body.item = { ...accepted, unread: false };
  assert.deepEqual(await sync("mark-read", mark, active, { history: [peerText] }), body);
});

test("writes reconcile a displayed suffix by absolute sequence, never acknowledging hidden unread rows", async t => {
  const rows = transcript(24);
  const history = rows.slice(20);
  const ack = { ...through, through: 24 };
  const fetch = t.mock.method(globalThis, "fetch", async () => json(body));
  let body;
  for (const firstUnread of [undefined, 0, 20, 22, 25, "21"]) {
    await rejected(sync("mark-messages-read", ack, active, { history, firstUnread }));
  }
  await rejected(sync("mark-messages-read", { ...ack, through: 23 }, active, { history, firstUnread: 21 }));
  await rejected(sync("send-message", send, active, { history: transcript(100).slice(-20) }));
  await rejected(sync("send-message", send, active, { history, total: 100 }));
  await rejected(sync("send-message", send, active, { history: [rows[19], ...history.slice(1)] }));
  await rejected(withMessages("send-message", send, history));
  assert.equal(fetch.mock.callCount(), 0);
  const sentText = { ...myText, sequence: 25 };
  body = dialogue([...rows, sentText]);
  assert.deepEqual(await sync("send-message", send, active, { history }), body);
  body.messages[20] = { ...rows[20], text: "changed" };
  await rejected(sync("send-message", send, active, { history }));
  body = dialogue(rows.map(row => row.sequence === 8 ? { ...myText, sequence: 8 } : row));
  await rejected(sync("send-message", send, active, { history }));
  body = dialogue(rows.map(row => ({ ...row, unread: false })), { ...active, text_unread: false });
  assert.deepEqual(await sync("mark-messages-read", ack, active, { history, firstUnread: 21 }), body);
});

test("hidden receipt positions and totals cannot regress on subsequent pages or write responses", async t => {
  const rows = transcript(49);
  rows.slice(0, 7).forEach(row => { row.unread = false; });
  const history = rows.slice(20, 40);
  const options = { history, total: 48, readThrough: 7, firstUnread: 8 };
  const refresh = () => sync("message-page", { ...outbox, after: 40 }, active, options);
  let body = windowReply(rows, 40, 49, 7, 8);
  t.mock.method(globalThis, "fetch", async () => json(body));
  assert.deepEqual(await refresh(), body);
  for (const [length, read, first] of [[47, 7, 8], [49, 6, 8], [49, 7, 10]]) {
    body = windowReply(rows.slice(0, length), 40, length, read, first);
    await rejected(refresh());
  }
  body = windowReply(rows, 40, 49, 15, 16);
  assert.deepEqual(await refresh(), body);
  const gap = { ...options, readThrough: 4 };
  body = windowReply(rows, 40, 49, 7, 8);
  await rejected(sync("message-page", { ...outbox, after: 40 }, active, gap));
  body = dialogue([...rows.slice(0, 40), { ...myText, sequence: 41 }]);
  await rejected(sync("send-message", send, active, options));
  body = dialogue([...rows, { ...myText, sequence: 50 }]);
  assert.deepEqual(await sync("send-message", send, active, options), body);
  body.messages[6] = { ...rows[6], unread: true };
  await rejected(sync("send-message", send, active, options));
});

test("page reads pin their cursor, observed entry, and visible history across an asynchronous reply", async t => {
  const options = { history: [{ ...peerText }], total: 1, readThrough: 0, firstUnread: 1 };
  const item = structuredClone(active);
  const sent = { ...outbox, after: 0 };
  const body = windowReply([peerText], 0, 1);
  t.mock.method(globalThis, "fetch", async () => json(body));
  const pending = sync("message-page", sent, item, options);
  options.history[0].text = "changed";
  options.total = 2;
  item.entry.title = "changed";
  sent.after = 1;
  assert.deepEqual(await pending, body);
});

test("standalone flow validation accepts a previously read thread and a new arrival", () => {
  const old = { ...active, text_unread: false };
  const summary = { ...old, last_message_at: review };
  const page = { ...start, items: [summary], next_offset: null };
  assert.equal(checkedConversations(page, start), page);
  assert.throws(() => checkedConversations(page, start, true));
  const sent = { ...outbox, after: 2 };
  const history = [{ ...peerText, unread: false }, myText];
  const options = { history, total: 2, firstUnread: null };
  const body = windowReply([...history, nextText], 2, 3, 1, 3);
  assert.equal(checkedMessagePage(body, sent, summary, options), body);
  assert.equal(checkedMessagePage(body, sent, summary, { ...options, readThrough: 1 }), body);
  assert.throws(() => checkedMessagePage({ ...body, read_through: 2 }, sent, summary, options));
  assert.throws(() => checkedMessagePage(body, { ...sent, before: 2 }, summary, options));
});

test("a mailbox can open only its exact first message page and cannot assert activity it has never read", async t => {
  const initial = { kind: "mailbox", entry: sent };
  const original = windowReply([], 0, 0, 0, null);
  let requests = 0, response = original;
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "/platform/v1/reviews/message-page");
    assert.deepEqual(JSON.parse(body), outbox);
    requests++;
    return json(response);
  });
  assert.deepEqual(await query({}, initial), original);
  for (const changed of [{ title: "Replacement" }, { reviewer_id: id(5) }, { task_revision: 4 },
    { delegation_id: id(4) }, { task_id: id(5) }, { review_state: "commented" }]) {
    response = { ...original, item: { ...original.item, entry: { ...sent, ...changed } } };
    await rejected(query({}, initial));
  }
  for (const changed of [{ issued_at: "yesterday" }, { reviewed_at: null }, { unread: "1" },
    { kind: "revoked" }, { text_unread: true }, { extra: true }]) {
    response = { ...original, item: { ...original.item, ...changed } };
    await rejected(query({}, initial));
  }
  assert.equal(requests, 13);
  // A first read is not a cursor, an earlier activity snapshot or authority for a write.
  await rejected(query({ after: 0 }, initial));
  await rejected(query({ before: 2 }, initial));
  await rejected(query({}, { ...initial, issued_at: issue }));
  await rejected(query({}, initial, transcript(1)));
  await rejected(query({}, { kind: "mailbox", entry: incoming.entry }));
  await rejected(sync("thread", outbox, initial));
  await rejected(sync("mark-read", mark, initial));
  await rejected(sync("send-message", { ...outbox, text: "Hi", message_id: id(7), confirm: true }, initial));
  assert.equal(requests, 13);
});
