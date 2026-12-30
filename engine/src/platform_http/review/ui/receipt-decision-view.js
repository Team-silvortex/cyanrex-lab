import { inputBytes } from "./receipt-contracts.js";

const pin = value => value.name + " · v" + value.version;

// Never interpret attachments as markup or as URLs. An empty text is distinct
// from bytes which cannot be shown as text.
function plainText(input) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(inputBytes(input));
    if (!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text)) return text;
  } catch { /* Only the metadata is available for binary attachments. */ }
}

export function decisionView({ el, node, show, t, locale, fields, hint }, { cancelRevoke, revoke }) {
  function taskFields(data) {
    return fields(["task", data.task_id], ["revision", data.task_revision],
      ["policy", data.policy && pin(data.policy)]);
  }

  function opinionFields(data) {
    return fields(["reviewer", data.reviewer_id], ["reviewId", data.review_id],
      ["reviewRevision", data.review_revision]);
  }

  function readingRegion(label, content) {
    const text = node("pre", content);
    text.setAttribute("role", "region");
    text.setAttribute("aria-labelledby", label.id);
    return text;
  }

  let shownComment;
  function judgement(data) {
    const label = node("p", t("comment"));
    label.id = "opinion-comment-label";
    const text = readingRegion(label, data.comment || t("noComment"));
    shownComment = { data, text };
    return [fields(["verdict", t(data.verdict)]), label, text];
  }

  function displayPreview(work, pending) {
    // Keep the full task ID and policy in #identity. Bring the readable
    // title and pinned version to the decision, even on a single column.
    const subject = node("p"), once = hint("once");
    const [verdict, label, text] = judgement(pending);
    subject.id = "preview-subject";
    verdict.id = "preview-verdict";
    once.id = "preview-once";
    subject.append(node("bdi", work.title), " ", node("span", el("subject").textContent));
    el("preview-details").append(subject, verdict, label, text, once);
    el("back").setAttribute("aria-describedby", "preview-subject preview-verdict");
    el("confirm-submit").setAttribute("aria-describedby", "preview-subject preview-verdict preview-once");
  }

  const returnButton = el("return-to-text");
  let reading;
  function displayReturnButton() {
    returnButton.hidden = reading === undefined || el("editor").hidden;
    if (returnButton.hidden) {
      returnButton.textContent = "";
      returnButton.removeAttribute("aria-describedby");
    } else {
      returnButton.textContent = t("returnToText").replace("{n}", reading + 1);
      returnButton.setAttribute("aria-describedby", "attachment-" + reading);
    }
  }
  returnButton.addEventListener("click", () => {
    if (returnButton.hidden) return;
    attachments[reading]?.details.querySelector("pre")?.focus();
  });

  // Decode a preview only on expansion. Closed items retain no rendered body.
  function attachment(input, index, binding) {
    const details = node("details"), caption = node("summary"), preview = node("div");
    caption.id = "attachment-" + index;
    const size = input.bytes_base64.length / 4 * 3 - (input.bytes_base64.match(/=+$/)?.[0].length ?? 0);
    const info = node("dl"), controls = node("div"), toggle = node("button"), write = node("button");
    info.id = caption.id + "-info";
    controls.className = "reading-actions";
    controls.hidden = info.hidden = true;
    write.type = toggle.type = "button";
    write.className = toggle.className = "link";
    for (const button of [write, toggle]) button.setAttribute("aria-describedby", caption.id);
    toggle.setAttribute("aria-controls", info.id);
    function showInfo(open) {
      info.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    toggle.addEventListener("click", () => showInfo(info.hidden));
    write.addEventListener("click", () => {
      if (el("editor").hidden || !details.open || !details.isConnected) return;
      reading = index;
      displayReturnButton();
      (el("verdict").value ? el("comment") : el("verdict")).focus();
    });
    controls.append(write, toggle);
    details.append(caption, preview, controls, info);

    function localize() {
      caption.replaceChildren((index + 1) + ". ", node("bdi", binding?.filename ?? t("attachment")),
        " · " + size.toLocaleString(locale.value) + " " + t("bytes"));
      info.replaceChildren(...fields(["artifact", input.artifact_id], ["version", input.revision_id],
        ["digest", input.sha256]).children);
      write.textContent = t("goToOpinion");
      toggle.textContent = t("attachmentInfo");
    }
    details.addEventListener("toggle", () => {
      if (!details.isConnected) return;
      preview.replaceChildren();
      controls.hidden = true;
      showInfo(false);
      if (!details.open) {
        if (reading === index) {
          reading = undefined;
          displayReturnButton();
        }
        return;
      }
      const content = plainText(input);
      if (content) {
        preview.append(readingRegion(caption, content));
        controls.hidden = false;
        // Opening the last visible row can leave all of its text below
        // the fold. Keep the summary in view and let Tab enter the text.
        const height = window.visualViewport?.height ?? window.innerHeight;
        const box = details.getBoundingClientRect();
        if (box.top >= 0 && box.top < height && box.bottom > height) {
          details.scrollIntoView({ block: box.height + 24 <= height ? "nearest" : "start", inline: "nearest" });
        }
        return;
      }
      const reason = content === "" ? "empty" : "binary";
      const message = hint(reason);
      message.dataset.t = reason;
      preview.append(message);
      showInfo(true);
    });
    return { details, localize, write };
  }

  let shownWork, language;
  let attachments = [];
  function displayWork(work) {
    if (shownWork === work && language === locale.value) return;
    language = locale.value;
    // Keep the same scrollable nodes during translation, never across openings.
    if (shownWork !== work) {
      shownWork = work;
      reading = undefined;
      displayReturnButton();
      attachments = work?.inputs.map((input, i) => attachment(input, i, work.manifest?.payload[i])) ?? [];
      el("inputs").replaceChildren(...attachments.map(item => item.details));
    }
    el("task-title").textContent = work?.title ?? "";
    el("task-meta").replaceChildren();
    el("definition").replaceChildren();
    if (!work) return;
    el("task-meta").append(...fields(["owner", work.owner_id],
      ["state", t(work.status === "draft" ? "draftStatus" : work.status)]).children);
    if (work.definition) {
      const { title, summary, reference } = work.definition;
      const name = node("p", title);
      name.id = "definition-name";
      el("definition").append(node("h3", t("definition")), name, readingRegion(name, summary),
        node("code", pin(reference.package)), node("code", pin(reference)));
    }
    if (!attachments.length) el("inputs").replaceChildren(hint("noAttachments"));
    for (const item of attachments) item.localize();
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
    for (const item of attachments) item.write.hidden = phase !== "review";
    displayReturnButton();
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
      displayPreview(work, pending);
    } else if (phase === "submitted") {
      if (opinion) result.append(...judgement(opinion), fields(["reviewer", opinion.reviewer_id]));
      else result.append(hint("submittedHint"));
    } else if (phase === "read_only") result.append(hint("readHint"));
    else if (phase === "unknown" || phase === "checking") result.append(hint("submissionUnknown"));
  }

  function displayDetails(state, chosenReviewer) {
    const { selector, work, opinion, revocation } = state;
    // A translation redraws the labels around the same opinion. A new
    // preview or opening starts at the top even if its words are identical.
    const previous = shownComment;
    const top = previous?.text.scrollTop;
    shownComment = undefined;
    const start = !selector && !revocation;
    show("details", !start);
    show("work", work);
    el("subject").textContent = start ? "" : t(work || revocation ? "work" : "signed");
    if (work) el("subject").append(" " + work.task_revision);
    show("revocation", revocation);
    el("revocation").replaceChildren();
    show("identifiers", selector);
    el("identity").replaceChildren();
    el("pins").replaceChildren();
    el("back").removeAttribute("aria-describedby");
    el("confirm-submit").removeAttribute("aria-describedby");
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
      if (top && shownComment?.data === previous.data) shownComment.text.scrollTop = top;
    }
  }

  return { displayDetails };
}
