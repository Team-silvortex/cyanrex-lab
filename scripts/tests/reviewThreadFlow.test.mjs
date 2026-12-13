import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { receiptFlow } from "../../engine/src/platform_http/review/ui/receipt-flow.js";

test("the platform browser job runs the thread UI suite", async () => {
  const ci = await readFile(new URL("../test-platform-browser-ci.sh", import.meta.url), "utf8");
  assert.match(ci, /^node --test scripts\/tests\/reviewThread\.browser\.mjs$/m);
});

const id = n => "00000000-0000-4000-8000-00000000000" + n;
const selector = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const task = { ...selector, task_id: id(2), task_revision: 3, title: "Minutes" };
const received = { ...task, owner_id: id(3), review_state: "read_only" };
const sent = { ...task, reviewer_id: id(4), review_state: "commented" };
const incoming = { kind: "active", entry: received, issued_at: "2026-12-13T01:00:00Z",
  reviewed_at: null, accepted_at: null, unread: true };
const outgoing = { ...incoming, entry: sent, reviewed_at: "2026-12-13T02:00:00Z" };
const revoked = { kind: "revoked", delegation_id: id(5), delegation_revision: 2, reviewer_id: id(4) };
const page = (box, items, offset = 0, next_offset = null) => ({ schema_version: 1, box, offset, items, next_offset });
const reply = (item, box = "inbox") => ({ schema_version: 1, box, item });
function setup(replies, { listed = false, threads = true, messages = false } = {}) {
  const calls = [];
  const flow = receiptFlow({ listed, threads, messages, send: async (action, data, signal, work, roster, enabled) => {
    calls.push([action, data, work, roster, enabled]);
    return replies.shift()?.(signal);
  } });
  flow.showActivity();
  return { flow, calls };
}

test("personal unread changes only after an explicit mark bound to the current thread snapshot", async () => {
  const seen = { ...incoming, unread: false };
  const { flow, calls } = setup([() => page("inbox", [incoming]), () => reply(incoming), () => reply(seen)]);
  await flow.activity("inbox");
  await flow.markRead(incoming);
  await flow.openThread({ ...incoming });
  assert.equal(calls.length, 1);
  await flow.openThread(incoming);
  assert.deepEqual(flow.state, { phase: "thread", box: "inbox", thread: incoming });
  assert.equal(flow.returnBox, "activity");
  assert.equal(calls.length, 2);
  await flow.markRead({ ...incoming });
  const current = flow.state.thread;
  const pending = flow.markRead(current);
  assert.equal(flow.state.phase, "marking");
  assert.equal(flow.returnBox, undefined);
  await flow.markRead(current);
  await pending;
  assert.deepEqual(flow.state, { phase: "thread", box: "inbox", thread: seen });
  await flow.markRead(flow.state.thread);
  assert.deepEqual(calls, [
    ["activity", { schema_version: 1, box: "inbox", offset: 0 }, undefined, false, true],
    ["thread", { ...selector, box: "inbox" }, incoming, false, true],
    ["mark-read", { ...selector, box: "inbox", message: "share", confirm: true }, incoming, false, true],
  ]);
});

test("a roster thread retains its exact activity page, never passing the selected reviewer to thread commands", async () => {
  const { flow, calls } = setup([
    () => page("outbox", [revoked], 0, 4), () => page("outbox", [outgoing], 4),
    () => reply(outgoing, "outbox"), () => reply({ ...outgoing, unread: false }, "outbox"),
    () => page("outbox", [], 4),
  ], { listed: true });
  await flow.activity("outbox");
  await flow.openOutbox(sent.reviewer_id);
  await flow.openThread(revoked);
  await flow.activity("outbox", "next");
  await flow.openThread(outgoing);
  assert.equal(flow.state.reviewer_id, sent.reviewer_id);
  await flow.markRead(flow.state.thread);
  await flow.returnToList();
  assert.deepEqual(flow.state, { phase: "activity", reviewer_id: sent.reviewer_id, page: page("outbox", [], 4) });
  const load = offset => ["activity", { schema_version: 1, box: "outbox", offset, reviewer_id: sent.reviewer_id }];
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [
    load(0), load(4), ["thread", { ...selector, box: "outbox" }],
    ["mark-read", { ...selector, box: "outbox", message: "review", confirm: true }], load(4),
  ]);
  assert.ok(calls.every(call => call[3] && call[4]));
});

