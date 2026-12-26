// Visible conversations use the same authenticated POSTs as manual navigation.
// A completed read can schedule another read, never a write or a failed request.
export function watchConversations(flow) {
  let timer, revision = 0;
  function schedule(immediate = false) {
    clearTimeout(timer);
    const ticket = ++revision;
    if (document.hidden || !["thread", "conversations"].includes(flow.state.phase)) {
      flow.pauseSync();
      return;
    }
    const { messages, total } = flow.state;
    const behind = messages && (messages.at(-1)?.sequence ?? 0) < total;
    timer = setTimeout(async () => {
      if (ticket !== revision || document.hidden) return;
      await flow.sync();
      if (ticket === revision) schedule();
    }, immediate ? 0 : behind ? 250 : 2500);
  }
  document.addEventListener("visibilitychange", () => schedule(true));
  return schedule;
}

const atBottom = list => list.scrollHeight - list.clientHeight - list.scrollTop <= 4;

export function enableJump(list, jump) {
  list.addEventListener("scroll", () => {
    if (atBottom(list)) jump.hidden = true;
  });
  jump.onclick = () => {
    list.scrollTop = list.scrollHeight;
    list.focus({ preventScroll: true });
    jump.hidden = true;
  };
}

// Anchor against the first visible row rather than the height of the entire list.
// Loading older pages can coincide with an incoming reply or a remote read marker.
export function readingPosition(list, jump) {
  const top = list.scrollTop;
  const atEnd = atBottom(list);
  const anchor = [...list.children].find(row => row.offsetTop + row.offsetHeight > top);
  if (!anchor) return null;
  const offset = anchor.offsetTop - top;
  const sequence = anchor.dataset.sequence;
  const first = list.firstElementChild.dataset.sequence;
  const last = list.lastElementChild.dataset.sequence;
  return () => {
    const row = [...list.children].find(item => item.dataset.sequence === sequence);
    if (row && (first !== list.firstElementChild.dataset.sequence || !atEnd)) {
      list.scrollTop = row.offsetTop - offset;
    } else list.scrollTop = list.scrollHeight;
    if (atBottom(list)) jump.hidden = true;
    else if (last !== list.lastElementChild.dataset.sequence) jump.hidden = false;
  };
}

export function conversationPanel({ el, t, node, flow, locale, show, displayPager, unreadBadge, timestamp }) {
  const list = el("conversation-items");
  for (const direction of ["prev", "next", "refresh"]) {
    el("conversations-" + direction).onclick = () => {
      if (flow.state.phase === "conversations") flow.conversations(flow.state.page.box, direction);
    };
  }
  el("conversations").onclick = flow.showConversations;
  return (page, reviewer, center) => {
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.share : undefined;
    list.replaceChildren();
    el("conversation-peer").replaceChildren();
    show("conversations-panel", page);
    displayPager("conversations", page);
    if (!page) return;
    const sent = page.box === "outbox";
    el("conversations-heading").textContent = t(center ? "conversationList" : sent ? "activityOutbox" : "activityInbox");
    const peer = page.items[0]?.entry[sent ? "reviewer_id" : "owner_id"] ?? flow.state.reviewer_id;
    if (peer) {
      const label = sent && peer === reviewer?.reviewer_id ? reviewer.label : t(sent ? "reviewerName" : "author");
      el("conversation-peer").append(node("bdi", label), " · ", node("bdi", peer));
    }
    const format = new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" });
    for (const item of page.items) {
      if (center?.onlyUnread && !item.text_unread && !item.unread) continue;
      const { entry, last_message_at: last } = item;
      const row = node("li"), open = node("button"), summary = node("span");
      open.type = "button";
      open.className = "open-thread";
      open.dataset.share = entry.delegation_id;
      open.onclick = () => flow.openThread(item);
      summary.append(node("bdi", entry.title), node("small", t("revision") + " " + entry.task_revision));
      if (item.text_unread || item.unread) {
        const badge = unreadBadge();
        if (center) badge.textContent = t(!item.text_unread ? "unreadUpdate" : item.unread ? "unreadBoth" : "unreadText");
        summary.append(badge);
      }
      open.append(summary, timestamp(last ?? item.issued_at, format));
      if (!last) open.append(node("small", t("startChat")));
      row.append(open);
      list.append(row);
      if (focused === entry.delegation_id) open.focus({ preventScroll: true });
    }
  };
}

// The integrated workspace starts with the participant's own inbox/outbox. Pasting
// an older receipt remains available without putting its identifiers in navigation.
export function workspaceAccess({ el, node, center }) {
  if (!document.documentElement.hasAttribute("data-workspace")) return null;
  el("share-link").href = "/platform/";
  el("share-link").dataset.t = "workspace";
  if (center) return null;
  el("mail-actions").prepend(el("inbox"), el("outbox"));
  el("conversations").classList.remove("primary");
  el("inbox").classList.add("primary");
  const access = node("details"), summary = node("summary"), start = el("start");
  access.id = "receipt-access";
  summary.dataset.t = "manualReceipt";
  start.before(access);
  access.append(summary, start);
  return () => {
    access.hidden = start.hidden;
    if (start.hidden) access.open = false;
  };
}

export function threadActions(row, description, label, onOpen, badge) {
  const group = document.createElement("div"), button = document.createElement("button");
  group.className = "thread-actions";
  button.type = "button";
  button.className = "open-thread";
  button.textContent = label;
  button.setAttribute("aria-describedby", description);
  button.addEventListener("click", onOpen);
  if (badge) button.append(badge);
  group.append(button);
  row.append(group);
  return group;
}
