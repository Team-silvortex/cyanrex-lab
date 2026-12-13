// Actual receipt page and CSP. Only the Session API responses are synthetic.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { entry, id, markup, opinion, pageUrl, receipt, sent, setup, work } from "./reviewBrowserFixture.mjs";

const issued = "2026-12-12T09:00:00Z", reviewed = "2026-12-12T10:00:00Z", accepted = "2026-12-12T11:00:00Z";
const active = (row, reviewed_at = null, accepted_at = null) =>
  ({ kind: "active", entry: row, issued_at: issued, reviewed_at, accepted_at });
const withdrawn = { kind: "revoked", delegation_id: id(8), delegation_revision: 2, reviewer_id: sent.reviewer_id,
  issued_at: issued, revoked_at: "2026-12-12T12:00:00Z" };
const query = (box, offset = 0, reviewer_id) => ({ action: "activity",
  data: { schema_version: 1, box, offset, ...(reviewer_id ? { reviewer_id } : {}) } });
const reply = ({ box, offset }, items, next_offset = null) => ({ schema_version: 1, box, offset, next_offset, items });

async function choose({ page, state, calls }, box) {
  await page.fill("#receipt", "");
  await reachable(page.locator("#activity"));
  await page.click("#activity");
  await state("chooseActivity");
  assert.deepEqual(calls, []);
  await reachable(page.locator("#activity-" + box));
  await page.click("#activity-" + box);
}

async function checkCleared(page) {
  assert.ok(await page.isHidden("#activity-panel"));
  assert.equal(await page.locator("#activity-items li").count(), 0);
  assert.equal(await page.textContent("#activity-peer"), "");
}

test("incoming activity supports sparse pages and opens the exact revision only on request", async t => {
  const rows = [active({ ...entry, review_state: "submitted" }, reviewed),
    active({ ...entry, delegation_id: id(11), title: "글".repeat(85) }),
    active({ ...entry, delegation_id: id(12), review_state: "read_only" })];
  let opens = 0;
  const ui = await setup(t, {
    activity: request => request.offset ? reply(request, opens ? [] : rows) : reply(request, [], 4),
    open: () => { opens++; return { ...work, title: markup, review_state: "submitted" }; },
  }, "zh-CN", 320, true);
  const { page, calls, state, fits } = ui;
  await mobileViewport(page);
  await choose(ui, "inbox");
  await state("activity");
  assert.ok(await page.isVisible("#activity-empty"));
  assert.ok(await page.isDisabled("#activity-prev"));
  assert.ok(await page.isEnabled("#activity-next"));
  assert.ok(await page.isHidden("#start"));
  await reachable(page.locator("#activity-next"));
  await page.tap("#activity-next");
  await state("activity");
  assert.ok(await page.isDisabled("#activity-next"));
  assert.ok(await page.isHidden("#activity-empty"));
  assert.ok((await page.innerText("#activity-peer")).includes(entry.owner_id));
  const list = page.locator("#activity-items li");
  assert.deepEqual(await list.evaluateAll(items => items.map(row => row.dataset.state)),
    ["submitted", "invited", "read_only"]);
  assert.equal(await list.locator("button").count(), 3);
  assert.equal(await list.locator("img").count(), 0);
  assert.ok((await list.first().innerText()).includes(markup));
  assert.equal(await list.first().locator('time[datetime="' + reviewed + '"]').count(), 1);
  await fits();
  const captions = new Set(), messages = new Set();
  for (const code of ["ko", "zh-Hant", "en", "zh-CN"]) {
    await page.selectOption("#locale", code);
    captions.add(await page.innerText("#activity-refresh"));
    messages.add(await list.first().locator(".event-line:visible span").innerText());
    const time = list.first().locator("time:visible");
    assert.equal(await time.getAttribute("datetime"), reviewed);
    assert.equal(await time.innerText(), await page.evaluate(({ code, reviewed }) =>
      new Intl.DateTimeFormat(code, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(reviewed)),
    { code, reviewed }));
    await fits();
  }
  assert.equal(captions.size, 4);
  assert.equal(messages.size, 4);
  assert.deepEqual(calls, [query("inbox"), query("inbox", 4)]);
  await reachable(list.first().locator("button"));
  await list.first().locator("button").tap();
  await state("submitted");
  await checkCleared(page);
  assert.equal(await page.innerText("#task-title"), markup);
  assert.ok(await page.isHidden("#editor"));
  await page.tap("#return-list");
  await state("activity");
  assert.ok(await page.isVisible("#activity-empty"));
  assert.equal(await page.textContent("#task-title"), "");
  await page.tap("#activity-prev");
  await state("activity");
  assert.deepEqual(calls, [query("inbox"), query("inbox", 4), { action: "open", data: receipt },
    query("inbox", 4), query("inbox")]);
});