test("only a current received message opens work or an opinion, without acknowledging it", async () => {
  for (const [box, item, action, detail] of [
    ["inbox", incoming, "open", received],
    ["outbox", outgoing, "opinion", { ...sent, verdict: "commented" }],
  ]) {
    const { flow, calls } = setup([() => page(box, [item]), () => reply(item, box),
      () => detail, () => page(box, [item])]);
    await flow.activity(box);
    await flow.openThread(item);
    await flow.select(item); // stale activity row
    assert.equal(flow.state.phase, "thread");
    await flow.select(flow.state.thread);
    assert.equal(flow.state.phase, action === "opinion" ? "opinion" : "read_only");
    assert.equal(flow.returnBox, "activity");
    await flow.returnToList();
    assert.equal(flow.state.page.items[0].unread, true);
    assert.deepEqual(calls.map(call => call[0]), ["activity", "thread", action, "activity"]);
  }
});

test("a disabled host cannot open or mark a thread even if a stale button is invoked", async () => {
  const { flow, calls } = setup([() => page("inbox", [incoming])], { threads: false });
  await flow.activity("inbox");
  await flow.openThread(incoming);
  await flow.markRead(incoming);
  assert.deepEqual(calls.map(([action]) => action), ["activity"]);
});

test("stale controls cannot acknowledge a new opening of the same thread", async () => {
  const opening = [() => page("inbox", [incoming]), () => reply(incoming)];
  const { flow, calls } = setup([...opening, ...opening]);
  await flow.activity("inbox");
  await flow.openThread(incoming);
  const first = flow.state.thread;
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.entry));
  await flow.returnToList();
  await flow.openThread(incoming);
  assert.notEqual(flow.state.thread, first);
  await flow.markRead(first);
  assert.ok(flow.state.thread.unread);
  assert.deepEqual(calls.map(([action]) => action), ["activity", "thread", "activity", "thread"]);
});

test("clearing a pending read or acknowledgement discards late replies", async () => {
  for (const mark of [false, true]) {
    let signal;
    const deferred = Promise.withResolvers();
    const { flow } = setup([() => page("inbox", [incoming]), ...(mark ? [() => reply(incoming)] : []),
      active => { signal = active; return deferred.promise; }]);
    await flow.activity("inbox");
    if (mark) await flow.openThread(incoming);
    const late = mark ? flow.markRead(flow.state.thread) : flow.openThread(incoming);
    flow.clear();
    assert.ok(signal.aborted);
    deferred.resolve(reply({ ...incoming, unread: false }));
    await late;
    assert.deepEqual(flow.state, { phase: "draft" });
    assert.equal(flow.returnBox, undefined);
  }
});

test("a failed read drops the summary and an unconfirmed mark stays unknown without retry", async () => {
  for (const mark of [false, true]) {
    for (const failure of [() => { throw new Error("PRIVATE"); }, () => reply({ ...incoming, entry: sent })]) {
      const { flow, calls } = setup([() => page("inbox", [incoming]), ...(mark ? [() => reply(incoming)] : []), failure]);
      await flow.activity("inbox");
      await flow.openThread(incoming);
      if (mark) await flow.markRead(flow.state.thread);
      assert.deepEqual(flow.state, { phase: "error", notice: mark ? "markUnknown" : "threadFailed" });
      await flow.markRead(incoming);
      await flow.returnToList();
      await flow.check();
      assert.equal(calls.length, mark ? 3 : 2);
    }
  }
});

const active = { ...incoming, text_unread: true };
const firstText = { sequence: 1, message_id: id(5), own: false, text: "?", sent_at: incoming.issued_at, unread: true };
const receivedTexts = messages => ({ ...reply(active), messages });
const opening = () => [() => page("inbox", [active]), () => receivedTexts([firstText])];
async function dialogue(replies) {
  const ui = setup([...opening(), ...replies], { messages: true });
  await ui.flow.activity("inbox");
  await ui.flow.openThread(active);
  return ui;
}

