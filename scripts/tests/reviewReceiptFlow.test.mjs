import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { receiptScripts, scriptSource } from "./reviewPageAssets.mjs";
import { receiptFlow } from "../../engine/src/platform_http/review/ui/receipt-flow.js";
import { labels } from "../../engine/src/platform_http/review/ui/receipt-labels.js";

const uuid = i => "00000000-0000-4000-8000-00000000000" + i;
const selector = { schema_version: 1, delegation_id: uuid(1), delegation_revision: 1 };
const text = JSON.stringify(selector, null, 2);
const task = { task_id: uuid(2), task_revision: 3, policy: { name: "sample.review", version: 1 } };
const work = { ...selector, ...task, title: "Minutes", owner_id: uuid(3), review_state: "invited",
  inputs: [], definition: null, manifest: null, status: "draft" };
const choice = { ...selector, ...task, review_id: uuid(4), review_revision: 1 };
const opinion = { ...choice, reviewer_id: uuid(5), verdict: "approved", comment: "Signed" };
const accepted = { ...choice, accepted_at: "2026-12-12T09:00:00Z" };
function setup(responses = {}, listed = false) {
  const calls = [];
  const flow = receiptFlow({ listed, send: async (action, data, signal, bound) => {
    calls.push({ action, data, signal, bound });
    if (Object.hasOwn(responses, action)) return responses[action]();
    return { open: work, opinion, submit: opinion, accept: accepted, acceptance: accepted }[action];
  } });
  return { calls, flow };
}

const entry = { ...selector, task_id: work.task_id, task_revision: work.task_revision, title: work.title,
  owner_id: work.owner_id, review_state: work.review_state };
const page = { schema_version: 1, offset: 0, next_offset: 4, items: [entry] };

test("the inbox only loads on demand and only opens an item on the current page", async () => {
  const pages = [page, { ...page, offset: 4, next_offset: null, items: [] }, page, structuredClone(page)];
  const { flow, calls } = setup({ inbox: () => pages.shift() });
  await flow.inbox("next");
  await flow.select(entry);
  assert.equal(calls.length, 0);
  await Promise.all([flow.inbox(), flow.inbox()]);
  assert.equal(flow.state.phase, "inbox");
  await flow.inbox("prev");
  await flow.read("opinion", text);
  flow.preview("approved", "");
  await flow.submit("approved", "");
  await flow.accept();
  await flow.inbox("next");
  assert.deepEqual(flow.state.page.items, []);
  await flow.select(entry);
  await flow.inbox("next");
  await flow.inbox("prev");
  await flow.inbox("refresh");
  await flow.select(entry);
  assert.deepEqual(calls.map(c => c.data), [0, 4, 0, 0].map(offset => ({ schema_version: 1, offset })));
  const [selected] = flow.state.page.items;
  await Promise.all([flow.select(selected), flow.select(selected)]);
  assert.deepEqual(calls.map(c => c.action), ["inbox", "inbox", "inbox", "inbox", "open"]);
  assert.deepEqual(calls.at(-1).data, selector);
  assert.deepEqual(flow.state, { phase: "review", selector, work });
});

test("changed or inaccessible inbox entries cannot reach an editor or trigger a retry", async () => {
  for (const changed of [null, { owner_id: uuid(7) }, { task_id: uuid(8) }, { task_revision: 4 },
    { title: "Changed" }, { review_state: "submitted" }, { delegation_id: uuid(9) }]) {
    const { flow, calls } = setup({ inbox: () => page, open: () => {
      if (!changed) throw new Error("unavailable");
      return { ...work, ...changed };
    } });
    await flow.inbox();
    await flow.select(entry);
    flow.preview("approved", "");
    await flow.submit("approved", "");
    assert.deepEqual(flow.state, { phase: "error", notice: "entryFailed" });
    assert.deepEqual(calls.map(c => c.action), ["inbox", "open"]);
  }
});

