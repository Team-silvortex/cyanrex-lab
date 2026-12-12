// Test only. Chrome supplies real headers and request bodies. Axum handles all pages,
// assets and commands over the Rust fixture's private pipes. No HTTP mock replies.
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const lines = input[Symbol.asyncIterator]();
const read = async () => JSON.parse((await lines.next()).value);
const root = "/platform/reviews";
const api = "/platform/v1/reviews/";
const state = (page, name) => page.locator('#status[data-state="' + name + '"]').waitFor();
const comment = "同意 • Approved";
let phase = "setup";

async function run(browser, config) {
  const { origin, intent, listed } = config;
  const calls = [];
  let failed = false;
  let queue = Promise.resolve();
  async function relay(route, actor) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname, method = request.method();
    assert.equal(url.origin, origin);
    assert.equal(url.href, origin + path);
    assert.ok((method === "GET" && (path === root || path.startsWith(root + "/")))
      || (method === "POST" && path.startsWith(api)));
    const headers = (await request.headersArray()).map(({ name, value }) => [name.toLowerCase(), value]);
    const cookies = headers.filter(([key]) => key === "cookie");
    assert.ok(cookies.length === 1 && cookies[0][1] === "cyanrex_platform_session=" + config[actor]);
    const body = request.postDataBuffer() || Buffer.alloc(0);
    if (path === api + "reviewers") {
      assert.ok(listed && actor === "owner");
      assert.deepEqual(JSON.parse(body.toString("utf8")), { schema_version: 1 });
    }
    if (path === api + "inbox" || path === api + "outbox") {
      const expected = { schema_version: 1, offset: 0 };
      if (listed && path === api + "outbox") expected.reviewer_id = intent.reviewer_id;
      assert.deepEqual(JSON.parse(body.toString("utf8")), expected);
    }
    if (path === api + "preflight" || path === api + "invite") {
      assert.ok(JSON.parse(body.toString("utf8")).reviewer_id === intent.reviewer_id);
    }
    process.stdout.write(JSON.stringify({ method, path, headers,
      body: new TextDecoder("utf-8", { fatal: true }).decode(body) }) + "\n");
    const response = await read();
    if (method === "POST") {
      calls.push([actor, path.slice(api.length), response.status]);
    } else {
      assert.equal(response.status, 200);
      assert.ok(response.headers["content-security-policy"].includes("default-src 'none'"));
    }
    await route.fulfill(response);
  }

  async function session(actor, locale, width) {
    const context = await browser.newContext({
      serviceWorkers: "block", locale, viewport: { width, height: 812 },
    });
    await context.addCookies([{ url: origin, name: "cyanrex_platform_session", value: config[actor],
      secure: true, httpOnly: true, sameSite: "Strict" }]);
    context.setDefaultTimeout(8000);
    context.on("weberror", () => { failed = true; });
    // CSS and JS may arrive concurrently. A single pipe always has at most one outstanding reply.
    await context.route("**/*", route => {
      queue = queue.then(() => relay(route, actor)).catch(async () => {
        failed = true;
        await route.abort().catch(() => {});
      });
      return queue;
    });
    return context;
  }

  const owner = await session("owner", "zh-CN", 1152);
  const reviewer = await session("reviewer", "en", 390);
  async function pickReviewer(page) {
    const choices = page.locator("#reviewer-choice option");
    await choices.nth(2).waitFor({ state: "attached" });
    assert.deepEqual((await choices.allTextContents()).slice(1), ["First reviewer", "审阅人二"]);
    assert.equal(await page.inputValue("#reviewer-choice"), "");
    await page.selectOption("#reviewer-choice", intent.reviewer_id);
    assert.ok((await page.innerText("#reviewer-selected")).includes(intent.reviewer_id));
  }
  phase = "invitation";
  const share = await owner.newPage();
  await share.goto(origin + root);
  await state(share, "draft");
  assert.equal(await share.locator("html[data-reviewers]").count(), Number(listed));
  for (const [id, value] of Object.entries({
    "task-id": intent.task_id, "task-revision": intent.task_revision,
    "policy-name": intent.policy.name, "policy-version": intent.policy.version,
  })) await share.fill("#" + id, String(value));
  await share.selectOption("#mode", "invite");
  if (listed) {
    await share.click("#load-reviewers");
    await pickReviewer(share);
  } else {
    await share.fill("#reviewer-id", intent.reviewer_id);
  }
  await share.click("#add-target");
  const [pin] = intent.targets;
  await share.fill(".artifact-id", pin.artifact_id);
  await share.fill(".revision-id", pin.revision_id);
  await share.fill(".sha256", pin.sha256);
  await share.click("#preflight");
  await state(share, "ready");
  await share.click("#confirm");
  await state(share, "issued");
  const receipt = await share.innerText("#selector");

  async function useReceipt(page, action, expected) {
    await page.click("#clear");
    await page.fill("#receipt", receipt);
    await page.click("#" + action);
    await state(page, expected);
  }

  phase = "open";
  const review = await reviewer.newPage();
  await review.goto(origin + root + "/receipt");
  await review.click("#inbox");
  await state(review, "inbox");
  const choice = review.locator("#inbox-items li button");
  assert.equal(await choice.count(), 1);
  const summary = await review.innerText("#inbox-items");
  assert.ok(summary.includes("Meeting") && !summary.includes("记录 • Minutes")
    && !summary.includes("Not shared") && !summary.includes(pin.sha256));
  await choice.click();
  await state(review, "review");
  phase = "attachment";
  assert.ok((await review.innerText("#work")).includes("Meeting"));
  const details = review.locator("#inputs details").first();
  await details.locator("summary").click();
  // The browser delivers the toggle event after the click. Wait for its plaintext preview.
  await details.locator("pre").waitFor();
  const text = await review.innerText("#inputs");
  assert.ok(text.includes("记录 • Minutes") && !text.includes("Not shared"));

  phase = "submit";
  await review.selectOption("#verdict", "approved");
  await review.fill("#comment", comment);
  await review.click("#preview");
  await review.click("#confirm-submit");
  await state(review, "submitted");

  // Reopen the same grant by its private receipt. The reviewer may read but cannot
  // submit again. Leave a fresh inbox page visible while the owner acts.
  phase = "open";
  await useReceipt(review, "open", "submitted");
  assert.ok(await review.isVisible("#work") && await review.isHidden("#editor"));
  assert.ok(!(await review.innerText("#details")).includes(comment));
  await review.click("#clear");
  await review.click("#inbox");
  await state(review, "inbox");
  assert.ok((await review.innerText("#inbox-items")).includes("Submitted"));

  phase = "opinion";
  const decision = await owner.newPage();
  await decision.goto(origin + root + "/receipt");
  assert.equal(await decision.locator("html[data-reviewers]").count(), Number(listed));
  const sent = decision.locator("#outbox-items li");
  const recipient = decision.locator("#outbox-panel #outbox-reviewer");
  async function openSent(via = "#outbox") {
    await decision.click(via);
    if (listed && via === "#outbox") {
      await state(decision, "chooseReviewer");
      assert.ok(await decision.isDisabled("#open-outbox"));
      await pickReviewer(decision);
      await decision.click("#open-outbox");
    }
    await state(decision, "outbox");
  }
  async function checkSent(expected, via) {
    await openSent(via);
    assert.equal(await sent.count(), 1);
    assert.equal(await sent.locator(".review-state").getAttribute("data-state"), expected);
    assert.equal(await sent.locator(".review-state").innerText(), expected === "approved" ? "审阅通过" : "已接纳");
    assert.ok(await recipient.isVisible() && (await recipient.innerText()).includes(intent.reviewer_id));
    const summary = await decision.textContent("#outbox-items");
    assert.ok(summary.includes("Meeting") && !summary.includes(intent.reviewer_id) && !summary.includes(comment)
      && !summary.includes("记录 • Minutes") && !summary.includes(pin.sha256));
  }
  await checkSent("approved");
  await sent.locator("details summary").click();
  assert.deepEqual(JSON.parse(await sent.locator("pre").innerText()), JSON.parse(receipt));
  await sent.locator("button").click();
  await state(decision, "opinion");
  assert.equal(await recipient.textContent(), "");
  assert.ok((await decision.innerText("#opinion-details")).includes(comment));
  const detailsText = await decision.innerText("#details");
  assert.ok(detailsText.includes(intent.reviewer_id) && detailsText.includes(intent.task_id));
  phase = "accept";
  await decision.click("#prepare-accept");
  await decision.click("#confirm-accept");
  await state(decision, "accepted");
  phase = "acceptance";
  await checkSent("accepted", "#return-list");
  await sent.locator("button").click();
  await state(decision, "opinion");
  assert.equal(await recipient.textContent(), "");
  assert.ok(await decision.isHidden("#prepare-accept"));
  await decision.click("#check-acceptance");
  await state(decision, "accepted");
  // A private receipt still works without the list. Check the separate acceptance record.
  await useReceipt(decision, "opinion", "opinion");
  await decision.click("#check-acceptance");
  await state(decision, "accepted");
  await decision.click("#clear");
  await checkSent("accepted");

  phase = "revoke";
  await share.click("#revoke");
  await share.click("#confirm-revoke");
  await state(share, "revoked");
  // A row already visible in the other browser must lose access on the very next open.
  await choice.click();
  await state(review, "error");
  assert.equal(await choice.count(), 0);
  assert.equal(await review.textContent("#inbox-owner"), "");
  assert.ok(await review.isHidden("#work") && await review.isHidden("#editor"));
  await useReceipt(review, "open", "error");
  assert.ok(await review.isHidden("#work") && await review.isHidden("#preview"));
  await review.click("#inbox");
  await state(review, "inbox");
  assert.ok(await review.isVisible("#inbox-empty"));
  assert.equal(await choice.count(), 0);
  assert.ok(!(await review.innerText("#inbox-items")).includes("Meeting"));
  await sent.locator("button").click();
  await state(decision, "error");
  assert.equal(await recipient.textContent(), "");
  assert.equal(await sent.count(), 0);
  assert.ok(await decision.isHidden("#opinion-details") && await decision.isHidden("#prepare-accept"));
  await openSent();
  assert.ok(await decision.isVisible("#outbox-empty"));
  assert.equal(await recipient.textContent(), "");
  assert.equal(await sent.count(), 0);
  const filter = decision.locator("#outbox-filter");
  assert.equal(await filter.innerText(), listed ? "已选审阅者 · 审阅人二\n审阅者 ID · " + intent.reviewer_id : "");
  await decision.click("#clear");
  assert.equal(await filter.textContent(), "");
  phase = "inventory";
  await queue;
  assert.equal(failed, false);
  const loadReviewers = listed ? [["owner", "reviewers", 200]] : [];
  assert.deepEqual(calls, [
    ...loadReviewers, ["owner", "preflight", 200], ["owner", "invite", 201],
    ["reviewer", "inbox", 200], ["reviewer", "open", 200], ["reviewer", "submit", 200],
    ["reviewer", "open", 200], ["reviewer", "inbox", 200],
    ...loadReviewers, ["owner", "outbox", 200], ["owner", "opinion", 200], ["owner", "accept", 200],
    ["owner", "outbox", 200], ["owner", "opinion", 200], ["owner", "acceptance", 200],
    ["owner", "opinion", 200], ["owner", "acceptance", 200], ...loadReviewers, ["owner", "outbox", 200],
    ["owner", "revoke", 200], ["reviewer", "open", 404], ["reviewer", "open", 404],
    ["reviewer", "inbox", 200], ["owner", "opinion", 404], ...loadReviewers, ["owner", "outbox", 200],
  ]);
}

let browser;
try {
  const config = await read();
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE));
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
  await run(browser, config);
  await browser.close();
  process.stdout.write("done\n");
} catch {
  // Never send a Playwright error, assertion diff, Cookie, browser event or response to CI.
  await browser?.close().catch(() => {});
  process.stdout.write(phase + "\n");
  process.exitCode = 1;
} finally {
  input.close();
}
