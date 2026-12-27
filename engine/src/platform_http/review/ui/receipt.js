import { labels } from "./receipt-labels.js";
import { inputBytes, listedReceipt, listedVerdict, messageBytes, messageLimit, reviewPageSize, validMessage }
  from "./receipt-api.js";
import { receiptFlow } from "./receipt-flow.js";
import { conversationPanel, enableJump, readingPosition, threadActions, watchConversations, workspaceAccess } from "./receipt-live.js";
import { chooseReviewLocale, reviewerPicker, revealFocusedField } from "./reviewers.js";

const el = id => document.getElementById(id);
const locale = el("locale"), receipt = el("receipt"), verdict = el("verdict"), comment = el("comment");
const status = el("status");
const listed = document.documentElement.hasAttribute("data-reviewers");
const threads = document.documentElement.hasAttribute("data-threads");
const messaging = threads && document.documentElement.hasAttribute("data-messages");
const live = messaging && document.documentElement.hasAttribute("data-live");
el("conversations").hidden = !live;
if (live) el("activity").classList.remove("primary");
if (messaging) el("thread-heading").append(el("thread-back"));
const flow = receiptFlow({ update: onStateChange, listed, threads, messages: messaging, live });
// Keep only the chosen display name and ID while following that one outbox.
let chosenReviewer;
const picker = listed && reviewerPicker(() => flow.state.phase === "chooseReviewer", () => {
  el("open-outbox").disabled = !picker.selected();
});
const t = key => labels[key][locale.selectedIndex];
const show = (id, visible) => { el(id).hidden = !visible; };
const schedule = live && watchConversations(flow);
if (live) enableJump(el("thread-messages"), el("messages-latest"));
const displayConversations = live && conversationPanel({ el, t, node, flow, locale, show, displayPager, unreadBadge, timestamp });
const center = live && document.documentElement.hasAttribute("data-center")
  ? (await import("./receipt-center.js")).messageCenter({ el, t, show, flow, picker, refresh: () => render(flow.state, false) })
  : null;
show("receipt-link", center);
const workspace = live && workspaceAccess({ el, node, center });
const files = live && document.documentElement.hasAttribute("data-files")
  ? (await import("./receipt-files.js")).filePanel({ el, locale, node, show, expire: () => reset("sessionEnded") })
  : null;
const pin = value => value.name + " · v" + value.version;
function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (tag === "pre") element.tabIndex = 0;
  return element;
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

const mailboxes = ["inbox", "outbox"];
const participant = {
  inbox: { id: "inbox-owner", label: "inboxOwner", field: "owner_id" },
  outbox: { id: "outbox-reviewer", label: "reviewer", field: "reviewer_id" },
};
const progress = {
  invited: "inboxInvited", read_only: "inboxReadOnly", submitted: "inboxSubmitted",
  commented: "outboxCommented", changes_requested: "outboxChanges", approved: "outboxApproved", accepted: "outboxAccepted",
};

function appendOpen(row, item, outgoing, describedBy) {
  const open = node("button", t(outgoing ? "outboxOpen" : "inboxOpen"));
  open.type = "button";
  open.className = "open-work";
  open.setAttribute("aria-describedby", describedBy);
  open.addEventListener("click", () => flow.select(item));
  row.append(open);
}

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
    revoke.addEventListener("click", () => flow.askRevoke(item));
    ids.append(node("summary", t("outboxReceipt")), fields(["task", item.task_id]), hint("outboxPrivate"),
      node("pre", JSON.stringify(listedReceipt(item), null, 2)), revoke);
  } else {
    ids.append(node("summary", t("identifiers")), fields(["task", item.task_id], ["delegation", item.delegation_id]));
  }
  summary.append(ids);
  row.append(summary);
  const description = summary.id + " " + participant[box].id;
  const actions = workspace ? threadActions(row, description, t("discuss"), () => flow.openMailboxThread(item)) : row;
  if (!outgoing || listedVerdict(item)) appendOpen(actions, item, outgoing, description);
  return row;
}