test("failed or cancelled inbox refresh discards the old list and any late reply", async () => {
  for (const cancel of [true, false]) {
    const late = Promise.withResolvers();
    let first = true;
    const { flow, calls } = setup({ inbox: () => first ? page : late.promise });
    await flow.inbox();
    first = false;
    const refresh = flow.inbox("refresh");
    assert.equal(flow.state.page, undefined);
    if (cancel) {
      flow.clear();
      assert.ok(calls.at(-1).signal.aborted);
      late.resolve(page);
    } else late.reject(new Error("private"));
    await refresh;
    assert.deepEqual(flow.state, cancel ? { phase: "draft" } : { phase: "error", notice: "inboxFailed" });
    assert.equal(calls.length, 2);
  }
});

const sent = { ...selector, task_id: task.task_id, task_revision: task.task_revision,
  reviewer_id: opinion.reviewer_id, title: work.title, review_state: "approved" };
const outbox = { ...page, items: [sent] };

test("only the owner's current outbox row can open a cancellable revocation", async () => {
  const fresh = structuredClone(outbox);
  const pages = [outbox, fresh];
  const { flow, calls } = setup({ inbox: () => page, outbox: () => pages.shift() });
  await flow.inbox();
  flow.askRevoke(entry);
  await flow.revoke(entry);
  assert.equal(flow.state.phase, "inbox");
  flow.clear();
  await flow.outbox();
  await flow.outbox("refresh");
  flow.askRevoke(sent);
  flow.askRevoke({ ...sent });
  const current = fresh.items[0];
  await flow.revoke(current);
  assert.equal(flow.state.phase, "outbox");
  flow.askRevoke(current);
  assert.equal(flow.state.phase, "confirmRevoke");
  const first = flow.state.revocation;
  assert.deepEqual(first, sent);
  assert.notEqual(first, current);
  assert.ok(Object.isFrozen(first));
  await flow.outbox("next");
  await flow.select(current);
  await flow.returnToList();
  flow.cancelRevoke(first);
  assert.equal(flow.state.phase, "outbox");
  assert.equal(flow.state.page, fresh);
  flow.askRevoke(current);
  await flow.revoke(first);
  flow.cancelRevoke(first);
  assert.equal(flow.state.phase, "confirmRevoke");
  flow.clear();
  await flow.revoke(first);
  assert.deepEqual(flow.state, { phase: "draft" });
  assert.deepEqual(calls.map(c => c.action), ["inbox", "outbox", "outbox"]);
});

test("revocation pins one row, submits once and returns to the same recipient and offset on demand", async () => {
  for (const review_state of ["invited", "read_only", "approved", "commented", "changes_requested", "accepted"]) {
    const selected = { ...sent, review_state, delegation_id: uuid(9) };
    const next = { ...outbox, items: [sent, selected], offset: 4, next_offset: null };
    const pages = [outbox, next, { ...next, items: [sent] }];
    const done = Promise.withResolvers();
    const { flow, calls } = setup({ outbox: () => pages.shift(), revoke: () => done.promise }, true);
    await flow.outbox();
    await flow.openOutbox(sent.reviewer_id);
    await flow.outbox("next");
    flow.askRevoke(selected);
    const target = flow.state.revocation;
    flow.askRevoke(sent);
    selected.delegation_id = sent.delegation_id;
    const pending = flow.revoke(target);
    assert.equal(flow.state.phase, "revoking");
    assert.equal(flow.state.previous, undefined);
    await flow.revoke(target);
    flow.cancelRevoke(target);
    await flow.returnToList();
    assert.equal(flow.state.phase, "revoking");
    assert.equal(calls[2].bound, target);
    assert.deepEqual(calls[2].data, { ...selector, delegation_id: uuid(9), confirm: true });
    done.resolve({ ...selector, delegation_id: uuid(9), delegation_revision: 2 });
    await pending;
    assert.equal(flow.state.phase, "revoked");
    assert.equal(flow.returnBox, "outbox");
    await flow.revoke(target);
    assert.equal(calls.length, 3);
    await flow.returnToList();
    assert.deepEqual(flow.state.page.items, [sent]);
    assert.deepEqual(calls.map(c => c.action), ["outbox", "outbox", "revoke", "outbox"]);
    assert.deepEqual(calls.at(-1).data, { schema_version: 1, offset: 4, reviewer_id: sent.reviewer_id });
  }
});

