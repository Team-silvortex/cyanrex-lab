import test from "node:test";
import assert from "node:assert/strict";
import { receiptFlow } from "../../engine/src/platform_http/review/ui/receipt-flow.js";

const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const selector = { schema_version: 1, delegation_id: id(2), delegation_revision: 1 };
const box = "inbox";
const stamp = "2026-12-13T09:01:02Z";
const entry = { ...selector, task_id: id(3), task_revision: 4, title: "Meeting", owner_id: id(1), review_state: "invited" };
const item = { kind: "active", entry, issued_at: stamp, reviewed_at: null, accepted_at: null, unread: true, text_unread: true };
const listing = (offset = 0) => ({ schema_version: 1, box, offset, next_offset: offset ? null : 4,
  items: [{ ...item, last_message_at: stamp }] });
function page(first, last, total = last, seen = 0) {
  return { schema_version: 1, box, total, read_through: seen, first_unread: seen === total ? null : seen + 1,
    item: { ...item, text_unread: seen < total }, messages: Array.from({length:last - first + 1}, (_, i) => ({
      sequence: i + first, message_id: id(i + first + 50), sent_at: stamp, text: "Line " + (i + first),
      own: false, unread: i + first > seen,
    })) };
}
function setup(...replies) {
  return configured({}, ...replies);
}
function configured(options, ...replies) {
  const calls = [];
  const flow = receiptFlow({ live: true, threads: true, messages: true, ...options, send: async (action, data, signal) => {
    calls.push({ action, data, signal });
    if (!replies.length) throw new Error("unexpected request");
    return replies.shift();
  } });
  return { calls, flow };
}
async function open(flow) {
  flow.showConversations();
  await flow.conversations(box);
  assert.equal(flow.state.phase, "conversations");
  await flow.openThread(flow.state.page.items[0]);
  assert.equal(flow.state.phase, "thread");
}

test("an unseen older reply prevents acknowledgement until the earlier page is loaded", async () => {
  const { flow, calls } = setup(listing(), page(4, 23), page(1, 3, 24), page(24, 24), page(25, 24, 24, 24));
  await open(flow);
  const original = flow.state.thread;
  await flow.markMessagesRead(original);
  assert.equal(calls.length, 2);
  await flow.olderMessages(original);
  assert.equal(calls[2].data.before, 4);
  assert.equal(flow.state.messages.length, 23);
  await flow.sync();
  assert.equal(calls[3].data.after, 23);
  assert.equal(flow.state.messages.length, 24);
  await flow.sync();
  assert.equal(flow.state.thread.text_unread, false);
  assert.ok(flow.state.messages.every(row => !row.unread));
  assert.deepEqual(calls.map(c => c.action), ["conversations", "message-page", "message-page", "message-page", "message-page"]);
});

test("resume at the first unread reply crosses only necessary pages without acknowledging either kind of event", async () => {
  const { flow, calls } = setup(listing(), page(81, 100, 100, 24), page(61, 80, 100, 24),
    page(41, 60, 100, 24), page(21, 40, 100, 24));
  await open(flow);
  const original = flow.state.thread;
  const result = await flow.seekUnread(original);
  assert.equal(result, flow.state);
  assert.equal(result.firstUnread, 25);
  assert.equal(result.messages[0].sequence, 21);
  assert.equal(result.messages.length, 80);
  assert.equal(result.readThrough, 24);
  assert.ok(result.thread.unread && result.thread.text_unread);
  assert.equal(await flow.seekUnread(original), undefined);
  assert.equal(await flow.seekUnread(result.thread), result);
  assert.deepEqual(calls.slice(2).map(({ action, data }) => [action, data]),
    [81, 61, 41].map(before => ["message-page", { ...selector, box, before }]));
});

test("resume can reach message one but follows a concurrent read marker and never invents a target", async () => {
  for (const seen of [0, 84, 100]) {
    const { flow, calls } = setup(listing(), page(81, 100), page(61, 80, 100, seen),
      page(41, 60, 100), page(21, 40, 100), page(1, 20, 100));
    await open(flow);
    const result = await flow.seekUnread(flow.state.thread);
    assert.equal(result?.firstUnread, seen === 100 ? undefined : seen + 1);
    assert.equal(flow.state.readThrough, seen);
    assert.equal(flow.state.messages.filter(row => row.unread).length, 100 - seen);
    assert.equal(calls.length, seen ? 3 : 6);
  }
});

