// Real Chrome and the shipped CSP, with synthetic replies for non-happy paths.
// reviewReceipt.live.mjs covers the separate two-Session Axum/SQL acceptance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { mobileViewport, reachable } from "./platformMobile.mjs";

const root = new URL("../../engine/src/platform_http/review/", import.meta.url);
const origin = "https://receipt-fixture.invalid";
const base = "/platform/reviews/";
const api = "/platform/v1/reviews/";
const pageUrl = origin + base + "receipt";
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const receipt = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const task = { ...receipt, task_id: id(2), task_revision: 3, policy: { name: "sample.review", version: 1 } };
const choice = { ...task, review_id: id(3), review_revision: 1 };
const markup = "<b>Budget</b> & <img src=/private>";
const opinion = { ...choice, reviewer_id: id(4), verdict: "approved", comment: markup };
const accepted = { ...choice, accepted_at: "2026-12-12T04:05:06Z" };
const pin = (n, bytes) => ({
  artifact_id: id(n), revision_id: id(n + 1), sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes_base64: Buffer.from(bytes).toString("base64"),
});
const work = { ...task, title: "Meeting", definition: null, owner_id: id(5), review_state: "invited", status: "draft",
  manifest: null, inputs: [pin(6, markup), pin(8, Buffer.from([0, 255]))] };
const assets = new Map([
  ["receipt", ["receipt.html", "text/html"]],
  ...["receipt.js", "receipt-flow.js", "receipt-labels.js", "receipt-api.js", "reviewers.js"].map(k => [k, [k, "text/javascript"]]),
  ...["review.css", "receipt.css"].map(k => [k, [k, "text/css"]]),
]);

let browser;
before(async () => {
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE));
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => browser?.close());

async function setup(t, replies, locale = "en", width = 390, listed = false) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, locale, serviceWorkers: "block",
    isMobile: width <= 500, hasTouch: width <= 500 });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const csp = (await readFile(new URL("ui.rs", root), "utf8")).match(/const POLICY: &str = "([^"]+)";/)[1];
  const calls = [], errors = [];
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.on("pageerror", () => errors.push("script error"));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const invalid = () => { errors.push("unexpected request"); return route.abort(); };
    if (url.origin !== origin || url.search || url.hash) return invalid();
    if (req.method() === "GET" && url.pathname.startsWith(base)) {
      const file = assets.get(url.pathname.slice(base.length));
      if (!file) return invalid();
      const body = await readFile(new URL("ui/" + file[0], root), "utf8");
      return route.fulfill({ status: 200, contentType: file[1] + "; charset=utf-8",
        headers: { "content-security-policy": csp, "cache-control": "no-store", "x-content-type-options": "nosniff" },
        body: listed && file[0] === "receipt.html" ? body.replace('<html lang="en">', '<html lang="en" data-reviewers>') : body });
    }
    const headers = await req.allHeaders();
    const action = url.pathname.slice(api.length);
    if (!url.pathname.startsWith(api) || req.method() !== "POST" || !Object.hasOwn(replies, action)
      || headers.origin !== origin || headers["x-cyanrex-platform-request"] !== "1") return invalid();
    const data = req.postDataJSON();
    calls.push({ action, data });
    const result = replies[action](data);
    return result ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(result) })
      : route.abort("failed");
  });
  const state = phase => page.locator('#status[data-state="' + phase + '"]').waitFor();
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(pageUrl);
  await state("draft");
  await fits();
  assert.equal(await page.inputValue("#locale"), locale);
  await page.fill("#receipt", JSON.stringify(receipt, null, 2));
  assert.deepEqual(calls, []);
  return { page, calls, state, fits };
}

const entry = { ...receipt, task_id: task.task_id, task_revision: task.task_revision, title: markup,
  owner_id: work.owner_id, review_state: "invited" };

test("Traditional Chinese receipt language switches keep the original receipt and send no request", async t => {
  const {page, calls, fits} = await setup(t, {}, "zh-Hant", 320);
  assert.equal(await page.innerText("h1"), "任務審閱");
  for (const code of ["zh-CN", "ko", "zh-Hant"]) {
    await page.selectOption("#locale", code);
    assert.equal(await page.getAttribute("html", "lang"), code);
    assert.equal(await page.inputValue("#receipt"), JSON.stringify(receipt, null, 2));
    await fits();
  }
  assert.equal(await page.innerText("h1"), "任務審閱");
  assert.deepEqual(calls, []);
});