test("fixed owner activity offers only submitted opinions, with no inline writes or automatic opens", async t => {
  const items = ["commented", "changes_requested", "invited", "read_only"].map((review_state, i) =>
    active({ ...sent, delegation_id: id(i + 1), review_state }, i < 2 ? reviewed : null));
  const ui = await setup(t, { activity: request => reply(request, items) }, "en", 1100);
  const { page, state, calls, fits } = ui;
  await choose(ui, "outbox");
  await state("activity");
  const rows = page.locator("#activity-items li");
  assert.equal(await rows.count(), 4);
  for (const [i, item] of items.entries()) {
    const row = rows.nth(i);
    assert.equal(await row.getAttribute("data-state"), item.entry.review_state);
    assert.equal(await row.locator("button").count(), i < 2 ? 1 : 0);
    assert.equal(await row.locator('time[datetime="' + (item.reviewed_at || issued) + '"]').count(), 1);
  }
  assert.equal(await rows.locator("img, a, .revoke-share").count(), 0);
  assert.ok(await page.isHidden("#details"));
  await fits();
  assert.deepEqual(calls, [query("outbox")]);
});

test("roster activity keeps the chosen peer on return, and a revoked share is metadata only", async t => {
  const { reviewer_id } = sent;
  const ui = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(12), label: "Other user" }, { reviewer_id, label: "<b>Min</b>" },
    ] }),
    activity: body => reply(body, [withdrawn, active({ ...sent, review_state: "accepted" }, reviewed, accepted)]),
    opinion: () => opinion,
  }, "zh-Hant", 320, true);
  const { page, state, calls, fits } = ui;
  await mobileViewport(page);
  await choose(ui, "outbox");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.ok(await page.isDisabled("#open-outbox"));
  await page.selectOption("#reviewer-choice", reviewer_id);
  await page.tap("#open-outbox");
  await state("activity");
  const rows = page.locator("#activity-items li");
  assert.equal(await rows.count(), 2);
  assert.ok((await page.innerText("#activity-peer")).includes(reviewer_id));
  assert.ok(!(await page.textContent("body")).includes("Other user"));
  assert.equal(await rows.first().getAttribute("data-state"), "revoked");
  assert.equal(await rows.first().locator("button, a").count(), 0);
  const revokedText = await rows.first().textContent();
  assert.ok(revokedText.includes(withdrawn.delegation_id));
  for (const field of [markup, sent.task_id, sent.delegation_id]) assert.ok(!revokedText.includes(field));
  assert.equal(await rows.first().locator('time[datetime="' + withdrawn.revoked_at + '"]').count(), 1);
  assert.equal(await rows.last().getAttribute("data-state"), "accepted");
  assert.equal(await rows.last().locator('time[datetime="' + accepted + '"]').count(), 1);
  assert.equal(await page.locator("#activity-panel b, #activity-panel img").count(), 0);
  for (const [row, history] of [[rows.first(), [issued]], [rows.last(), [issued, reviewed]]]) {
    await row.locator("summary").tap();
    assert.deepEqual(await row.locator("details time:visible").evaluateAll(times => times.map(t => t.dateTime)), history);
  }
  await fits();
  await rows.last().locator("button").tap();
  await state("opinion");
  await checkCleared(page);
  assert.ok(await page.isHidden("#prepare-accept"));
  assert.ok(await page.isVisible("#check-acceptance"));
  await page.tap("#return-list");
  await state("activity");
  assert.ok((await page.innerText("#activity-peer")).includes(reviewer_id));
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await state("draft");
  await checkCleared(page);
  for (const field of [markup, reviewer_id, withdrawn.delegation_id, "<b>Min</b>"])
    assert.ok(!(await page.textContent("body")).includes(field));
  assert.deepEqual(calls, [{ action: "reviewers", data: { schema_version: 1 } }, query("outbox", 0, reviewer_id),
    { action: "opinion", data: receipt }, query("outbox", 0, reviewer_id)]);
});