test("a page for a different revision clears the view without publishing a partially checked resume", async () => {
  const wrong = page(21, 40, 80);
  wrong.item.entry = { ...entry, task_revision: 5 };
  const states = [];
  const { flow, calls } = configured({ update: s => states.push(s.phase) },
    listing(), page(61, 80), page(41, 60, 80), wrong);
  await open(flow);
  assert.equal(await flow.seekUnread(flow.state.thread), undefined);
  assert.deepEqual(flow.state, { phase: "error", notice: "threadFailed" });
  assert.equal(states.filter(p => p === "thread").length, 1);
  assert.equal(calls.length, 4);
});

test("leaving and reopening the same share retires an unfinished resume, even when its read ignores abort", async () => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup(listing(), page(41, 60), deferred.promise, listing(), page(41, 60));
  await open(flow);
  const pending = flow.seekUnread(flow.state.thread);
  await flow.returnToList();
  await flow.openThread(flow.state.page.items[0]);
  const reopened = flow.state;
  assert.ok(calls[2].signal.aborted);
  deferred.resolve(page(21, 40, 60));
  assert.equal(await pending, undefined);
  assert.equal(flow.state, reopened);
  assert.equal(flow.state.messages[0].sequence, 41);
  assert.equal(calls.length, 5);
});

test("the entire resume has one deadline and a stalled reply cannot strand the reader", async t => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup(listing(), page(41, 60), page(21, 40, 60), deferred.promise);
  await open(flow);
  let expire;
  const timer = t.mock.method(globalThis, "setTimeout", callback => { expire = callback; });
  const pending = flow.seekUnread(flow.state.thread);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 4);
  assert.equal(timer.mock.callCount(), 1);
  expire();
  assert.equal(await pending, undefined);
  assert.deepEqual(flow.state, { phase: "error", notice: "threadFailed" });
  assert.ok(calls[3].signal.aborted);
  deferred.resolve(page(1, 20, 60));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(flow.state.phase, "error");
});

test("an old poll cannot restore a conversation on return and the exact list page resumes", async () => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup(listing(), listing(4), page(1, 1), deferred.promise, listing(4));
  flow.showConversations();
  await flow.conversations(box);
  await flow.conversations(box, "next");
  await flow.openThread(flow.state.page.items[0]);
  const pending = flow.sync();
  await flow.sync();
  assert.equal(calls.length, 4);
  await flow.returnToList();
  assert.equal(calls[3].signal.aborted, true);
  assert.equal(calls[4].data.offset, 4);
  deferred.resolve(page(2, 2));
  await pending;
  assert.equal(flow.state.phase, "conversations");
  assert.equal(flow.state.messages, undefined);
});

test("a user send retires an in-flight read, and lost confirmation cannot start a retry", async () => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup(listing(), page(1, 1), deferred.promise, null);
  await open(flow);
  const pending = flow.sync();
  await flow.sendMessage(flow.state.thread, "One time");
  assert.equal(calls[2].signal.aborted, true);
  deferred.resolve(page(2, 2));
  await pending;
  await flow.sync();
  assert.equal(flow.state.notice, "messageUnknown");
  assert.deepEqual(calls.map(c => c.action), ["conversations", "message-page", "message-page", "send-message"]);
});

test("center navigation cannot interrupt a send or restore a late reply after its deadline", async t => {
  const waiting = Promise.withResolvers();
  const { flow, calls } = setup(listing(), page(1, 1), waiting.promise, listing());
  await open(flow);
  const opened = flow.state;
  await flow.conversations("outbox", "center");
  assert.equal(flow.state, opened);
  let expire;
  const timer = t.mock.method(globalThis, "setTimeout", callback => { expire = callback; });
  const sending = flow.sendMessage(opened.thread, "Send once");
  await flow.conversations(box, "center");
  await flow.findUnread();
  assert.equal(flow.state.phase, "sendingMessage");
  assert.equal(calls[2].signal.aborted, false);
  assert.equal(timer.mock.callCount(), 1);
  expire();
  await sending;
  assert.equal(calls[2].signal.aborted, true);
  assert.deepEqual(flow.state, { phase: "error", notice: "messageUnknown" });
  await flow.conversations(box, "center");
  waiting.resolve(page(1, 2));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(flow.state, { phase: "conversations", page: listing() });
  assert.deepEqual(calls.map(c => c.action), ["conversations", "message-page", "send-message", "conversations"]);
});

