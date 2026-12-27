import { inputBytes } from "./receipt-contracts.js";

const pin = value => value.name + " · v" + value.version;

export function decisionView({ el, node, show, t, locale, fields, hint }, { cancelRevoke, revoke }) {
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

  function displayRevocation(target, phase, result, chosenReviewer) {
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
    keep.addEventListener("click", () => cancelRevoke(target));
    confirm.addEventListener("click", () => revoke(target));
    buttons.append(keep, confirm);
    result.append(buttons);
  }

  function displayDecision(state, chosenReviewer) {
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
    if (revocation) return displayRevocation(revocation, phase, result, chosenReviewer);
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

  function displayDetails(state, chosenReviewer) {
    const { selector, work, opinion, revocation } = state;
    const start = !selector && !revocation;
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
      displayDecision(state, chosenReviewer);
    }
  }

  return { displayDetails, invalidatePreview: () => { shownWork = undefined; } };
}