test("mobile inbox pages are manual, translated and text-only until a single revision is selected", async t => {
  const { page, calls, state, fits } = await setup(t, {
    inbox: ({ offset }) => ({ schema_version: 1, offset, next_offset: offset ? null : 4,
      items: offset ? [{ ...entry, delegation_id: id(11), title: "글".repeat(85), review_state: "read_only" },
        entry, { ...entry, delegation_id: id(12), review_state: "submitted" }] : [] }),
    open: () => ({ ...work, title: entry.title }),
  }, "zh-CN", 320);
  await page.fill("#receipt", "");
  await page.click("#inbox");
  await state("inbox");
  assert.ok(await page.isVisible("#inbox-empty"));
  assert.ok(await page.isHidden("#inbox-owner"));
  assert.ok(await page.isDisabled("#inbox-prev"));
  assert.ok(await page.isHidden("#start"));
  assert.equal(calls.length, 1);
  await fits();
  await page.click("#inbox-next");
  const rows = page.locator("#inbox-items li");
  await rows.nth(2).waitFor();
  assert.ok(await page.isDisabled("#inbox-next"));
  assert.ok(await page.isHidden("#inbox-empty"));
  assert.ok(await page.isHidden("#details"));
  assert.equal(await rows.locator("img").count(), 0);
  assert.ok((await rows.nth(1).innerText()).includes(markup));
  assert.ok((await page.innerText("#inbox-owner")).includes(work.owner_id));
  const details = rows.nth(1).locator("details");
  assert.equal(await details.count(), 1);
  assert.ok(await details.locator("dl").isHidden());
  await reachable(details.locator("summary"));
  await details.locator("summary").tap();
  assert.ok((await details.innerText()).includes(entry.task_id));
  assert.ok((await details.innerText()).includes(entry.delegation_id));
  await fits();
  await details.locator("summary").click();
  assert.ok((await rows.nth(1).innerText()).includes("待审阅"));
  await page.selectOption("#locale", "ko");
  assert.ok((await rows.nth(0).innerText()).includes("읽기 전용"));
  await fits();
  await page.selectOption("#locale", "en");
  assert.ok((await rows.nth(2).innerText()).includes("Submitted"));
  await fits();
  assert.equal(calls.length, 2);
  await page.click("#inbox-refresh");
  await state("inbox");
  await rows.nth(1).locator("button").click();
  await state("review");
  assert.equal(await rows.count(), 0);
  assert.equal(await page.textContent("#inbox-owner"), "");
  assert.equal(await page.innerText("#task-title"), markup);
  assert.ok(await page.isVisible("#editor"));
  assert.deepEqual(calls, [
    ...[0, 4, 4].map(offset => ({ action: "inbox", data: { schema_version: 1, offset } })),
    { action: "open", data: receipt },
  ]);
});

test("pagehide and a changed entry clear all list data without automatic reads", async t => {
  const { page, calls, state } = await setup(t, {
    inbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [entry] }),
    open: () => work,
  });
  await page.click("#inbox");
  await state("inbox");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await state("draft");
  assert.equal(await page.locator("#inbox-items li").count(), 0);
  assert.equal(await page.inputValue("#receipt"), "");
  await page.click("#inbox");
  await page.click("#inbox-items button");
  await state("error");
  assert.equal(await page.locator("#inbox-items li").count(), 0);
  assert.ok(await page.isHidden("#details"));
  assert.ok(await page.isVisible("#inbox"));
  assert.ok(await page.isVisible("#start"));
  assert.deepEqual(calls.map(c => c.action), ["inbox", "inbox", "open"]);
});

const sent = { ...receipt, task_id: task.task_id, task_revision: task.task_revision, title: markup,
  reviewer_id: opinion.reviewer_id, review_state: "approved" };