function displayPage(box, page) {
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
    const selected = page && chosenReviewer && flow.state.reviewer_id === chosenReviewer.reviewer_id;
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

function displayPager(box, page) {
  show(box + "-empty", page?.items.length === 0);
  el(box + "-page").textContent = page ? t("inboxPage").replace("{n}", page.offset / reviewPageSize + 1) : "";
  if (!page) return;
  el(box + "-prev").disabled = page.offset === 0;
  el(box + "-next").disabled = page.next_offset === null;
}

function messages(item, outgoing) {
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

function unreadBadge() {
  const badge = node("span", t("unread"));
  badge.className = "unread";
  return badge;
}

function timestamp(date, format) {
  const time = node("time", format.format(new Date(date)));
  time.dateTime = time.title = date;
  return time;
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
  const full = (total ?? messages?.length) === messageLimit;
  const restore = live && messages && readingPosition(list, el("messages-latest"));
  if (!restore || sentMessage) show("messages-latest", false);
  const earlier = live && messages?.[0]?.sequence > 1;
  const hiddenUnread = earlier && firstUnread !== null && firstUnread < messages[0].sequence;
  show("message-window", live && messages);
  show("messages-older", earlier);
  show("older-unread", hiddenUnread);
  el("messages-range").textContent = live && messages ? t("syncActive") + " · " + messages.length + " / " + total : "";
  threadButton("messages-older", earlier ? () => flow.olderMessages(thread) : null);
  show("message-panel", messages);
  list.replaceChildren();
  if (!messages && !keepDraft) draft.value = "";
  draft.disabled = !messages;
  draft.readOnly = full;
  threadButton("messages-refresh", messages ? () => flow.refreshThread(thread) : null);
  threadButton("messages-read", thread?.text_unread ? () => flow.markMessagesRead(thread) : null);
  threadButton("message-send", messages && !full ? () => flow.sendMessage(thread, draft.value) : null);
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

function displayThread(state) {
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
  threadButton("mark-read", thread?.unread ? () => flow.markRead(thread) : null);
  if (!thread) return;
  const { entry } = thread;
  const { label, field } = participant[box];
  const name = outgoing && chosenReviewer?.reviewer_id === entry[field] ? chosenReviewer.label : undefined;
  title.append(node("bdi", entry.title), node("small", t("revision") + " " + entry.task_revision));
  if (name) peer.append(node("bdi", name), " · ");
  peer.append(t(label) + " · ", node("bdi", entry[field]));
  // The owner sends the share and acceptance. The reviewer sends the opinion.
  for (const [key, date, own] of messages(thread, outgoing)) {
    const row = threadLine(own, outgoing, date, format, thread.unread && !own, t(key));
    if (!own) appendOpen(row, thread, outgoing, "thread-title thread-peer");
    list.append(row);
  }
}

function activityRow(item, index, outgoing, format) {
  const { entry } = item;
  const row = node("li"), summary = node("div"), history = node("details");
  row.dataset.state = entry?.review_state ?? "revoked";
  summary.id = "activity-summary-" + index;
  const events = messages(item, outgoing);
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
      () => flow.openThread(item), item.unread || item.text_unread ? unreadBadge() : null) : row;
    if (!outgoing || listedVerdict(entry)) appendOpen(controls, item, outgoing, description);
  }
  return row;
}

function displayActivity(page) {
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
  const id = (first?.entry ?? first)?.[field] ?? flow.state.reviewer_id;
  if (id) {
    if (outgoing && id === chosenReviewer?.reviewer_id) peer.append(node("bdi", chosenReviewer.label), " · ");
    peer.append(t(label) + " · ", node("bdi", id));
    show("activity-peer", true);
  }
  const format = new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "medium" });
  page.items.forEach((item, i) => list.append(activityRow(item, i, outgoing, format)));
}

function taskFields(data) {
  return fields(["task", data.task_id], ["revision", data.task_revision],
    ["policy", data.policy && pin(data.policy)]);
}

function opinionFields(data) {
  return fields(["reviewer", data.reviewer_id], ["reviewId", data.review_id],
    ["reviewRevision", data.review_revision]);
}

function judgement(data) {
  return [fields(["verdict", t(data.verdict)]), node("p", t("comment")), node("pre", data.comment || t("noComment"))];
}