test("a lost revocation cannot be replayed and a late result cannot revive cleared data", async () => {
  for (const clear of [false, true]) {
    const late = Promise.withResolvers();
    const { flow, calls } = setup({ outbox: () => outbox, revoke: () => late.promise });
    await flow.outbox();
    flow.askRevoke(sent);
    const target = flow.state.revocation;
    const pending = flow.revoke(target);
    if (clear) {
      flow.clear();
      assert.ok(calls[1].signal.aborted);
      late.resolve({ ...selector, delegation_revision: 2 });
    } else late.reject(new Error("private"));
    await pending;
    await flow.revoke(target);
    await flow.check();
    await flow.returnToList();
    assert.equal(flow.returnBox, undefined);
    assert.deepEqual(calls.map(c => c.action), ["outbox", "revoke"]);
    if (clear) assert.deepEqual(flow.state, { phase: "draft" });
    else {
      assert.equal(flow.state.phase, "revokeUnknown");
      assert.equal(flow.state.revocation.delegation_id, sent.delegation_id);
      assert.ok(!JSON.stringify(flow.state).includes("private"));
    }
  }
});

test("listed outboxes pin the chosen reviewer through pagination, refresh and return only", async () => {
  const next = { ...outbox, offset: 4, next_offset: null };
  const pages = [outbox, next, next, next];
  const { flow, calls } = setup({ outbox: () => pages.shift(), inbox: () => page }, true);
  await flow.outbox();
  assert.equal(flow.state.phase, "chooseReviewer");
  await flow.openOutbox("");
  await flow.outbox("next");
  assert.deepEqual(calls, []);
  await flow.openOutbox(sent.reviewer_id);
  await flow.outbox("next");
  await flow.outbox("refresh");
  await flow.select(sent);
  await flow.returnToList();
  flow.clear();
  await flow.inbox();
  assert.deepEqual(calls.map(c => c.action), ["outbox", "outbox", "outbox", "opinion", "outbox", "inbox"]);
  const query = offset => ({ schema_version: 1, offset, reviewer_id: sent.reviewer_id });
  assert.deepEqual(calls.map(c => c.data), [query(0), query(4), query(4), selector, query(4), { schema_version: 1, offset: 0 }]);
});

test("returning to the sent page reads the same offset afresh and cannot replay an acceptance", async () => {
  const pages = [outbox, { ...outbox, offset: 4, next_offset: null },
    { ...outbox, offset: 4, next_offset: null, items: [] }];
  const { flow, calls } = setup({ outbox: () => pages.shift() });
  await flow.outbox();
  await flow.outbox("next");
  await flow.select(sent);
  assert.equal(flow.returnBox, "outbox");
  flow.prepareAccept();
  await flow.returnToList();
  assert.equal(flow.state.phase, "confirming");
  await flow.accept();
  await Promise.all([flow.returnToList(), flow.returnToList()]);
  assert.deepEqual(flow.state.page.items, []);
  assert.equal(flow.state.opinion, undefined);
  assert.equal(flow.state.acceptance, undefined);
  assert.deepEqual(calls.map(c => c.action), ["outbox", "outbox", "opinion", "accept", "outbox"]);
  assert.deepEqual(calls.at(-1).data, { schema_version: 1, offset: 4 });
});

