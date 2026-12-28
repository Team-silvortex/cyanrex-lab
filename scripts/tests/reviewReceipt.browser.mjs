import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileViewport, reachable } from "./platformMobile.mjs";
import { checkReviewFields, checkReviewErrors, checkBlankReview, checkLargeVerdicts, checkReviewKeyboardError,
  checkMailboxSpeech, checkZoomedKeyboardErrors, checkReviewMetadata } from "./helpers/reviewDocumentAccess.mjs";
import { accepted, choice, entry, id, markup, opinion, pageUrl, pin, receipt, sent, setup, task, work }
  from "./reviewBrowserFixture.mjs";

test("review requirements track the verdict without changing keyboard order", checkReviewFields);
test("invalid review fields describe their error until corrected", checkReviewErrors);
test("all-whitespace opinions explain the missing comment and preserve optional text", checkBlankReview);
test("the soft keyboard leaves the review error and focused field together on screen", checkReviewKeyboardError);
test("double text keeps long errors and the editor together above a narrow keyboard", checkZoomedKeyboardErrors);
test("mailbox actions announce the revision and peer without reading receipt identifiers", checkMailboxSpeech);
test("double text keeps every review choice readable at 320px", checkLargeVerdicts);
test("narrow review cards keep metadata words intact and wide cards pair labels with values", checkReviewMetadata);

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
  assert.equal(await rows.locator(".revoke-share").count(), 0);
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
  await page.click("#outbox-items li > button");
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
    assert.equal(await row.locator(":scope > button").count(), i < 2 ? 0 : 1);
    const revoke = row.locator("details button.revoke-share");
    assert.equal(await revoke.count(), 1);
    assert.ok(await revoke.isHidden());
    assert.ok(await row.locator("pre").isHidden());
    await row.locator("summary").click();
    assert.ok(await revoke.isVisible());
    assert.deepEqual(JSON.parse(await row.locator("pre").innerText()), { ...receipt, delegation_id: item.delegation_id });
  }
  await fits();
  await page.selectOption("#locale", "zh-CN");
  assert.ok((await rows.nth(1).innerText()).includes("待审阅"));
  await fits();
  await page.selectOption("#locale", "en");
  await fits();
  assert.equal(calls.length, 2);
  await rows.nth(2).locator(":scope > button").click();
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

test("listed mobile outbox revokes just the confirmed share and reloads its recipient and page on request", async t => {
  const selected = { ...sent, delegation_id: id(17), task_revision: 217, review_state: "read_only" };
  const other = { ...selected, delegation_id: id(16) };
  const selector = { ...receipt, delegation_id: selected.delegation_id };
  let revoked = false;
  const { page, calls, state, fits } = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [
      { reviewer_id: id(12), label: "Lee" }, { reviewer_id: sent.reviewer_id, label: "Min" },
    ] }),
    outbox: ({ offset }) => ({ schema_version: 1, offset, next_offset: offset ? null : 4,
      items: offset ? (revoked ? [other] : [other, selected]) : [] }),
    revoke: () => { revoked = true; return { ...selector, delegation_revision: 2 }; },
  }, "zh-Hant", 320, true);
  await mobileViewport(page);
  await page.tap("#outbox");
  await page.selectOption("#reviewer-choice", selected.reviewer_id);
  await page.tap("#open-outbox");
  await state("outbox");
  await page.tap("#outbox-next");
  const row = page.locator("#outbox-items li").nth(1);
  async function ask() {
    const details = row.locator("details");
    if (!await details.evaluate(node => node.open)) await details.locator("summary").tap();
    const action = details.locator("button.revoke-share");
    await reachable(action);
    await action.tap();
    await state("confirmRevoke");
    assert.ok(await page.locator("#cancel-revoke").evaluate(node => node === document.activeElement));
    assert.ok(await page.isHidden("#outbox-panel"));
    assert.ok(await page.isHidden("#start"));
  }
  await ask();
  await page.tap("#cancel-revoke");
  await state("outbox");
  assert.ok(await page.isHidden("#revocation"));
  assert.equal(calls.length, 3);
  await ask();
  const captions = new Set();
  for (const locale of ["zh-Hant", "ko", "en", "zh-CN"]) {
    await page.selectOption("#locale", locale);
    captions.add(await page.innerText("#confirm-revoke"));
    const summary = await page.innerText("#revocation");
    for (const value of [selected.title, selected.reviewer_id, selected.delegation_id, selected.task_id, "217"]) {
      assert.ok(summary.includes(value));
    }
    assert.ok(!summary.includes(other.delegation_id));
    assert.equal(await page.locator("#revocation img").count(), 0);
    await fits();
  }
  assert.equal(captions.size, 4);
  assert.equal(calls.length, 3);
  await reachable(page.locator("#confirm-revoke"));
  await page.tap("#confirm-revoke");
  await state("revoked");
  assert.ok(await page.isHidden("#confirm-revoke"));
  assert.equal(calls.length, 4);
  await fits();
  await page.tap("#return-list");
  await state("outbox");
  assert.equal(await page.locator("#outbox-items li").count(), 1);
  assert.ok(!(await page.textContent("body")).includes(selected.delegation_id));
  const query = offset => ({ action: "outbox", data: { schema_version: 1, offset, reviewer_id: selected.reviewer_id } });
  assert.deepEqual(calls, [
    { action: "reviewers", data: { schema_version: 1 } }, query(0), query(4),
    { action: "revoke", data: { ...selector, confirm: true } }, query(4),
  ]);
});

