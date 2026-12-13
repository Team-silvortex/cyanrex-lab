import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { decision, inputBytes, parseReceipt, request, submission }
  from "../../engine/src/platform_http/review/ui/receipt-api.js";

const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const receipt = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const policy = { name: "sample.review", version: 2 };
const target = { task_id: id(2), task_revision: 3, policy };
const work = { ...receipt, ...target, owner_id: id(3), title: "会议记录", status: "in_review",
  definition: null, manifest: null, inputs: [], review_state: "invited" };
const keys = { ...receipt, ...target, review_id: id(4), review_revision: 1 };
const text = "  谢谢！\n\t\"next\"\\  ";
const edit = { ...receipt, verdict: "approved", comment: text };
const opinion = { ...keys, reviewer_id: id(5), verdict: "approved", comment: text };
const accepted = { ...keys, accepted_at: "2026-12-12T09:15:31.123456Z" };
const workspace = { authority_id: id(6), workspace_id: id(7) };
const pin = (n, bytes) => ({
  artifact_id: id(n), revision_id: id(n + 1), sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes_base64: Buffer.from(bytes).toString("base64"),
});
const withText = (...contents) => {
  const inputs = contents.map((value, i) => pin(i * 2 + 10, value));
  const payload = inputs.map(({ artifact_id, revision_id, sha256 }, i) => ({
    kind: "text", filename: "Notes " + i + ".txt", language: "plaintext",
    artifact: { artifact_id, revision_id, sha256, workspace },
  }));
  return { ...work, inputs, manifest: { schema_version: 1, title: work.title, payload } };
};
const json = (value, status = 200) => new Response(typeof value === "string" ? value : JSON.stringify(value),
  { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

const first = { schema_version: 1, offset: 0 };
const entry = { ...receipt, task_id: work.task_id, task_revision: work.task_revision, title: work.title,
  owner_id: work.owner_id, review_state: work.review_state };
const inbox = { ...first, next_offset: 4, items: [entry] };
const sent = { ...receipt, task_id: work.task_id, task_revision: work.task_revision, title: work.title,
  reviewer_id: opinion.reviewer_id, review_state: "approved" };
const outbox = { ...first, next_offset: 4, items: [sent] };
const revoke = { ...receipt, confirm: true };
const revoked = { ...receipt, delegation_revision: 2 };
const receivedQuery = { ...first, box: "inbox" };
const sentQuery = { ...first, box: "outbox" };
const activityQuery = { ...sentQuery, reviewer_id: sent.reviewer_id };
const issued = "2026-12-12T09:10:30Z", reviewed = "2026-12-12T09:11:31Z", decided = "2026-12-12T09:15:31Z";
const active = { kind: "active", entry: sent, issued_at: issued, reviewed_at: reviewed, accepted_at: null };
const withdrawn = { kind: "revoked", delegation_id: id(8), delegation_revision: 2,
  reviewer_id: sent.reviewer_id, issued_at: issued, revoked_at: decided };
const activity = { ...sentQuery, next_offset: 4, items: [withdrawn, active] };

test("inbox accepts sparse pages and only aligned offsets", async t => {
  let page = { ...inbox, items: [] };
  const fetch = t.mock.method(globalThis, "fetch", async () => json(page));
  for (const bad of [null, receipt, { offset: 0 }, { ...first, schema_version: 2 }, { ...first, owner_id: id(3) },
    ...[-4, -0, 1, 4.1, 256, null, "4", true].map(offset => ({ ...first, offset }))]) {
    await assert.rejects(request("inbox", bad), /Review request failed/);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await request("inbox", first), page);
  page = { ...inbox, offset: 252, next_offset: null, items: ["invited", "read_only", "submitted", "invited"]
    .map((review_state, i) => ({ ...entry, delegation_id: id(i + 1), review_state })) };
  assert.deepEqual(await request("inbox", { ...first, offset: 252 }), page);
});

test("inbox rejects mismatched pages, duplicates, overfull or overexposed responses", async t => {
  let page;
  t.mock.method(globalThis, "fetch", async () => json(page));
  for (const change of [
    { schema_version: 2 }, { offset: 4, next_offset: 8 }, { next_offset: undefined }, { next_offset: "4" },
    { next_offset: 0 }, { next_offset: 8 }, { total: 1 }, { items: null }, { items: [entry, entry] },
    { items: [entry, { ...entry, delegation_id: id(11), owner_id: id(12) }] },
    { items: [1, 2, 3, 4, 5].map(n => ({ ...entry, delegation_id: id(n) })) },
    ...[{ schema_version: 2 }, { delegation_id: id(0) }, { delegation_revision: 2 }, { title: " " },
      { title: "说".repeat(86) }, { owner_id: null }, { task_id: "x" }, { task_revision: 0 },
      { task_revision: 2 ** 53 }, { review_state: "approved" }, { policy }, { inputs: [] }, { comment: "" },
      { account_instance: id(9) }].map(value => ({ items: [{ ...entry, ...value }] })),
  ]) {
    page = { ...inbox, ...change };
    await assert.rejects(request("inbox", first), /Review request failed/);
  }
  page = { ...inbox, offset: 252, next_offset: 256 };
  await assert.rejects(request("inbox", { ...first, offset: 252 }), /Review request failed/);
});

test("owner pages require one configured recipient and only the six progress states", async t => {
  let page = { ...outbox, items: [] };
  const fetch = t.mock.method(globalThis, "fetch", async () => json(page));
  for (const bad of [receipt, { ...first, reviewer_id: id(7) }, { ...first, offset: 5 }, { ...first, offset: 256 }])
    await assert.rejects(request("outbox", bad), /Review request failed/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await request("outbox", first), page);
  for (const states of [["read_only", "invited", "changes_requested", "commented"], ["approved", "accepted"]]) {
    page = { ...outbox, items: states.map((review_state, i) => ({
      ...sent, delegation_id: id(i + 1), review_state,
    })) };
    assert.deepEqual(await request("outbox", first), page);
    await assert.rejects(request("inbox", first), /Review request failed/);
  }
  for (const change of [
    { offset: 4, next_offset: 8 }, { next_offset: 0 }, { items: [sent, sent] }, { items: [entry] },
    { items: [sent, { ...sent, delegation_id: id(7), reviewer_id: id(8) }] },
    { items: [1, 2, 3, 4, 5].map(n => ({ ...sent, delegation_id: id(n) })) },
    ...[{ reviewer_id: id(0) }, { task_revision: 0 }, { delegation_revision: 2 }, { review_state: "submitted" },
      { review_state: "unknown" }, { owner_id: id(3) }, { policy }, { inputs: [] }, { comment: "signed" },
      { accepted_at: accepted.accepted_at }, { title: "" }].map(value => ({ items: [{ ...sent, ...value }] })),
  ]) {
    page = { ...outbox, ...change };
    await assert.rejects(request("outbox", first), /Review request failed/);
  }
});

test("a selected reviewer can scope only outbox pages and must match every returned item", async t => {
  const query = { ...first, reviewer_id: sent.reviewer_id };
  const listed = (action, body) => request(action, body, undefined, undefined, true);
  let page = outbox;
  const fetch = t.mock.method(globalThis, "fetch", async () => json(page));
  for (const reviewer_id of [null, id(0), "bad", undefined]) {
    await assert.rejects(listed("outbox", { ...query, reviewer_id }));
  }
  await assert.rejects(listed("inbox", query));
  await assert.rejects(listed("outbox", first));
  await assert.rejects(listed("outbox", { ...query, label: "other" }));
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await listed("outbox", query), outbox);
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), query);
  await assert.rejects(listed("outbox", { ...query, reviewer_id: id(9) }));
  page = { ...outbox, items: [] };
  assert.deepEqual(await listed("outbox", query), page);
});