// Payloads are untrusted, including filenames and language hints. Never create a URL,
// run an editor or interpret markup. Decode large previews only when expanded.
function attachment(input, index, binding) {
  const details = node("details");
  const caption = node("summary", (index + 1) + ". ");
  const size = input.bytes_base64.length / 4 * 3 - (input.bytes_base64.match(/=+$/)?.[0].length ?? 0);
  caption.append(node("bdi", binding?.filename ?? t("attachment")), " · " + size.toLocaleString(locale.value) + " " + t("bytes"));
  details.append(caption, fields(["artifact", input.artifact_id], ["version", input.revision_id], ["digest", input.sha256]));
  const preview = node("div");
  details.append(preview);
  details.addEventListener("toggle", () => {
    preview.replaceChildren();
    if (!details.open) return;
    try {
      const bytes = inputBytes(input);
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      const binary = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(content);
      preview.append(binary ? hint("binary") : bytes.length ? node("pre", content) : hint("empty"));
    } catch { preview.append(hint("binary")); }
  });
  return details;
}

let shownWork;
function displayWork(work) {
  if (shownWork === work) return;
  shownWork = work;
  el("inputs").replaceChildren();
  el("task-title").textContent = work?.title ?? "";
  el("task-meta").replaceChildren();
  el("definition").replaceChildren();
  if (!work) return;
  el("task-meta").append(...fields(["owner", work.owner_id],
    ["state", t(work.status === "draft" ? "draftStatus" : work.status)]).children);
  if (work.definition) {
    const { title, summary, reference } = work.definition;
    el("definition").append(node("h3", t("definition")), node("p", title), node("pre", summary),
      node("code", pin(reference.package)), node("code", pin(reference)));
  }
  if (!work.inputs.length) el("inputs").append(hint("noAttachments"));
  work.inputs.forEach((input, i) => el("inputs").append(attachment(input, i, work.manifest?.payload[i])));
}

function displayRevocation(target, phase, result) {
  const title = node("h3");
  title.append(node("bdi", target.title));
  const recipient = chosenReviewer?.reviewer_id === target.reviewer_id ? chosenReviewer.label : undefined;
  el("revocation").append(title, fields(["revision", target.task_revision], ["outboxFilter", recipient],
    ["reviewer", target.reviewer_id], ["task", target.task_id], ["delegation", target.delegation_id]));
  el("decision").textContent = t("revoke");
  result.append(hint("revokeScope"));
  if (phase !== "confirmRevoke") return;
  const buttons = node("div");
  buttons.className = "buttons";
  const keep = node("button", t("keepAccess")), confirm = node("button", t("confirmRevokeAction"));
  keep.type = confirm.type = "button";
  keep.id = "cancel-revoke";
  confirm.id = "confirm-revoke";
  confirm.className = "danger";
  confirm.setAttribute("aria-describedby", "revocation status");
  keep.addEventListener("click", () => flow.cancelRevoke(target));
  confirm.addEventListener("click", () => flow.revoke(target));
  buttons.append(keep, confirm);
  result.append(buttons);
}

function displayDecision(state) {
  const { phase, opinion, acceptance, pending, work, revocation } = state;
  const owner = !work;
  const approved = owner && opinion?.verdict === "approved";
  const result = el("result");
  result.replaceChildren();
  el("opinion-details").replaceChildren();
  el("preview-details").replaceChildren();
  show("opinion-details", owner && !revocation);
  show("editor", phase === "review");
  show("preview-details", pending);
  show("back", phase === "preview" || phase === "confirming");
  el("back").textContent = t(owner ? "cancel" : "back");
  show("confirm-submit", phase === "preview");
  show("confirm-accept", phase === "confirming");
  show("check-submit", work && phase === "unknown");
  show("prepare-accept", approved && !state.alreadyAccepted && phase === "opinion");
  show("check-acceptance", approved && ["opinion", "unknown", "accepted"].includes(phase));
  if (revocation) return displayRevocation(revocation, phase, result);
  el("decision").textContent = t(phase === "unknown" ? "unknown"
    : owner ? "next" : phase === "read_only" ? "access" : "write");
  if (owner) {
    el("opinion-details").append(...judgement(opinion), fields(["reviewer", opinion.reviewer_id]));
    if (acceptance) result.append(fields(["acceptedAt", acceptance.accepted_at]));
    if (phase === "confirming" || phase === "accepting") result.append(taskFields(opinion), opinionFields(opinion));
    if (!acceptance) result.append(hint(state.alreadyAccepted ? "alreadyAccepted" : approved ? "acceptHint" : "needsApproval"));
  } else if (pending) {
    el("preview-details").append(taskFields(work), ...judgement(pending), hint("once"));
  } else if (phase === "submitted") {
    if (opinion) result.append(...judgement(opinion), fields(["reviewer", opinion.reviewer_id]));
    else result.append(hint("submittedHint"));
  } else if (phase === "read_only") result.append(hint("readHint"));
  else if (phase === "unknown" || phase === "checking") result.append(hint("submissionUnknown"));
}

