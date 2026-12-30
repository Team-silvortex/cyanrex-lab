import { messageBytes, messageLimit, validMessage } from "./receipt-contracts.js";

const reviewProgress = (t, events) => t("updates") + " · " + t(events.at(-1)[0]);

// A disappearing shortcut returns to the adjacent content, never to a
// different action. A full conversation may still hold a draft to copy.
const threadFocusFallback = {
  "messages-first-unread": ["messages-heading"],
  "messages-refresh": ["messages-heading"],
  "messages-read": ["messages-heading"],
  "mark-read": ["thread-updates"],
  "thread-open-work": ["thread-updates"],
  "message-send": ["message-text", "messages-full"],
  "message-text": ["messages-full"],
  "comparison-reply": ["comparison-heading"],
  "composer-compare": ["message-text", "messages-full"],
};

export function threadView(components, flow, { live, messaging, readingPosition, quoteComparison, dates, reference }) {
  const { olderMessages, refreshThread, markMessagesRead, markRead, sendMessage } = flow;
  const { el, node, participant, show, timeline, timestamp } = components;
  const { t, locale, appendOpen, unreadBadge, bindAction } = components;

  function moveTo(target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start", inline: "nearest" });
  }

  function showMessage(row) {
    const list = el("thread-messages");
    list.scrollTop = row.offsetTop - 12;
    row.focus({ preventScroll: true });
    list.scrollIntoView({ block: "start", inline: "nearest" });
  }
  const comparison = live && quoteComparison(components, () => flow.state,
    { moveTo, showMessage, readingPosition, reviewProgress, dates, reference });

  // The shortcuts move within the verified view. Opening the document or
  // opinion still requires its existing, separately authorized action.
  const jump = el("messages-first-unread");
  let seeking;
  function displayShortcuts({ thread, messages, firstUnread }, events) {
    const available = messaging && !!thread;
    show("thread-shortcuts", available);
    show("thread-jump-messages", available);
    const progress = el("thread-jump-review");
    progress.textContent = available ? reviewProgress(t, events) : "";
    bindAction(progress, available ? () => moveTo(el("thread-updates")) : null);
    bindAction(el("thread-jump-messages"), available
      ? () => moveTo(el(messages?.length ? "thread-messages" : "messages-heading")) : null);
    const unread = live && firstUnread != null && firstUnread <= messages?.at(-1)?.sequence;
    show("messages-first-unread", unread);
    if (!unread) {
      seeking?.abort();
      seeking = undefined;
    }
    jump.toggleAttribute("disabled", !unread);
    if (seeking) jump.setAttribute("aria-busy", "true");
    else jump.removeAttribute("aria-busy");
    jump.textContent = t(seeking ? "locatingUnread" : firstUnread < messages?.[0]?.sequence ? "loadUnread" : "jumpUnread");
    bindAction(jump, unread ? () => resume(thread) : null);
  }

  async function resume(thread) {
    if (seeking || flow.state.thread !== thread) return;
    const intent = seeking = new AbortController();
    // A later interaction takes precedence over our pending focus change.
    for (const type of ["pointerdown", "keydown", "focusin", "input", "wheel"]) {
      document.addEventListener(type, () => intent.abort(), { capture: true, signal: intent.signal });
    }
    jump.setAttribute("aria-busy", "true");
    jump.textContent = t("locatingUnread");
    const target = await flow.seekUnread(thread);
    if (seeking !== intent) return;
    seeking = undefined;
    const current = flow.state;
    displayShortcuts(current, timeline(current.thread, current.box === "outbox"));
    const move = !intent.signal.aborted && !document.hidden && target === current;
    intent.abort();
    if (!move) return;
    const list = el("thread-messages");
    const row = list.querySelector('.message-unread[data-sequence="' + current.firstUnread + '"]');
    if (row) showMessage(row);
  }

  function threadLine(own, outgoing, date, format, unread, text) {
    const row = node("li"), meta = node("div");
    row.dataset.sender = own ? "self" : "peer";
    meta.append(node("strong", t(own ? "you" : outgoing ? "reviewerName" : "author")), timestamp(date, format));
    if (unread) meta.append(unreadBadge());
    row.append(meta, node("p", text));
    return row;
  }

  const draftHelp = el("message-text").getAttribute("aria-describedby");
  function updateComposer() {
    const draft = el("message-text"), text = draft.value;
    const valid = validMessage(text);
    const invalid = !!text && !valid;
    const length = new TextEncoder().encode(text).length;
    el("message-count").textContent = length + " / " + messageBytes + " " + t("bytes");
    if (draft.getAttribute("aria-invalid") !== String(invalid)) {
      draft.setAttribute("aria-invalid", String(invalid));
      draft.setAttribute("aria-describedby", invalid ? draftHelp + " message-invalid" : draftHelp);
    }
    show("message-invalid", invalid);
    el("message-send").disabled = draft.disabled || draft.readOnly || !valid;
  }

  // Retire controls when their snapshot goes away. The text area is the only draft store.
  function threadButton(id, handler) {
    const button = el(id);
    if (!button.onclick && !handler) return;
    button.onclick = null;
    const current = button.cloneNode(true);
    bindAction(current, handler);
    button.replaceWith(current);
  }

  function displayMessages({ thread, messages, keepDraft, sentMessage, total, firstUnread }, outgoing, format) {
    const list = el("thread-messages"), draft = el("message-text");
    const loadingEarlier = live && document.activeElement === el("messages-older");
    const focused = list.contains(document.activeElement) && document.activeElement.closest("li")?.dataset.sequence;
    const picking = document.activeElement?.matches(".compare-pick");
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
    if (!messages) {
      if (live) comparison.clear();
      return;
    }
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
      row.tabIndex = -1;
      row.className = own ? "message-own" : "message-peer";
      if (unread) row.classList.add("message-unread");
      row.lastElementChild.className = "message-body";
      row.lastElementChild.dir = "auto";
      list.append(row);
    }
    if (live) comparison.refresh(format);
    if (restore && !sentMessage) {
      restore();
      if (focused) {
        const row = list.querySelector('[data-sequence="' + focused + '"]');
        (picking ? row?.querySelector(".compare-pick") : row)?.focus({ preventScroll: true });
      } else if (loadingEarlier && !document.hidden) {
        // Only continue from the old button if it still had focus at reply time.
        if (earlier) el("messages-older").focus({ preventScroll: true });
        else if (!reference.focusSearch()) list.focus({ preventScroll: true });
      }
      return;
    }
    const first = !sentMessage && list.querySelector(".message-unread");
    list.scrollTop = first ? first.offsetTop - 12 : list.scrollHeight;
  }

  // Capture at redraw time, never when a background read starts. Renewing an
  // action must retire the old handler without losing the keyboard position.
  function keepActionFocus() {
    const prior = document.activeElement;
    if (!prior || !Object.hasOwn(threadFocusFallback, prior.id)) return;
    const { top, bottom } = prior.getBoundingClientRect();
    const inView = bottom > 0 && top < innerHeight;
    const reachable = node => node && !node.disabled && !node.closest("[hidden]");
    return () => {
      if (document.hidden || (document.activeElement !== document.body && document.activeElement !== prior)) return;
      // Leave the caret alone while the editor remains visible. At the
      // limit, an empty editor disappears and the notice explains why.
      if (prior.id === "message-text" && reachable(prior)) return;
      const target = [prior.id, ...threadFocusFallback[prior.id]].map(el).find(reachable);
      if (!target) return;
      target.focus({ preventScroll: true });
      // A long arrival can move the button off screen. Respect someone who
      // already scrolled away from the focused control to read other text.
      if (inView) target.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
  }

  function displayThread(state, chosenReviewer) {
    const { thread, box } = state;
    const restoreAction = live && state.messages && !state.sentMessage ? keepActionFocus() : undefined;
    const list = el("thread-items"), title = el("thread-title"), peer = el("thread-peer");
    for (const part of [list, title, peer]) part.replaceChildren();
    show("thread-panel", thread);
    show("mark-read", thread?.unread);
    const outgoing = box === "outbox";
    const events = thread && timeline(thread, outgoing);
    displayShortcuts(state, events);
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
    for (const [key, date, own] of events) {
      const row = threadLine(own, outgoing, date, format, thread.unread && !own, t(key));
      // Only the peer's invitation (inbox) or opinion (outbox) can be opened.
      if (!own) appendOpen(row, thread, outgoing, "thread-title thread-peer").id = "thread-open-work";
      list.append(row);
    }
    restoreAction?.();
  }

  return { displayThread, updateComposer };
}