test("activity requires a box and accepts one selected reviewer only for a roster outbox", async t => {
  let page = activity;
  const fetch = t.mock.method(globalThis, "fetch", async () => json(page));
  const listed = query => request("activity", query, undefined, undefined, true);
  for (const bad of [first, activityQuery, { ...sentQuery, box: "all" }, { ...sentQuery, schema_version: 2 },
    { ...receivedQuery, owner_id: entry.owner_id }, { ...sentQuery, offset: 1 }, { ...sentQuery, offset: 256 }])
    await assert.rejects(request("activity", bad));
  for (const bad of [sentQuery, { ...activityQuery, box: "inbox" }, { ...activityQuery, reviewer_id: null },
    { ...activityQuery, reviewer_id: id(0) }, { ...activityQuery, confirm: true }]) await assert.rejects(listed(bad));
  await assert.rejects(request("outbox", sentQuery));
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await listed(activityQuery), activity);
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), activityQuery);
  page = { ...activity, box: "inbox", items: [] };
  assert.deepEqual(await listed(receivedQuery), page);
  page = { ...page, offset: 252, next_offset: null };
  assert.deepEqual(await request("activity", { ...receivedQuery, offset: 252 }), page);
});

test("activity only shows timestamps backed by the visible status and exact entry type", async t => {
  let page;
  t.mock.method(globalThis, "fetch", async () => json(page));
  for (const [query, row, states] of [
    [receivedQuery, entry, ["read_only", "invited", "submitted"]],
    [sentQuery, sent, ["read_only", "invited", "commented", "changes_requested", "approved", "accepted"]],
  ]) {
    for (const review_state of states) {
      const item = { ...active, entry: { ...row, review_state },
        reviewed_at: ["read_only", "invited"].includes(review_state) ? null : reviewed,
        accepted_at: review_state === "accepted" ? decided : null };
      page = { ...query, next_offset: null, items: [item] };
      assert.deepEqual(await request("activity", query), page);
      for (const patch of [
        { reviewed_at: item.reviewed_at ? null : reviewed }, { accepted_at: item.accepted_at ? null : decided },
        { reviewed_at: undefined }, { accepted_at: undefined }, { kind: "unknown" }, { revoked_at: null },
        { entry: { ...item.entry, comment: "PRIVATE" } }, { entry: { ...item.entry, delegation_revision: 2 } },
      ]) {
        page.items = [{ ...item, ...patch }];
        await assert.rejects(request("activity", query), { message: "Review request failed" });
      }
    }
  }
  page = { ...receivedQuery, next_offset: null, items: [withdrawn] };
  await assert.rejects(request("activity", receivedQuery));
});

