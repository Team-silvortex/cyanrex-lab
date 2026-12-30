// The two original quotes and the author's follow-up belong to the thread.
// A reference and the reviewer's changes stay in this comparison only.
import assert from "node:assert/strict";

export async function referenceDuringReview({ owner, reviewer, question, answer, unsent, post, calls, mark }) {
  mark("reference-start");
  const checkpoint = calls.length;
  const condition = "Submission depends on editorial sign-off.";
  const original = unsent + "\nCopy: Thursday\nLayout: Wednesday\nRoom: Saturday";
  const quotes = reviewer.locator("#compared-messages blockquote");
  await reviewer.fill("#message-text", unsent);
  await reviewer.click("#messages-compare");
  await reviewer.click("#date-pairs button");
  assert.match(await reviewer.innerText("#comparison-hint"), /you were invited to review/i);
  await reviewer.locator("#compared-dates label").first().click();
  assert.match(await reviewer.innerText("#dates-status"), /preview.*draft.*send/i);
  await reviewer.click("#dates-append");
  assert.equal(await reviewer.inputValue("#message-text"), original);
  assert.ok(await reviewer.isHidden("#comparison-extra"));

  await post(owner, condition);
  mark("reference-arrived");
  await reviewer.locator("#extra-toggle").waitFor();
  assert.equal(await reviewer.inputValue("#message-text"), original);
  assert.ok(await reviewer.isVisible("#message-text:focus"));
  assert.equal(await reviewer.locator("#dates-mentions button").count(), 0);
  await reviewer.click("#composer-compare");
  await reviewer.click("#extra-toggle");
  await reviewer.fill("#extra-find", "sign-off");
  assert.equal(await reviewer.textContent("#extra-candidate blockquote"), condition);
  await reviewer.click("#extra-keep");
  assert.deepEqual(await quotes.allTextContents(), [question, answer]);
  await reviewer.click("#extra-source");
  assert.equal(await reviewer.textContent("#thread-messages li:focus .message-body"), condition);
  await reviewer.keyboard.press("Tab");
  assert.ok(await reviewer.isVisible("#thread-messages .compare-pick:focus"));
  await reviewer.keyboard.press("Enter");
  assert.ok(await reviewer.isVisible("#extra-source:focus"));

  mark("reference-revise");
  assert.match(await reviewer.innerText("#comparison-hint"), /you were invited to review/i);
  await reviewer.locator("#compared-dates label").nth(2).click();
  assert.match(await reviewer.innerText("#dates-status"), /preview.*draft.*remain/i);
  assert.equal(await reviewer.inputValue("#message-text"), original);
  await reviewer.click("#dates-append");
  const revised = original.replace("Copy: Thursday", "Copy · Undecided");
  assert.equal(await reviewer.inputValue("#message-text"), revised);
  assert.equal(await reviewer.textContent("#extra-reference blockquote"), condition);
  assert.deepEqual(await quotes.allTextContents(), [question, answer]);
  assert.equal(await owner.inputValue("#message-text"), "");
  assert.equal(await owner.textContent("#comparison-extra"), "");
  assert.ok(await reviewer.isVisible("#messages-read"));
  await reviewer.click("#messages-compare");
  assert.equal(await reviewer.textContent("#comparison-extra"), "");
  assert.equal(await reviewer.inputValue("#message-text"), revised);
  await reviewer.fill("#message-text", "");
  assert.deepEqual(calls.slice(checkpoint).filter(([, action]) => action !== "message-page"), [[0, "send-message"]]);
  return [question, answer, condition];
}

// The second browser signs in with the same saved profile on the next run.
// Leave an unsent draft and an active reference in it, and a private query in
// the owner's separate session, to distinguish them from the three messages.
export async function compareAfterRestart({ owner, reviewer, discussion, unsent, calls }) {
  const checkpoint = calls.length;
  await owner.click("#messages-compare");
  await owner.click("#extra-toggle");
  await owner.fill("#extra-find", "Only the owner searched for this");
  assert.ok(await owner.isHidden("#extra-candidate"));
  await reviewer.click("#messages-compare");
  await reviewer.click("#extra-toggle");
  assert.equal(await reviewer.inputValue("#extra-find"), "");
  for (const [i, query] of ["Layout", "Room"].entries()) {
    await reviewer.fill("#extra-find", query);
    assert.equal(await reviewer.textContent("#extra-candidate blockquote"), discussion[i]);
    await reviewer.click("#extra-keep");
  }
  assert.equal(await reviewer.textContent("#comparison-find"), "");
  assert.deepEqual(await reviewer.locator("#compared-messages blockquote").allTextContents(), discussion.slice(0, 2));
  assert.equal(await reviewer.inputValue("#extra-find"), "");
  await reviewer.click("#extra-toggle");
  await reviewer.fill("#extra-find", "Submission");
  await reviewer.click("#extra-keep");
  assert.equal(await reviewer.textContent("#extra-reference blockquote"), discussion[2]);
  assert.match(await reviewer.innerText("#comparison-hint"), /you were invited to review/i);
  assert.equal(await reviewer.locator("#compared-dates input:checked").count(), 0);
  await reviewer.fill("#message-text", unsent);
  await reviewer.locator("#compared-dates label").nth(1).click();
  await reviewer.click("#dates-append");
  assert.equal(await reviewer.inputValue("#message-text"), unsent + "\nCopy: Friday\nLayout: Wednesday\nRoom: Saturday");
  assert.equal(await owner.inputValue("#message-text"), "");
  assert.equal(await owner.textContent("#comparison-extra"), "");
  assert.equal(await owner.inputValue("#extra-find"), "Only the owner searched for this");
  assert.ok(calls.slice(checkpoint).every(([, action]) => action === "message-page"));
}
