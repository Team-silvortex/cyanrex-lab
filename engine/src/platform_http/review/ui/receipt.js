import { receiptFlow } from "./receipt-flow.js";
import { missingComment } from "./receipt-contracts.js";
import { labels, el, node, receiptComponents, show, timestamp, mailboxes, mailboxView,
  threadView, quoteComparison, datePanel, referencePanel, decisionView, conversationPanel, enableJump, readingPosition, threadActions,
  watchConversations, workspaceAccess } from "./receipt-views.js";
import { chooseReviewLocale, reviewerPicker, revealFocusedField } from "./reviewers.js";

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
const components = receiptComponents(t, locale, flow.select);
const { displayPager, unreadBadge } = components;
const dates = live ? datePanel(components) : undefined;
const { displayThread, updateComposer } = threadView(components, flow, {
  live, messaging, readingPosition, quoteComparison, dates,
  reference: live ? referencePanel(components, () => flow.state.messages) : undefined,
});
const { displayDetails } = decisionView(components, flow);
const schedule = live && watchConversations(flow);
if (live) enableJump(el("thread-messages"), el("messages-latest"));
const displayConversations = live && conversationPanel({ el, t, node, flow, locale, show, displayPager, unreadBadge, timestamp });
const center = live && document.documentElement.hasAttribute("data-center")
  ? (await import("./receipt-center.js")).messageCenter({ el, t, show, flow, picker, refresh: () => render(flow.state, false) })
  : null;
show("receipt-link", center);
const workspace = live && workspaceAccess({ el, node, center });
const displayMailboxes = mailboxView(components, flow, { threads, workspace: !!workspace, threadActions });
const files = live && document.documentElement.hasAttribute("data-files")
  ? (await import("./receipt-files.js")).filePanel({ el, locale, node, show, expire: () => reset("sessionEnded") })
  : null;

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
  displayMailboxes(state, chosenReviewer);
  const restoreConversation = live ? displayConversations(phase === "conversations" ? state.page : undefined, chosenReviewer, center) : null;
  displayThread(state, chosenReviewer);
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
  let message = notice;
  if (invalid && !verdict.value) message = "missingVerdict";
  else if (invalid && missingComment(verdict.value, comment.value)) message = "missingComment";
  status.textContent = t(message || (state.conversations ? "chooseConversations" : state.sentMessage ? "messageSent" : state.fromList ? "inboxLoading"
    : work && opinion ? "sent" : workspace && phase === "draft" ? "workspaceIntro" : phase));
  center?.render(state);
  restoreConversation?.();
  fieldError(receipt, notice === "invalidReceipt");
  fieldError(verdict, invalid && !verdict.value);
  fieldError(comment, invalid && !!verdict.value);
  displayDetails(state, chosenReviewer);
  if (!start && (phase === "unknown" || phase === "submitted")) { comment.value = ""; verdict.value = ""; updateComment(); }
  if (!focus || phase === "draft" || phase === "loading" || busy) return;
  if (state.sentMessage && !el("message-text").readOnly) el("message-text").focus();
  else if (invalid || notice === "invalidReceipt") {
    const field = notice === "invalidReceipt" ? receipt : (verdict.value ? comment : verdict);
    field.focus();
    revealReviewField();
  } else if (phase === "confirmRevoke") el("cancel-revoke").focus();
  else if (phase === "preview") {
    const back = el("back"), card = back.closest(".decision");
    back.focus({ preventScroll: true });
    // Default focus scrolling can leave the first lines off-screen. If
    // magnified text fills the page, keep the safe action at the bottom.
    const height = window.visualViewport?.height ?? window.innerHeight;
    if (card.getBoundingClientRect().height + 24 <= height) card.scrollIntoView({ block: "nearest" });
    else back.scrollIntoView({ block: "end" });
  }
  else if (phase === "confirming") el("back").focus();
  else status.focus();
}

function revealReviewField() {
  dates?.resize();
  // When the keyboard opens, centering just the control can hide a multi-line error.
  const field = document.activeElement;
  if (field?.matches(".field-input > [aria-invalid=true]")) {
    field.parentElement.scrollIntoView({ block: "nearest", inline: "nearest" });
  } else revealFocusedField();
}

function fieldError(field, invalid) {
  // Keep the explanation in view above the keyboard. Only #status is announced.
  const error = el(field.id + "-error");
  error.hidden = !invalid;
  error.textContent = invalid ? status.textContent : "";
  if (field.getAttribute("aria-invalid") === String(invalid)) return;
  field.setAttribute("aria-invalid", String(invalid));
  // Keep the field's own help and byte count when linking the current error.
  const ids = (field.getAttribute("aria-describedby") || "").split(" ").filter(id => id && id !== "status");
  if (invalid) ids.unshift("status");
  if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
  else field.removeAttribute("aria-describedby");
}
function updateComment() {
  const required = !!verdict.value && verdict.value !== "approved";
  if (comment.required !== required) comment.required = required;
  const length = new TextEncoder().encode(comment.value).length;
  el("count").textContent = length + " / 8192 " + t("bytes");
  el("count").toggleAttribute("data-over", length > 8192);
}
function reset(reason) {
  receipt.value = comment.value = verdict.value = "";
  updateComment();
  flow.clear(reason);
}
function language() {
  document.documentElement.lang = locale.value;
  if (picker) picker.language();
  document.querySelectorAll("[data-t]").forEach(item => { item.textContent = t(item.dataset.t); });
  updateComment();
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
function edited() { updateComment(); flow.edited(); }
verdict.addEventListener("change", edited);
comment.addEventListener("input", edited);
window.addEventListener("resize", revealReviewField);
window.addEventListener("pagehide", reset);
window.addEventListener("pageshow", event => { if (event.persisted) reset(); });
language();
reset();