test("activity is bounded, scoped to one peer, and never includes task details for revoked shares", async t => {
  let page;
  const fetch = t.mock.method(globalThis, "fetch", async () => json(page));
  let requests = 0;
  for (const patch of [
    { schema_version: 2 }, { box: "inbox" }, { box: undefined }, { offset: 4 }, { next_offset: 8 },
    { items: null }, { reviewer_id: sent.reviewer_id }, { items: [active, active] },
    { items: [{ ...withdrawn, delegation_id: sent.delegation_id }, active] },
    { items: [withdrawn, { ...active, entry: { ...sent, reviewer_id: id(9) } }] },
    { items: [1, 2, 3, 4, 5].map(n => ({ ...withdrawn, delegation_id: id(n) })) },
    ...[{ task_id: sent.task_id }, { title: "PRIVATE" }, { entry: sent }, { reviewed_at: reviewed },
      { reviewer_id: id(0) }, { delegation_id: id(0) }, { delegation_revision: 1 }, { issued_at: undefined },
      { revoked_at: null }].map(change => ({ items: [{ ...withdrawn, ...change }] })),
  ]) {
    page = { ...activity, ...patch };
    await assert.rejects(request("activity", sentQuery), { message: "Review request failed" });
    assert.equal(fetch.mock.callCount(), ++requests);
  }
  for (const item of [active, withdrawn]) {
    page = { ...activity, items: [item] };
    await assert.rejects(request("activity", { ...activityQuery, reviewer_id: id(9) }, undefined, undefined, true));
  }
});

