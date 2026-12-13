import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../engine/src/platform_http/review/ui/", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");
const js = await read("review.js");
const { buildIntent, createWorkflow, request, labels } = await import(new URL("review.js", root));
const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const pin = n => ({ artifact_id: id(n), revision_id: id(n + 1), sha256: "a".repeat(64) });
const draft = {
  task_id: id(1), task_revision: "4", reviewer_id: id(2), policy_name: "sample.review", policy_version: "2",
  duration: "900", mode: "invite", targets: [pin(9), pin(3)],
};
const preflight = {
  schema_version: 1, task_id: id(1), task_revision: 4, reviewer_id: id(2), policy: { name: "sample.review", version: 2 },
  validity: { not_before: 1000, expires_at: 1900 }, targets: [pin(9), pin(3)],
};
const eligible = { schema_version: 1, eligible: true, task_id: id(1), task_revision: 4, reviewer_id: id(2), policy: preflight.policy };
const grant = { schema_version: 1, delegation_id: id(5), delegation_revision: 1 };

function fixture(send = async () => {}) {
  const calls = [];
  let now = 1000, ids = 0;
  const flow = createWorkflow({
    clock: () => now,
    uuid: () => { ids++; return id(5); },
    send: async (action, data, signal) => { calls.push([action, data]); return send(action, data, signal); },
  });
  return { flow, calls, count: () => ids, expire() { now = 1900; } };
}

test("explicit reviewer lists are owner-only bounded requests with strict, unique public rows", async t => {
  const { loadReviewers } = await import(new URL("reviewers.js", root));
  const item = { reviewer_id: id(2), label: "강사 李" };
  const list = { schema_version: 1, reviewers: [item] };
  let next = list, status = 200;
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(
    typeof next === "string" ? next : JSON.stringify(next), { status, headers: { "content-type": "application/json" } }));
  const { signal } = new AbortController();
  assert.deepEqual(await loadReviewers(signal), [item]);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, "/platform/v1/reviews/reviewers");
  assert.deepEqual(JSON.parse(options.body), { schema_version: 1 });
  assert.equal(options.signal, signal);
  for (const [k, value] of Object.entries({ method: "POST", credentials: "same-origin", mode: "same-origin",
    redirect: "error", cache: "no-store", referrerPolicy: "same-origin" })) assert.equal(options[k], value);
  assert.equal(new Headers(options.headers).get("X-Cyanrex-Platform-Request"), "1");
  assert.equal(new Headers(options.headers).get("Content-Type"), "application/json");
  const eight = Array.from({ length: 8 }, (_, n) => ({ reviewer_id: id(n + 1), label: "名".repeat(21) + n }));
  for (const reviewers of [[], eight]) {
    next = { ...list, reviewers };
    assert.deepEqual(await loadReviewers(signal), reviewers);
  }
  for (next of [
    null, { ...list, schema_version: 2 }, { ...list, total: 1 }, { ...list, reviewers: null },
    JSON.stringify(list).replace("{", '{"schema_version":1,'), " ".repeat(4096) + JSON.stringify(list),
    ...[[...eight, { reviewer_id: id(9), label: "extra" }], [item, { ...item, label: "x" }],
      [item, { ...item, reviewer_id: id(8) }], [{ ...item, reviewer_id: id(0) }], [{ ...item, instance: "private" }],
      ...["", " x", "x　", "a\nb", "名".repeat(22), "\ud800", 1,
        ...Array.from("\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\ufeff",
          char => "a" + char + "b")].map(label => [{ ...item, label }])]
      .map(reviewers => ({ ...list, reviewers })),
  ]) await assert.rejects(loadReviewers(signal), /Reviewer list unavailable/);
  next = list;
  status = 404;
  await assert.rejects(loadReviewers(signal), /Reviewer list unavailable/);
  const count = fetch.mock.callCount();
  await assert.rejects(loadReviewers(AbortSignal.abort()));
  assert.equal(fetch.mock.callCount(), count);
});

