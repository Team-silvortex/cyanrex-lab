// The shipped page and CSP under a synthetic conversation. Both small and
// sparse-file cases enter via the same invitations and file controls.
import {setup, entry, id, sent} from "./reviewBrowserFixture.mjs";
import {mobileViewport, reachable} from "./platformMobile.mjs";
import {card, original, digest} from "./helpers/fileHandoff.mjs";

export const sha256 = digest(original).toString("hex");
export const active = (thread, snapshot_id) => ({ thread, snapshot_id, state: "available", sha256, expires_at: 2100000000 });
export const states = (page, name) => page.locator('#files-state[data-state="' + name + '"]').waitFor();
export const requests = calls => calls.map(row => row.action).filter(name => name.startsWith("files/"));

export async function open(t, {
  owner = false, locale = "en", width = 390, documents = [card], replies = {}, beforeFiles,
} = {}) {
  const box = owner ? "outbox" : "inbox";
  const row = { kind: "active", entry: owner ? { ...sent, review_state: "invited" } : entry,
    issued_at: "2026-12-13T08:00:00Z", reviewed_at: null, accepted_at: null, unread: !owner, text_unread: false };
  const ui = await setup(t, {
    reviewers: () => ({ schema_version: 1, reviewers: [{ reviewer_id: sent.reviewer_id, label: "Ming" }] }),
    [box]: ({ offset }) => ({ schema_version: 1, offset, items: [row.entry], next_offset: null }),
    "message-page": () => ({ schema_version: 1, box, item: row, total: 0, messages: [], read_through: 0, first_unread: null }),
    "files/list": thread => ({ thread, cards: documents.map((doc, i) => ({
      snapshot_id: id(30+i), snapshot: JSON.stringify(doc),
    })) }),
    "files/status": ({ thread, snapshot_id }) => active(thread, snapshot_id),
    ...replies,
  }, locale, width, true, true, true, true, true, true);
  const { page, state } = ui;
  if (width <= 500) await mobileViewport(page);
  await page.click("#" + box);
  if (owner) {
    await page.selectOption("#reviewer-choice", sent.reviewer_id);
    await page.click("#open-outbox");
  }
  await state(box);
  await page.click("#" + box + "-items .open-thread");
  await state("thread");
  await page.fill("#message-text", "draft remains private");
  await reachable(page.locator("#thread-files"));
  await beforeFiles?.(page);
  await page.click("#thread-files");
  return ui;
}
