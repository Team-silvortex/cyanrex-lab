import { listedReceipt, listedVerdict } from "./receipt-contracts.js";

export const mailboxes = Object.freeze(["inbox", "outbox"]);
const progress = {
  invited: "inboxInvited", read_only: "inboxReadOnly", submitted: "inboxSubmitted",
  commented: "outboxCommented", changes_requested: "outboxChanges", approved: "outboxApproved", accepted: "outboxAccepted",
};

export function mailboxView(components, { askRevoke, openMailboxThread, openThread }, { threads, workspace, threadActions }) {
  const { el, node, participant, show, timeline, timestamp } = components;
  const { t, locale, fields, hint, appendOpen, displayPager, unreadBadge } = components;

  function pageRow(box, item, index) {
    const outgoing = box === "outbox";
    const row = node("li"), summary = node("div"), heading = node("h3");
    summary.id = box + "-summary-" + index;
    heading.append(node("bdi", item.title));
    const state = node("span", t(progress[item.review_state]));
    state.className = "review-state";
    state.dataset.state = item.review_state;
    summary.append(heading, state, node("span", t("revision") + " " + item.task_revision));
    const ids = node("details");
    if (outgoing) {
      const revoke = node("button", t("revoke"));
      revoke.type = "button";
      revoke.className = "danger revoke-share";
      revoke.setAttribute("aria-describedby", summary.id + " outbox-reviewer");
      revoke.addEventListener("click", () => askRevoke(item));
      ids.append(node("summary", t("outboxReceipt")), fields(["task", item.task_id]), hint("outboxPrivate"),
        node("pre", JSON.stringify(listedReceipt(item), null, 2)), revoke);
    } else {
      ids.append(node("summary", t("identifiers")), fields(["task", item.task_id], ["delegation", item.delegation_id]));
    }
    // A description referencing the whole row would also read collapsed receipt details.
    const info = node("div");
    info.append(summary, ids);
    row.append(info);
    const description = summary.id + " " + participant[box].id;
    const actions = workspace ? threadActions(row, description, t("discuss"), () => openMailboxThread(item)) : row;
    if (!outgoing || listedVerdict(item)) appendOpen(actions, item, outgoing, description);
    return row;
  }

  function displayPage(box, page, chosenReviewer, reviewerId) {
    const list = el(box + "-items");
    list.replaceChildren();
    show(box + "-panel", page);
    const { id, label, field } = participant[box];
    const peer = page?.items[0]?.[field];
    show(id, peer);
    el(id).textContent = peer ? t(label) + " · " + peer : "";
    if (box === "outbox") {
      // A local selection is not a returned share. An empty page has no server-supplied peer.
      const filter = el("outbox-filter");
      const selected = page && chosenReviewer && reviewerId === chosenReviewer.reviewer_id;
      filter.replaceChildren();
      filter.hidden = !selected;
      if (selected) {
        filter.append(t("outboxFilter") + " · ", node("bdi", chosenReviewer.label));
        if (!peer) filter.append(node("br"), t(label) + " · " + chosenReviewer.reviewer_id);
      }
    }
    displayPager(box, page);
    page?.items.forEach((item, i) => list.append(pageRow(box, item, i)));
  }

  function activityRow(item, index, outgoing, format) {
    const { entry } = item;
    const row = node("li"), summary = node("div"), history = node("details");
    row.dataset.state = entry?.review_state ?? "revoked";
    summary.id = "activity-summary-" + index;
    const events = timeline(item, outgoing);
    const eventLine = ([key, date]) => {
      const line = node("div"), time = timestamp(date, format);
      line.className = "event-line";
      line.append(node("span", t(key)), time);
      return line;
    };
    summary.append(eventLine(events.pop()));
    if (entry) {
      const title = node("h3");
      title.append(node("bdi", entry.title), node("small", t("revision") + " " + entry.task_revision));
      summary.append(title);
    }
    history.append(node("summary", t("activityDetails")), ...events.map(eventLine));
    history.append(fields(["task", entry?.task_id], ["delegation", entry?.delegation_id ?? item.delegation_id]));
    summary.append(history);
    row.append(summary);
    if (entry) {
      const description = summary.id + " activity-peer";
      const controls = threads ? threadActions(row, description, t("viewThread"),
        () => openThread(item), item.unread || item.text_unread ? unreadBadge() : null) : row;
      if (!outgoing || listedVerdict(entry)) appendOpen(controls, item, outgoing, description);
    }
    return row;
  }

  function displayActivity(page, chosenReviewer, reviewerId) {
    const list = el("activity-items"), peer = el("activity-peer");
    list.replaceChildren();
    peer.replaceChildren();
    show("activity-panel", page);
    show("activity-peer", false);
    const unread = page?.items.filter(item => item.unread || item.text_unread).length;
    el("activity-unread").textContent = unread ? t("pageUnread").replace("{n}", unread) : "";
    show("activity-unread", unread);
    displayPager("activity", page);
    if (!page) return;
    const outgoing = page.box === "outbox";
    el("activity-heading").textContent = t(outgoing ? "activityOutbox" : "activityInbox");
    el("activity-mailbox").textContent = t(outgoing ? "myOutbox" : "myInbox");
    const { label, field } = participant[page.box];
    const first = page.items[0];
    const id = (first?.entry ?? first)?.[field] ?? reviewerId;
    if (id) {
      if (outgoing && id === chosenReviewer?.reviewer_id) peer.append(node("bdi", chosenReviewer.label), " · ");
      peer.append(t(label) + " · ", node("bdi", id));
      show("activity-peer", true);
    }
    const format = new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "medium" });
    page.items.forEach((item, i) => list.append(activityRow(item, i, outgoing, format)));
  }

  return ({ phase, page, reviewer_id }, chosenReviewer) => {
    for (const box of mailboxes) displayPage(box, phase === box ? page : undefined, chosenReviewer, reviewer_id);
    displayActivity(phase === "activity" ? page : undefined, chosenReviewer, reviewer_id);
  };
}
