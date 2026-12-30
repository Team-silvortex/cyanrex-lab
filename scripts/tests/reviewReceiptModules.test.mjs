import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as api from "../../engine/src/platform_http/review/ui/receipt-api.js";

const root = new URL("../../engine/src/platform_http/review/ui/", import.meta.url);
const first = { schema_version: 1, offset: 0 };

test("receipt flows still have one public API for work, activity and thread operations", () => {
  for (const key of ["checkedConversations", "checkedMessagePage", "checkedThread", "decision",
    "inputBytes", "listedReceipt", "listedVerdict", "parseReceipt", "request", "submission", "validMessage"]) {
    assert.equal(typeof api[key], "function", key);
  }
  assert.deepEqual([api.reviewPageSize, api.messageLimit, api.messageBytes], [4, 100, 2000]);
});

test("unrecognised operations cannot inherit a route or dispatch before validation", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("private"); });
  for (const action of ["", "__proto__", "constructor", "toString", "open/", ["inbox"], new String("outbox")]) {
    await assert.rejects(api.request(action, first), { message: "Review request failed" });
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("the API rejects a late successful reply after cancellation without a second request", async t => {
  const controller = new AbortController();
  let finish;
  const fetch = t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const pending = api.request("inbox", first, controller.signal);
  assert.equal(fetch.mock.callCount(), 1);
  controller.abort(new Error("private"));
  finish(Response.json({ ...first, items: [], next_offset: null }));
  await assert.rejects(pending, { message: "Review request failed" });
  assert.equal(fetch.mock.callCount(), 1);
});

test("contract checks run locally without UI, browser storage or their own transport", async () => {
  for (const name of ["receipt-work.js", "receipt-activity.js", "receipt-thread.js"]) {
    const file = new URL(name, root);
    const code = await readFile(file, "utf8");
    assert.doesNotMatch(code, /\b(?:fetch|document|window|location|WebSocket|EventSource|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\b|receipt-api\.js/, name);
    await import(file);
  }
});

test("a receipt timeline attributes each event to the correct side without reading the DOM", async () => {
  const { timeline } = await import(new URL("receipt-dom.js", root));
  const item = { kind: "active", entry: { review_state: "accepted" }, issued_at: "a", reviewed_at: "b", accepted_at: "c" };
  assert.deepEqual(timeline(item, true), [
    ["invitedByYou", "a", true], ["reviewerApproved", "b", false], ["acceptedByYou", "c", true],
  ]);
  const received = { ...item, entry: { review_state: "submitted" }, accepted_at: null };
  assert.deepEqual(timeline(received, false), [["invitedYou", "a", false], ["submittedByYou", "b", true]]);
  assert.deepEqual(timeline({ kind: "revoked", issued_at: "a", revoked_at: "d" }, true),
    [["sharedByYou", "a"], ["revokedByYou", "d"]]);
});

test("receipt panels can load in isolation and have no transport or shared flow of their own", async () => {
  for (const name of ["receipt-dom.js", "receipt-mailboxes.js", "receipt-thread-view.js", "receipt-decision-view.js",
    "receipt-comparison.js", "receipt-context.js", "receipt-dates.js"]) {
    const file = new URL(name, root);
    const code = await readFile(file, "utf8");
    assert.doesNotMatch(code, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b|receipt-(?:api|flow)\.js/, name);
    await import(file);
  }
});