test("returning never abandons a draft or an uncertain write, or links a manually opened receipt", async () => {
  const { flow, calls } = setup({ inbox: () => page, submit: () => { throw new Error("lost"); },
    open: () => ({ ...work, review_state: calls.length === 2 ? "invited" : "submitted" }) });
  await flow.inbox();
  await flow.select(entry);
  await flow.returnToList();
  assert.equal(flow.state.phase, "review");
  flow.preview("approved", "");
  await flow.submit("approved", "");
  await flow.returnToList();
  assert.equal(flow.state.phase, "unknown");
  await flow.check();
  assert.equal(flow.returnBox, "inbox");
  await flow.returnToList();
  assert.equal(flow.state.phase, "inbox");
  flow.clear();
  await flow.read("opinion", text);
  await flow.returnToList();
  assert.equal(flow.returnBox, undefined);
  assert.deepEqual(calls.map(c => c.action), ["inbox", "open", "submit", "open", "inbox", "opinion"]);
});

test("only current outbox entries with a verdict can open an opinion", async () => {
  const queued = ["invited", "read_only"].map(review_state => ({ ...sent, review_state }));
  const pages = [{ ...outbox, items: queued }, { ...outbox, offset: 4, next_offset: null }, outbox];
  const { flow, calls } = setup({ outbox: () => pages.shift() });
  await Promise.all([flow.outbox(), flow.inbox()]);
  assert.equal(flow.state.phase, "outbox");
  await flow.inbox("next");
  for (const row of queued) await flow.select(row);
  await flow.select(sent);
  await flow.outbox("next");
  await flow.select(queued[0]);
  await flow.outbox("prev");
  flow.prepareAccept();
  await flow.accept();
  await flow.check();
  assert.deepEqual(calls.map(c => c.data), [0, 4, 0].map(offset => ({ schema_version: 1, offset })));
  await Promise.all([flow.select(sent), flow.select(sent)]);
  assert.equal(flow.state.phase, "opinion");
  assert.deepEqual(calls.at(-1).data, selector);
  await flow.accept();
  flow.prepareAccept();
  assert.equal(flow.state.phase, "confirming");
  await Promise.all([flow.accept(), flow.accept()]);
  assert.deepEqual(calls.map(c => c.action), ["outbox", "outbox", "outbox", "opinion", "accept"]);
  assert.deepEqual(calls.at(-1).data, { ...choice, confirm: true });
});

test("accepted outbox opinions allow an explicit detail check, never a second confirmation", async () => {
  const item = { ...sent, review_state: "accepted" };
  let reads = 0;
  const { flow, calls } = setup({ outbox: () => ({ ...outbox, items: [item] }), acceptance: () => {
    if (++reads === 1) throw new Error("no record");
    return accepted;
  } });
  await flow.outbox();
  await flow.select(item);
  for (let n = 0; n < 2; n++) {
    flow.prepareAccept();
    await flow.accept();
    assert.equal(flow.state.phase, "opinion");
    assert.equal(calls.length, 2 + n);
    await flow.check();
  }
  assert.equal(flow.state.phase, "accepted");
  assert.deepEqual(calls.map(c => c.action), ["outbox", "opinion", "acceptance", "acceptance"]);
  assert.deepEqual(calls.at(-1).data, choice);
});

test("owner checks the listed selector, reviewer, task and verdict before showing any opinion", async () => {
  for (const change of [null, { reviewer_id: uuid(7) }, { task_id: uuid(7) }, { task_revision: 4 },
    { delegation_id: uuid(7) }, { delegation_revision: 2 }, { schema_version: 2 }, { verdict: "commented" }]) {
    const { flow, calls } = setup({ outbox: () => outbox, opinion: () => {
      if (!change) throw new Error("gone");
      return { ...opinion, ...change };
    } });
    await flow.outbox();
    await flow.select(sent);
    flow.prepareAccept();
    await flow.accept();
    assert.deepEqual(flow.state, { phase: "error", notice: "outboxEntryFailed" });
    assert.deepEqual(calls.map(c => c.action), ["outbox", "opinion"]);
  }
});

