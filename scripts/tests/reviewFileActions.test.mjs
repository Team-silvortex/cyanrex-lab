import assert from "node:assert/strict";
import test from "node:test";
import { fileActions } from "../../engine/src/platform_http/review/ui/file-card.js";

const MiB = 1024 ** 2;
function selected(owner, state, bytes = 1, count = 1) {
  const card = Object.freeze({ entry: { bytes } });
  return Object.freeze({ owner, status: { state }, card, cards: Array(count).fill(card) });
}

test("an owner may offer a snapshot only while the conversation has capacity", () => {
  assert.equal(fileActions({ owner: true, cards: [] }, false).add, true);
  assert.equal(fileActions(selected(true, "snapshot", 1, 15), false).add, true);
  assert.equal(fileActions(selected(true, "snapshot", 1, 16), false).add, false);
  assert.equal(fileActions({ owner: false, cards: [] }, true).add, false);
});

for (const [state, action] of [
  ["snapshot", "attach"], ["reserved", "attach"], ["published", "allow"],
  ["available", "revoke"], ["unavailable", null], ["revoked", null],
]) {
  test("the same card presents distinct original-file actions to sender and recipient · " + state, () => {
    const sender = fileActions(selected(true, state), true);
    const recipient = fileActions(selected(false, state), true);
    for (const key of ["attach", "allow", "revoke"]) {
      assert.equal(sender[key], key === action, key);
      assert.equal(recipient[key], false, key);
    }
    assert.equal(sender.browser, false);
    assert.equal(sender.folder, false);
    assert.equal(recipient.add, false);
    assert.equal(recipient.browser, state === "available");
    assert.equal(recipient.folder, state === "available");
  });
}

test("picker and checkpoint options respect the exact one-block and browser handoff limits", () => {
  for (const bytes of [0, 4 * MiB, 4 * MiB + 1, 32 * MiB, 32 * MiB + 1, 64 * 1024 * MiB]) {
    for (const picker of [true, false]) {
      const options = fileActions(selected(false, "available", bytes), picker);
      assert.equal(options.browser, bytes <= 32 * MiB);
      assert.equal(options.folder, picker);
      assert.equal(options.keepProgress, picker && bytes > 4 * MiB);
      assert.equal(options.needsPicker, !picker && bytes > 32 * MiB);
    }
  }
});

test("missing selection or unknown participant does not suggest an original transfer", () => {
  for (const session of [{ owner: false, status: { state: "available" }, cards: [] },
    selected(undefined, "available"), selected(null, "published")]) {
    assert.ok(Object.values(fileActions(session, true)).every(value => value === false));
  }
});