// A local filter or language change must not postpone a pending sync.
function onStateChange(state, focus) {
  if (live) schedule();
  render(state, focus);
}
function render(state, focus = true) {
  const { phase, work, opinion, selector, notice, revocation } = state;
  const start = !selector && !revocation;
  const busy = ["submitting", "accepting", "checking", "revoking", "marking", "sendingMessage"].includes(phase);
  const conversation = ["thread", "marking", "sendingMessage"].includes(phase);
  const browsing = state.conversations || state.activity === "conversations" || phase === "conversations";
  const invalid = notice === "invalidComment";
  for (const box of mailboxes) displayPage(box, phase === box ? state.page : undefined);
  displayActivity(phase === "activity" ? state.page : undefined);
  if (live) displayConversations(phase === "conversations" ? state.page : undefined, chosenReviewer, center);
  displayThread(state);
  files?.bind(state, chosenReviewer);
  show("activity-choices", phase === "chooseActivity");
  el("activity-title").textContent = t(browsing ? "conversationList" : "activityTitle");
  el("activity-inbox").querySelector(".hint").textContent = t(browsing ? "incomingChats" : "incomingHelp");
  el("activity-outbox").querySelector(".hint").textContent = t(browsing ? "outgoingChats" : "outgoingHelp");
  const choosing = phase === "chooseReviewer";
  el("page-heading").textContent = t(conversation ? "threadTitle" : browsing ? "conversationList"
    : phase === "activity" || state.activity ? "activityTitle" : "heading");
  if (choosing || phase === "draft" || phase === "error") chosenReviewer = undefined;
  show("outbox-picker", choosing);
  el("picker-heading").textContent = t(state.activity ? "activityOutbox" : "myOutbox");
  el("open-outbox").textContent = t(browsing ? "conversationList" : state.activity ? "activityTitle" : "openOutbox");
  if (picker && !choosing) {
    picker.clear();
    el("open-outbox").disabled = true;
  }
  show("mail-actions", !center && (phase === "draft" || phase === "error"));
  show("center-link", !center && live && (phase === "draft" || phase === "error"));
  show("return-list", !conversation && flow.returnBox);
  const returns = { conversations: "returnConversations", activity: "returnActivity", outbox: "returnOutbox", inbox: "returnInbox" };
  el("thread-back").textContent = t(returns[flow.returnBox] ?? "returnActivity");
  el("return-list").textContent = flow.returnBox ? t(returns[flow.returnBox]) : "";
  show("start", !center && start && !choosing && !conversation && phase !== "chooseActivity" && !state.page && !state.fromList);
  if (workspace) workspace();
  el("start").disabled = !!center || phase === "loading";
  show("clear", phase !== "draft" && !busy);
  el("clear").textContent = t(phase === "loading" ? "stop" : "clear");
  status.dataset.state = phase;
  status.toggleAttribute("data-error", Boolean(notice) || phase === "revokeUnknown");
  status.textContent = t(notice || (state.conversations ? "chooseConversations" : state.sentMessage ? "messageSent" : state.fromList ? "inboxLoading"
    : work && opinion ? "sent" : workspace && phase === "draft" ? "workspaceIntro" : phase));
  center?.render(state);
  receipt.setAttribute("aria-invalid", String(notice === "invalidReceipt"));
  verdict.setAttribute("aria-invalid", String(invalid && !verdict.value));
  comment.setAttribute("aria-invalid", String(invalid && !!verdict.value));
  show("details", !start);
  show("work", work);
  el("subject").textContent = start ? "" : t(work || revocation ? "work" : "signed");
  show("revocation", revocation);
  el("revocation").replaceChildren();
  show("identifiers", selector);
  el("identity").replaceChildren();
  el("pins").replaceChildren();
  displayWork(work);
  if (start) {
    el("identifiers").open = false;
    for (const id of ["opinion-details", "preview-details", "result"]) el(id).replaceChildren();
    show("editor", false);
  } else {
    if (selector) {
      el("identity").append(...taskFields(work || opinion).children);
      el("pins").append(...fields(["delegation", selector.delegation_id], ["receiptVersion", selector.delegation_revision],
        ["reviewId", opinion?.review_id], ["reviewRevision", opinion?.review_revision]).children);
    }
    displayDecision(state);
    if (phase === "unknown" || phase === "submitted") { comment.value = ""; verdict.value = ""; count(); }
  }
  if (!focus || phase === "draft" || phase === "loading" || busy) return;
  if (state.sentMessage && !el("message-text").readOnly) el("message-text").focus();
  else if (invalid) (verdict.value ? comment : verdict).focus();
  else if (notice === "invalidReceipt") receipt.focus();
  else if (phase === "confirmRevoke") el("cancel-revoke").focus();
  else if (phase === "preview" || phase === "confirming") el("back").focus();
  else status.focus();
}