test("clearing a pending owner lookup cannot restore the old opinion over a new inbox", async () => {
  const late = Promise.withResolvers();
  const { flow, calls } = setup({ outbox: () => outbox, opinion: () => late.promise, inbox: () => page });
  await flow.outbox();
  const pending = flow.select(sent);
  flow.clear();
  assert.ok(calls.at(-1).signal.aborted);
  await flow.inbox();
  late.resolve(opinion);
  await pending;
  assert.deepEqual(flow.state, { phase: "inbox", page });
});

test("only an explicit read can select a role, invalid receipts never send a request", async () => {
  const { calls, flow } = setup();
  await flow.read("submit", text);
  await flow.read("open", JSON.stringify({ ...selector, confirm: true }));
  await flow.submit("approved", "Signed");
  await flow.accept();
  await flow.check();
  assert.deepEqual(calls, []);
  assert.equal(flow.state.phase, "error");
  await Promise.all([flow.read("open", text), flow.read("opinion", text)]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].data, selector);
  assert.equal(flow.state.phase, "review");
  await flow.read("opinion", text);
  flow.prepareAccept();
  await flow.accept();
  assert.equal(calls.length, 1);
});

test("read-only and already submitted tasks cannot be edited or accepted", async () => {
  for (const review_state of ["read_only", "submitted"]) {
    const { flow, calls } = setup({ open: () => ({ ...work, review_state }) });
    await flow.read("open", text);
    flow.preview("approved", "");
    await flow.submit("approved", "");
    flow.prepareAccept();
    await flow.accept();
    assert.equal(flow.state.phase, review_state);
    assert.equal(calls.length, 1);
  }
});

test("only the exact inspected verdict is sent once and bound to the displayed task", async () => {
  const { flow, calls } = setup();
  await flow.read("open", text);
  flow.preview("commented", "  ");
  assert.equal(flow.state.phase, "review");
  assert.equal(flow.state.notice, "invalidComment");
  flow.preview("approved", "Signed");
  flow.back();
  await flow.submit("approved", "Signed");
  flow.preview("approved", "Signed");
  await flow.submit("commented", "Changed");
  assert.equal(flow.state.phase, "review");
  assert.equal(calls.length, 1);
  flow.preview("approved", "Signed");
  await Promise.all([flow.submit("approved", "Signed"), flow.submit("approved", "Signed")]);
  assert.deepEqual(calls.map(c => c.action), ["open", "submit"]);
  assert.deepEqual(calls[1].data, { ...selector, verdict: "approved", comment: "Signed" });
  assert.equal(calls[1].bound, work);
  assert.equal(flow.state.phase, "submitted");
  assert.equal(flow.state.opinion, opinion);
  flow.prepareAccept();
  await flow.accept();
  assert.equal(calls.length, 2);
});

test("only an owner inspecting an approval can confirm its exact decision; check omits confirm", async () => {
  for (const verdict of ["changes_requested", "commented", "approved"]) {
    const { flow, calls } = setup({ opinion: () => ({ ...opinion, verdict }) });
    await flow.read("opinion", text);
    await flow.accept();
    flow.prepareAccept();
    flow.back();
    await flow.accept();
    assert.equal(calls.length, 1);
    flow.prepareAccept();
    await Promise.all([flow.accept(), flow.accept()]);
    await flow.check();
    if (verdict !== "approved") {
      assert.equal(calls.length, 1);
      assert.equal(flow.state.phase, "opinion");
    } else {
      assert.deepEqual(calls.map(c => c.data), [selector, { ...choice, confirm: true }, choice]);
      assert.equal(flow.state.phase, "accepted");
      assert.equal(flow.state.acceptance, accepted);
    }
  }
});

