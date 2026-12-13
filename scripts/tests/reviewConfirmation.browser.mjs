// Actual browser, shipped assets and CSP. Mock replies never authorize an actual share.
// The independent platform_review_preflight_tdd suite covers real Session and SQL behavior.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";

const root = new URL("../../engine/src/platform_http/review/", import.meta.url);
const origin = "https://review-fixture.invalid";
const path = "/platform/reviews";
const api = "/platform/v1/reviews/";
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const assets = new Map([
  [path, ["index.html", "text/html"]],
  [path + "/review.js", ["review.js", "text/javascript"]],
  [path + "/reviewers.js", ["reviewers.js", "text/javascript"]],
  [path + "/review.css", ["review.css", "text/css"]],
]);
let browser;
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE && process.env.CYANREX_CHROMIUM_PATH);
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => browser?.close());

async function setup(t, { width, locale, drop = "", reviewers }) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, locale, serviceWorkers: "block",
    isMobile: width <= 500, hasTouch: width <= 500 });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const csp = (await readFile(new URL("ui.rs", root), "utf8")).match(/const POLICY: &str = "([^"]+)";/)[1];
  const calls = [], unexpected = [];
  page.on("pageerror", () => unexpected.push("script error"));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const invalid = () => { unexpected.push("unexpected request"); return route.abort(); };
    if (url.origin !== origin || url.search || url.hash) return invalid();
    if (assets.has(url.pathname) && req.method() === "GET") {
      const [name, type] = assets.get(url.pathname);
      const body = await readFile(new URL("ui/" + name, root), "utf8");
      return route.fulfill({ contentType: type + "; charset=utf-8",
        headers: { "content-security-policy": csp, "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff", "cache-control": "no-store" },
        body: reviewers && name === "index.html" ? body.replace('<html lang="en">', '<html lang="en" data-reviewers>') : body });
    }
    const headers = await req.allHeaders();
    if (req.method() !== "POST" || !url.pathname.startsWith(api)
      || headers.origin !== origin || headers["x-cyanrex-platform-request"] !== "1"
      || headers["content-type"] !== "application/json") return invalid();
    const action = url.pathname.slice(api.length);
    if (!["preflight", "share", "invite", "revoke"].includes(action) && !(reviewers && action === "reviewers")) return invalid();
    const data = req.postDataJSON();
    calls.push({ action, data });
    if (action === drop) return route.abort("failed");
    if (action === "reviewers") return route.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ schema_version: 1, reviewers: await reviewers() }) });
    const { task_id, task_revision, reviewer_id, policy, delegation_id } = data;
    const payload = action === "preflight"
      ? { schema_version: 1, eligible: true, task_id, task_revision, reviewer_id, policy }
      : { schema_version: 1, delegation_id, delegation_revision: action === "revoke" ? 2 : 1 };
    return route.fulfill({ status: ["share", "invite"].includes(action) ? 201 : 200,
      contentType: "application/json", body: JSON.stringify(payload) });
  });
  await page.goto(origin + path);
  const state = phase => page.locator('#status[data-state="' + phase + '"]').waitFor();
  await state("draft");
  assert.equal(await page.locator("#locale").inputValue(), locale);
  assert.equal(await page.locator("#mode").inputValue(), "share");
  assert.deepEqual(calls, []);
  for (const [name, value] of [["task-id", id(1)], ["task-revision", "3"], ["reviewer-id", id(2)],
    ["policy-name", "sample.review"], ["policy-version", "1"]]) {
    if (!reviewers || name !== "reviewer-id") await page.fill("#" + name, value);
  }
  return { page, calls, unexpected, state };
}

