// Stateless text-only presentation shared by the receipt panels. Only the entry
// point owns the selected reviewer and the current session's flow.
import { reviewPageSize } from "./receipt-contracts.js";

export const el = id => document.getElementById(id);
export const show = (id, visible) => { el(id).hidden = !visible; };

export function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (tag === "pre") element.tabIndex = 0;
  return element;
}
export const participant = {
  inbox: { id: "inbox-owner", label: "inboxOwner", field: "owner_id" },
  outbox: { id: "outbox-reviewer", label: "reviewer", field: "reviewer_id" },
};

export function timeline(item, outgoing) {
  if (item.kind === "revoked") return [["sharedByYou", item.issued_at], ["revokedByYou", item.revoked_at]];
  const { review_state: state } = item.entry;
  const readOnly = state === "read_only";
  const issued = outgoing ? (readOnly ? "sharedByYou" : "invitedByYou") : (readOnly ? "sharedWithYou" : "invitedYou");
  const events = [[issued, item.issued_at, outgoing]];
  if (item.reviewed_at) {
    const reviewed = {
      submitted: "submittedByYou", commented: "reviewerCommented", changes_requested: "reviewerChanges",
      approved: "reviewerApproved", accepted: "reviewerApproved",
    };
    events.push([reviewed[state], item.reviewed_at, !outgoing]);
  }
  if (item.accepted_at) events.push(["acceptedByYou", item.accepted_at, true]);
  return events;
}

export function timestamp(date, format) {
  const time = node("time", format.format(new Date(date)));
  time.dateTime = time.title = date;
  return time;
}

export function receiptComponents(t, locale, select) {
  // A persistent control may acquire a new meaning on redraw. Only the
  // currently displayed binding may act, even if an old callback was retained.
  function bindAction(control, action) {
    function run() {
      if (control.onclick === run && control.isConnected && !control.disabled && !control.closest("[hidden]")) action();
    }
    control.onclick = action ? run : null;
  }

  function hint(key) {
    const p = node("p", t(key));
    p.className = "hint";
    return p;
  }

  function fields(...items) {
    const dl = node("dl");
    for (const [key, value] of items) {
      if (value === null || value === undefined) continue;
      dl.append(node("dt", t(key)), node("dd", value));
    }
    return dl;
  }

  function appendOpen(row, item, outgoing, describedBy) {
    const open = node("button", t(outgoing ? "outboxOpen" : "inboxOpen"));
    open.type = "button";
    open.className = "open-work";
    open.setAttribute("aria-describedby", describedBy);
    bindAction(open, () => select(item));
    row.append(open);
    return open;
  }

  function displayPager(box, page) {
    show(box + "-empty", page?.items.length === 0);
    el(box + "-page").textContent = page ? t("inboxPage").replace("{n}", page.offset / reviewPageSize + 1) : "";
    if (!page) return;
    el(box + "-prev").disabled = page.offset === 0;
    el(box + "-next").disabled = page.next_offset === null;
  }

  function unreadBadge() {
    const badge = node("span", t("unread"));
    badge.className = "unread";
    return badge;
  }

  return { t, locale, el, node, show, participant, timeline, timestamp, hint, fields, appendOpen, displayPager, unreadBadge, bindAction };
}
