// Real Chrome via the shipped receipt and message center. All host replies,
// users and minutes are synthetic. The real SQL exchange is checked separately.
import assert from "node:assert/strict";
import { entry, id, pageUrl, receipt, setup } from "../reviewBrowserFixture.mjs";

const issued = "2026-12-13T08:00:00Z", sent = "2026-12-13T08:05:00Z";
const minutes = ["周四交稿\n排版：周二\n预算：9,500 元", "交稿：周五\n进场：周六\n通过"];
const privateDraft = "预算：9,500 元  \n（第四版留在我这里）";
const item = { kind: "active", entry, issued_at: issued, reviewed_at: null, accepted_at: null,
  unread: true, text_unread: true };
const choose = n => '#thread-messages [data-sequence="' + n + '"] .compare-pick';
const pair = "#compared-dates", preview = "#dates-preview", append = "#dates-append";
const radios = pair + " input[type=radio]";
const composer = "#message-text";

async function open(t, texts = minutes, { width = 390, locale = "zh-CN", total = 2 } = {}) {
  const session = { total, denied: false };
  const ui = await setup(t, {
    conversations: ({ box }) => ({ schema_version: 1, box, offset: 0, next_offset: null, items: [{ ...item, last_message_at: sent }] }),
    "message-page": async ({ box, after, before }) => {
      if (before) await session.onOlder?.();
      if (session.denied) return Response.json({ schema_version: 1, error: { code: "not_found", outcome: "unconfirmed" } }, { status: 404 });
      const end = before ? before - 1 : after != null ? Math.min(after + 20, session.total) : session.total;
      const start = after ?? Math.max(0, end - 20);
      return { schema_version: 1, box, item, total: session.total, first_unread: 2, read_through: 0,
        messages: Array.from({ length: end - start }, (_, i) => {
          const sequence = i + start + 1;
          const own = sequence === 1 || sequence === 53;
          return { sequence, own, unread: !own, message_id: id(100 + sequence),
            sent_at: sent, text: texts[sequence - 1] ?? "Meeting note " + sequence };
        }) };
    },
  }, locale, width, false, true, true, true);
  const { page, state } = ui;
  const center = new URL("messages", pageUrl).href;
  await Promise.all([page.waitForURL(center), page.click("#center-link")]);
  await state("draft");
  await page.clock.install({ time: new Date(issued) });
  await page.clock.pauseAt(new Date(sent));
  await page.click("#center-inbox");
  await page.click("#conversation-items .open-thread");
  await state("thread");
  const compare = async (a = 1, b = 2) => {
    await page.click("#messages-compare");
    await page.click(choose(b));
    assert.ok(await page.isHidden(pair));
    await page.click(choose(a));
    assert.ok(await page.isVisible("#comparison-heading:focus"));
  };
  return { ...ui, compare, session };
}

function onlyReads(calls, ...cursors) {
  assert.deepEqual(calls, [
    { action: "conversations", data: { schema_version: 1, box: "inbox", offset: 0 } },
    ...[{}, ...cursors].map(cursor => ({ action: "message-page", data: { ...receipt, box: "inbox", ...cursor } })),
  ]);
}

export async function checkDraftDescription(t) {
  const { page, calls } = await open(t);
  const session = await page.context().newCDPSession(page);
  const draft = page.locator(composer);
  for (const [text, invalid] of [["", false], [privateDraft, false], ["  ", true], ["借阅安排", false]]) {
    await draft.fill(text);
    await draft.focus();
    assert.equal(await draft.getAttribute("aria-invalid"), String(invalid));
    assert.equal(await page.isVisible("#message-invalid"), invalid);
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const field = nodes.find(n => n.role.value === "textbox" &&
      n.properties?.some(p => p.name === "focused" && p.value.value));
    assert.equal(field?.name.value, await page.innerText('label[for="message-text"]'));
    const expected = [await page.innerText("#messages-help"), await page.innerText("#message-count")];
    if (invalid) expected.push(await page.innerText("#message-invalid"));
    assert.equal(field.description?.value, expected.join(" "));
    assert.equal(await draft.inputValue(), text);
  }
  await session.detach();
  onlyReads(calls);
}

export async function enlargedViewport(page) {
  await page.setViewportSize({ width: 320, height: 420 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
}

// No scrolling, clicks or locator actionability checks before this measurement.
export async function inSight(page, selector) {
  const visible = await page.locator(selector).evaluate(node => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return top >= -1 && bottom <= innerHeight + 1 && left >= -1 && right <= innerWidth + 1
      && node.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  });
  assert.ok(visible, selector + " should be readable without moving the page");
}

// Check the text itself. A focused row can fill the entire scroll box with metadata.
export async function assertMessageStart(page, sequence) {
  const visible = await page.locator('#thread-messages li[data-sequence="' + sequence + '"]:focus').evaluate(row => {
    const { top, bottom } = row.closest("ol").getBoundingClientRect();
    const body = row.querySelector(".message-body");
    const range = document.createRange();
    range.selectNodeContents(body);
    const line = range.getClientRects()[0];
    return line && line.height > 0 && row.getBoundingClientRect().top >= Math.max(top, 0) - 1
      && line.bottom <= Math.min(bottom, innerHeight) + 1
      && body.contains(document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2));
  });
  assert.ok(visible, "Read the byline and first line immediately on arrival");
}

export { append, choose, composer, minutes, onlyReads, open, pair, preview, privateDraft, radios };