test("sharing is explicit, versioned, time-bounded and preserves input order", () => {
  assert.deepEqual(buildIntent(draft, 1000), preflight);
  assert.deepEqual(buildIntent({ ...draft, mode: "share", targets: [] }, 1000).targets, []);
  for (const change of [
    { task_revision: "9007199254740992" }, { task_revision: "01" }, { policy_name: "No" }, { policy_version: "0" },
    { reviewer_id: id(0) }, { task_id: "not-an-id" }, { mode: "submit" }, { duration: "604801" },
    { targets: [pin(1), { ...pin(1), revision_id: id(9) }] }, { targets: [{ ...pin(1), sha256: "A".repeat(64) }] },
    { targets: Array.from({ length: 33 }, (_, i) => pin(i + 1)) },
  ]) assert.throws(() => buildIntent({ ...draft, ...change }, 1000));
});

test("one confirmation writes exactly the inspected intent, revocation needs a second decision", async () => {
  for (const mode of ["invite", "share"]) {
    const selected = { ...draft, mode };
    const f = fixture();
    await f.flow.confirm(selected);
    await Promise.all([f.flow.check(selected), f.flow.check(selected)]);
    assert.deepEqual(f.calls, [["preflight", preflight]]);
    assert.equal(f.count(), 0);
    assert.equal(f.flow.state.phase, "ready");
    await Promise.all([f.flow.confirm(selected), f.flow.confirm(selected)]);
    assert.equal(f.count(), 1);
    assert.deepEqual(f.calls[1], [mode, { ...preflight, delegation_id: id(5) }]);
    assert.deepEqual(f.flow.state.receipt, grant);
    await f.flow.revoke();
    f.flow.askRevoke();
    f.flow.cancel();
    await f.flow.revoke();
    assert.equal(f.calls.length, 2);
    f.flow.askRevoke();
    await Promise.all([f.flow.revoke(), f.flow.revoke()]);
    assert.deepEqual(f.calls[2], ["revoke", { ...grant, confirm: true }]);
    assert.equal(f.calls.length, 3);
    assert.equal(f.flow.state.phase, "revoked");
    assert.equal(f.flow.state.receipt.delegation_revision, 2);
  }
});

test("changing the mode, attachments, validity or the time window loses confirmation", async () => {
  for (const change of [{ reviewer_id: id(8) }, { mode: "share" }, { targets: [...draft.targets].reverse() }, { duration: "3600" }, {}]) {
    const f = fixture();
    await f.flow.check(draft);
    if (!Object.keys(change).length) f.expire();
    await f.flow.confirm({ ...draft, ...change });
    assert.equal(f.count(), 0);
    assert.equal(f.calls.length, 1);
    assert.notEqual(f.flow.state.phase, "ready");
  }
});

test("an abandoned check or a late completion cannot restore a confirmation", async () => {
  let release;
  const f = fixture(() => new Promise(resolve => { release = resolve; }));
  const checking = f.flow.check(draft);
  f.flow.cancel();
  release();
  await checking;
  await f.flow.confirm(draft);
  assert.equal(f.flow.state.phase, "draft");
  assert.equal(f.calls.length, 1);
});

test("a late check cannot displace a different selection or bypass expiry", async () => {
  const pending = [];
  const f = fixture((action, _, signal) => new Promise(resolve => pending.push({ resolve, signal })));
  const first = f.flow.check(draft);
  f.flow.cancel();
  assert.ok(pending[0].signal.aborted);
  const second = f.flow.check({ ...draft, mode: "share", targets: [] });
  pending[0].resolve();
  await first;
  assert.equal(f.flow.state.phase, "checking");
  f.expire();
  pending[1].resolve();
  await second;
  assert.equal(f.flow.state.notice, "expired");
  await f.flow.confirm(draft);
  assert.equal(f.count(), 0);
});

test("clearing a page in flight discards its late receipt without another write", async () => {
  let release;
  const f = fixture(action => action === "invite" ? new Promise(resolve => { release = resolve; }) : undefined);
  await f.flow.check(draft);
  const issue = f.flow.confirm(draft);
  assert.equal(f.flow.state.id, id(5));
  assert.equal(f.flow.state.phase, "issuing");
  f.flow.clear();
  release();
  await issue;
  assert.deepEqual(f.flow.state, { phase: "draft" });
  assert.equal(f.count(), 1);
  assert.equal(f.calls.length, 2);
});