test("lost writes stay uncertain; inspection can confirm but never replay them", async () => {
  const fail = () => { throw new Error("private transport detail"); };
  for (const owner of [true, false]) {
    let read = 0;
    const { flow, calls } = setup({
      submit: fail, accept: fail, acceptance: () => ++read === 1 ? fail() : accepted,
      open: () => ++read <= 2 ? work : { ...work, review_state: "submitted" },
    });
    await flow.read(owner ? "opinion" : "open", text);
    if (owner) {
      flow.prepareAccept();
      await flow.accept();
    } else {
      flow.preview("approved", "Signed");
      await flow.submit("approved", "Signed");
    }
    assert.equal(flow.state.phase, "unknown");
    assert.equal(calls.length, 2);
    assert.ok(!JSON.stringify(flow.state).includes("private transport detail"));
    await flow.check();
    assert.equal(flow.state.phase, "unknown");
    flow.prepareAccept();
    await flow.accept();
    flow.preview("approved", "Signed");
    await flow.submit("approved", "Signed");
    await flow.check();
    assert.equal(flow.state.phase, owner ? "accepted" : "submitted");
    assert.deepEqual(calls.map(c => c.action), owner
      ? ["opinion", "accept", "acceptance", "acceptance"] : ["open", "submit", "open", "open"]);
  }
});

test("a cleared or cancelled request cannot restore private data or affect a newer request", async () => {
  const late = Promise.withResolvers();
  const { flow, calls } = setup({ open: () => late.promise });
  const first = flow.read("open", text);
  flow.clear();
  assert.equal(calls[0].signal.aborted, true);
  await flow.read("opinion", text);
  late.resolve(work);
  await first;
  assert.equal(flow.state.phase, "opinion");
  flow.clear();
  assert.deepEqual(flow.state, { phase: "draft" });
});

test("receipt UI is local, translated and explicitly selected for CI", async () => {
  const read = name => readFile(new URL("../../engine/src/platform_http/review/ui/" + name, import.meta.url), "utf8");
  const html = await read("receipt.html");
  assert.match(await read("index.html"), /href="\/platform\/reviews\/receipt"/);
  for (const entry of [html, await read("index.html")]) {
    assert.match(entry, /id="center-link"[^>]*href="\/platform\/reviews\/messages"[^>]*hidden/);
  }
  assert.doesNotMatch(html, /<form|https?:\/\/|on(?:click|input|submit)=/);
  for (const [, key] of html.matchAll(/data-t="(\w+)"/g)) assert.ok(labels[key], key);
  assert.deepEqual([...html.matchAll(/<option value="(en|zh-CN|ko|zh-Hant)">/g)].map(m => m[1]),
    ["en", "zh-CN", "ko", "zh-Hant"]);
  for (const row of Object.values(labels)) {
    assert.equal(row.length, 4);
    assert.ok(row.every(s => s.trim()));
  }
  for (const name of [...receiptScripts, "receipt-center.js"]) {
    assert.doesNotMatch(await scriptSource(name), /innerHTML|insertAdjacentHTML|document\.cookie|localStorage|sessionStorage|indexedDB|console\.|sendBeacon|XMLHttpRequest/);
  }
  const ci = await readFile(new URL("../test-platform-browser-ci.sh", import.meta.url), "utf8");
  assert.match(ci, /^node --test scripts\/tests\/reviewReceipt\.browser\.mjs$/m);
  assert.match(ci, /^node --test scripts\/tests\/reviewActivity\.browser\.mjs$/m);
  assert.match(ci, /^node --test scripts\/tests\/reviewSync\.browser\.mjs$/m);
  assert.match(ci, /^node --test scripts\/tests\/reviewCenter\.browser\.mjs$/m);
  assert.match(ci, /^bash scripts\/test-platform-review-browser\.sh$/m);
  const runner = await readFile(new URL("../test-platform-review-browser.sh", import.meta.url), "utf8");
  assert.match(runner, /^run_review_sql_tests platform_review_browser_tdd browser::postgres_platform_review_browser_two_sessions$/m);
});
