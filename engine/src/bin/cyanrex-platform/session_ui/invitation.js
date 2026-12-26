// Opened only from the current Session's clean Task. Keep selection and receipt in page memory.
import { loadAudience } from "../reviews/reviewers.js";
import { createWorkflow, request } from "../reviews/review.js";
import { sameSavedVersion } from "./task-contract.js";
import { platformRequest } from "./request.js";

const locales = ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"];
const rows = {
  heading: ["Share this version", "分享此版本", "Compartir esta versión", "この版を共有", "이 버전 공유", "分享此版本"],
  loading: ["Checking recipients…", "正在核对收件人…", "Comprobando destinatarios…", "宛先を確認中…", "받는 사람 확인 중…", "正在核對收件人…"],
  draft: ["Choose one person. Nothing has been sent.", "选择一位收件人。尚未发送。", "Elige a una persona. Aún no se ha enviado nada.",
    "1 人選んでください。まだ送信されていません。", "한 명을 선택하세요. 아직 보내지 않았습니다.", "選擇一位收件人。尚未傳送。"],
  recipient: ["Recipient", "收件人", "Destinatario", "宛先", "받는 사람", "收件人"],
  choose: ["Select a person", "请选择成员", "Elegir persona", "メンバーを選択", "구성원 선택", "請選擇成員"],
  scope: ["Access", "权限", "Acceso", "権限", "권한", "權限"],
  share: ["Read only", "只读分享", "Solo lectura", "閲覧のみ", "읽기 전용", "唯讀分享"],
  invite: ["Request one review", "邀请审阅一次", "Solicitar una revisión", "レビューを 1 回依頼", "검토 1회 요청", "邀請審閱一次"],
  duration: ["Access period", "有效期", "Duración", "有効期間", "유효 기간", "有效期"],
  quarter: ["15 minutes", "15 分钟", "15 minutos", "15 分", "15분", "15 分鐘"],
  hour: ["1 hour", "1 小时", "1 hora", "1 時間", "1시간", "1 小時"],
  day: ["1 day", "1 天", "1 día", "1 日", "1일", "1 天"],
  week: ["7 days", "7 天", "7 días", "7 日", "7일", "7 天"],
  preview: ["Check access", "核对权限", "Comprobar acceso", "権限を確認", "권한 확인", "核對權限"],
  checking: ["Checking the saved version…", "正在核对已保存的版本…", "Comprobando la versión guardada…", "保存済みの版を確認中…", "저장된 버전 확인 중…", "正在核對已儲存的版本…"],
  ready: ["Check who will receive this version and all its texts. Later edits are excluded.",
    "请核对收件人。对方会看到这一版的全部正文，后续修改不会自动分享。",
    "Comprueba el destinatario. Recibirá todos los textos de esta versión. Los cambios posteriores quedan fuera.",
    "宛先を確認してください。この版の全テキストを共有します。以後の編集は含まれません。",
    "받는 사람을 확인하세요. 이 버전의 모든 본문을 공유하며 이후 수정은 포함하지 않습니다.",
    "請核對收件人。對方會看到這一版的所有內文，後續修改不會自動分享。"],
  issuing: ["Sending…", "正在发送…", "Enviando…", "送信中…", "보내는 중…", "正在傳送…"],
  issued: ["Sent. Open your outbox to follow up or revoke access.", "已发送。可到发件箱查看进展或撤销访问。",
    "Enviado. Consulta el progreso o revoca el acceso en enviados.", "送信しました。送信済みから進捗確認や権限の取り消しができます。",
    "보냈습니다. 보낸함에서 진행 상황을 확인하거나 권한을 취소하세요.", "已傳送。可至寄件匣查看進度或撤銷存取權。"],
  unknown: ["Delivery unconfirmed. Keep this ID and check your outbox before sending again.",
    "发送结果未知。请保留编号，先到发件箱核对，避免重复发送。", "Envío sin confirmar. Conserva el ID y consulta enviados antes de repetir.",
    "送信結果は不明です。ID を控え、再送前に送信済みを確認してください。", "전송 결과를 확인하지 못했습니다. ID를 보관하고 다시 보내기 전에 보낸함을 확인하세요.",
    "傳送結果未知。請保留編號，先至寄件匣核對，避免重複傳送。"],
  error: ["Could not verify the version or access. Reopen the task before sharing.",
    "无法确认版本或分享权限。请重新打开任务再核对。", "No se pudo verificar la versión o el acceso. Vuelve a abrir la tarea.",
    "版または権限を確認できません。タスクを開き直してください。", "버전 또는 권한을 확인하지 못했습니다. 작업을 다시 여세요.", "無法確認版本或分享權限。請重新開啟任務再核對。"],
  nobody: ["No eligible recipients for this account.", "此账号当前没有可选的收件人。", "Esta cuenta no tiene destinatarios disponibles.",
    "このアカウントで選べる宛先はありません。", "이 계정에서 선택할 수 있는 사람이 없습니다.", "此帳號目前沒有可選的收件人。"],
  sendInvite: ["Send invitation", "发送审阅邀请", "Enviar invitación", "招待を送信", "초대 보내기", "傳送審閱邀請"],
  sendShare: ["Share read-only", "确认只读分享", "Compartir como lectura", "閲覧のみで共有", "읽기 전용으로 공유", "確認唯讀分享"],
  details: ["Version details", "版本明细", "Detalles de la versión", "版の詳細", "버전 세부 정보", "版本明細"],
  account: ["Owner", "所有者", "Propietario", "所有者", "소유자", "擁有者"],
  workspace: ["Workspace", "工作区", "Espacio de trabajo", "ワークスペース", "작업 공간", "工作區"],
  close: ["Close", "关闭", "Cerrar", "閉じる", "닫기", "關閉"],
};
export const invitationLabels = Object.fromEntries(locales.map((name, i) =>
  [name, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[i]]))]));