test("unknown issue or revoke keeps the original ID, never retries or reports a receipt for that write", async () => {
  for (const stop of ["invite", "revoke"]) {
    const f = fixture(async action => { if (action === stop) throw new Error("PRIVATE"); });
    await f.flow.check(draft);
    await f.flow.confirm(draft);
    f.flow.askRevoke();
    await f.flow.revoke();
    await f.flow.confirm(draft);
    await f.flow.revoke();
    await f.flow.check(draft);
    assert.equal(f.flow.state.phase, "unknown");
    assert.equal(f.flow.state.id, id(5));
    assert.equal(f.flow.state.receipt, undefined);
    assert.doesNotMatch(JSON.stringify(f.flow.state), /PRIVATE/);
    assert.equal(f.calls.length, stop === "invite" ? 2 : 3);
    f.flow.clear();
    assert.equal(f.flow.state.id, undefined);
  }
});

test("POST uses only the original same-origin endpoint and exact matching bounded JSON receipts", async t => {
  const issue = { ...preflight, delegation_id: id(5) };
  let next;
  const fetch = t.mock.method(globalThis, "fetch", async () => next);
  const json = (data, status = 200) => new Response(typeof data === "string" ? data : JSON.stringify(data),
    { status, headers: { "content-type": "application/json" } });
  next = json(eligible);
  await request("preflight", preflight);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, "/platform/v1/reviews/preflight");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.mode, "same-origin");
  assert.equal(options.redirect, "error");
  assert.equal(options.referrerPolicy, "same-origin");
  assert.equal(options.method, "POST");
  assert.equal(options.cache, "no-store");
  assert.equal(new Headers(options.headers).get("X-Cyanrex-Platform-Request"), "1");
  assert.deepEqual(JSON.parse(options.body), preflight);
  for (next of [
    json({ ...eligible, eligible: false }), json({ ...eligible, reviewer_id: id(7) }),
    json({ ...eligible, policy: { ...eligible.policy, version: 3 } }),
    json({ ...eligible, extra: "PRIVATE" }), json(eligible, 401), new Response(JSON.stringify(eligible)),
    json(JSON.stringify(eligible).replace('{"', '{"eligible":false,"')), json(" ".repeat(4096) + JSON.stringify(eligible)),
  ]) await assert.rejects(request("preflight", preflight));
  next = json(grant, 201);
  await request("invite", issue);
  for (next of [json(grant, 200), json({ ...grant, delegation_id: id(6) }, 201),
    json({ ...grant, delegation_revision: 2 }, 201), json("{}", 503)])
    await assert.rejects(request("share", issue));
  next = json(grant);
  await assert.rejects(request("revoke", { ...grant, confirm: true }));
  next = json({ ...grant, delegation_revision: 2 });
  await request("revoke", { ...grant, confirm: true });
  const before = fetch.mock.callCount();
  await assert.rejects(request("submit", {}));
  assert.equal(fetch.mock.callCount(), before);
});

test("the owner page is self-contained, translated and stores no credentials or receipts", async () => {
  const html = await read("index.html");
  assert.match(html, /src="\/platform\/reviews\/review\.js"/);
  assert.match(html, /href="\/platform\/reviews\/review\.css"/);
  assert.doesNotMatch(html, /<form|type="password"|on(?:click|input|submit)=|https?:\/\//);
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|document\.cookie|localStorage|sessionStorage|indexedDB|console\.|sendBeacon|XMLHttpRequest/);
  for (const [, key] of html.matchAll(/data-t="(\w+)"/g)) assert.ok(labels[key], key);
  assert.deepEqual([...html.matchAll(/<option value="(en|zh-CN|ko|zh-Hant)">/g)].map(m => m[1]),
    ["en", "zh-CN", "ko", "zh-Hant"]);
  for (const row of Object.values(labels)) {
    assert.equal(row.length, 4);
    assert.ok(row.every(label => label.length > 0));
  }
  assert.match(await read("review.css"), /@media/);
});