test("activity validates UTC seconds and sorts by the latest visible timestamp with ascending ID ties", async t => {
  let page = { ...activity };
  t.mock.method(globalThis, "fetch", async () => json(page));
  const recorded = { ...active, entry: { ...sent, review_state: "accepted" }, accepted_at: decided };
  page.items = [recorded, withdrawn];
  assert.deepEqual(await request("activity", sentQuery), page);
  for (const items of [
    [withdrawn, recorded], [active, withdrawn], [{ ...active, issued_at: decided }],
    [{ ...recorded, accepted_at: issued }], [{ ...withdrawn, issued_at: decided, revoked_at: reviewed }],
    ...[null, 0, "2026-02-29T10:00:00Z", "2026-10-01T24:00:00Z", "1969-12-31T23:59:59Z",
      "2026-12-12T09:10:29+00:00", "2026-12-12T09:10:29.000Z"].map(issued_at => [{ ...active, issued_at }]),
    [{ ...active, reviewed_at: accepted.accepted_at }], [{ ...recorded, accepted_at: "PRIVATE" }],
    [{ ...withdrawn, revoked_at: "2026-12-12T10:63:45Z" }],
  ]) {
    page.items = items;
    await assert.rejects(request("activity", sentQuery), { message: "Review request failed" });
  }
});

test("only the three exact receipt fields are accepted from owner page or compact JSON", () => {
  const serialized = JSON.stringify(receipt);
  assert.deepEqual(parseReceipt("\r\n " + JSON.stringify(receipt, null, 2) + " "), receipt);
  assert.deepEqual(parseReceipt(serialized), receipt);
  for (const bad of [
    "", "null", "[]", " ".repeat(5000) + serialized, JSON.stringify({ ...receipt, confirm: true }),
    serialized.replace("{", '{"schema_version":2,'), serialized.replace("{", '{"\\u0073chema_version":1,'),
    serialized.replace("1}", "1.0000000000000001}"), serialized.replace("1}", "1e0}"),
    ...[0, true, null, "1", 1.1, Number.MAX_SAFE_INTEGER + 1].map(delegation_revision =>
      JSON.stringify({ ...receipt, delegation_revision })),
    ...[id(0), "invalid", id("A"), 1].map(delegation_id => JSON.stringify({ ...receipt, delegation_id })),
  ]) assert.throws(() => parseReceipt(bad));
});

test("review comments follow the engine UTF-8 byte, scalar and control bounds", () => {
  assert.deepEqual(submission(receipt, "approved", text), edit);
  assert.equal(submission(receipt, "approved", "").comment, "");
  for (const verdict of ["changes_requested", "commented"]) {
    assert.equal(submission(receipt, verdict, "🙌".repeat(2048)).verdict, verdict);
    for (const comment of ["", " \t\n", "\u3000", "🙌".repeat(2048) + "a", "bad\r", "x\u0080", "\ud800", []])
      assert.throws(() => submission(receipt, verdict, comment));
  }
  assert.throws(() => submission(receipt, "approve", "ok"));
  assert.throws(() => submission({ ...receipt, extra: true }, "approved", "ok"));
  assert.deepEqual(decision(opinion), keys);
  for (const change of [{ verdict: "commented" }, { task_revision: 0 }, { reviewer_id: id(0) }, { confirm: true }])
    assert.throws(() => decision({ ...opinion, ...change }));
});

test("nine explicit same-origin actions use only the fields of their own wire contract", async t => {
  let next;
  const fetch = t.mock.method(globalThis, "fetch", async () => json(next));
  const { signal } = new AbortController();
  for (const [action, data, result, expected] of [
    ["inbox", first, inbox], ["outbox", first, outbox], ["activity", sentQuery, activity],
    ["open", receipt, work], ["submit", edit, opinion, work], ["opinion", receipt, opinion],
    ["accept", { ...keys, confirm: true }, accepted], ["acceptance", keys, accepted],
    ["revoke", revoke, revoked, sent],
  ]) {
    next = result;
    assert.deepEqual(await request(action, data, signal, expected), result);
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, "/platform/v1/reviews/" + action);
    assert.deepEqual(JSON.parse(options.body), data);
    for (const [k, v] of Object.entries({ signal, method: "POST", cache: "no-store", mode: "same-origin",
      credentials: "same-origin", redirect: "error", referrerPolicy: "same-origin" })) assert.equal(options[k], v);
    const headers = new Headers(options.headers);
    assert.equal(headers.get("X-Cyanrex-Platform-Request"), "1");
    assert.equal(headers.get("content-type"), "application/json");
  }
  for (const [action, data, expected] of [
    ["open", edit], ["submit", edit], ["submit", edit, { ...work, delegation_id: id(900) }],
    ...["submitted", "read_only"].map(review_state => ["submit", edit, { ...work, review_state }]),
    ["submit", { ...edit, comment: "bad\r" }, work], ["accept", keys], ["accept", { ...keys, confirm: false }],
    ["acceptance", { ...keys, confirm: true }], ["acceptance", { ...keys, confirm: undefined }],
    ["accept", { ...opinion, confirm: true }],
    ["opinion", { ...receipt, task_id: work.task_id }], ["revoke", receipt], ["../other", receipt],
  ]) await assert.rejects(request(action, data, signal, expected));
  assert.equal(fetch.mock.callCount(), 9);
});

