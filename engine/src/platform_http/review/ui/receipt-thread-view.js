import { messageBytes, messageLimit, validMessage } from "./receipt-contracts.js";

export function threadView(components, flow, { live, messaging, readingPosition, dates }) {
  const { olderMessages, refreshThread, markMessagesRead, markRead, sendMessage } = flow;
  const { el, node, participant, show, timeline, timestamp } = components;
  const { t, locale, appendOpen, unreadBadge } = components;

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
  const comparison = quoteComparison(components, flow, { moveTo, showMessage, readingPosition, dates });

  // The shortcuts move within the verified view. Opening the document or
  // opinion still requires its existing, separately authorized action.
  const jump = el("messages-first-unread");
  let seeking;
  function displayShortcuts({ thread, messages, firstUnread }, events) {
    const available = messaging && !!thread;
    show("thread-shortcuts", available);
    show("thread-jump-messages", available);
    const progress = el("thread-jump-review");
    progress.textContent = available ? t("updates") + " · " + t(events.at(-1)[0]) : "";
    progress.onclick = available ? () => moveTo(el("thread-updates")) : null;
    el("thread-jump-messages").onclick = available
      ? () => moveTo(el(messages?.length ? "thread-messages" : "messages-heading")) : null;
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
    jump.onclick = unread ? () => resume(thread) : null;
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
      comparison.clear();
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
    if (live) comparison.refresh(messages, outgoing, format);
    if (restore && !sentMessage) {
      restore();
      if (focused) {
        const row = list.querySelector('[data-sequence="' + focused + '"]');
        (picking ? row?.querySelector(".compare-pick") : row)?.focus({ preventScroll: true });
      }
      return;
    }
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
      if (!own) appendOpen(row, thread, outgoing, "thread-title thread-peer");
      list.append(row);
    }
  }

  return { displayThread, updateComposer };
}