test("hiding retires a poll, while an active denied read clears private data and stops sync", async () => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup(listing(), page(1, 1), deferred.promise, null);
  await open(flow);
  const old = flow.sync();
  flow.pauseSync();
  assert.equal(calls[2].signal.aborted, true);
  deferred.resolve(page(2, 2));
  await old;
  assert.equal(flow.state.messages.length, 1);
  await flow.sync();
  assert.equal(flow.state.phase, "error");
  assert.equal(flow.state.thread, undefined);
  assert.equal(flow.state.messages, undefined);
  await flow.sync();
  assert.equal(calls.length, 4);
});

const empty = offset => ({ ...listing(offset), items: [], next_offset: offset + 4 });
function summary(offset, changes = {}) {
  return { ...empty(offset), items: [{ ...item, entry: { ...entry, delegation_id: id(offset + 10) },
    last_message_at: stamp, unread: false, text_unread: false, ...changes }] };
}
const reviewer = id(30);
function sentSummary(offset, reviewer_id = reviewer, text_unread = false) {
  const { owner_id, ...sent } = entry;
  return { ...summary(offset, { entry: { ...sent, delegation_id: id(offset + 10), reviewer_id }, text_unread }), box: "outbox" };
}
async function viewList(flow, side = box) {
  flow.showConversations();
  await flow.conversations(side);
  if (flow.state.phase === "chooseReviewer") await flow.openOutbox(reviewer);
  assert.equal(flow.state.phase, "conversations");
}

test("unread search starts on the next page, skips empty pages and stops on either kind of unread", async () => {
  for (const field of ["unread", "text_unread"]) {
    const match = summary(8, { [field]: true });
    const { flow, calls } = setup(listing(), empty(4), match, match, summary(8));
    await viewList(flow);
    const pending = flow.findUnread();
    assert.deepEqual(flow.state, { phase: "loading", fromList: true, finding: true });
    await pending;
    assert.deepEqual(flow.state, { phase: "conversations", page: match, foundUnread: true });
    assert.deepEqual(calls.map(({ action, data }) => [action, data]), [0, 4, 8].map(offset => [
      "conversations", { schema_version: 1, offset, box },
    ]));
    await flow.sync();
    assert.equal(flow.state.foundUnread, true);
    await flow.sync();
    assert.equal(flow.state.foundUnread, undefined);
    assert.deepEqual(calls.map(c => c.data.offset), [0, 4, 8, 8, 8]);
  }
});

test("each explicit search checks at most three pages and can resume from the last verified one", async () => {
  const last = { ...empty(20), next_offset: null };
  const { flow, calls } = setup(summary(0), summary(4), empty(8), summary(12), summary(16), last);
  await viewList(flow);
  await flow.findUnread();
  assert.equal(flow.state.foundUnread, false);
  assert.equal(flow.state.page.offset, 12);
  assert.equal(calls.length, 4);
  await flow.findUnread();
  assert.deepEqual(flow.state, { phase: "conversations", page: last, foundUnread: false });
  await flow.findUnread();
  assert.deepEqual(calls.map(c => c.data.offset), [0, 4, 8, 12, 16, 20]);
});

test("a roster search pins the selected reviewer through an empty page", async () => {
  const match = sentSummary(8, reviewer, true);
  const { flow, calls } = configured({ listed: true }, sentSummary(0), { ...empty(4), box: "outbox" }, match);
  await viewList(flow, "outbox");
  await flow.findUnread();
  assert.deepEqual(flow.state, { phase: "conversations", page: match, reviewer_id: reviewer, foundUnread: true });
  assert.deepEqual(calls.map(c => c.data), [0, 4, 8].map(offset => ({
    schema_version: 1, box: "outbox", reviewer_id: reviewer, offset,
  })));
});

test("wrong peers, extra fields, wrong offsets and invalid continuation stop a search without showing a partial page", async () => {
  for (const [initial, invalid, listed] of [
    [sentSummary(0), sentSummary(4, id(31), true), true],
    [sentSummary(0), sentSummary(4, id(31), true), false],
    [summary(0), summary(4, { entry: { ...entry, owner_id: id(99) }, unread: true })],
    [summary(0), summary(4, { text: "private" })],
    [summary(0), { ...empty(4), next_offset: 12 }],
    [summary(0), { ...empty(4), next_offset: 256 }],
    [summary(0), empty(8)],
    [summary(0), sentSummary(4)],
    [summary(0), null],
  ]) {
    const { flow, calls } = configured({ listed }, initial, invalid, listing(8));
    await viewList(flow, initial.box);
    await flow.findUnread();
    await flow.sync();
    assert.deepEqual(flow.state, { phase: "error", notice: "conversationsFailed" });
    assert.equal(calls.length, 2);
  }
});