test("revocation requires an exact active outbox entry and literal confirmation before dispatch", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => json(revoked));
  for (const row of [undefined, entry, receipt, work, opinion,
    ...[{ schema_version: 2 }, { delegation_id: id(40) }, { delegation_revision: 2 }, { reviewer_id: id(0) },
      { task_revision: 0 }, { title: "" }, { review_state: "submitted" }, { owner_id: id(12) }]
      .map(change => ({ ...sent, ...change }))]) {
    await assert.rejects(request("revoke", revoke, undefined, row), /Review request failed/);
  }
  for (const data of [receipt, { ...revoke, reviewer_id: sent.reviewer_id }, { ...revoke, task_id: sent.task_id },
    ...[false, undefined, "true", 1, null].map(confirm => ({ ...receipt, confirm }))]) {
    await assert.rejects(request("revoke", data, undefined, sent, true), /Review request failed/);
  }
  await assert.rejects(request("revoke", { ...revoke, delegation_revision: 2 }, undefined,
    { ...sent, delegation_revision: 2 }));
  assert.equal(fetch.mock.callCount(), 0);
  for (const review_state of ["read_only", "invited", "changes_requested", "commented", "approved", "accepted"]) {
    assert.deepEqual(await request("revoke", revoke, undefined, { ...sent, review_state }, true), revoked);
    assert.deepEqual(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body), revoke);
  }
  assert.equal(fetch.mock.callCount(), 6);
});

test("revocation accepts only the next revision of the same receipt without retry or error detail", async t => {
  let next, sends = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => next);
  for (next of [json(receipt), json({ ...revoked, delegation_revision: 3 }), json({ ...revoked, schema_version: 2 }),
    json({ ...revoked, delegation_id: id(19) }), json({ ...revoked, confirm: true }), json({ ...revoked, title: "PRIVATE" }),
    json(JSON.stringify(revoked).replace("{", '{"delegation_revision":1,')), json(revoked, 201), json("PRIVATE", 503)]) {
    await assert.rejects(request("revoke", revoke, undefined, sent), { message: "Review request failed" });
    assert.equal(fetch.mock.callCount(), ++sends);
  }
});

test("open checks exact ordered text and binary contents and supports catalog definitions", async t => {
  const reference = { package: { name: "sample.docs", version: 1 }, name: "sample.docs.report", version: 3 };
  const definition = { schema_version: 1, reference, title: "Report", summary: "<img>",
    evidence_schema: null, assessment_policy: null };
  const binary = Buffer.from([0, 255, 3]);
  const input = pin(8, binary);
  assert.deepEqual(inputBytes(input), Uint8Array.from(binary));
  let next;
  t.mock.method(globalThis, "fetch", async () => json(next));
  for (next of [
    { ...work, review_state: "read_only", policy: null }, { ...work, review_state: "submitted" },
    { ...work, inputs: [input] }, { ...work, definition }, withText(""), withText("<script>\r\n가", "🪴"),
    withText("z".repeat(256 * 1024)), { ...work, inputs: [pin(8, Buffer.alloc(1024 * 1024))] },
  ]) assert.deepEqual(await request("open", receipt), next);
  const pair = withText("first", "second");
  const wrongWorkspace = structuredClone(pair);
  wrongWorkspace.manifest.payload[1].artifact.workspace = { ...workspace, authority_id: id(99) };
  for (next of [
    wrongWorkspace, { ...pair, inputs: pair.inputs.toReversed() },
    { ...pair, title: "replacement" }, { ...pair, inputs: [pair.inputs[0]] },
    { ...work, review_state: "read_only" }, { ...work, policy: null }, { ...work, review_state: "other" },
    { ...work, owner_id: id(0) }, { ...work, status: "accepted" }, { ...work, extra: true },
    { ...work, definition: { ...definition, assessment_policy: policy } },
    { ...work, definition: { ...definition, reference: { ...reference, name: "other.report" } } },
    { ...work, inputs: [input, input] }, { ...work, inputs: [{ ...input, bytes_base64: "MTIz" }] },
    { ...work, inputs: [{ ...input, bytes_base64: "AP8D\n" }] },
    { ...work, inputs: [pin(8, Buffer.alloc(1024 * 1024 + 1))] },
    withText(binary), withText("a\u0000b"), withText("z".repeat(256 * 1024 + 1)),
    withText(...Array(33).fill("text")),
  ]) await assert.rejects(request("open", receipt));
});