// Compare only rows already checked for this opening. Retain message selectors,
// never a second transcript. Dispose of the view on every transition out of it.
function quoteComparison({ el, show, node, t, locale, timestamp }, flow, { moveTo, showMessage, readingPosition, dates }) {
  const toggle = el("messages-compare"), list = el("thread-messages"), pair = el("compared-messages");
  const heading = el("comparison-heading"), hint = el("comparison-hint");
  let selected, rendered, inspected;
  const label = (key, sequence) => t(key).replace("{n}", sequence);
  const original = sequence => list.querySelector('[data-sequence="' + sequence + '"]');

  function composeLinks(paired) {
    const draft = el("message-text");
    const available = paired && !draft.disabled && !draft.readOnly;
    show("comparison-reply", available);
    show("composer-compare", available);
    el("comparison-reply").onclick = available ? () => {
      draft.focus({ preventScroll: true });
      draft.scrollIntoView({ block: "center", inline: "nearest" });
    } : null;
    el("composer-compare").onclick = available ? () => moveTo(heading) : null;
  }

  function clear() {
    selected = rendered = inspected = undefined;
    dates?.clear();
    composeLinks(false);
    toggle.onclick = null;
    toggle.setAttribute("aria-expanded", "false");
    show("messages-compare", false);
    show("message-comparison", false);
    heading.textContent = hint.textContent = "";
    pair.replaceChildren();
  }

  function pick(row) {
    const button = node("button");
    button.type = "button";
    button.className = "link compare-pick";
    const { sequence, message_id } = row;
    button.onclick = () => {
      if (!button.isConnected || !selected) return;
      if (selected.length === 2) return moveTo(heading);
      if (selected.some(item => item.sequence === sequence)) selected = [];
      else selected.push({ sequence, message_id });
      refresh(flow.state.messages);
      if (selected?.length === 2) moveTo(heading);
    };
    return button;
  }

  function selectDates(sequences) {
    if (selected?.length !== 0 || flow.state.phase !== "thread") return;
    const matches = flow.state.messages.filter(row => sequences.includes(row.sequence));
    if (matches.length !== 2) return;
    selected = matches.map(({ sequence, message_id }) => ({ sequence, message_id }));
    refresh(flow.state.messages);
    if (selected?.length === 2) moveTo(heading);
  }

  // Only the row actually visited gets an extra way back to the comparison.
  function inspect(sequence) {
    const row = original(sequence);
    if (!row || selected?.length !== 2 || flow.state.phase !== "thread") return;
    inspected = sequence;
    refresh(flow.state.messages);
    showMessage(row);
  }

  function quote({ sequence, own, sent_at, text }, outgoing, format) {
    const article = node("article");
    article.dataset.sender = own ? "self" : "peer";
    const name = t(own ? "you" : outgoing ? "reviewerName" : "author");
    const identity = node("strong", name + " · #" + sequence);
    identity.id = "quote-" + sequence;
    article.setAttribute("aria-labelledby", identity.id);
    const source = node("button", t("inContext")), drop = node("button", label("dropQuote", sequence));
    source.className = "link show-original";
    drop.className = "link drop-quote";
    source.type = drop.type = "button";
    source.setAttribute("aria-describedby", identity.id);
    source.onclick = () => { if (source.isConnected) showMessage(original(sequence)); };
    drop.onclick = () => {
      if (!drop.isConnected) return;
      selected = selected.filter(item => item.sequence !== sequence);
      refresh(flow.state.messages);
      showMessage(original(sequence));
    };
    const body = node("blockquote", text);
    body.dir = "auto";
    const meta = node("header"), actions = node("div");
    actions.className = "quote-actions";
    meta.append(identity, timestamp(sent_at, format));
    actions.append(source, drop);
    article.append(meta, body, actions);
    return article;
  }

  function refresh(messages, outgoing = flow.state.box === "outbox", format) {
    if (!messages || messages.length < 2) return clear();
    const choices = selected?.map(item => messages.find(row =>
      row.sequence === item.sequence && row.message_id === item.message_id)) ?? [];
    if (choices.some(row => !row)) return clear();
    choices.sort((a, b) => a.sequence - b.sequence);
    dates.suggest(selected?.length === 0 ? messages : undefined, selectDates);
    dates.refresh(choices, outgoing, flow.state.total, messages, inspect);
    if (el("compared-dates").hidden) inspected = undefined;
    composeLinks(choices.length === 2);
    show("messages-compare", true);
    show("message-comparison", selected);
    toggle.setAttribute("aria-expanded", String(!!selected));
    toggle.textContent = t(selected ? "closeComparison" : "compareMessages");
    toggle.onclick = () => {
      const restore = readingPosition(list, el("messages-latest"));
      selected = selected ? undefined : [];
      refresh(flow.state.messages);
      restore?.();
    };
    if (!selected) {
      heading.textContent = hint.textContent = "";
      pair.replaceChildren();
      rendered = undefined;
      list.querySelectorAll(".compare-pick").forEach(button => button.remove());
      return;
    }
    const title = t("compareMessages") + " · " + t("revision") + " " + flow.state.thread.entry.task_revision;
    if (heading.textContent !== title) heading.textContent = title;
    const full = choices.length === 2;
    const instruction = full ? "" : choices.length ? label("pickAnother", choices[0].sequence) : t("pickTwo");
    if (hint.textContent !== instruction) hint.textContent = instruction;
    show("comparison-hint", instruction);
    for (const [i, element] of [...list.children].entries()) {
      const row = messages[i], chosen = choices.includes(row);
      let control = element.querySelector(".compare-pick");
      if (full && !chosen && row.sequence !== inspected) {
        control?.remove();
        continue;
      }
      if (!control) {
        control = pick(row);
        const [sender, time] = element.firstElementChild.children;
        sender.id = "line-author-" + row.sequence;
        time.id = "line-time-" + row.sequence;
        control.setAttribute("aria-describedby", sender.id + " " + time.id);
        element.firstElementChild.append(control);
      }
      control.textContent = full ? t("toComparison") : label(chosen ? "dropQuote" : "pickQuote", row.sequence);
      if (full) control.removeAttribute("aria-pressed");
      else control.setAttribute("aria-pressed", String(chosen));
    }
    // A passive refresh must not displace someone reading or focusing the pair.
    if (!full) {
      rendered = undefined;
      pair.replaceChildren();
    } else if (rendered !== locale.value) {
      rendered = locale.value;
      format ??= new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "medium" });
      pair.replaceChildren(...choices.map(row => quote(row, outgoing, format)));
    }
  }
  return { refresh, clear };
}
