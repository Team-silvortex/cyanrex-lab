import { messageBytes, messageLimit, validMessage } from "./receipt-contracts.js";

export function threadView(components, { olderMessages, refreshThread, markMessagesRead, markRead, sendMessage },
  { live, messaging, readingPosition }) {
  const { el, node, participant, show, timeline, timestamp } = components;
  const { t, locale, appendOpen, unreadBadge } = components;

  function threadLine(own, outgoing, date, format, unread, text) {
    const row = node("li"), meta = node("div");
    row.dataset.sender = own ? "self" : "peer";
    meta.append(node("strong", t(own ? "you" : outgoing ? "reviewerName" : "author")), timestamp(date, format));
    if (unread) meta.append(unreadBadge());
    row.append(meta, node("p", text));
    return row;
  }

  function updateComposer() {
    const draft = el("message-text"), text = draft.value;
    const valid = validMessage(text);
    const invalid = !!text && !valid;
    const length = new TextEncoder().encode(text).length;
    el("message-count").textContent = length + " / " + messageBytes + " " + t("bytes");
    draft.setAttribute("aria-invalid", String(invalid));
    show("message-invalid", invalid);
    el("message-send").disabled = draft.disabled || draft.readOnly || !valid;
  }

  // Retire controls when their snapshot goes away. The text area is the only draft store.
  function threadButton(id, handler) {
    const button = el(id);
    if (!button.onclick && !handler) return;
    button.onclick = null;
    const current = button.cloneNode(true);
    current.onclick = handler;
    button.replaceWith(current);
  }

  function displayMessages({ thread, messages, keepDraft, sentMessage, total, firstUnread }, outgoing, format) {
    const list = el("thread-messages"), draft = el("message-text");
    const full = (total ?? messages?.length) === messageLimit;
    const restore = live && messages && readingPosition(list, el("messages-latest"));
    if (!restore || sentMessage) show("messages-latest", false);
    const earlier = live && messages?.[0]?.sequence > 1;
    const hiddenUnread = earlier && firstUnread !== null && firstUnread < messages[0].sequence;
    show("message-window", live && messages);
    show("messages-older", earlier);
    show("older-unread", hiddenUnread);
    el("messages-range").textContent = live && messages ? t("syncActive") + " · " + messages.length + " / " + total : "";
    threadButton("messages-older", earlier ? () => olderMessages(thread) : null);
    show("message-panel", messages);
    list.replaceChildren();
    if (!messages && !keepDraft) draft.value = "";
    draft.disabled = !messages;
    draft.readOnly = full;
    threadButton("messages-refresh", messages ? () => refreshThread(thread) : null);
    threadButton("messages-read", thread?.text_unread ? () => markMessagesRead(thread) : null);
    threadButton("message-send", messages && !full ? () => sendMessage(thread, draft.value) : null);
    updateComposer();
    if (!messages) return;
    show("messages-empty", !messages.length);
    show("thread-messages", messages.length);
    show("messages-read", thread.text_unread);
    el("messages-read").disabled = live && (hiddenUnread || !messages.some(row => row.unread));
    show("messages-full", full);
    // If a refresh filled the last slot, keep the user's unsent text available to copy.
    show("message-compose", !full || draft.value);
    for (const { own, sent_at, unread, text, sequence } of messages) {
      const row = threadLine(own, outgoing, sent_at, format, unread, text);
      row.dataset.sequence = sequence;
      row.className = own ? "message-own" : "message-peer";
      if (unread) row.classList.add("message-unread");
      row.lastElementChild.className = "message-body";
      row.lastElementChild.dir = "auto";
      list.append(row);
    }
    if (restore && !sentMessage) return restore();
    const first = !sentMessage && list.querySelector(".message-unread");
    list.scrollTop = first ? first.offsetTop - 12 : list.scrollHeight;
  }

  function displayThread(state, chosenReviewer) {
    const { thread, box } = state;
    const list = el("thread-items"), title = el("thread-title"), peer = el("thread-peer");
    for (const part of [list, title, peer]) part.replaceChildren();
    show("thread-panel", thread);
    show("mark-read", thread?.unread);
    const outgoing = box === "outbox";
    const format = thread && new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "medium" });
    if (messaging) {
      show("thread-updates", thread);
      el("mark-read").textContent = t("readUpdates");
      displayMessages(state, outgoing, format);
    }
    threadButton("mark-read", thread?.unread ? () => markRead(thread) : null);
    if (!thread) return;
    const { entry } = thread;
    const { label, field } = participant[box];
    const name = outgoing && chosenReviewer?.reviewer_id === entry[field] ? chosenReviewer.label : undefined;
    title.append(node("bdi", entry.title), node("small", t("revision") + " " + entry.task_revision));
    if (name) peer.append(node("bdi", name), " · ");
    peer.append(t(label) + " · ", node("bdi", entry[field]));
    // The owner sends the share and acceptance. The reviewer sends the opinion.
    for (const [key, date, own] of timeline(thread, outgoing)) {
      const row = threadLine(own, outgoing, date, format, thread.unread && !own, t(key));
      if (!own) appendOpen(row, thread, outgoing, "thread-title thread-peer");
      list.append(row);
    }
  }

  return { displayThread, updateComposer };
}