test("only the listed owner outbox requests reviewers and pins the selection on return", async t => {
  const { page, calls, state, fits } = await setup(t, {
    inbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [] }),
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(12), label: "Lee" }, { reviewer_id: sent.reviewer_id, label: "王".repeat(21) },
    ] }),
    outbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [sent] }),
    opinion: () => opinion,
  }, "zh-CN", 320, true);
  await page.click("#inbox");
  await state("inbox");
  await page.click("#clear");
  await page.click("#outbox");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.ok(await page.isDisabled("#open-outbox"));
  await page.selectOption("#reviewer-choice", sent.reviewer_id);
  await page.selectOption("#locale", "ko");
  await fits();
  assert.equal(calls.length, 2);
  await page.click("#open-outbox");
  await state("outbox");
  assert.equal(await page.locator("#reviewer-choice option").count(), 1);
  assert.ok((await page.textContent("#outbox-filter")).includes("王".repeat(21)));
  assert.ok((await page.textContent("#outbox-reviewer")).includes(sent.reviewer_id));
  await fits();
  await page.click("#outbox-items button");
  await state("opinion");
  await page.click("#return-list");
  await state("outbox");
  assert.ok((await page.textContent("#outbox-filter")).includes("王".repeat(21)));
  await page.click("#clear");
  assert.equal(await page.textContent("#reviewer-selected"), "");
  assert.equal(await page.textContent("#outbox-filter"), "");
  assert.equal(await page.textContent("#outbox-reviewer"), "");
  const query = { schema_version: 1, offset: 0, reviewer_id: sent.reviewer_id };
  assert.deepEqual(calls, [
    { action: "inbox", data: { schema_version: 1, offset: 0 } },
    { action: "reviewers", data: { schema_version: 1 } },
    { action: "outbox", data: query }, { action: "opinion", data: receipt }, { action: "outbox", data: query },
  ]);
});

test("an empty named outbox identifies only the chosen recipient and forgets it on clear", async t => {
  const { page, state, fits } = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(12), label: "Lee" }, { reviewer_id: sent.reviewer_id, label: "<b>Min</b>" },
    ] }),
    outbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [] }),
  }, "zh-CN", 320, true);
  await page.click("#outbox");
  await page.selectOption("#reviewer-choice", sent.reviewer_id);
  await page.click("#open-outbox");
  await state("outbox");
  assert.ok(await page.isVisible("#outbox-empty"));
  assert.equal(await page.textContent("#outbox-reviewer"), "");
  const text = await page.textContent("#outbox-filter");
  assert.ok(text.includes("<b>Min</b>") && text.includes(sent.reviewer_id));
  assert.equal(await page.locator("#outbox-filter b").count(), 0);
  assert.ok(!(await page.textContent("body")).includes("Lee"));
  await fits();
  await page.click("#clear");
  assert.ok(!(await page.textContent("body")).includes("Min"));
});

test("mobile outbox shows progress and recoverable receipts without fetching opinions", async t => {
  const items = ["read_only", "invited", "changes_requested", "commented"].map((review_state, i) => ({
    ...sent, delegation_id: id(i + 10), review_state,
  }));
  const { page, calls, state, fits } = await setup(t, {
    outbox: ({ offset }) => ({ schema_version: 1, offset, next_offset: offset ? null : 4, items: offset ? items : [] }),
    opinion: () => ({ ...opinion, delegation_id: id(12), verdict: "changes_requested" }),
  }, "ko", 320);
  await page.fill("#receipt", "");
  await page.click("#outbox");
  await state("outbox");
  assert.ok(await page.isVisible("#outbox-empty"));
  assert.ok(await page.isHidden("#outbox-reviewer"));
  assert.ok(await page.isHidden("#inbox-panel"));
  assert.ok(await page.isDisabled("#outbox-prev"));
  await page.click("#outbox-next");
  const rows = page.locator("#outbox-items li");
  await rows.nth(3).waitFor();
  assert.ok(await page.isDisabled("#outbox-next"));
  assert.equal(await rows.locator("img").count(), 0);
  assert.ok((await page.innerText("#outbox-reviewer")).includes(sent.reviewer_id));
  assert.ok((await rows.first().innerText()).includes("읽기 전용"));
  for (const [i, item] of items.entries()) {
    const row = rows.nth(i);
    assert.ok(!(await row.innerText()).includes(item.reviewer_id));
    assert.equal(await row.locator("button").count(), i < 2 ? 0 : 1);
    assert.ok(await row.locator("pre").isHidden());
    await row.locator("summary").click();
    assert.deepEqual(JSON.parse(await row.locator("pre").innerText()), { ...receipt, delegation_id: item.delegation_id });
  }
  await fits();
  await page.selectOption("#locale", "zh-CN");
  assert.ok((await rows.nth(1).innerText()).includes("待审阅"));
  await fits();
  await page.selectOption("#locale", "en");
  await fits();
  assert.equal(calls.length, 2);
  await rows.nth(2).locator("button").click();
  await state("opinion");
  assert.equal(await rows.count(), 0);
  assert.equal(await page.textContent("#outbox-reviewer"), "");
  assert.ok(await page.isHidden("#prepare-accept"));
  assert.ok(await page.isHidden("#check-acceptance"));
  await page.click("#return-list");
  await state("outbox");
  assert.equal(await page.textContent("#opinion-details"), "");
  assert.equal(await rows.count(), items.length);
  await fits();
  assert.deepEqual(calls, [
    ...[0, 4].map(offset => ({ action: "outbox", data: { schema_version: 1, offset } })),
    { action: "opinion", data: { ...receipt, delegation_id: id(12) } },
    { action: "outbox", data: { schema_version: 1, offset: 4 } },
  ]);
});