test("a lost outbox revoke response stays unknown and pagehide removes its private details", async t => {
  const { page, calls, state } = await setup(t, {
    outbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [{ ...sent, review_state: "accepted" }] }),
    revoke: () => null,
  }, "en", 1100);
  await page.click("#outbox");
  await page.click("#outbox-items summary");
  await page.click("#outbox-items button.revoke-share");
  await state("confirmRevoke");
  await page.click("#confirm-revoke");
  await state("revokeUnknown");
  assert.ok((await page.innerText("#revocation")).includes(sent.delegation_id));
  assert.ok(await page.isHidden("#confirm-revoke"));
  assert.ok(await page.isHidden("#cancel-revoke"));
  await page.selectOption("#locale", "ko");
  await state("revokeUnknown");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await state("draft");
  assert.equal(await page.inputValue("#receipt"), "");
  const body = await page.textContent("body");
  for (const value of [sent.title, sent.delegation_id, sent.task_id, sent.reviewer_id]) assert.ok(!body.includes(value));
  assert.deepEqual(calls, [
    { action: "outbox", data: { schema_version: 1, offset: 0 } },
    { action: "revoke", data: { ...receipt, confirm: true } },
  ]);
});

test("accepted entries never re-enable confirmation even after a failed detail check", async t => {
  let checks = 0;
  const { page, calls, state } = await setup(t, {
    outbox: () => ({ schema_version: 1, offset: 0, next_offset: null, items: [{ ...sent, review_state: "accepted" }] }),
    opinion: () => opinion, acceptance: () => ++checks > 1 ? accepted : null,
  });
  await page.click("#outbox");
  await page.click("#outbox-items li > button");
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
  assert.equal(await page.getByRole("button", { name: "의견 작성으로 이동" }).count(), 0);
  await page.locator("#inputs summary").last().click();
  await page.locator("#inputs details:last-child .hint").waitFor();
  assert.ok(await page.locator("#inputs details:last-child dl").isVisible());
  assert.ok((await page.innerText("#inputs details:last-child dl")).includes(work.inputs[1].sha256));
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

const minutes = "社区图书馆 · 读书会\n\t" + markup + "\n" + "阅读区安排与志愿者分组。\n".repeat(64);
function meetingNotes() {
  const inputs = [pin(10, minutes), pin(12, "讨论提纲\n" + minutes), pin(14, "后续安排")];
  const workspace = { authority_id: id(30), workspace_id: id(31) };
  const payload = inputs.map(({ artifact_id, revision_id, sha256 }, index) => ({
    kind: "text", language: "plaintext", filename: ["纪要.txt", "提纲.txt", "安排.txt"][index],
    artifact: { artifact_id, revision_id, sha256, workspace },
  }));
  return { ...work, inputs, manifest: { schema_version: 1, title: work.title, payload } };
}

test("opening a document puts readable text before optional IDs and keeps both reading positions across languages", async t => {
  const doc = meetingNotes();
  const { page, state, calls, fits } = await setup(t, { open: () => doc }, "zh-CN", 320);
  await page.tap("#open");
  await state("review");
  assert.equal(await page.innerText("#subject"), "共享版本 " + doc.task_revision);
  const attachments = page.locator("#inputs > details");
  const first = attachments.first(), body = first.locator("pre");
  await first.locator("summary").tap();
  await body.waitFor();
  assert.equal(await body.textContent(), minutes);
  assert.ok(await body.evaluate(p => p.getBoundingClientRect().top -
    p.closest("details").querySelector("summary").getBoundingClientRect().bottom < 32));
  assert.equal(await first.getByRole("region", { name: /纪要\.txt/ }).count(), 1);
  const ids = first.locator("dl"), toggle = first.locator("button[aria-expanded]");
  assert.ok(await ids.isHidden());
  await reachable(toggle);
  await toggle.tap();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.equal(await toggle.getAttribute("aria-controls"), await ids.getAttribute("id"));
  const fields = doc.inputs[0];
  assert.deepEqual(await ids.locator("dd").allTextContents(), [fields.artifact_id, fields.revision_id, fields.sha256]);
  await attachments.nth(1).locator("summary").tap();
  const texts = page.locator("#inputs pre");
  await texts.nth(1).waitFor();
  await texts.evaluateAll(nodes => nodes.forEach((p, i) => { p.scrollTop = 180 + i * 80; }));
  for (const locale of ["ko", "zh-Hant", "en", "zh-CN"]) {
    await page.selectOption("#locale", locale);
    assert.deepEqual(await texts.evaluateAll(nodes => nodes.map(p => p.scrollTop)), [180, 260]);
    assert.ok(await ids.isVisible());
    assert.equal(await attachments.last().locator("pre").count(), 0);
    assert.equal(await page.locator("#inputs img").count(), 0);
    assert.equal(await toggle.innerText(), { ko: "식별자 및 체크섬", "zh-Hant": "識別碼與摘要",
      en: "IDs and checksum", "zh-CN": "标识和摘要" }[locale]);
    await fits();
  }
  await first.locator("summary").tap();
  await body.waitFor({ state: "detached" });
  await page.tap("#clear");
  assert.equal(await page.textContent("#inputs"), "");
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
});

test("keyboard users can move between the selected text and an unsent opinion without submitting", async t => {
  const { page, state, calls } = await setup(t, { open: meetingNotes }, "en", 1120);
  const key = k => page.keyboard.press(k);
  const focused = selector => page.locator(selector).evaluate(el => document.activeElement === el);
  await page.focus("#open");
  await key("Enter");
  await state("review");
  await key("Tab");
  await key("Tab");
  const target = "#inputs > details:nth-child(2)";
  assert.ok(await focused(target + " summary"));
  await key("Enter");
  await page.locator(target + " pre").waitFor();
  await key("Tab");
  assert.ok(await focused(target + " pre"));
  await key("End");
  await page.waitForFunction(sel => document.querySelector(sel).scrollTop > 0, target + " pre");
  await key("Tab");
  assert.equal(await page.locator(":focus").textContent(), "Go to opinion");
  await key("Enter");
  assert.ok(await focused("#verdict"));
  await key("End");
  await key("Tab");
  assert.ok(await focused("#comment"));
  await page.keyboard.insertText("Please check paragraph 2.");
  await key("Shift+Tab");
  await key("Shift+Tab");
  assert.equal(await page.locator(":focus").textContent(), "Back to attachment 2");
  await key("Enter");
  assert.ok(await focused(target + " pre"));
  assert.ok(await page.locator(target + " pre").evaluate(p => p.scrollTop > 0));
  await key("Tab");
  await key("Enter");
  assert.ok(await focused("#comment"));
  assert.equal(await page.inputValue("#comment"), "Please check paragraph 2.");
  await key("Tab");
  await key("Enter");
  await state("preview");
  assert.ok(await focused("#back"));
  assert.ok(await page.getByRole("button", { name: "Go to opinion" }).isHidden());
  await key("Enter");
  assert.ok(await focused("#verdict"));
  await page.selectOption("#locale", "zh-Hant");
  assert.equal(await page.innerText("#return-to-text"), "返回附件 2");
  await page.click("#return-to-text");
  assert.ok(await focused(target + " pre"));
  await page.click(target + " summary");
  await page.locator("#return-to-text").waitFor({ state: "hidden" });
  assert.equal(await page.inputValue("#comment"), "Please check paragraph 2.");
  assert.deepEqual(calls, [{ action: "open", data: receipt }]);
});

test("owner checks the exact approval after a lost write, never resending confirm", async t => {
  const { page, calls, state, fits } = await setup(t, {
    opinion: () => opinion, accept: () => null, acceptance: () => accepted,
  }, "en", 1100);
  await page.click("#opinion");
  await state("opinion");
  assert.equal(await page.innerText("#opinion-details pre"), markup);
  assert.equal(await page.locator("#opinion-details").getByRole("region", { name: "Comment" }).count(), 1);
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