test("mailbox shortcuts reset the offset and keep the chosen reviewer without a second lookup", async t => {
  const { reviewer_id } = sent;
  const first = { schema_version: 1, offset: 0 };
  const { page, state, calls } = await setup(t, {
    inbox: () => ({ ...first, next_offset: null, items: [entry] }),
    reviewers: () => ({ schema_version: 1, reviewers: [{ reviewer_id, label: "Min" }] }),
    outbox: ({ offset }) => ({ schema_version: 1, offset, next_offset: offset ? null : 4, items: offset ? [sent] : [] }),
    activity: body => reply(body, []),
  }, "ko", 320, true);
  await page.tap("#inbox");
  await state("inbox");
  await reachable(page.locator("#inbox-activity"));
  await page.tap("#inbox-activity");
  await state("activity");
  assert.equal(await page.locator("#inbox-items li").count(), 0);
  assert.equal(await page.textContent("#inbox-owner"), "");
  await reachable(page.locator("#activity-mailbox"));
  await page.tap("#activity-mailbox");
  await state("inbox");
  await checkCleared(page);
  await page.tap("#clear");
  await state("draft");
  await page.tap("#outbox");
  await page.selectOption("#reviewer-choice", reviewer_id);
  await page.tap("#open-outbox");
  await state("outbox");
  await page.tap("#outbox-next");
  await page.locator("#outbox-items li").waitFor();
  await reachable(page.locator("#outbox-activity"));
  await page.tap("#outbox-activity");
  await state("activity");
  assert.equal(await page.locator("#outbox-items li").count(), 0);
  assert.equal(await page.textContent("#outbox-filter"), "");
  assert.ok(await page.isDisabled("#activity-prev"));
  await page.tap("#activity-mailbox");
  await state("outbox");
  await checkCleared(page);
  assert.ok((await page.innerText("#outbox-filter")).includes("Min"));
  assert.deepEqual(calls, [
    { action: "inbox", data: first }, query("inbox"), { action: "inbox", data: first },
    { action: "reviewers", data: { schema_version: 1 } },
    ...[0, 4].map(offset => ({ action: "outbox", data: { schema_version: 1, reviewer_id, offset } })),
    query("outbox", 0, reviewer_id), { action: "outbox", data: { ...first, reviewer_id } },
  ]);
});

test("a malformed refresh clears the previous activity page without displaying raw data or retrying", async t => {
  let reads = 0;
  const ui = await setup(t, { activity: body => reply(body, ++reads === 1
    ? [active(sent, reviewed)] : [{ ...withdrawn, title: "PRIVATE" }]) });
  const { page, state, calls } = ui;
  await choose(ui, "outbox");
  await state("activity");
  assert.ok((await page.textContent("#activity-panel")).includes(markup));
  await page.click("#activity-refresh");
  await state("error");
  await checkCleared(page);
  for (const field of [markup, sent.reviewer_id, withdrawn.delegation_id, "PRIVATE"])
    assert.ok(!(await page.textContent("body")).includes(field));
  assert.equal(page.url(), pageUrl);
  assert.deepEqual(calls, [query("outbox"), query("outbox")]);
});