function count() {
  const length = new TextEncoder().encode(comment.value).length;
  el("count").textContent = length + " / 8192 " + t("bytes");
  el("count").toggleAttribute("data-over", length > 8192);
}
function reset(reason) {
  receipt.value = comment.value = verdict.value = "";
  count();
  flow.clear(reason);
}
function language() {
  document.documentElement.lang = locale.value;
  if (picker) picker.language();
  document.querySelectorAll("[data-t]").forEach(item => { item.textContent = t(item.dataset.t); });
  shownWork = undefined;
  count();
  render(flow.state, false);
}

locale.value = chooseReviewLocale(navigator.languages);
locale.addEventListener("change", language);
el("return-list").addEventListener("click", flow.returnToList);
el("thread-back").addEventListener("click", flow.returnToList);
el("message-text").addEventListener("input", updateComposer);
el("activity").addEventListener("click", flow.showActivity);
el("activity-mailbox").addEventListener("click", () => {
  if (flow.state.phase === "activity") flow[flow.state.page.box]();
});
if (picker) el("open-outbox").addEventListener("click", () => {
  if (flow.state.phase !== "chooseReviewer" || !picker.selected()) return;
  chosenReviewer = picker.selected();
  flow.openOutbox(chosenReviewer.reviewer_id);
});
for (const box of mailboxes) {
  const browse = activity => {
    if (activity && flow.state.conversations) flow.conversations(box);
    else if (activity) flow.activity(box);
    else flow[box]();
    if (box === "outbox" && flow.state.phase === "chooseReviewer") picker.load();
  };
  el(box).addEventListener("click", () => browse(false));
  el("activity-" + box).addEventListener("click", () => browse(true));
  el(box + "-activity").addEventListener("click", () => flow.activity(box));
}
for (const direction of ["prev", "next", "refresh"]) {
  for (const box of mailboxes) el(box + "-" + direction).addEventListener("click", () => flow[box](direction));
  el("activity-" + direction).addEventListener("click", () => flow.activity(flow.state.page?.box, direction));
}
for (const action of ["open", "opinion"]) {
  el(action).addEventListener("click", () => flow.read(action, receipt.value));
}
receipt.addEventListener("input", () => { if (flow.state.phase === "error") flow.clear(); });
el("clear").addEventListener("click", () => { reset(); (center ? el("center-inbox") : workspace ? el("inbox") : receipt).focus(); });
el("preview").addEventListener("click", () => flow.preview(verdict.value, comment.value));
el("back").addEventListener("click", () => {
  flow.back();
  (flow.state.phase === "review" ? verdict : el("prepare-accept")).focus();
});
el("confirm-submit").addEventListener("click", () => flow.submit(verdict.value, comment.value));
el("prepare-accept").addEventListener("click", flow.prepareAccept);
el("confirm-accept").addEventListener("click", flow.accept);
el("check-acceptance").addEventListener("click", flow.check);
el("check-submit").addEventListener("click", flow.check);
verdict.addEventListener("change", flow.edited);
comment.addEventListener("input", () => { count(); flow.edited(); });
window.addEventListener("resize", revealFocusedField);
window.addEventListener("pagehide", reset);
window.addEventListener("pageshow", event => { if (event.persisted) reset(); });
language();
reset();