test("Traditional Chinese owner controls preserve the selected reviewer without sending another request", async t => {
  const { page, calls, unexpected } = await setup(t, {
    width: 320, locale: "zh-Hant", reviewers: () => [{ reviewer_id: id(2), label: "陈老师 · 原文" }],
  });
  assert.equal(await page.innerText("h1"), "分享任務版本");
  assert.equal(await page.innerText("#load-reviewers"), "載入審閱者");
  await page.click("#load-reviewers");
  await page.locator("#reviewer-choice:enabled").waitFor();
  await page.selectOption("#reviewer-choice", id(2));
  for (const code of ["ko", "zh-CN", "zh-Hant"]) {
    await page.selectOption("#locale", code);
    assert.equal(await page.getAttribute("html", "lang"), code);
    assert.equal(await page.innerText("#reviewer-choice option:checked"), "陈老师 · 原文");
    assert.equal(await page.inputValue("#reviewer-choice"), id(2));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.equal(await page.innerText("#load-reviewers"), "重新載入審閱者");
  assert.deepEqual(calls.map(item => item.action), ["reviewers"]);
  assert.deepEqual(unexpected, []);
});

test("listed recipients require selection and invalidate preflight on change or reload", async t => {
  const entries = [{ reviewer_id: id(2), label: "Kim" }, { reviewer_id: id(8), label: "<img> 리" }];
  const { page, calls, unexpected, state } = await setup(t, { width: 320, locale: "ko", reviewers: () => entries });
  assert.ok(await page.isDisabled("#reviewer-id") && await page.isHidden("#reviewer-id"));
  assert.ok(await page.isDisabled("#preflight"));
  await page.click("#load-reviewers");
  await page.locator("#reviewer-choice:enabled").waitFor();
  assert.equal(await page.inputValue("#reviewer-choice"), "");
  assert.ok(await page.isDisabled("#preflight"));
  await page.selectOption("#reviewer-choice", id(8));
  await page.click("#preflight");
  await state("ready");
  assert.ok((await page.innerText("#summary")).includes(id(8)));
  assert.ok((await page.innerText("#summary")).includes("<img> 리"));
  assert.equal(await page.locator("#summary img").count(), 0);
  await page.selectOption("#reviewer-choice", id(2));
  await state("draft");
  await page.click("#preflight");
  await state("ready");
  await page.click("#load-reviewers");
  await state("draft");
  assert.ok(await page.isHidden("#confirm"));
  assert.ok(await page.isDisabled("#preflight"));
  await page.selectOption("#reviewer-choice", id(2));
  await page.selectOption("#locale", "zh-CN");
  await page.click("#preflight");
  await state("ready");
  await page.click("#confirm");
  await state("issued");
  assert.ok(await page.isDisabled("#load-reviewers"));
  assert.deepEqual(calls.map(c => c.action), ["reviewers", "preflight", "preflight", "reviewers", "preflight", "share"]);
  assert.deepEqual(calls[0].data, { schema_version: 1 });
  assert.equal(calls[1].data.reviewer_id, id(8));
  assert.equal(calls.at(-1).data.reviewer_id, id(2));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click("#reset");
  assert.equal(await page.locator("#reviewer-choice option").count(), 1);
  assert.deepEqual(unexpected, []);
});

test("mobile Chinese invitation previews the exact input, invalidates edits and confirms revocation once", async t => {
  const { page, calls, unexpected, state } = await setup(t, { width: 360, locale: "zh-CN" });
  await reachable(page.locator(".nav"));
  await mobileViewport(page);
  await page.tap("#add-target");
  await reachable(page.locator(".remove"));
  await page.tap(".artifact-id");
  await page.setViewportSize({ width: 802, height: 121 });
  await reachable(page.locator(".artifact-id"), { afterResize: true });
  await page.setViewportSize({ width: 360, height: 812 });
  await page.fill(".artifact-id", id(3));
  await page.fill(".revision-id", id(4));
  await page.fill(".sha256", "a".repeat(64));
  await page.click("#preflight");
  await state("ready");
  await page.selectOption("#mode", "invite");
  await state("draft");
  assert.ok(await page.isHidden("#confirm"));
  await page.click("#preflight");
  await state("ready");
  assert.deepEqual(calls.map(c => c.action), ["preflight", "preflight"]);
  const details = await page.innerText("#confirmation");
  for (const value of [id(1), id(2), id(3), id(4), "a".repeat(64), "sample.review"]) assert.ok(details.includes(value));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click("#confirm");
  await state("issued");
  const receipt = JSON.parse(await page.innerText("#selector"));
  assert.equal(receipt.delegation_revision, 1);
  assert.deepEqual(calls[2], { action: "invite", data: { ...calls[1].data, delegation_id: receipt.delegation_id } });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click("#revoke");
  await page.click("#cancel-revoke");
  assert.equal(calls.length, 3);
  await page.click("#revoke");
  await page.click("#confirm-revoke");
  await state("revoked");
  assert.deepEqual(calls[3], { action: "revoke", data: { ...receipt, confirm: true } });
  assert.equal(calls.length, 4);
  assert.ok(await page.isHidden("#revoke"));
  await page.click("#reset");
  await state("draft");
  assert.equal(await page.inputValue("#task-id"), "");
  assert.deepEqual(unexpected, []);
});

test("lost read-only share preserves only its ID and does not redispatch on language change", async t => {
  const { page, calls, unexpected, state } = await setup(t, { width: 1200, locale: "ko", drop: "share" });
  await page.click("#preflight");
  await state("ready");
  await page.click("#confirm");
  await state("unknown");
  await page.selectOption("#locale", "en");
  await state("unknown");
  assert.equal(await page.innerText("#delegation-id"), calls[1].data.delegation_id);
  assert.deepEqual(calls[1].data.targets, []);
  for (const selector of ["#receipt", "#confirm", "#revoke"]) assert.ok(await page.isHidden(selector));
  assert.deepEqual(calls.map(c => c.action), ["preflight", "share"]);
  assert.deepEqual(unexpected, []);
});
