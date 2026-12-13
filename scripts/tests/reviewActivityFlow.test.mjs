import assert from "node:assert/strict";
import test from "node:test";
import { receiptFlow } from "../../engine/src/platform_http/review/ui/receipt-flow.js";

const id = n => "00000000-0000-4000-8000-00000000000" + n;
const selector = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const task = { ...selector, task_id: id(2), task_revision: 3 };
const received = { ...task, owner_id: id(3), title: "Minutes", review_state: "submitted" };
const sent = { ...task, reviewer_id: id(4), title: "Minutes", review_state: "accepted" };
const opinion = { ...task, reviewer_id: id(4), verdict: "approved", comment: "Reviewed" };
const active = entry => ({ kind: "active", entry });
const revoked = { kind: "revoked", delegation_id: id(5), delegation_revision: 2, reviewer_id: id(4) };
const page = (box, items, offset = 0, next_offset = null) => ({ schema_version: 1, box, items, offset, next_offset });
const query = (box, offset = 0, extra = {}) => ({ schema_version: 1, box, offset, ...extra });
function setup(replies, listed = false) {
  const calls = [];
  const flow = receiptFlow({ listed, send: async (action, data, signal) => {
    calls.push([action, data]);
    return replies.shift()?.(signal);
  } });
  return { flow, calls };
}

test("activity is opt-in and returning from a submitted review reads the same side afresh", async () => {
  const item = active(received);
  const { flow, calls } = setup([() => page("inbox", [item]), () => received, () => page("inbox", [])], true);
  await flow.activity("inbox");
  flow.showActivity();
  assert.equal(flow.state.phase, "chooseActivity");
  await flow.activity("other");
  assert.deepEqual(calls, []);
  await flow.activity("inbox");
  assert.equal(flow.state.phase, "activity");
  await flow.activity("outbox", "refresh");
  await flow.inbox("refresh");
  await flow.select(item.entry);
  await flow.select({ ...item });
  await flow.select(item);
  assert.equal(flow.state.phase, "submitted");
  assert.equal(flow.returnBox, "activity");
  await flow.returnToList();
  assert.deepEqual(flow.state.page.items, []);
  assert.deepEqual(calls, [["activity", query("inbox")], ["open", selector], ["activity", query("inbox")]]);
});

test("a named activity page pins its reviewer across navigation and cannot authorize a mutation", async () => {
  const a = active(sent), waiting = active({ ...sent, delegation_id: id(6), review_state: "invited" });
  const first = () => page("outbox", [waiting, revoked], 0, 4);
  const next = () => page("outbox", [a], 4);
  const { flow, calls } = setup([first, next, () => opinion, next, first], true);
  flow.showActivity();
  await flow.activity("outbox");
  assert.equal(flow.state.phase, "chooseReviewer");
  await flow.openOutbox("");
  assert.equal(calls.length, 0);
  await flow.openOutbox(sent.reviewer_id);
  for (const item of [waiting, revoked, a]) {
    await flow.select(item);
    flow.askRevoke(item);
    await flow.revoke(item);
  }
  assert.equal(flow.state.phase, "activity");
  await flow.activity("outbox", "next");
  await flow.select(a);
  assert.equal(flow.state.phase, "opinion");
  assert.ok(flow.state.alreadyAccepted);
  flow.prepareAccept();
  await flow.accept();
  await flow.activity("inbox", "return");
  await flow.returnToList();
  await flow.activity("outbox", "prev");
  const load = offset => ["activity", query("outbox", offset, { reviewer_id: id(4) })];
  assert.deepEqual(calls, [load(0), load(4), ["opinion", selector], load(4), load(0)]);
});

test("switching a mailbox to activity starts at zero, drops old data and ignores late replies", async () => {
  const deferred = Promise.withResolvers();
  const { flow, calls } = setup([
    () => ({ items: [sent], offset: 0, next_offset: 4 }),
    () => ({ items: [], offset: 4, next_offset: null }),
    () => page("outbox", [active(sent)]),
    () => deferred.promise,
  ], true);
  await flow.outbox();
  await flow.openOutbox(sent.reviewer_id);
  await flow.outbox("next");
  await flow.activity("outbox");
  assert.equal(flow.state.phase, "activity");
  const late = flow.activity("outbox", "refresh");
  assert.equal(flow.state.page, undefined);
  flow.clear();
  deferred.resolve(page("outbox", [revoked]));
  await late;
  assert.deepEqual(flow.state, { phase: "draft" });
  const action = ["activity", query("outbox", 0, { reviewer_id: id(4) })];
  assert.deepEqual(calls.slice(2), [action, action]);
});

test("returning to a mailbox from activity reloads its first page with the same recipient", async () => {
  const { flow, calls } = setup([
    () => page("outbox", [], 0, 4),
    () => page("outbox", [revoked], 4),
    () => ({ items: [sent], offset: 0, next_offset: null }),
  ], true);
  flow.showActivity();
  await flow.activity("outbox");
  await flow.openOutbox(sent.reviewer_id);
  await flow.activity("outbox", "next");
  await flow.inbox();
  assert.equal(flow.state.phase, "activity");
  await flow.outbox();
  assert.equal(flow.state.phase, "outbox");
  assert.equal(flow.state.reviewer_id, sent.reviewer_id);
  assert.deepEqual(calls.map(([action, data]) => [action, data.offset, data.reviewer_id]), [
    ["activity", 0, id(4)], ["activity", 4, id(4)], ["outbox", 0, id(4)],
  ]);
});

test("a changed review opened from activity shows neither the old summary nor a decision", async () => {
  const item = active(sent);
  const { flow, calls } = setup([() => page("outbox", [item]), () => ({ ...opinion, reviewer_id: id(9) })]);
  flow.showActivity();
  await flow.activity("outbox");
  await flow.select(item);
  assert.deepEqual(flow.state, { phase: "error", notice: "outboxEntryFailed" });
  await flow.returnToList();
  assert.deepEqual(calls.map(([kind]) => kind), ["activity", "opinion"]);
});