test("accepted entries never re-enable confirmation even after a failed detail check", async t => {
  let checks = 0;
  const { page, calls, state } = await setup(t, {
    outbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [{ ...sent, review_state: "accepted" }] }),
    opinion: () => opinion, acceptance: () => ++checks > 1 ? accepted : null,
  });
  await page.click("#outbox");
  await page.click("#outbox-items li button");
  await state("opinion");
  assert.ok(await page.isHidden("#prepare-accept"));
  assert.ok(await page.isHidden("#confirm-accept"));
  assert.deepEqual(calls.map(c => c.action), ["outbox", "opinion"]);
  await page.click("#check-acceptance");
  await page.locator("#status[data-error]").waitFor();
  assert.ok(await page.isHidden("#prepare-accept"));
  await page.click("#check-acceptance");
  await state("accepted");
  assert.ok((await page.innerText("#result")).includes(accepted.accepted_at));
  assert.deepEqual(calls.map(c => c.action), ["outbox", "opinion", "acceptance", "acceptance"]);
});

test("read-only and submitted invitations show plain text and binary metadata without an editor", async t => {
  let mode = "read_only";
  const { page, calls, state, fits } = await setup(t, { open: () => ({
    ...work, policy: mode === "read_only" ? null : task.policy, review_state: mode,
  }) }, "ko", 320);
  await page.click("#open");
  await state(mode);
  assert.ok(await page.isHidden("#preview"));
  const identifiers = page.locator("#identifiers");
  assert.equal(await identifiers.evaluate(item => item.open), false);
  await identifiers.locator("summary").click();
  assert.ok((await identifiers.innerText()).includes(receipt.delegation_id));
  await page.locator("#inputs summary").first().click();
  await page.locator("#inputs pre").waitFor();
  assert.equal(await page.innerText("#inputs pre"), markup);
  assert.equal(await page.locator("#inputs img").count(), 0);
  await page.locator("#inputs summary").last().click();
  await page.locator("#inputs details:last-child .hint").waitFor();
  await fits();
  mode = "submitted";
  await page.click("#clear");
  assert.equal(await page.innerText("#inputs"), "");
  await page.fill("#receipt", JSON.stringify(receipt));
  await page.click("#open");
  await state(mode);
  assert.ok(await page.isHidden("#preview"));
  assert.deepEqual(calls.map(c => c.action), ["open", "open"]);
});

