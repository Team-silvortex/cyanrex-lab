// Actual workspace entry, three isolated sign-ins, real writes and a host restart.
// No fetch interception. Only constant phase labels and status codes leave this process.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { runToCleanup } from "./failure.mjs";
import { thirdEdition } from "../../../scripts/tests/helpers/thirdEdition.mjs";

const lines = createInterface({ input: process.stdin, terminal: false });
const input = lines[Symbol.asyncIterator]();
const read = async () => {
  const next = await input.next();
  assert.ok(!next.done && Buffer.byteLength(next.value) < 16 * 1024);
  return JSON.parse(next.value);
};
const emit = value => process.stdout.write(JSON.stringify(value) + "\n");
const advance = async () => assert.deepEqual(await read(), { continue: true });
let browser, persistent, directory, stage = "launch";
const offlineCleanup = [];

async function run(config) {
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  directory = await mkdtemp(join(tmpdir(), "cyanrex-collaboration-test-"));
  const launch = { executablePath: process.env.CYANREX_CHROMIUM_PATH, headless: true,
    env: { ...process.env, XDG_CONFIG_HOME: join(directory, "config"), XDG_DATA_HOME: join(directory, "data"),
      XDG_CACHE_HOME: join(directory, "cache") } };
  browser = await chromium.launch(launch);
  const origin = new URL(config.origin).origin, task = "/platform/v1/tasks/" + config.empty_id;
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const review = "/platform/reviews/receipt", api = "/platform/v1/reviews/";
  const question = "Is the date final? <draft>\nCopy: Thursday\nLayout: Wednesday", answer = "通过\nCopy: Friday\nRoom: Saturday";
  const comment = "Ready to circulate. <plain-text>";
  const people = ["index-owner-0", "index-owner-1", "index-owner-2"];
  assert.equal(config.username, people[0]);
  const errors = [], calls = [];
  let owner, reviewer, other, title = config.empty_title;
  const state = async (page, name, id = "status") => {
    stage = id + "-" + name;
    try { await page.locator("#" + id + "[data-state='" + name + "']").waitFor(); }
    catch (error) {
      const actual = await page.locator("#" + id).getAttribute("data-state", { timeout: 200 }).catch(() => "");
      if (["draft", "unknown", "error", "unavailable", "invalid", "loading", "busy", "unauthenticated",
        "conflict", "submitted", "opened", "active", "empty", "locked", "read_only", "review",
        "stale", "denied", "preview", "ready", "not-found", "failed", "checking", "pending"].includes(actual))
        stage += "-got-" + actual;
      throw error;
    }
  };
  const enter = async first => {
    const pages = [];
    for (let i = 0; i < people.length; i++) {
      stage = "new-context";
      const options = { acceptDownloads: true, ignoreHTTPSErrors: false, locale: "en-US",
        viewport: { width: i === 1 ? 390 : 1180, height: 820 } };
      // A disposable profile preserves the reviewer's actual OPFS across a
      // full Chrome process exit. Every run still signs out and signs in anew.
      let context;
      if (config.handoff && !first && i === 1) {
        persistent = await chromium.launchPersistentContext(join(directory, "recipient"), { ...launch, ...options });
        context = persistent;
      } else context = await browser.newContext(options);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", () => errors.push("page"));
      page.on("request", request => {
        const url = new URL(request.url());
        if (url.origin !== origin || url.username || url.password || url.hash ||
            !url.pathname.startsWith("/platform/") || request.headers().authorization) errors.push("origin");
        if (url.pathname.startsWith(api)) {
          if (request.method() !== "POST" || request.headers()["x-cyanrex-platform-request"] !== "1" ||
              url.search) errors.push("request");
          calls.push([i, url.pathname.slice(api.length)]);
        }
      });
      page.on("response", response => {
        const path = new URL(response.url()).pathname;
        if (path.startsWith(api) && !/\bno-store\b/.test(response.headers()["cache-control"] ?? ""))
          errors.push("cache");
      });
      await page.goto(origin + "/platform/");
      await state(page, "unauthenticated");
      await page.fill("#username", people[i]);
      await page.fill("#password", config.password);
      pages.push(page);
    }
    emit({ phase: first ? "ready_login" : "reauthorize" });
    const { otp } = await read();
    const sessions = new Set();
    for (const page of pages) {
      stage = "session-login";
      await page.fill("#otp", otp);
      await page.click("#login");
      await state(page, "active");
      const cookies = (await page.context().cookies(origin + "/platform/v1/session"))
        .filter(c => c.name === "cyanrex_platform_session");
      assert.equal(cookies.length, 1);
      const [cookie] = cookies;
      assert.ok(cookie.httpOnly && cookie.sameSite === "Strict" && cookie.path === "/platform/v1");
      sessions.add(cookie.value);
      assert.ok(await page.isVisible("#review-center"));
    }
    assert.equal(sessions.size, people.length);
    [owner, reviewer, other] = pages;
  };

  const safety = async () => {
    stage = "private-pages";
    for (const page of [owner, reviewer, other]) {
      assert.ok(await page.evaluate(() => !document.cookie && !localStorage.length && !sessionStorage.length &&
        !Object.hasOwn(window, "__firstBodyExecuted") && document.documentElement.scrollWidth <= innerWidth + 1));
      const text = await page.textContent("body");
      assert.ok(!text.includes(config.foreign_title) && !text.includes("Private fourth edition"));
    }
    assert.deepEqual(errors, []);
  };
  const workspace = async page => {
    stage = "back-to-workspace";
    if (page.url() !== origin + "/platform/") {
      assert.equal(await page.getAttribute("#share-link", "href"), "/platform/");
      await page.click("#share-link");
      await page.waitForURL(origin + "/platform/");
    }
    await state(page, "active");
  };
  const openTask = async empty => {
    await workspace(owner);
    await owner.click("#load-tasks");
    await state(owner, "listed", "task-read-state");
    await owner.click('#task-list button[data-task-id="' + config.empty_id + '"]');
    await state(owner, empty ? "empty" : "opened", "task-read-state");
    assert.equal(await owner.textContent("#task-content-title"), title);
    if (!empty) assert.equal(await owner.textContent("#task-text"), thirdEdition.text);
  };
  const signOut = async () => {
    await safety();
    for (const page of [owner, reviewer, other]) {
      await workspace(page);
      await page.click("#logout");
      await page.click("#confirm-logout");
      await state(page, "unauthenticated");
      assert.ok(await page.isHidden("#review-center"));
      await page.context().close();
      if (page.context() === persistent) persistent = undefined;
    }
  };
  const center = async page => {
    stage = "review-center";
    if (page.url() === origin + "/platform/") await page.click("#review-center");
    else if (await page.isVisible("#clear")) await page.click("#clear");
    await page.waitForURL(origin + review);
    await state(page, "draft");
    await page.locator("html[data-workspace][data-messages][data-threads]").waitFor();
  };

  await enter(true);
  const linked = process.env.CYANREX_TEST_LOCAL_HANDOFF;
  assert.ok(linked === undefined || linked === "1");
  const library = config.handoff && linked ? await import("./library.mjs") : undefined;
  stage = "offline-author";
  const editions = library ? await import("./editions.mjs") : undefined;
  const author = await editions?.prepareEditions({ after: fn => offlineCleanup.push(fn) }, directory);
  await openTask(true);
  assert.ok(await owner.isVisible("#task-share"));
  stage = "deliver";
  await owner.click("#task-delivery summary");
  const [chooser] = await Promise.all([owner.waitForEvent("filechooser"), owner.click("#delivery-open")]);
  await chooser.setFiles(author?.file ?? {
    name: "synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(thirdEdition)),
  });
  await owner.locator("#delivery-dialog[open]").waitFor();
  assert.equal(await owner.textContent("#delivery-text"), thirdEdition.text);
  const [download] = await Promise.all([owner.waitForEvent("download"), owner.click("#delivery-download")]);
  const check = await readFile(await download.path());
  assert.ok(check.length < 4096 && !check.includes(thirdEdition.text));
  await owner.click("#delivery-send");
  await state(owner, "saved", "delivery-state");
  assert.equal(await owner.textContent("#task-text"), thirdEdition.text);
  await owner.locator("#task-share").waitFor();
  assert.equal(calls.length, 0);
  await safety();
  emit({ phase: "delivered" }); await advance();

  const issue = async (label, mode) => {
    stage = "start-invitation";
    await owner.click("#task-share");
    await state(owner, "draft", "invite-state");
    assert.equal(await owner.inputValue("#invite-recipient"), "");
    assert.equal(await owner.inputValue("#invite-mode"), "share");
    const [recipient] = await owner.selectOption("#invite-recipient", { label });
    await owner.selectOption("#invite-mode", mode);
    await owner.click("#invite-preview");
    await state(owner, "ready", "invite-state");
    const before = await owner.textContent("#invite-summary");
    for (const value of [label, recipient, title, config.empty_id, thirdEdition.filename])
      assert.ok(before.includes(value));
    assert.ok(!before.includes(thirdEdition.text));
    const requests = calls.length;
    await owner.click("#invite-confirm");
    await state(owner, "issued", "invite-state");
    assert.deepEqual(calls.slice(requests), [[0, mode]]);
    const id = await owner.textContent("#invite-receipt");
    assert.match(id, /^[0-9a-f-]{36}$/);
    await owner.click("#invite-cancel");
    return { id, recipient };
  };
  const choose = async (page, grant) => {
    await state(page, "chooseReviewer");
    await page.selectOption("#reviewer-choice", grant.recipient);
    await page.click("#open-outbox");
  };
  const outbox = async (grant, expected) => {
    await center(owner);
    await owner.click("#outbox");
    await choose(owner, grant);
    await state(owner, "outbox");
    const row = owner.locator("#outbox-items li");
    assert.equal(await row.count(), 1);
    assert.equal(await row.locator(".review-state").getAttribute("data-state"), expected);
    assert.ok(!(await row.textContent()).includes(comment));
    await row.locator("details summary").click();
    const receipt = JSON.parse(await row.locator("pre").innerText());
    assert.equal(receipt.delegation_id, grant.id);
    return receipt;
  };
  const revoke = async (grant, expected) => {
    const receipt = await outbox(grant, expected);
    await owner.click("#outbox-items .revoke-share");
    await state(owner, "confirmRevoke");
    for (const value of [title, grant.recipient, config.empty_id, grant.id]) {
      assert.ok((await owner.innerText("#revocation")).includes(value));
    }
    await owner.click("#confirm-revoke");
    await state(owner, "revoked");
    await owner.click("#return-list");
    await state(owner, "outbox");
    assert.ok(await owner.isVisible("#outbox-empty"));
    return receipt;
  };
  const inbox = async (page, grant, expected) => {
    await center(page);
    await page.click("#inbox");
    await state(page, "inbox");
    if (!grant) {
      assert.ok(await page.isVisible("#inbox-empty"));
      assert.equal(await page.textContent("#inbox-items"), "");
      return;
    }
    const row = page.locator("#inbox-items li");
    assert.equal(await row.count(), 1);
    assert.equal(await row.locator(".review-state").getAttribute("data-state"), expected);
    const text = await row.textContent();
    assert.ok(text.includes(grant.id) && text.includes(title) && !text.includes(thirdEdition.text));
  };
  const open = async (page, phase) => {
    stage = "open-row";
    await page.click("#inbox-items li .open-work");
    await state(page, phase);
    assert.ok(await page.isHidden("#prepare-accept"));
    const details = page.locator("#inputs details");
    await details.locator("summary").click();
    await details.locator("pre").waitFor();
    assert.equal(await details.locator("pre").textContent(), thirdEdition.text);
    assert.equal(await page.locator("#inputs script").count(), 0);
  };
  const denied = async (page, action, body) => {
    stage = "denied-" + action;
    const result = await page.evaluate(async ({ path, body }) => {
      const response = await fetch(path, { method: "POST", mode: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
        body: JSON.stringify(body) });
      await response.arrayBuffer();
      return response.status;
    }, { path: api + action, body });
    assert.equal(result, 404);
  };
  const thread = async (page, grant, messages) => {
    await center(page);
    await page.click("#activity");
    await page.click(page === owner ? "#activity-outbox" : "#activity-inbox");
    if (page === owner) await choose(page, grant);
    await state(page, "activity");
    const row = page.locator("#activity-items li").filter({ hasText: grant.id });
    await row.locator(".open-thread").click();
    await state(page, "thread");
    assert.deepEqual(await page.locator("#thread-messages .message-body").allTextContents(), messages);
    assert.equal(await page.inputValue("#message-text"), "");
    assert.equal(await page.getAttribute("#messages-compare", "aria-expanded"), "false");
    for (const id of ["comparison-find", "comparison-extra", "compared-messages", "compared-dates"])
      assert.equal(await page.locator("#" + id + " > *").count(), 0);
  };
  const post = async (page, text) => {
    stage = "send-message";
    await page.fill("#message-text", text);
    await page.click("#message-send");
    await state(page, "thread");
    assert.equal(await page.inputValue("#message-text"), "");
    assert.equal(await page.locator("#thread-messages .message-body").last().textContent(), text);
    assert.equal(await page.locator("#thread-messages draft").count(), 0);
  };
  const approve = async page => {
    stage = "review-preview";
    await page.selectOption("#verdict", "approved");
    await page.fill("#comment", comment);
    await page.click("#preview");
    await state(page, "preview");
  };

  const accept = async (grant, active, revision) => {
    assert.deepEqual(await outbox(grant, "approved"), active);
    await owner.click("#outbox-items li .open-work");
    await state(owner, "opinion");
    assert.ok((await owner.innerText("#opinion-details")).includes(comment));
    await owner.click("#prepare-accept");
    await state(owner, "confirming");
    const decision = owner.waitForRequest(r => r.url() === origin + api + "accept");
    await owner.click("#confirm-accept");
    await state(owner, "accepted");
    const accepted = (await decision).postDataJSON();
    assert.equal(accepted.task_revision, revision);
    assert.equal(accepted.task_id, config.empty_id);
    await denied(reviewer, "accept", accepted);
    await denied(other, "accept", accepted);
    assert.equal(accepted.delegation_id, grant.id);
    return accepted;
  };

  // Limited reading and the right to offer an opinion are separate grants.
  const view = await issue("Min", "share");
  await inbox(other, view, "read_only");
  await open(other, "read_only");
  assert.ok(await other.isHidden("#preview"));
  const readOnlyReceipt = await outbox(view, "read_only");
  await denied(other, "submit", { ...readOnlyReceipt, verdict: "approved", comment });
  await inbox(reviewer, null);
  const readOnly = await revoke(view, "read_only");
  await denied(other, "open", readOnly);
  await openTask(false);
  const yun = await issue("Yun", "invite");
  const min = await issue("Min", "invite");
  assert.equal(new Set([yun.id, min.id, view.id]).size, 3);
  await inbox(other, min, "invited");
  await open(other, "review");
  await approve(other);
  const revoked = await revoke(min, "invited");
  // Revoking while a real confirmation is open must invalidate the pending opinion.
  const pending = other.waitForResponse(r => r.url() === origin + api + "submit");
  await other.click("#confirm-submit");
  assert.equal((await pending).status(), 404);
  await state(other, "unknown");
  await denied(other, "open", revoked);
  await denied(other, "thread", { ...revoked, box: "inbox" });
  await denied(other, "send-message", { ...revoked, box: "inbox", confirm: true,
    text: question, message_id: "342ada56-fb37-4fc6-a89f-000000000001" });
  await inbox(other, null);
  const active = await outbox(yun, "invited");
  await denied(other, "open", active);
  await denied(other, "message-page", { ...active, box: "inbox" });
  await inbox(reviewer, yun, "invited");
  await reviewer.click("#inbox-items .open-thread");
  await state(reviewer, "thread");
  assert.deepEqual(await reviewer.locator("#thread-messages .message-body").allTextContents(), []);
  await post(reviewer, question);
  await owner.click("#outbox-items .open-thread");
  await state(owner, "thread");
  assert.deepEqual(await owner.locator("#thread-messages .message-body").allTextContents(), [question]);
  // Chat text is never a review or an acceptance, even if it literally says "approved".
  await post(owner, answer);
  await reviewer.locator("#thread-messages .message-body").nth(1).waitFor();
  assert.deepEqual(await reviewer.locator("#thread-messages .message-body").allTextContents(), [question, answer]);
  stage = "resume-discussion";
  assert.match(await reviewer.innerText("#thread-jump-review"), /invited/i);
  const unsent = "Keep this unsent until I finish reading.\nBudget: 9,500";
  await reviewer.fill("#message-text", unsent);
  await reviewer.click("#messages-first-unread");
  assert.equal(await reviewer.textContent("#thread-messages .message-unread:focus .message-body"), answer);
  await reviewer.click("#thread-jump-review");
  assert.ok(await reviewer.isVisible("#thread-updates:focus"));
  await reviewer.click("#thread-jump-messages");
  assert.ok(await reviewer.isVisible("#thread-messages:focus"));
  stage = "compare-originals";
  await reviewer.click("#messages-compare");
  await reviewer.locator(".compare-pick").last().click();
  await reviewer.locator(".compare-pick").first().click();
  const quotes = reviewer.locator("#compared-messages article");
  assert.deepEqual(await quotes.locator("blockquote").allTextContents(), [question, answer]);
  assert.deepEqual(await quotes.evaluateAll(items => items.map(item => item.dataset.sender)), ["self", "peer"]);
  // The author's third edition became revision 2 of this private task.
  assert.equal(await reviewer.innerText("#comparison-heading"), "Compare messages · Revision 2");
  assert.equal(await owner.locator("#compared-messages article").count(), 0);
  stage = "review-dates";
  const checkpoint = calls.length;
  assert.equal(await reviewer.innerText("#compared-dates legend"), "Copy");
  assert.equal(await reviewer.textContent("#dates-preview"), "Layout: Wednesday\nRoom: Saturday");
  assert.ok(await reviewer.isDisabled("#dates-append"));
  await reviewer.locator("#compared-dates label").nth(1).click();
  assert.equal(await reviewer.textContent("#dates-preview"), "Copy: Friday\nLayout: Wednesday\nRoom: Saturday");
  await reviewer.locator("#compared-dates label").nth(2).click();
  const proposal = "Copy · Undecided\nLayout: Wednesday\nRoom: Saturday";
  assert.equal(await reviewer.textContent("#dates-preview"), proposal);
  assert.equal(await reviewer.inputValue("#message-text"), unsent);
  await reviewer.click("#dates-append");
  assert.equal(await reviewer.inputValue("#message-text"), unsent + "\n" + proposal);
  assert.equal(await owner.inputValue("#message-text"), "");
  assert.ok(await reviewer.isDisabled("#dates-append"));
  await reviewer.click("#composer-compare");
  await reviewer.locator("#compared-dates label").first().click();
  assert.equal(await reviewer.textContent("#dates-preview"), "Copy: Thursday");
  await reviewer.click("#dates-append");
  assert.equal(await reviewer.inputValue("#message-text"), unsent + "\nCopy: Thursday\nLayout: Wednesday\nRoom: Saturday");
  await reviewer.click("#composer-compare");
  await reviewer.locator("#compared-dates label").nth(2).click();
  await reviewer.click("#dates-append");
  assert.equal(await reviewer.inputValue("#message-text"), unsent + "\n" + proposal);
  // The author can independently inspect the two dates directly. No one
  // else receives the reviewer's choice or the private portion of the draft.
  await owner.click("#messages-compare");
  await owner.click("#date-pairs button");
  assert.deepEqual(await owner.locator("#compared-messages blockquote").allTextContents(), [question, answer]);
  assert.match(await owner.innerText("#comparison-hint"), /you requested a review/i);
  assert.equal(await owner.locator("#compared-dates input:checked").count(), 0);
  assert.ok(await owner.isDisabled("#dates-append"));
  assert.equal(await owner.inputValue("#message-text"), "");
  await owner.click("#messages-compare");
  assert.match(await reviewer.innerText("#thread-jump-review"), /invited/i);
  assert.ok(calls.slice(checkpoint).every(([, action]) => action === "message-page"));
  await reviewer.click("#comparison-reply");
  assert.ok(await reviewer.isVisible("#message-text:focus"));
  await reviewer.click("#composer-compare");
  assert.ok(await reviewer.isVisible("#comparison-heading:focus"));
  assert.equal(await quotes.count(), 2);
  await quotes.nth(1).locator(".show-original").click();
  assert.equal(await reviewer.textContent("#thread-messages li:focus .message-body"), answer);
  await reviewer.click("#messages-compare");
  assert.equal(await quotes.count(), 0);
  assert.equal(await reviewer.inputValue("#message-text"), unsent + "\n" + proposal);
  assert.equal(await reviewer.textContent("#compared-dates"), "");
  assert.ok(await reviewer.isVisible("#messages-read"));
  assert.ok(!calls.some(([, action]) => ["mark-read", "mark-messages-read"].includes(action)));
  await reviewer.fill("#message-text", "");
  await safety();
  emit({ phase: "discussed" }); await advance();
  if (config.handoff) {
    const { publishFiles, receiveFiles, resumeFiles } = await import("./files.mjs");
    const { referenceDuringReview, compareAfterRestart } = await import("./reference.mjs");
    const phase = async name => { emit({ phase: name }); await advance(); };
    const checks = { calls, phase, safety, directory, denied, scale: config.scale, mark: value => { stage = value; } };
    const discussion = await referenceDuringReview({ owner, reviewer, question, answer, unsent, post, calls, mark: checks.mark });
    await safety();
    await phase("referenced");
    // This opt-in gate adds real offline work at both ends. All normal host,
    // byte and database assertions run identically in either mode.
    stage = "offline-reopen";
    await author?.checkPrivateEdition();
    stage="offline-export";
    const exported=await library?.exportLibrary(directory);
    const large = await publishFiles({ ...checks, owner, reviewer, other, exported });
    await signOut();
    await phase("granted");
    await enter(false);
    await thread(owner, yun, discussion);
    await thread(reviewer, yun, discussion);
    await center(other);
    stage = "reference-reopen";
    await compareAfterRestart({ owner, reviewer, discussion, unsent, calls });
    const previous = await receiveFiles({ ...checks, owner, reviewer, other, large });
    stage = "reference-before-signout";
    assert.equal(await reviewer.textContent("#extra-reference blockquote"), discussion[2]);
    assert.equal(await reviewer.inputValue("#message-text"), unsent + "\nCopy: Friday\nLayout: Wednesday\nRoom: Saturday");
    await signOut();
    await phase("checkpoint");
    await enter(false);
    await thread(owner, yun, discussion);
    await thread(reviewer, yun, discussion);
    await center(other);
    await resumeFiles({ ...checks, owner, reviewer, other, large, previous, withdraw: () => revoke(yun, "invited") });
    await signOut();
    // No workspace context or process is needed during the cold offline import.
    stage = "workspace-close";
    await browser.close(); browser = null;
    stage = "offline-import";
    if (library) await library.importLibrary(directory);
    return;
  }
  assert.equal(await owner.locator("#thread-files").count(), 0);

  await reviewer.click("#thread-back");
  await state(reviewer, "inbox");
  assert.equal(await reviewer.getAttribute("#inbox-items .review-state", "data-state"), "invited");
  await open(reviewer, "review");
  await approve(reviewer);
  await reviewer.click("#confirm-submit");
  await state(reviewer, "submitted");
  await safety();
  emit({ phase: "reviewed" }); await advance();

  const accepted = await accept(yun, active, 2);
  await signOut();
  emit({ phase: "decided" }); await advance();

  // Discard all original sessions. Reopen a fresh process against the same approved config.
  await enter(false);
  assert.deepEqual(await outbox(yun, "accepted"), active);
  await owner.click("#outbox-items li .open-work");
  await state(owner, "opinion");
  assert.ok(await owner.isHidden("#prepare-accept"));
  await owner.click("#check-acceptance");
  await state(owner, "accepted");
  await inbox(reviewer, yun, "submitted");
  await open(reviewer, "submitted");
  assert.ok(await reviewer.isHidden("#preview"));
  await thread(reviewer, yun, [question, answer]);
  assert.equal(await reviewer.inputValue("#message-text"), "");
  assert.equal(await reviewer.textContent("#compared-dates"), "");
  assert.match(await reviewer.innerText("#thread-jump-review"), /you submitted a review/i);
  await thread(owner, yun, [question, answer]);
  assert.match(await owner.innerText("#thread-jump-review"), /you accepted this revision/i);
  // Reopen the same two messages after a real review and acceptance. The
  // latest recorded event is specific to the participant viewing the pair.
  const sinceAcceptance = calls.length;
  for (const [reader, event] of [[reviewer, /you submitted a review/i], [owner, /you accepted this revision/i]]) {
    await reader.click("#messages-compare");
    await reader.click("#date-pairs button");
    assert.deepEqual(await reader.locator("#compared-messages blockquote").allTextContents(), [question, answer]);
    assert.match(await reader.innerText("#comparison-hint"), event);
    assert.equal(await reader.inputValue("#message-text"), "");
    await reader.click("#messages-compare");
  }
  assert.ok(calls.slice(sinceAcceptance).every(([, action]) => action === "message-page"));
  await inbox(other, null);
  await denied(other, "open", revoked);
  await safety();
  emit({ phase: "reopened" }); await advance();

  // Advancing the private edition cannot carry over an old decision or grant.
  await openTask(false);
  await owner.click("#edit-task");
  title = "New private edition";
  await owner.fill("#task-edit-title", title);
  await owner.click("#save-task-metadata");
  await owner.click("#confirm-save-metadata");
  await state(owner, "saved", "task-edit-state");
  await denied(owner, "accept", { ...accepted, task_revision: 3 });
  await denied(reviewer, "open", active);
  await inbox(reviewer, null);
  emit({ phase: "superseded" }); await advance();

  // Start from a clean slate. Explicitly accept the next edition, then withdraw
  // access to that grant. Neither the old discussion nor its verdict is inherited.
  await openTask(false);
  const fresh = await issue("Yun", "invite");
  assert.notEqual(fresh.id, yun.id);
  const renewed = await outbox(fresh, "invited");
  await inbox(reviewer, fresh, "invited");
  await reviewer.click("#inbox-items .open-thread");
  await state(reviewer, "thread");
  assert.deepEqual(await reviewer.locator("#thread-messages .message-body").allTextContents(), []);
  assert.ok(await reviewer.isHidden("#messages-first-unread"));
  assert.match(await reviewer.innerText("#thread-jump-review"), /invited/i);
  await reviewer.click("#thread-back");
  await state(reviewer, "inbox");
  await open(reviewer, "review");
  await approve(reviewer);
  await reviewer.click("#confirm-submit");
  await state(reviewer, "submitted");
  const next = await accept(fresh, renewed, 3);
  assert.notEqual(next.review_id, accepted.review_id);
  emit({ phase: "accepted_new" }); await advance();

  const closed = await revoke(fresh, "accepted");
  assert.deepEqual(closed, renewed);
  await denied(reviewer, "open", closed);
  await denied(reviewer, "message-page", { ...closed, box: "inbox" });
  await inbox(reviewer, null);
  await inbox(other, null);
  emit({ phase: "withdrawn" }); await advance();
  await signOut();
  stage = "workspace-close";
  await browser.close(); browser = null;
}

const failure = await runToCleanup({
  run: async () => run(await read()),
  stage: () => stage,
  async cleanup() {
    const results = await Promise.allSettled(offlineCleanup.reverse().map(fn => fn()));
    await persistent?.close().catch(() => {});
    await browser?.close().catch(() => {});
    lines.close();
    if (directory) await rm(directory, { recursive: true, force: true });
    assert.ok(results.every(item => item.status === "fulfilled"));
  },
});
if (failure) process.exitCode = 1;
emit(failure ?? { phase: "complete" });
