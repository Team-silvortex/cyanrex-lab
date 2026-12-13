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
  const { origin, intent, listed, revokeFromOutbox, threads, messages } = config;
  const question = "Which section?\n<draft> & 의견";
  const answer = "请看第二段，尤其是时间。";
  const calls = [];
  const polls = [];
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
    let after;
    if (path === api + "reviewers") {
      assert.ok(listed && actor === "owner");
      assert.deepEqual(JSON.parse(body.toString("utf8")), { schema_version: 1 });
    }
    if (["inbox", "outbox", "activity", "conversations"].some(action => path === api + action)) {
      if (path === api + "conversations") assert.ok(messages && threads && actor === "owner");
      const expected = { schema_version: 1, offset: 0 };
      if (path === api + "activity" || path === api + "conversations") expected.box = actor === "owner" ? "outbox" : "inbox";
      if (listed && (path === api + "outbox" || expected.box === "outbox")) expected.reviewer_id = intent.reviewer_id;
      assert.deepEqual(JSON.parse(body.toString("utf8")), expected);
    }
    if (path === api + "preflight" || path === api + "invite") {
      assert.ok(JSON.parse(body.toString("utf8")).reviewer_id === intent.reviewer_id);
    }
    if (path === api + "revoke") {
      assert.equal(actor, "owner");
      assert.deepEqual(JSON.parse(body.toString("utf8")), { ...JSON.parse(receipt), confirm: true });
    }
    if (path === api + "thread" || path === api + "mark-read" || path === api + "message-page") {
      assert.ok(threads);
      const expected = { ...JSON.parse(receipt), box: actor === "owner" ? "outbox" : "inbox" };
      if (path === api + "message-page") {
        assert.ok(messages);
        after = JSON.parse(body.toString("utf8")).after;
        if (after !== undefined) {
          assert.ok([0, 1, 2].includes(after));
          expected.after = after;
        }
      }
      if (path === api + "mark-read") {
        expected.message = actor === "owner" ? "review" : "share";
        expected.confirm = true;
      }
      assert.deepEqual(JSON.parse(body.toString("utf8")), expected);
    }
    if (path === api + "send-message" || path === api + "mark-messages-read") {
      assert.ok(messages);
      const input = JSON.parse(body.toString("utf8"));
      const expected = { ...JSON.parse(receipt), box: actor === "owner" ? "outbox" : "inbox", confirm: true };
      if (path === api + "send-message") {
        assert.match(input.message_id, /^[0-9a-f-]{36}$/);
        expected.message_id = input.message_id;
        expected.text = actor === "owner" ? answer : question;
      } else expected.through = actor === "owner" ? 1 : 2;
      assert.deepEqual(input, expected);
    }
    process.stdout.write(JSON.stringify({ method, path, headers,
      body: new TextDecoder("utf-8", { fatal: true }).decode(body) }) + "\n");
    const response = await read();
    if (after !== undefined) {
      // Only the number of foreground reads depends on the speed of the runner.
      const revoked = calls.some(([, action, status]) => action === "revoke" && status === 200);
      assert.equal(response.status, revoked ? 404 : 200);
      if (!revoked) assert.ok(JSON.parse(response.body).messages.every(row => row.sequence > after));
      polls.push([actor, after, response.status]);
    } else if (method === "POST") {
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
  assert.equal(await share.isVisible("#center-link"), messages);
  assert.equal(await share.getAttribute("#center-link", "href"), root + "/messages");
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
  if (revokeFromOutbox) await share.close();

  async function useReceipt(page, action, expected) {
    await page.click("#clear");
    await page.fill("#receipt", receipt);
    await page.click("#" + action);
    await state(page, expected);
  }

  phase = "open";
  const review = await reviewer.newPage();
  await review.goto(origin + root + "/receipt");
  assert.equal(await review.locator("html[data-threads]").count(), Number(threads));
  assert.equal(await review.locator("html[data-messages]").count(), Number(messages));
  assert.equal(await review.locator("html[data-live]").count(), Number(messages));
  assert.equal(await review.isVisible("#center-link"), messages);
  async function acknowledge(page, senders) {
    assert.equal(await page.locator("#activity-items .unread").count(), 1);
    await page.click(".open-thread");
    await state(page, "thread");
    const rows = page.locator("#thread-items li");
    assert.deepEqual(await rows.evaluateAll(items => items.map(li => li.dataset.sender)), senders);
    assert.equal(await rows.locator(".unread").count(), 1);
    assert.equal(await page.locator('#thread-items li[data-sender="peer"] .unread').count(), 1);
    const text = await page.textContent("#thread-panel");
    for (const value of [comment, pin.sha256, "记录 • Minutes", "Not shared"]) assert.ok(!text.includes(value));
    await page.click("#mark-read");
    await state(page, "thread");
    assert.ok(await page.isHidden("#mark-read"));
    assert.equal(await rows.locator(".unread").count(), 0);
    await page.click("#thread-back");
    await state(page, "activity");
    assert.equal(await page.locator("#activity-items .unread").count(), 0);
    assert.equal(await rows.count(), 0);
  }
  async function activity(page, via, expected, times) {
    await page.click(via);
    await state(page, "activity");
    const row = page.locator("#activity-items li");
    assert.equal(await row.count(), 1);
    assert.equal(await row.getAttribute("data-state"), expected);
    assert.equal(await row.locator("time[datetime]").count(), times);
    const contents = await row.textContent();
    assert.ok(contents.includes(JSON.parse(receipt).delegation_id));
    for (const privateText of [question, answer, comment, "记录 • Minutes", "Not shared", pin.sha256]) {
      assert.ok(!contents.includes(privateText));
    }
    if (expected === "revoked") {
      assert.equal(await row.locator("button, a").count(), 0);
      assert.ok(!contents.includes("Meeting") && !contents.includes(intent.task_id));
    } else {
      assert.ok(contents.includes("Meeting") && contents.includes(intent.task_id));
    }
  }
  await review.click("#activity");
  await activity(review, "#activity-inbox", "invited", 1);
  if (messages) {
    const send = async (page, text) => {
      await page.fill("#message-text", text);
      await page.click("#message-send");
      await state(page, "thread");
      assert.equal(await page.inputValue("#message-text"), "");
    };
    const history = async (page, lines, unread) => {
      await state(page, "thread");
      const list = page.locator("#thread-messages");
      assert.deepEqual(await list.locator(".message-body").allTextContents(), lines);
      assert.equal(await list.locator("draft").count(), 0);
      assert.equal(await list.locator(".message-unread").count(), unread);
    };
    phase = "question";
    await review.click(".open-thread");
    await history(review, [], 0);
    await send(review, question);
    await history(review, [question], 0);
    assert.ok(await review.isVisible("#mark-read"));
    await review.fill("#message-text", "Unsent draft");
    phase = "reply";
    const chat = await owner.newPage();
    await chat.goto(origin + root + "/receipt");
    await chat.click("#activity");
    await activity(chat, "#activity-outbox", "invited", 1);
    assert.equal(await chat.locator("#activity-items .unread").count(), 1);
    await chat.click("#clear");
    const beforeCenter = calls.length;
    await Promise.all([chat.waitForURL(origin + root + "/messages"), chat.click("#center-link")]);
    await chat.locator("#center-outbox").waitFor();
    assert.ok(await chat.isHidden("#start") && await chat.isHidden("#mail-actions"));
    assert.equal(calls.length, beforeCenter);
    await chat.click("#center-outbox");
    await state(chat, "conversations");
    await chat.click("#center-unread");
    assert.equal(await chat.getAttribute("#center-unread", "aria-pressed"), "true");
    assert.match(await chat.innerText("#center-count"), /\b1\b/);
    assert.equal(await chat.locator("#conversation-items .unread").count(), 1);
    const summary = await chat.innerText("#conversation-items");
    assert.ok(summary.includes("Meeting") && !summary.includes(question) && !summary.includes(intent.task_id));
    await chat.click(".open-thread");
    await history(chat, [question], 1);
    await send(chat, answer);
    await history(chat, [question, answer], 1);
    await chat.click("#messages-read");
    await history(chat, [question, answer], 0);
    await chat.close();
    phase = "refresh";
    await review.locator("#thread-messages .message-body").nth(1).waitFor();
    await history(review, [question, answer], 1);
    assert.equal(await review.inputValue("#message-text"), "Unsent draft");
    await review.click("#messages-read");
    await history(review, [question, answer], 0);
    assert.ok(await review.isVisible("#mark-read"));
    phase = "reopen";
    await review.reload();
    await review.click("#activity");
    await activity(review, "#activity-inbox", "invited", 1);
    await review.click(".open-thread");
    await history(review, [question, answer], 0);
    assert.ok(await review.isVisible("#mark-read"));
    phase = "revoked-thread";
    await review.fill("#message-text", "Discard on revoke");
    await share.click("#revoke");
    await share.click("#confirm-revoke");
    await state(share, "revoked");
    await state(review, "error");
    assert.equal(await review.textContent("#thread-messages"), "");
    assert.equal(await review.inputValue("#message-text"), "");
    assert.ok(await review.isHidden("#message-text"));
    phase = "inventory";
    await queue;
    assert.equal(failed, false);
    assert.ok(polls.some(([actor, after, status]) => actor === "reviewer" && after === 1 && status === 200));
    assert.deepEqual(polls.filter(([, , status]) => status === 404), [["reviewer", 2, 404]]);
    assert.deepEqual(calls, [
      ["owner", "preflight", 200], ["owner", "invite", 201],
      ["reviewer", "activity", 200], ["reviewer", "message-page", 200], ["reviewer", "send-message", 200],
      ["owner", "activity", 200], ["owner", "conversations", 200], ["owner", "message-page", 200],
      ["owner", "send-message", 200], ["owner", "mark-messages-read", 200],
      ["reviewer", "mark-messages-read", 200], ["reviewer", "activity", 200], ["reviewer", "message-page", 200],
      ["owner", "revoke", 200],
    ]);
    return;
  }
  if (threads) await acknowledge(review, ["peer"]);
  await review.click("#clear");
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
  async function openSent(via = "#outbox", page = decision) {
    await page.click(via);
    if (listed && via === "#outbox") {
      await state(page, "chooseReviewer");
      assert.ok(await page.isDisabled("#open-outbox"));
      await pickReviewer(page);
      await page.click("#open-outbox");
    }
    await state(page, "outbox");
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
  await sent.locator(":scope > button").click();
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
  if (!revokeFromOutbox) {
    await activity(decision, "#outbox-activity", "accepted", 3);
    assert.ok((await decision.innerText("#activity-peer")).includes(intent.reviewer_id));
    if (threads) await acknowledge(decision, ["self", "peer", "self"]);
    await decision.click("#activity-items button:not(.open-thread)");
    await state(decision, "opinion");
    assert.ok((await decision.innerText("#opinion-details")).includes(comment));
    assert.ok(await decision.isHidden("#prepare-accept"));
    await activity(decision, "#return-list", "accepted", 3);
    await decision.click("#clear");
    await checkSent("accepted");
  }
  await sent.locator(":scope > button").click();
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
  if (revokeFromOutbox) {
    // A fresh tab has no receipt or invitation state. Keep the two stale lists open.
    const reopened = await owner.newPage();
    await reopened.goto(origin + root + "/receipt");
    assert.equal(await reopened.inputValue("#receipt"), "");
    await openSent("#outbox", reopened);
    await reopened.click("#outbox-items summary");
    await reopened.click(".revoke-share");
    await state(reopened, "confirmRevoke");
    const target = await reopened.innerText("#revocation");
    for (const value of ["Meeting", intent.reviewer_id, intent.task_id, JSON.parse(receipt).delegation_id]) {
      assert.ok(target.includes(value));
    }
    await reopened.click("#confirm-revoke");
    await state(reopened, "revoked");
    await openSent("#return-list", reopened);
    assert.ok(await reopened.isVisible("#outbox-empty"));
  } else {
    await share.click("#revoke");
    await share.click("#confirm-revoke");
    await state(share, "revoked");
  }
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
  await review.click("#inbox-activity");
  await state(review, "activity");
  assert.ok(await review.isVisible("#activity-empty"));
  assert.equal(await review.textContent("#activity-items"), "");
  assert.equal(await review.textContent("#activity-peer"), "");
  await sent.locator(":scope > button").click();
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
  await activity(decision, "#outbox-activity", "revoked", 2);
  await decision.click("#clear");
  assert.equal(await filter.textContent(), "");
  assert.equal(await decision.textContent("#activity-items"), "");
  phase = "inventory";
  await queue;
  assert.equal(failed, false);
  const loadReviewers = listed ? [["owner", "reviewers", 200]] : [];
  const threadCalls = actor => threads ? ["thread", "mark-read", "activity"].map(action => [actor, action, 200]) : [];
  assert.deepEqual(calls, [
    ...loadReviewers, ["owner", "preflight", 200], ["owner", "invite", 201],
    ["reviewer", "activity", 200], ...threadCalls("reviewer"),
    ["reviewer", "inbox", 200], ["reviewer", "open", 200], ["reviewer", "submit", 200],
    ["reviewer", "open", 200], ["reviewer", "inbox", 200],
    ...loadReviewers, ["owner", "outbox", 200], ["owner", "opinion", 200], ["owner", "accept", 200],
    ["owner", "outbox", 200],
    ...(revokeFromOutbox ? [] : [["owner", "activity", 200], ...threadCalls("owner"), ["owner", "opinion", 200],
      ["owner", "activity", 200], ...loadReviewers, ["owner", "outbox", 200]]),
    ["owner", "opinion", 200], ["owner", "acceptance", 200],
    ["owner", "opinion", 200], ["owner", "acceptance", 200], ...loadReviewers, ["owner", "outbox", 200],
    ...(revokeFromOutbox ? [...loadReviewers, ["owner", "outbox", 200]] : []),
    ["owner", "revoke", 200],
    ...(revokeFromOutbox ? [["owner", "outbox", 200]] : []),
    ["reviewer", "open", 404], ["reviewer", "open", 404],
    ["reviewer", "inbox", 200], ["reviewer", "activity", 200], ["owner", "opinion", 404],
    ...loadReviewers, ["owner", "outbox", 200], ["owner", "activity", 200],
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
