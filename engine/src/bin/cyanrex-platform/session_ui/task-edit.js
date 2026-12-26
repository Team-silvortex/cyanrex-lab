import { prepareMetadataSave, parseMetadataSaved, prepareEmptyTaskCreate, parseEmptyTaskCreated,
  prepareTextReferenceRemoval, parseTextReferenceRemoved } from './task-contract.js';
import { platformRequest } from './request.js';
import { prepareBodySave, prepareFirstBodySave, prepareBodyAppend, decodeSaveReceipt, editTextareaText } from './body-contract.js';

// One page-memory editor. Body saving and bounded appending require the host's explicit capability.
export function createMetadataEditor({ run, isActive, sessionRejected, label, onSaved, onCreateStart, onCreated }) {
  const byId = id => document.getElementById(id);
  const start = byId("edit-task"), panel = byId("task-metadata-editor"), state = byId("task-edit-state");
  const create = byId("new-task");
  const addFirst = byId("add-first-task-text");
  const removeText = byId("remove-task-text");
  const title = byId("task-edit-title"), item = byId("task-edit-item");
  const filename = byId("task-edit-filename"), language = byId("task-edit-language");
  const save = byId("save-task-metadata"), discard = byId("discard-task-edit");
  const confirmation = byId("save-metadata-dialog"), leaving = byId("task-leave-dialog");
  const text = byId("task-edit-text"), progress = byId("task-save-progress");
  const bodyEnabled = document.body.dataset.taskTextPublication === "enabled";
  let texts = null, bodyProgress = null, reviewFocus = false;
  let baseline = null, draft = null, attempt = null, staged = null, departure = null;
  let creating = false, createContext = null;
  let busy = true, editing = false, dirty = false, quarantined = false, generation = 0;
  let phase = "clean", stateKey = "metaClean", controller = null, collectingDenial = false;
  const held = () => dirty || attempt !== null || quarantined;
  const terminal = () => attempt !== null;
  const copy = value => ({ title: value.title,
    items: value.payload.map(binding => ({ filename: binding.filename, language: binding.language })) });
  const textChanged = () => bodyEnabled && Boolean(texts?.some((value, index) => value !== baseline?.contents[index]?.text));
  const firstBodyAvailable = () => bodyEnabled && editing && !creating && !quarantined
    && Boolean(baseline && baseline.task.status === "draft" && baseline.manifest.payload.length === 0)
    && draft?.items.length === 0;
  const appendBodyAvailable = () => bodyEnabled && editing && !creating && !quarantined
    && Boolean(baseline && baseline.task.status === "draft" && baseline.manifest.payload.length > 0
      && baseline.manifest.payload.length < 32 && draft?.items.length === baseline.manifest.payload.length);
  const prefixUnchanged = () => Boolean(draft && texts && baseline && baseline.manifest.payload.every((binding, index) =>
    draft.items[index]?.filename === binding.filename && draft.items[index]?.language === binding.language
    && texts[index] === baseline.contents[index]?.text));
  const appending = () => Boolean(baseline && baseline.manifest.payload.length > 0
    && draft?.items.length === baseline.manifest.payload.length + 1);
  const retainedSlot = () => appending() && item.selectedIndex >= 0 && item.selectedIndex < baseline.manifest.payload.length;
  const removalAvailable = () => editing && !creating && !quarantined && !dirty && !terminal()
    && Boolean(baseline && baseline.task.status === "draft" && baseline.manifest.payload.length > 0
      && JSON.stringify(draft) === JSON.stringify(copy(baseline.manifest)) && !textChanged());
  const bodyGuard = () => Object.freeze({ generation, revision: baseline.task.revision, contextEpoch: generation });
  const deliveryPanel = byId("task-delivery");
  const deliveryTarget = () => bodyEnabled && isActive() && !editing && !held() && !quarantined ? baseline : null;
  let delivery = null, loadingDelivery = false;
  const collaboration = bodyEnabled && document.body.dataset.collaboration === "enabled";
  const share = byId("task-share"), center = byId("review-center");
  let invitation = null;
  share.addEventListener("click", () => {
    const selected = deliveryTarget();
    if (busy || !collaboration || !selected || byId("invite-dialog").open) return;
    void run(async current => {
      try {
        const { createInvitation } = await import('./invitation.js');
        if (!current() || selected !== deliveryTarget()) return;
        invitation ??= createInvitation({ target: deliveryTarget, run, sessionRejected, label });
        byId("invite-unavailable").hidden = true;
        await invitation.begin(selected);
      } catch {
        if (current() && selected === deliveryTarget()) {
          invitation?.reset();
          byId("invite-unavailable").hidden = false;
        }
      }
    });
  });
  function clearDelivery() {
    invitation?.reset();
    byId("invite-unavailable").hidden = true;
    deliveryPanel.open = false;
    delivery?.reset();
  }
  deliveryPanel.addEventListener("toggle", async () => {
    if (!deliveryPanel.open || !deliveryTarget() || delivery || loadingDelivery) {
      delivery?.controls(busy);
      return;
    }
    loadingDelivery = true;
    try {
      const { createDelivery } = await import('./delivery.js');
      delivery = createDelivery({ target: deliveryTarget, label, run, write, conflict, sessionRejected,
        onSaved(snapshot) {
          baseline = snapshot;
          onSaved(snapshot, { bodySaved: true, selectedIndex: snapshot.contents.length - 1 });
        } });
      delivery.controls(busy);
    } catch {
      if (deliveryPanel.open && deliveryTarget()) {
        localLabel("delivery-guide", "deliveryUnavailable");
        byId("delivery-guide").hidden = false;
      }
    } finally { loadingDelivery = false; }
  });

  function localLabel(id, key) {
    const node = byId(id); node.dataset.i18n = key; node.textContent = label(key);
  }
  function showProgress() {
    progress.hidden = !bodyProgress || quarantined;
    progress.dataset.confirmedArtifacts = String(bodyProgress?.confirmedArtifacts || 0);
    progress.dataset.taskConfirmed = String(Boolean(bodyProgress?.taskConfirmed));
    progress.textContent = bodyProgress && !quarantined ? label("bodyProgress")
      .replace("{count}", String(bodyProgress.confirmedArtifacts))
      .replace("{task}", label(bodyProgress.taskConfirmed ? "bodyTaskConfirmed" : "bodyTaskUnconfirmed")) : "";
  }

  function observe(value, key) {
    if (bodyEnabled) key = ({ metaClean: "bodyClean", metaDirty: "bodyDirty", metaInvalid: "bodyInvalid" })[key] || key;
    phase = value; stateKey = key;
    state.dataset.state = value; state.dataset.i18n = key;
    state.textContent = label(key);
  }
  function controls() {
    if (bodyEnabled) {
      localLabel("edit-task", "bodyStart"); localLabel("save-task-metadata", "bodySave");
      localLabel("tasks-text-boundary", "bodyBoundary");
      localLabel("platform-footer", "bodyFooter");
    }
    center.hidden = !collaboration || !isActive();
    center.disabled = busy || center.hidden;
    share.hidden = !collaboration || !deliveryTarget();
    share.disabled = busy || share.hidden;
    invitation?.controls(busy);
    deliveryPanel.hidden = !deliveryTarget();
    delivery?.controls(busy);
    create.disabled = busy || !isActive();
    localLabel("add-first-task-text", baseline?.manifest.payload.length ? "bodyAddText" : "bodyAddFirst");
    addFirst.hidden = !firstBodyAvailable() && !appendBodyAvailable();
    addFirst.disabled = busy || !isActive() || terminal() || !prefixUnchanged()
      || (!firstBodyAvailable() && !appendBodyAvailable());
    removeText.hidden = !editing || creating || quarantined || !baseline?.manifest.payload.length;
    removeText.disabled = busy || !isActive() || !removalAvailable();
    localLabel("save-task-metadata", creating ? "createReview" : bodyEnabled ? "bodySave" : "metaSave");
    localLabel("confirm-save-metadata", creating ? "createConfirm" : "metaConfirm");
    for (const field of [item, filename, language]) field.parentElement.hidden = creating;
    byId("tasks-text-boundary").hidden = creating;
    byId("task-text-editor").hidden = creating || !bodyEnabled || !editing || quarantined;
    start.hidden = editing && !quarantined;
    start.disabled = busy || !isActive() || !baseline || baseline.task.status !== "draft" || held();
    panel.hidden = !editing || quarantined;
    discard.hidden = !editing && !held();
    discard.disabled = busy;
    for (const field of [title, item, filename, language]) field.disabled = busy || !isActive() || quarantined;
    title.readOnly = terminal();
    filename.readOnly = terminal() || retainedSlot(); language.readOnly = terminal() || retainedSlot();
    item.disabled ||= !draft?.items.length;
    filename.disabled ||= !draft?.items.length;
    language.disabled ||= !draft?.items.length;
    text.disabled = !bodyEnabled || busy || !isActive() || quarantined || !draft?.items.length;
    text.readOnly = terminal() || retainedSlot();
    save.disabled = busy || !isActive() || quarantined || !editing || !dirty || terminal();
    save.disabled ||= creating && !/[^\p{White_Space}]/u.test(draft?.title || "");
    for (const id of ["confirm-save-metadata", "cancel-save-metadata", "confirm-task-leave", "cancel-task-leave"])
      byId(id).disabled = busy;
    showProgress();
    if (!busy && reviewFocus && confirmation.open) { reviewFocus = false; byId("cancel-save-metadata").focus(); }
  }
  function emptyDom() {
    title.value = ""; item.replaceChildren(); filename.value = ""; language.value = "";
    text.value = ""; bodyProgress = null; showProgress();
    byId("metadata-save-target").textContent = "";
    byId("metadata-save-summary").textContent = "";
    byId("task-leave-target").textContent = "";
  }
  function closeDialogs() {
    clearDelivery();
    if (confirmation.open) confirmation.close();
    if (leaving.open) leaving.close();
    staged = null; departure = null; reviewFocus = false;
  }
  function reset(keepBaseline = false) {
    generation++;
    controller?.abort(); controller = null;
    attempt?.stop?.("cancelled");
    closeDialogs(); emptyDom();
    if (!keepBaseline) baseline = null;
    creating = false; createContext = null;
    draft = null; texts = null; attempt = null; editing = false; dirty = false; quarantined = false;
    observe("clean", "metaClean"); controls();
  }
  function invalidate() {
    if (!held()) { reset(); return; }
    generation++;
    attempt?.stop?.("stale");
    // A known denial hides private DOM immediately. Only that same request may finish its
    // bounded error envelope; another context change still aborts it and fences its result.
    if (!collectingDenial) { controller?.abort(); controller = null; }
    closeDialogs(); emptyDom();
    // Keep only the closed metadata buffer/attempt. No cross-Session restore is implemented.
    baseline = null; editing = false; quarantined = true;
    observe("quarantined", "metaQuarantined"); controls();
  }
  function renderDraft(selectedIndex = null) {
    if (!draft || quarantined) return;
    const selected = Math.max(0, selectedIndex ?? item.selectedIndex);
    title.value = draft.title;
    item.replaceChildren();
    draft.items.forEach((binding, index) => {
      const option = document.createElement("option");
      option.value = String(index); option.textContent = `${index + 1}. ${binding.filename}`;
      item.append(option);
    });
    if (draft.items.length) {
      item.selectedIndex = Math.min(selected, draft.items.length - 1);
      filename.value = draft.items[item.selectedIndex].filename;
      language.value = draft.items[item.selectedIndex].language;
      text.value = texts?.[item.selectedIndex] || "";
    } else { filename.value = ""; language.value = ""; text.value = ""; }
    controls();
  }
  function inputChanged() {
    if ((!baseline && !creating) || !draft || quarantined || busy || terminal() || !editing) return;
    draft.title = title.value;
    const selected = draft.items[item.selectedIndex];
    if (selected && !retainedSlot()) {
      selected.filename = filename.value; selected.language = language.value;
      item.selectedOptions[0].textContent = `${item.selectedIndex + 1}. ${selected.filename}`;
    }
    generation++;
    dirty = creating || JSON.stringify(draft) !== JSON.stringify(copy(baseline.manifest)) || textChanged();
    bodyProgress = null;
    if (!terminal()) observe(dirty ? "dirty" : "clean", creating ? "createDraft" : dirty ? "metaDirty" : "metaClean");
    controls();
  }
  for (const field of [title, filename, language]) field.addEventListener("input", inputChanged);
  text.addEventListener("input", () => {
    if (!bodyEnabled || busy || terminal() || quarantined || !editing || !texts || item.selectedIndex < 0 || retainedSlot()) return;
    texts[item.selectedIndex] = editTextareaText(texts[item.selectedIndex], text.value);
    inputChanged();
  });
  item.addEventListener("change", () => {
    if (!draft || quarantined || busy) return;
    const selected = draft.items[item.selectedIndex];
    filename.value = selected?.filename || ""; language.value = selected?.language || "";
    text.value = texts?.[item.selectedIndex] || "";
    controls();
  });

  function target() {
    if (creating && !quarantined) {
      const id = attempt?.task_id || staged?.descriptor?.task_id;
      return `${draft?.title || ""}${id ? ` · ${id}` : ""}`;
    }
    return !baseline || quarantined ? label("metaLockedTarget")
      : `${baseline.task.title} · ${baseline.task.reference.task_id} · ${label("taskRevision")} ${baseline.task.revision}`;
  }
  function leave(action, reason = "navigate") {
    if (busy || confirmation.open || leaving.open) return;
    if (!held()) { action(); return; }
    departure = { generation, action };
    byId("task-leave-target").textContent = target();
    byId("task-leave-warning").textContent = creating && (terminal() || quarantined) ? label("createLeaveUnknown")
      : label(terminal() || quarantined ? "metaLeaveUnknown" : bodyEnabled && !creating ? "bodyLeaveDirty" : "metaLeaveDirty");
    byId("task-leave-action").textContent = label(reason === "logout" ? "metaLeaveLogout"
      : reason === "login" ? "metaLeaveLogin" : "metaLeaveAction");
    leaving.showModal(); byId("cancel-task-leave").focus();
  }
  const cancelLeave = () => { if (!busy) { departure = null; leaving.close(); discard.focus(); } };
  byId("cancel-task-leave").addEventListener("click", cancelLeave);
  leaving.addEventListener("cancel", event => { event.preventDefault(); cancelLeave(); });
  byId("confirm-task-leave").addEventListener("click", () => {
    if (busy || !leaving.open || !departure) return;
    const selected = departure;
    departure = null; leaving.close();
    if (selected.generation !== generation) { observe(phase, stateKey); return; }
    reset(Boolean(baseline));
    selected.action();
  });
  discard.addEventListener("click", () => {
    if (busy) return;
    if (held()) leave(() => {}, "cancel");
    else reset(Boolean(baseline));
  });
  start.addEventListener("click", () => {
    if (busy || !isActive() || !baseline || baseline.task.status !== "draft" || held()) return;
    clearDelivery();
    draft = copy(baseline.manifest); editing = true;
    texts = bodyEnabled ? baseline.contents.map(item => item.text) : null;
    observe("clean", "metaClean"); renderDraft(); title.focus();
  });
  addFirst.addEventListener("click", () => {
    if (busy || !isActive() || terminal() || (!firstBodyAvailable() && !appendBodyAvailable())
      || !prefixUnchanged() || confirmation.open || leaving.open) return;
    const count = draft.items.length;
    draft.items.push({ filename: count ? `notes-${count + 1}.txt` : "notes.txt", language: "plaintext" });
    texts.push(""); generation++; dirty = true; bodyProgress = null;
    observe("dirty", "metaDirty"); renderDraft(count); text.focus();
  });
  removeText.addEventListener("click", () => {
    if (busy || !isActive() || !removalAvailable() || confirmation.open || leaving.open) return;
    try {
      // Do not splice local text: this separately reviewed intent removes one original reference,
      // never publishes replacement bytes or interprets a filename as its identity.
      const descriptor = prepareTextReferenceRemoval(baseline, item.selectedIndex);
      const binding = baseline.manifest.payload[descriptor.removed_index];
      staged = { descriptor, generation, baseline };
      localLabel("metadata-save-title", "referenceRemoveTitle");
      localLabel("task-save-description", "referenceRemoveDescription");
      byId("metadata-save-target").textContent = target();
      byId("metadata-save-summary").textContent = `${descriptor.removed_index + 1}. ${binding.filename} · ${binding.language}`;
      confirmation.showModal(); byId("cancel-save-metadata").focus();
    } catch { observe("invalid-local", "metaInvalid"); controls(); }
  });
  create.addEventListener("click", () => {
    if (busy || !isActive()) return;
    leave(() => {
      // Preserve any already observed scope/owner before clearing the old read view. Neither
      // this hint nor the new UUID is authority; the existing Session transaction owns creation.
      const context = onCreateStart();
      reset(); creating = true; createContext = context;
      draft = { title: "", items: [] }; texts = null;
      editing = true; dirty = true;
      observe("dirty", "createDraft"); renderDraft(); title.focus();
    });
  });

  const ws = "[\\x20\\x09\\x0a\\x0d]*";
  const field = (key, value) => `"${key}"${ws}:${ws}${value}`;
  const object = (first, second) => `\\{${ws}(?:${first}${ws},${ws}${second}|${second}${ws},${ws}${first})${ws}\\}`;
  const conflict = new RegExp(`^${ws}${object(field("schema_version", "1"), field("error",
    object(field("code", '"(?:conflict|stale_revision|invalid_transition)"'), field("outcome", '"unconfirmed"'))))}${ws}$`);

  async function write(descriptor, onDenial, emptyCreate = false) {
    const own = new AbortController(); controller = own;
    const publishing = descriptor.kind === "publish";
    const path = emptyCreate ? "/platform/v1/tasks"
      : `/platform/v1/tasks/${descriptor.task_id}/${publishing ? "text-artifacts" : "content"}`;
    try {
      return await platformRequest(path, publishing || emptyCreate ? "POST" : "PUT", {
        signal: own.signal, body: JSON.stringify(descriptor.body), onDenied: onDenial,
      });
    } finally {
      if (controller === own) controller = null;
    }
  }

  function reviewBody() {
    if (!bodyEnabled || !textChanged()) return;
    const selected = { baseline, generation, guard: bodyGuard(), appending: appending(),
      edits: Object.freeze({ title: draft.title, items: Object.freeze(draft.items.map((binding, index) =>
        Object.freeze({ ...binding, text: texts[index] }))) }) };
    void run(async parentCurrent => {
      const current = () => parentCurrent() && generation === selected.generation
        && baseline === selected.baseline && isActive() && !quarantined;
      try {
        const publications = selected.appending ? selected.edits.items.slice(-1) : selected.edits.items;
        const allocations = publications.map(() => ({ artifact_id: crypto.randomUUID(), revision_id: crypto.randomUUID() }));
        const prepare = selected.appending ? prepareBodyAppend
          : selected.baseline.manifest.payload.length === 0 ? prepareFirstBodySave : prepareBodySave;
        const plan = await prepare(selected.baseline, selected.edits, selected.guard, allocations);
        if (!current()) { plan.stop("stale"); return; }
        staged = { ...selected, plan };
        localLabel("metadata-save-title", "bodyConfirmTitle");
        localLabel("task-save-description", selected.appending ? "bodyAppendConfirmDescription" : "bodyConfirmDescription");
        byId("metadata-save-target").textContent = target();
        byId("metadata-save-summary").textContent = `${label("metaTitle")}: ${selected.edits.title}\n`
          + selected.edits.items.map((binding, index) => `${index + 1}. ${binding.filename} · ${binding.language} · ${new TextEncoder().encode(binding.text).length} B`).join("\n");
        reviewFocus = true; confirmation.showModal();
      } catch { if (current()) { observe("invalid-local", "bodyInvalid"); controls(); } }
    });
  }

  async function saveBody(selected, parentCurrent) {
    const plan = selected.plan;
    attempt = plan; bodyProgress = plan.progress();
    observe("pending", "bodyPending"); controls();
    const current = () => parentCurrent() && generation === selected.generation && baseline === selected.baseline
      && attempt === plan && !quarantined && isActive();
    try {
      while (current()) {
        const step = plan.next(selected.guard);
        if (!step) throw new Error("taskSave.invalid");
        bodyProgress = plan.progress(); showProgress();
        let deniedGeneration = null;
        const response = await write(step, status => {
          if (!current()) return;
          collectingDenial = true;
          try { sessionRejected({ status, raw: "" }); }
          finally { collectingDenial = false; }
          deniedGeneration = generation;
        });
        if (deniedGeneration !== null) {
          if (parentCurrent() && generation === deniedGeneration && quarantined && attempt === plan)
            sessionRejected(response);
          return;
        }
        if (!current()) { plan.stop("stale"); return; }
        if (response.status !== (step.kind === "publish" ? 201 : 200)) {
          const conflicted = response.status === 409 && conflict.test(response.raw);
          plan.stop(conflicted ? "conflict" : "unconfirmed");
          bodyProgress = plan.progress();
          observe(conflicted ? "conflict" : "unknown", conflicted ? "metaConflict" : "metaUnknown");
          return;
        }
        const receipt = decodeSaveReceipt(response.raw);
        if (!plan.confirm(step, receipt, selected.guard)) {
          bodyProgress = plan.progress(); observe("unknown", "metaUnknown"); return;
        }
        bodyProgress = plan.progress(); showProgress();
        if (step.kind === "replace" && bodyProgress.taskConfirmed) {
          const snapshot = Object.freeze({ ...receipt, contents: Object.freeze(selected.edits.items.map((binding, index) =>
            Object.freeze({ artifact: receipt.manifest.payload[index].artifact, text: binding.text }))) });
          baseline = snapshot; draft = copy(snapshot.manifest);
          texts = snapshot.contents.map(binding => binding.text); attempt = null; dirty = false;
          observe("saved", "bodySaved"); renderDraft(); onSaved(snapshot, { bodySaved: true }); return;
        }
      }
      plan.stop("stale");
    } catch (error) {
      plan.stop("unconfirmed");
      if (current()) {
        bodyProgress = plan.progress(); observe("unknown", "metaUnknown");
        if (error?.deniedStatus === 401 || error?.deniedStatus === 403)
          sessionRejected({ status: error.deniedStatus, raw: "" });
      }
    } finally { controls(); }
  }

  save.addEventListener("click", () => {
    if (busy || !isActive() || !editing || !dirty || terminal() || quarantined || confirmation.open) return;
    if (creating) {
      try {
        const descriptor = prepareEmptyTaskCreate(crypto.randomUUID(), draft.title,
          createContext?.workspace ?? null, createContext?.owner ?? null);
        staged = { descriptor, generation, baseline, creating: true };
        localLabel("metadata-save-title", "createConfirmTitle");
        localLabel("task-save-description", "createConfirmDescription");
        byId("metadata-save-target").textContent = target();
        byId("metadata-save-summary").textContent = `${label("metaTitle")}: ${descriptor.body.title}`;
        confirmation.showModal(); byId("cancel-save-metadata").focus();
      } catch { observe("invalid-local", "metaInvalid"); controls(); }
      return;
    }
    if (textChanged()) { reviewBody(); return; }
    try {
      const descriptor = prepareMetadataSave(baseline, draft);
      staged = { descriptor, generation, baseline };
      localLabel("metadata-save-title", "metaConfirmTitle");
      localLabel("task-save-description", "metaConfirmDescription");
      byId("metadata-save-target").textContent = target();
      byId("metadata-save-summary").textContent = `${label("metaTitle")}: ${descriptor.body.manifest.title}\n`
        + descriptor.body.manifest.payload.map((binding, index) => `${index + 1}. ${binding.filename} · ${binding.language}`).join("\n");
      confirmation.showModal(); byId("cancel-save-metadata").focus();
    } catch { observe("invalid-local", "metaInvalid"); controls(); }
  });
  const cancelSave = () => { if (!busy) { staged = null; confirmation.close(); save.focus(); } };
  byId("cancel-save-metadata").addEventListener("click", cancelSave);
  confirmation.addEventListener("cancel", event => { event.preventDefault(); cancelSave(); });
  byId("confirm-save-metadata").addEventListener("click", () => {
    if (busy || !isActive() || !confirmation.open || !staged || terminal() || quarantined) return;
    const selected = staged;
    staged = null; confirmation.close();
    if (selected.generation !== generation || selected.baseline !== baseline) return;
    if (selected.plan) { void run(parentCurrent => saveBody(selected, parentCurrent)); return; }
    void run(async parentCurrent => {
      const emptyCreate = selected.creating === true;
      // Mark pending before fetch. A failed/lost/late response never re-arms this descriptor.
      attempt = selected.descriptor;
      observe("pending", emptyCreate ? "createPending" : "metaPending"); controls();
      const current = () => parentCurrent() && generation === selected.generation
        && baseline === selected.baseline && creating === emptyCreate
        && attempt === selected.descriptor && !quarantined && isActive();
      let deniedGeneration = null;
      try {
        const response = await write(selected.descriptor, status => {
          if (!current()) return;
          collectingDenial = true;
          try { sessionRejected({ status, raw: "" }); }
          finally { collectingDenial = false; }
          deniedGeneration = generation;
        }, emptyCreate);
        if (deniedGeneration !== null) {
          // A complete canonical 401 may refine Session status, never restore the buffer or
          // apply a save. Page lifecycle/discard/new context invalidates this permission too.
          if (parentCurrent() && generation === deniedGeneration && quarantined && attempt === selected.descriptor)
            sessionRejected(response);
          return;
        }
        if (!current()) {
          if (!quarantined && attempt === selected.descriptor) { observe("unknown", "metaUnknown"); controls(); }
          return;
        }
        if (emptyCreate && response.status === 201) {
          const receipt = parseEmptyTaskCreated(response.raw, selected.descriptor);
          if (!current()) return;
          // The strict 201 is a creation receipt, not a current content GET. Reopening stays explicit.
          reset(); observe("created", "createSaved"); onCreated(receipt);
        } else if (!emptyCreate && response.status === 200) {
          if (Object.hasOwn(selected.descriptor, "removed_index")) {
            const receipt = parseTextReferenceRemoved(response.raw, selected.baseline, selected.descriptor);
            if (!current()) return;
            const contents = Object.freeze(selected.baseline.contents.filter((_, index) => index !== selected.descriptor.removed_index));
            const snapshot = Object.freeze({ ...receipt, contents });
            // This ACK confirms only the manifest. Keep the checked byte subsequence visible,
            // but require a fresh explicit GET before admitting another edit.
            reset(); observe("saved", "referenceRemoved"); onSaved(snapshot, { referenceRemoved: true });
            return;
          }
          const receipt = parseMetadataSaved(response.raw, selected.baseline, selected.descriptor);
          if (!current()) return;
          const snapshot = Object.freeze({ ...receipt, contents: selected.baseline.contents });
          baseline = snapshot; draft = copy(receipt.manifest); attempt = null; dirty = false;
          texts = bodyEnabled ? snapshot.contents.map(binding => binding.text) : null;
          observe("saved", "metaSaved"); renderDraft(); onSaved(snapshot);
        } else {
          observe(response.status === 409 && conflict.test(response.raw) ? "conflict" : "unknown",
            response.status === 409 && conflict.test(response.raw) ? "metaConflict" : "metaUnknown");
          if (response.status === 401 || response.status === 403) sessionRejected(response);
        }
      } catch (error) {
        if (current()) {
          observe("unknown", "metaUnknown");
          if (error?.deniedStatus === 401 || error?.deniedStatus === 403)
            sessionRejected({ status: error.deniedStatus, raw: "" });
        } else if (!quarantined && attempt === selected.descriptor) observe("unknown", "metaUnknown");
      } finally { controls(); }
    });
  });
  window.addEventListener("beforeunload", event => {
    if (held()) { event.preventDefault(); event.returnValue = ""; }
  });
  reset();
  return Object.freeze({ invalidate, leave, hasWork: held,
    acceptSnapshot(value) { if (held()) return; reset(); baseline = value; controls(); },
    setBusy(value) { busy = value; controls(); },
    translate() { state.textContent = label(stateKey); if (!quarantined) renderDraft(); controls(); } });
}