test("mobile comment preview can be revised; an uncertain submit can only be checked", async t => {
  let opened = 0;
  const { page, calls, state, fits } = await setup(t, {
    open: () => ++opened === 1 ? work : { ...work, review_state: "submitted" }, submit: () => null,
  }, "zh-CN", 360);
  await mobileViewport(page);
  await page.tap("#open");
  await state("review");
  await reachable(page.locator("#identifiers summary"));
  await page.click("#preview");
  assert.equal(await page.locator("#verdict").getAttribute("aria-invalid"), "true");
  await page.selectOption("#verdict", "commented");
  assert.equal(await page.locator("#verdict").getAttribute("aria-invalid"), "false");
  await page.click("#preview");
  assert.equal(await page.locator("#comment").getAttribute("aria-invalid"), "true");
  await page.tap("#comment");
  await page.setViewportSize({ width: 640, height: 160 });
  await reachable(page.locator("#comment"), { afterResize: true });
  await page.keyboard.insertText("初稿");
  assert.equal(await page.inputValue("#comment"), "初稿");
  await page.setViewportSize({ width: 360, height: 812 });
  assert.equal(await page.locator("#comment").getAttribute("aria-invalid"), "false");
  await page.selectOption("#locale", "ko");
  assert.equal(await page.locator("#status").getAttribute("data-error"), null);
  await page.click("#preview");
  await state("preview");
  await page.click("#back");
  await page.selectOption("#verdict", "changes_requested");
  await page.fill("#comment", markup);
  await page.click("#preview");
  await state("preview");
  assert.equal(await page.innerText("#preview-details pre"), markup);
  await fits();
  await page.selectOption("#locale", "en");
  await page.click("#confirm-submit");
  await state("unknown");
  await page.selectOption("#locale", "ko");
  assert.ok(await page.isHidden("#confirm-submit"));
  assert.equal(calls.length, 2);
  await page.click("#check-submit");
  await state("submitted");
  assert.deepEqual(calls, [
    { action: "open", data: receipt },
    { action: "submit", data: { ...receipt, verdict: "changes_requested", comment: markup } },
    { action: "open", data: receipt },
  ]);
  assert.equal(await page.inputValue("#comment"), "");
});

test("plain text preserves the first Unicode character and distinguishes empty bytes", async t => {
  const { page, state } = await setup(t, { open: () => ({
    ...work, inputs: [pin(10, "\uFEFF"), pin(12, ""), pin(14, "\uFEFFMinutes")],
  }) });
  await page.click("#open");
  await state("review");
  for (const item of await page.locator("#inputs details").all()) await item.locator("summary").click();
  await page.locator("#inputs details:last-child pre").waitFor();
  assert.deepEqual(await page.locator("#inputs pre").allTextContents(), ["\uFEFF", "\uFEFFMinutes"]);
  assert.equal(await page.locator("#inputs details:nth-child(2) .hint").textContent(), "Empty file");
});

test("owner checks the exact approval after a lost write, never resending confirm", async t => {
  const { page, calls, state, fits } = await setup(t, {
    opinion: () => opinion, accept: () => null, acceptance: () => accepted,
  }, "en", 1100);
  await page.click("#opinion");
  await state("opinion");
  assert.equal(await page.innerText("#opinion-details pre"), markup);
  await page.click("#prepare-accept");
  await state("confirming");
  for (const value of [task.task_id, opinion.reviewer_id, opinion.review_id]) {
    assert.ok((await page.innerText("#result")).includes(value));
  }
  await page.click("#back");
  assert.equal(calls.length, 1);
  await page.click("#prepare-accept");
  await page.click("#confirm-accept");
  await state("unknown");
  assert.ok(await page.isHidden("#prepare-accept"));
  await page.click("#check-acceptance");
  await state("accepted");
  assert.ok((await page.innerText("#result")).includes(accepted.accepted_at));
  assert.deepEqual(calls.map(c => c.data), [receipt, { ...choice, confirm: true }, choice]);
  await fits();
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await state("draft");
  assert.equal(await page.inputValue("#receipt"), "");
  assert.equal(await page.textContent("#opinion-details"), "");
  assert.equal(await page.textContent("#result"), "");
  assert.equal(page.url(), pageUrl);
});

test("owners can read comments and change requests without receiving any acceptance controls", async t => {
  let verdict;
  const { page, state, calls } = await setup(t, {
    opinion: () => ({ ...opinion, verdict }),
  }, "zh-CN", 375);
  await page.fill("#receipt", JSON.stringify({ ...receipt, confirm: true }));
  await page.click("#opinion");
  await state("error");
  assert.deepEqual(calls, []);
  for (verdict of ["commented", "changes_requested"]) {
    await page.fill("#receipt", JSON.stringify(receipt));
    await page.click("#opinion");
    await state("opinion");
    assert.equal(await page.innerText("#opinion-details pre"), markup);
    for (const id of ["check-acceptance", "prepare-accept", "confirm-accept", "preview"]) {
      assert.ok(await page.isHidden("#" + id));
    }
    await page.click("#clear");
    await state("draft");
  }
  assert.deepEqual(calls.map(c => c.action), ["opinion", "opinion"]);
});