test("reject mismatched receipts and malformed replies without redispatch or error detail", async t => {
  let next, sends = 0;
  const fetch = t.mock.method(globalThis, "fetch", async () => next);
  const raw = JSON.stringify(opinion);
  for (next of [
    json({ ...opinion, task_revision: 4 }), json({ ...opinion, task_id: id(9) }),
    json({ ...opinion, policy: { ...policy, version: 4 } }), json({ ...opinion, comment: "edited" }),
    json({ ...opinion, verdict: "commented" }), json({ ...opinion, delegation_revision: 2 }),
    json(raw.replace("{", '{"comment":"PRIVATE",')), json(raw.replace('3,', '3.0000000000000001,')),
    json({ ...opinion, reviewer_id: "PRIVATE" }), json("PRIVATE", 503), json(opinion, 201),
    json("x".repeat(32768 + 1)), json('{"PRIVATE"'), new Response(raw),
  ]) {
    await assert.rejects(request("submit", edit, undefined, work), e => !e.message.includes("PRIVATE"));
    assert.equal(fetch.mock.callCount(), ++sends);
  }
  for (const patch of [{ review_revision: 7 }, { review_id: id(9) }, { task_id: id(0) },
    { accepted_at: "not a date" }, { accepted_at: "2026-02-29T00:00:00Z" }, { confirm: true }]) {
    next = json({ ...accepted, ...patch });
    await assert.rejects(request("accept", { ...keys, confirm: true }));
    assert.equal(fetch.mock.callCount(), ++sends);
  }
  next = json({ ...opinion, delegation_id: id(42) });
  await assert.rejects(request("opinion", receipt));
  assert.equal(fetch.mock.callCount(), ++sends);
});

test("single bounded read handles split UTF-8, rejects invalid bytes and cancels an oversized reply", async t => {
  const bytes = Buffer.from(JSON.stringify(opinion));
  const offset = bytes.indexOf("谢") + 1;
  let next, cancelled = 0;
  const reply = (chunks, close = true) => new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (close) controller.close();
    },
    cancel() { cancelled++; },
  }), { headers: { "content-type": "application/json" } });
  const fetch = t.mock.method(globalThis, "fetch", async () => next);
  next = reply([bytes.subarray(0, offset), bytes.subarray(offset)]);
  assert.deepEqual(await request("opinion", receipt), opinion);
  next = reply([bytes.subarray(0, offset), Buffer.from([255]), bytes.subarray(offset + 1)], false);
  await assert.rejects(request("opinion", receipt));
  assert.equal(cancelled, 1);
  next = reply([Buffer.alloc(32768), Buffer.alloc(1)], false);
  await assert.rejects(request("opinion", receipt));
  assert.equal(cancelled, 2);
  assert.equal(fetch.mock.callCount(), 3);
});

test("submit pins the original selection, task and edit during a pending request", async t => {
  const current = structuredClone(work);
  const sent = structuredClone(edit);
  const controller = new AbortController();
  let resolve;
  const fetch = t.mock.method(globalThis, "fetch", () => new Promise(done => { resolve = done; }));
  const pending = request("submit", sent, controller.signal, current);
  current.policy.version++;
  sent.comment = "changed";
  resolve(json(opinion));
  assert.deepEqual(await pending, opinion);
  const cancelled = request("open", receipt, controller.signal);
  controller.abort();
  resolve(json(work));
  await assert.rejects(cancelled);
  await assert.rejects(request("open", receipt, controller.signal));
  assert.equal(fetch.mock.callCount(), 2);
});
