import { labels } from "./receipt-labels.js";
import { inputBytes, listedReceipt, listedVerdict, reviewPageSize } from "./receipt-api.js";
import { receiptFlow } from "./receipt-flow.js";
import { chooseReviewLocale, reviewerPicker, revealFocusedField } from "./reviewers.js";

const el = id => document.getElementById(id);
const locale = el("locale"), receipt = el("receipt"), verdict = el("verdict"), comment = el("comment");
const status = el("status");
const listed = document.documentElement.hasAttribute("data-reviewers");
const flow = receiptFlow({ update: render, listed });
// Keep only the chosen display name and ID while following that one outbox.
let chosenReviewer;
const picker = listed && reviewerPicker(() => flow.state.phase === "chooseReviewer", () => {
  el("open-outbox").disabled = !picker.selected();
});
const t = key => labels[key][locale.selectedIndex];
const show = (id, visible) => { el(id).hidden = !visible; };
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
    ids.append(node("summary", t("outboxReceipt")), fields(["task", item.task_id]), hint("outboxPrivate"),
      node("pre", JSON.stringify(listedReceipt(item), null, 2)));
  } else {
    ids.append(node("summary", t("identifiers")), fields(["task", item.task_id], ["delegation", item.delegation_id]));
  }
  summary.append(ids);
  row.append(summary);
  if (!outgoing || listedVerdict(item)) {
    const open = node("button", t(outgoing ? "outboxOpen" : "inboxOpen"));
    open.type = "button";
    open.setAttribute("aria-describedby", summary.id + " " + participant[box].id);
    open.addEventListener("click", () => flow.select(item));
    row.append(open);
  }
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
  show(box + "-empty", page?.items.length === 0);
  el(box + "-page").textContent = page ? t("inboxPage").replace("{n}", page.offset / reviewPageSize + 1) : "";
  if (!page) return;
  el(box + "-prev").disabled = page.offset === 0;
  el(box + "-next").disabled = page.next_offset === null;
  page.items.forEach((item, i) => list.append(pageRow(box, item, i)));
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

function displayDecision(state) {
  const { phase, opinion, acceptance, pending, work } = state;
  const owner = !work;
  const approved = owner && opinion?.verdict === "approved";
  const result = el("result");
  result.replaceChildren();
  el("opinion-details").replaceChildren();
  el("preview-details").replaceChildren();
  show("opinion-details", owner);
  show("editor", phase === "review");
  show("preview-details", pending);
  show("back", phase === "preview" || phase === "confirming");
  el("back").textContent = t(owner ? "cancel" : "back");
  show("confirm-submit", phase === "preview");
  show("confirm-accept", phase === "confirming");
  show("check-submit", work && phase === "unknown");
  show("prepare-accept", approved && !state.alreadyAccepted && phase === "opinion");
  show("check-acceptance", approved && ["opinion", "unknown", "accepted"].includes(phase));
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

function render(state, focus = true) {
  const { phase, work, opinion, selector, notice } = state;
  const start = !selector;
  const busy = ["submitting", "accepting", "checking"].includes(phase);
  const invalid = notice === "invalidComment";
  for (const box of mailboxes) displayPage(box, phase === box ? state.page : undefined);
  const choosing = phase === "chooseReviewer";
  if (choosing || phase === "draft" || phase === "error") chosenReviewer = undefined;
  show("outbox-picker", choosing);
  if (picker && !choosing) {
    picker.clear();
    el("open-outbox").disabled = true;
  }
  show("mail-actions", phase === "draft" || phase === "error");
  show("return-list", flow.returnBox);
  el("return-list").textContent = flow.returnBox ? t(flow.returnBox === "outbox" ? "returnOutbox" : "returnInbox") : "";
  show("start", start && !choosing && !state.page && !state.fromList);
  el("start").disabled = phase === "loading";
  show("clear", phase !== "draft" && !busy);
  el("clear").textContent = t(phase === "loading" ? "stop" : "clear");
  status.dataset.state = phase;
  status.toggleAttribute("data-error", Boolean(notice));
  status.textContent = t(notice || (state.fromList ? "inboxLoading" : work && opinion ? "sent" : phase));
  receipt.setAttribute("aria-invalid", String(notice === "invalidReceipt"));
  verdict.setAttribute("aria-invalid", String(invalid && !verdict.value));
  comment.setAttribute("aria-invalid", String(invalid && !!verdict.value));
  show("details", !start);
  show("work", work);
  el("subject").textContent = start ? "" : t(work ? "work" : "signed");
  el("identity").replaceChildren();
  el("pins").replaceChildren();
  displayWork(work);
  if (start) {
    el("identifiers").open = false;
    for (const id of ["opinion-details", "preview-details", "result"]) el(id).replaceChildren();
    show("editor", false);
  } else {
    el("identity").append(...taskFields(work || opinion).children);
    el("pins").append(...fields(["delegation", selector.delegation_id], ["receiptVersion", selector.delegation_revision],
      ["reviewId", opinion?.review_id], ["reviewRevision", opinion?.review_revision]).children);
    displayDecision(state);
    if (phase === "unknown" || phase === "submitted") { comment.value = ""; verdict.value = ""; count(); }
  }
  if (!focus || phase === "draft" || phase === "loading" || busy) return;
  if (invalid) (verdict.value ? comment : verdict).focus();
  else if (notice === "invalidReceipt") receipt.focus();
  else if (phase === "preview" || phase === "confirming") el("back").focus();
  else status.focus();
}

function count() {
  const length = new TextEncoder().encode(comment.value).length;
  el("count").textContent = length + " / 8192 " + t("bytes");
  el("count").toggleAttribute("data-over", length > 8192);
}
function reset() {
  receipt.value = comment.value = verdict.value = "";
  count();
  flow.clear();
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
if (picker) el("open-outbox").addEventListener("click", () => {
  if (flow.state.phase !== "chooseReviewer" || !picker.selected()) return;
  chosenReviewer = picker.selected();
  flow.openOutbox(chosenReviewer.reviewer_id);
});
for (const box of mailboxes) {
  el(box).addEventListener("click", () => {
    flow[box]();
    if (box === "outbox" && flow.state.phase === "chooseReviewer") picker.load();
  });
  for (const direction of ["prev", "next", "refresh"]) {
    el(box + "-" + direction).addEventListener("click", () => flow[box](direction));
  }
}
for (const action of ["open", "opinion"]) {
  el(action).addEventListener("click", () => flow.read(action, receipt.value));
}
receipt.addEventListener("input", () => { if (flow.state.phase === "error") flow.clear(); });
el("clear").addEventListener("click", () => { reset(); receipt.focus(); });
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