test("a new send is explicit, uses a fresh id and never marks a message as read", async () => {
  const pending = Promise.withResolvers();
  const { flow, calls } = await dialogue([() => pending.promise]);
  const { thread, messages } = flow.state;
  assert.ok(Object.isFrozen(messages) && Object.isFrozen(messages[0]));
  for (const invalid of ["", "\n \t", "🙂".repeat(501), "hi\u000b", "abc\ud800"]) {
    await flow.sendMessage(thread, invalid);
  }
  await flow.sendMessage({ ...thread }, "stale");
  assert.equal(calls.length, 2);
  const text = "  你好\n🙂 ";
  const sending = flow.sendMessage(thread, text);
  assert.equal(flow.state.phase, "sendingMessage");
  await flow.sendMessage(thread, text);
  await flow.markMessagesRead(thread);
  await flow.refreshThread(thread);
  assert.equal(calls.length, 3);
  const message_id = calls.at(-1)[1].message_id;
  assert.match(message_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(calls.at(-1).slice(0, 2), ["send-message", { ...selector, box: "inbox", message_id, text, confirm: true }]);
  pending.resolve(receivedTexts([firstText, { ...firstText, sequence: 2, message_id, own: true, text, unread: false }]));
  await sending;
  assert.deepEqual(flow.state.thread, active);
  assert.equal(flow.state.messages[1].text, text);
  await flow.sendMessage(thread, text);
  await flow.markMessagesRead(thread);
  assert.equal(calls.length, 3);
});

test("mark text through the last visible incoming sequence, leaving later replies and system events unread", async () => {
  const mine = { ...firstText, sequence: 2, message_id: id(6), own: true, unread: false };
  const next = { ...firstText, sequence: 3, message_id: id(7) };
  const read = { ...firstText, unread: false };
  const { flow, calls } = await dialogue([() => receivedTexts([firstText, mine]), () => receivedTexts([read, mine, next]),
    () => ({ ...reply({ ...active, text_unread: false }), messages: [read, mine, { ...next, unread: false }] })]);
  const initial = flow.state.thread;
  await flow.refreshThread(initial);
  await flow.markMessagesRead(initial);
  await flow.markMessagesRead(flow.state.thread);
  assert.deepEqual(flow.state.thread, active);
  assert.deepEqual(flow.state.messages, [read, mine, next]);
  await flow.markMessagesRead(flow.state.thread);
  await flow.markMessagesRead(flow.state.thread);
  assert.equal(flow.state.thread.text_unread, false);
  assert.equal(flow.state.thread.unread, true);
  const query = { ...selector, box: "inbox" };
  assert.deepEqual(calls.slice(2).map(call => call.slice(0, 2)), [["thread", query],
    ["mark-messages-read", { ...query, through: 1, confirm: true }],
    ["mark-messages-read", { ...query, through: 3, confirm: true }]]);
});

test("disabled hosts, stale sends, lost replies and unconfirmed acknowledgements cannot trigger replay", async () => {
  const disabled = setup([() => page("inbox", [incoming]), () => reply(incoming)]);
  await disabled.flow.activity("inbox");
  await disabled.flow.openThread(incoming);
  const act = (flow, method) => flow[method](flow.state.thread, "PRIVATE");
  for (const [method, notice] of [["sendMessage", "messageUnknown"], ["markMessagesRead", "markUnknown"],
    ["refreshThread", "threadFailed"]]) {
    await act(disabled.flow, method);
    for (const result of [() => { throw new Error("PRIVATE"); }, () => receivedTexts([{ ...firstText, text: "other" }])]) {
      const { flow, calls } = await dialogue([result]);
      await act(flow, method);
      assert.deepEqual(flow.state, { phase: "error", notice });
      await act(flow, method);
      await flow.check();
      assert.equal(calls.length, 3);
    }
    const pending = Promise.withResolvers();
    const { flow } = await dialogue([() => pending.promise]);
    const request = act(flow, method);
    flow.clear();
    pending.resolve(receivedTexts([firstText]));
    await request;
    assert.deepEqual(flow.state, { phase: "draft" });
  }
  assert.equal(disabled.calls.length, 2);
});
