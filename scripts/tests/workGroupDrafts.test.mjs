import assert from "node:assert/strict";
import test from "node:test";
import {
  composeCache, reconcileComposer, settleComposer,
} from "../../engine/src/bin/cyanrex-platform/session_ui/groups/drafts.js";

const room = { group: "project", me: "member-1", audience: 12, mandates: [{ mandate: "one", to: "member-1" }] };
const held = { composer: "minutes", speaker: "one", review: false, hold: "receipt-1" };

for (const [reason, change, speaker] of [
  [undefined, {}, "one"],
  ["delegateChanged", { mandates: [] }, ""],
  ["delegateChanged", { mandates: [{ mandate: "one", to: "another" }] }, ""],
  ["audienceChanged", { audience: 13 }, "one"],
  ["audienceChanged", { audience: 13, mandates: [] }, ""],
]) {
  test(`refresh and re-entry reconcile the same sender, readers and pending receipt: ${JSON.stringify(change)}`, () => {
    const cache = composeCache();
    const next = { ...room, ...change };
    const current = { ...held, "invite-id": "not a message" };
    cache.remember(room, current);
    assert.equal(reconcileComposer(current, room.audience, next), reason);
    const expected = { ...held, speaker, review: Boolean(reason) };
    assert.deepEqual(current, { ...expected, "invite-id": "not a message" });
    assert.deepEqual(cache.take(next), expected);
    assert.deepEqual(cache.take(next), {});
    assert.equal(reconcileComposer(current, next.audience, next), undefined);
    assert.equal(current.review, Boolean(reason), "a second refresh cannot acknowledge a change");
  });
}

test("a cleared composer does not grow a review prompt when membership changes", () => {
  const draft = { composer: "", speaker: "one" };
  assert.equal(reconcileComposer(draft, room.audience, { ...room, audience: 13, mandates: [] }), "delegateChanged");
  assert.deepEqual(draft, { composer: "", speaker: "" });
});

test("settling a receipt touches only the matching message, never a separate form", () => {
  const extras = { "group-name": "meeting", "invite-id": "still typing" };
  for (const accepted of [true, false]) {
    const draft = { ...extras, ...held };
    settleComposer(draft, "another", accepted);
    assert.deepEqual(draft, { ...extras, ...held });
    settleComposer(draft, held.hold, accepted);
    assert.deepEqual(draft, {
      ...extras, composer: accepted ? "" : held.composer, speaker: accepted ? "" : held.speaker, review: !accepted,
    });
    draft.composer = "second message";
    settleComposer(draft, held.hold, true);
    assert.equal(draft.composer, "second message");
  }
});