export function createInvitation({ target, run, sessionRejected, label }) {
  const el = id => document.getElementById("invite-" + id);
  const dialog = el("dialog"), fields = el("fields"), state = el("state"), recipient = el("recipient");
  const mode = el("mode"), duration = el("duration"), summary = el("summary"), cancel = el("cancel");
  const preview = el("preview"), confirm = el("confirm"), center = el("center"), receipt = el("receipt");
  const t = key => (invitationLabels[document.documentElement.lang] ?? invitationLabels.en)[key];
  let active = null, busy = true, focus = false, expiry = null;
  const current = a => active === a && a?.snapshot === target() && dialog.open;
  const denied = a => status => {
    if (current(a)) sessionRejected({ status, raw: "" });
  };

  function reset() {
    const previous = active;
    active = null;
    clearTimeout(expiry); focus = false;
    previous?.controller.abort();
    previous?.flow.clear();
    if (dialog.open) dialog.close();
    summary.replaceChildren(); recipient.replaceChildren();
    receipt.textContent = state.textContent = "";
    state.dataset.state = "idle";
    mode.value = "share"; duration.value = "3600";
    controls(busy);
  }
  function controls(value) {
    busy = value;
    const phase = state.dataset.state;
    const enabled = !!active && current(active) && !busy;
    fields.hidden = preview.hidden = phase !== "draft";
    for (const input of [recipient, mode, duration]) input.disabled = !enabled || fields.hidden;
    preview.disabled = !enabled || preview.hidden || !recipient.value;
    cancel.disabled = !enabled;
    cancel.textContent = ["issued", "unknown", "error"].includes(phase) ? t("close") : label("cancelLogout");
    confirm.hidden = phase !== "ready"; confirm.disabled = !enabled || confirm.hidden;
    center.hidden = receipt.hidden = !["issued", "unknown"].includes(phase);
    center.disabled = !enabled || center.hidden;
    if (enabled && focus) {
      focus = false;
      (phase === "draft" ? recipient : cancel).focus({ preventScroll: true });
      dialog.scrollTop = 0;
    }
  }
  function show(phase, message = phase) {
    state.dataset.state = phase;
    state.textContent = t(message);
    focus = true;
    controls(busy);
  }
  function add(parent, tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }
  function describe(a, intent) {
    const { task, manifest } = a.snapshot;
    const { workspace, task_id } = task.reference;
    const identity = a.audience.reviewers.find(row => row.reviewer_id === intent.reviewer_id);
    const { not_before, expires_at } = intent.validity;
    const when = seconds => new Date(seconds * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
    summary.replaceChildren();
    add(summary, "strong", t(a.draft.mode) + " · ");
    add(summary, "bdi", identity.label);
    const title = add(summary, "div", "");
    add(title, "bdi", task.title);
    add(title, "strong", " · " + label("taskRevision") + " " + task.revision);
    add(summary, "div", when(not_before) + " – " + when(expires_at));
    add(summary, "div", label("taskPayloadCount") + " · " + manifest.payload.length);
    const names = add(summary, "ol", "");
    for (const item of manifest.payload) add(add(names, "li", ""), "bdi", item.filename);
    const details = add(summary, "details", "");
    add(details, "summary", t("details"));
    for (const line of [location.origin, t("workspace") + " · " + workspace.workspace_id, workspace.authority_id,
      t("account") + " · " + task.owner.principal_id, t("recipient") + " · " + identity.reviewer_id,
      task_id, intent.policy.name + " · v" + intent.policy.version]) add(details, "div", line, "delivery-id");
    for (const [index, pin] of intent.targets.entries()) {
      add(details, "bdi", manifest.payload[index].filename);
      for (const key of ["artifact_id", "revision_id", "sha256"]) add(details, "div", pin[key], "delivery-id");
    }
    confirm.textContent = t(a.draft.mode === "invite" ? "sendInvite" : "sendShare");
  }
  function update(a, next) {
    if (!current(a)) return;
    clearTimeout(expiry);
    if (next.phase === "ready") {
      describe(a, next.intent);
      expiry = setTimeout(() => a.flow.expire(), next.intent.validity.expires_at * 1000 - Date.now() + 1);
    } else if (next.phase === "issued" || next.phase === "unknown") receipt.textContent = next.id;
    else if (next.phase === "error") summary.replaceChildren();
    show(next.phase === "draft" ? "error" : next.phase);
  }

  async function begin(snapshot) {
    reset();
    for (const node of dialog.querySelectorAll("[data-invite]")) node.textContent = t(node.dataset.invite);
    const a = { snapshot, controller: new AbortController() };
    active = a;
    a.flow = createWorkflow({ send: (action, data, signal) => request(action, data, signal, denied(a)),
      update: next => update(a, next) });
    dialog.showModal();
    show("loading");
    const timer = setTimeout(() => a.controller.abort(), 30000);
    try {
      const result = await loadAudience(a.controller.signal, snapshot.task.owner.principal_id, denied(a));
      if (!current(a)) return;
      a.controller.signal.throwIfAborted();
      if (!result.reviewers.length) { show("error", "nobody"); return; }
      a.audience = result;
      recipient.add(new Option(t("choose"), ""));
      for (const { label, reviewer_id } of result.reviewers) recipient.add(new Option(label, reviewer_id));
      recipient.value = "";
      show("draft");
    } catch {
      if (current(a)) show("error");
    } finally { clearTimeout(timer); }
  }

  recipient.addEventListener("change", () => controls(busy));
  preview.addEventListener("click", () => {
    const a = active;
    if (busy || !a || !current(a) || preview.disabled || !a.audience.reviewers.some(r => r.reviewer_id === recipient.value)) return;
    const task = a.snapshot.task;
    a.draft = { task_id: task.reference.task_id, task_revision: task.revision, reviewer_id: recipient.value,
      mode: mode.value, duration: duration.value, policy_name: a.audience.policy.name, policy_version: a.audience.policy.version,
      targets: task.input_refs.map(({ artifact_id, revision_id, sha256 }) => ({ artifact_id, revision_id, sha256 })) };
    void run(async parentCurrent => {
      show("checking");
      try {
        const response = await platformRequest("/platform/v1/tasks/" + task.reference.task_id, "GET",
          { signal: a.controller.signal, onDenied: denied(a) });
        if (!parentCurrent() || !current(a)) return;
        if (response.status !== 200 || !await sameSavedVersion(response.raw, a.snapshot)) throw new Error();
        if (parentCurrent() && current(a)) await a.flow.check(a.draft);
      } catch {
        if (parentCurrent() && current(a)) show("error");
      }
    });
  });
  confirm.addEventListener("click", () => {
    const a = active;
    if (!busy && a && current(a) && !confirm.disabled && a.flow.state.phase === "ready")
      void run(() => a.flow.confirm(a.draft));
  });
  center.addEventListener("click", () => {
    if (!busy && active && current(active) && !center.disabled) window.location.assign("/platform/reviews/receipt");
  });
  cancel.addEventListener("click", () => { if (!busy) reset(); });
  dialog.addEventListener("cancel", event => { event.preventDefault(); if (!busy) reset(); });
  return { begin, reset, controls };
}
