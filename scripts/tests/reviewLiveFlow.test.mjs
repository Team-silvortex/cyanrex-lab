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
  const calls = [];
  const flow = receiptFlow({ live: true, threads: true, messages: true, send: async (action, data, signal) => {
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
