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
  // A reader can be at the end because they followed a quote there. Preserve
  // the row they are using, unless they have already scrolled away from it.
  const focused = list.contains(document.activeElement) && document.activeElement.closest("li");
  const reading = focused && focused.offsetTop + focused.offsetHeight > top
    && focused.offsetTop < top + list.clientHeight;
  const atEnd = !reading && atBottom(list);
  const anchor = reading ? focused : [...list.children].find(row => row.offsetTop + row.offsetHeight > top);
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
  function reveal(target, previous) {
    const rect = target.getBoundingClientRect();
    const view = window.visualViewport;
    const first = (view?.offsetTop ?? 0) + 8;
    const last = first + (view?.height ?? innerHeight) - 16 - rect.height;
    // Keep the focus ring in view. An oversized card starts at the title on
    // Tab and keeps the reader's line on refresh. Move the page once: Firefox
    // can reapply scrollIntoView after a subsequent scroll by the reader.
    const top = last >= first ? Math.max(first, Math.min(rect.top, last))
      : previous && previous.top + rect.height > first ? previous.top : first;
    if (Math.abs(rect.top - top) >= 0.5) window.scrollBy(0, rect.top - top);
  }
  list.addEventListener("focusin", ({ target }) => {
    if (target.matches(".open-thread:focus-visible")) reveal(target);
  });
  for (const direction of ["prev", "next", "refresh"]) {
    el("conversations-" + direction).onclick = () => {
      if (flow.state.phase === "conversations") flow.conversations(flow.state.page.box, direction);
    };
  }
  el("conversations").onclick = flow.showConversations;
  return (page, reviewer, center) => {
    const focused = page && list.contains(document.activeElement) && document.activeElement.matches(".open-thread")
      ? document.activeElement : null;
    const bounds = focused?.getBoundingClientRect();
    // Rebuild around the active button so a passive refresh never fires
    // another focus event for the same conversation.
    const activeRow = focused?.parentElement;
    let kept = false;
    for (const row of [...list.children]) if (row !== activeRow) row.remove();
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
      const open = !kept && focused?.dataset.share === entry.delegation_id ? focused : node("button");
      const summary = node("span");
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
      open.replaceChildren(summary, timestamp(last ?? item.issued_at, format));
      if (!last) open.append(node("small", t("startChat")));
      if (open === focused) kept = true;
      else {
        const row = node("li");
        row.append(open);
        list.insertBefore(row, kept ? null : activeRow ?? null);
      }
    }
    if (!kept) activeRow?.remove();
    // The unread filter can remove a row. Return to the list, never a different
    // share at the old position. Wait for the tools above the rows to settle.
    if (focused) return () => {
      if (document.hidden || document.activeElement !== (kept ? focused : document.body)) return;
      const target = kept ? focused : el("conversations-heading");
      if (!kept) target.focus({ preventScroll: true });
      if (bounds.bottom > 0 && bounds.top < innerHeight) reveal(target, kept && bounds);
    };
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