test("no search is possible off the live list, on a disabled host, or without a next page", async () => {
  const single = { ...listing(), next_offset: null };
  const { flow, calls } = setup(single, page(1, 1));
  await flow.findUnread();
  await viewList(flow);
  await flow.findUnread();
  assert.deepEqual(flow.state, { phase: "conversations", page: single });
  await flow.openThread(single.items[0]);
  await flow.findUnread();
  assert.equal(flow.state.phase, "thread");
  assert.equal(calls.length, 2);
  const disabled = configured({ live: false }, listing());
  disabled.flow.showActivity();
  await disabled.flow.activity(box);
  await disabled.flow.findUnread();
  assert.equal(disabled.flow.state.phase, "activity");
  assert.equal(disabled.calls.length, 1);
});

test("search retires a poll, ignores duplicate starts and cannot continue after clearing and reopening", async () => {
  const poll = Promise.withResolvers(), scan = Promise.withResolvers();
  const { flow, calls } = setup(summary(0), poll.promise, scan.promise, listing());
  await viewList(flow);
  const polling = flow.sync();
  const pending = flow.findUnread();
  assert.equal(calls[1].signal.aborted, true);
  await flow.findUnread();
  await flow.conversations(box, "next");
  await flow.sync();
  poll.resolve(listing());
  await polling;
  assert.equal(flow.state.finding, true);
  assert.equal(calls.length, 3);
  flow.clear();
  assert.equal(calls[2].signal.aborted, true);
  await viewList(flow);
  scan.resolve(empty(4));
  await pending;
  assert.deepEqual(flow.state, { phase: "conversations", page: listing() });
  assert.deepEqual(calls.map(c => c.data.offset), [0, 0, 4, 0]);
});

test("a single search deadline stops a stalled read even if the transport ignores cancellation", async t => {
  const waiting = Promise.withResolvers(), started = Promise.withResolvers();
  const calls = [];
  const flow = receiptFlow({ live: true, messages: true, threads: true, send: async (action, data, signal) => {
    calls.push({ action, data, signal });
    if (data.offset === 0) return listing();
    if (data.offset === 4) return empty(4);
    started.resolve();
    return waiting.promise;
  } });
  await viewList(flow);
  let expire;
  const timer = t.mock.method(globalThis, "setTimeout", callback => { expire = callback; });
  const pending = flow.findUnread();
  await started.promise;
  assert.equal(timer.mock.callCount(), 1);
  expire();
  await pending;
  assert.equal(calls[2].signal.aborted, true);
  assert.deepEqual(flow.state, { phase: "error", notice: "conversationsFailed" });
  waiting.resolve(empty(8));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 3);
  assert.equal(flow.state.phase, "error");
});

test("the last legal page can be searched but its continuation cannot exceed the offset limit", async () => {
  const pages = Array.from({ length: 63 }, (_, i) => empty(i * 4));
  for (const next_offset of [null, 256]) {
    const last = { ...summary(252, { unread: true }), next_offset };
    const { flow, calls } = setup(...pages, last);
    await viewList(flow);
    for (let i = 0; i < 62; i++) await flow.conversations(box, "next");
    await flow.findUnread();
    assert.equal(calls.at(-1).data.offset, 252);
    assert.equal(calls.length, 64);
    if (next_offset === null) assert.deepEqual(flow.state, { phase: "conversations", page: last, foundUnread: true });
    else assert.deepEqual(flow.state, { phase: "error", notice: "conversationsFailed" });
  }
});

test("a pending search validates against the original request even if the transport changes its copy", async () => {
  const flow = receiptFlow({ live: true, messages: true, threads: true, send: async (action, data) => {
    if (data.offset === 0) return listing();
    data.offset = 8;
    return listing(8);
  } });
  await viewList(flow);
  await flow.findUnread();
  assert.deepEqual(flow.state, { phase: "error", notice: "conversationsFailed" });
});
