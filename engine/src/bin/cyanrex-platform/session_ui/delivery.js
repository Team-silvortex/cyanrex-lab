// Loaded on demand only after opening delivery on a Task-text-enabled host.
import { platformRequest } from './request.js';
import { decodeSaveReceipt } from './body-contract.js';
import { prepareDelivery, readCopy, readCheck, compareReceipt, sameTarget } from './delivery-contract.js';

const locales = ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"];
const rows = {
  deliveryGuide: ["Choose a copy from the local editor, or check a past delivery without resending.","选择本机编辑器生成的交付副本。已有核对单时，可以只查结果。","Elige una copia del editor local o verifica una entrega anterior sin reenviarla.","ローカルエディターのコピーを選ぶか、再送せずに過去の結果を確認できます。","로컬 편집기의 사본을 선택하거나 다시 보내지 않고 이전 전달 결과를 확인하세요.","選取本機編輯器產生的交付副本。已有核對單時，可以只查結果。"],
  deliveryPreview: ["Review one text","核对一份正文","Revisar un texto","本文を確認","본문 한 건 검토","核對一份內文"],
  deliveryAction: ["Append to your private draft. The title and earlier items stay in place. The host may retain the text even if the final save fails.","正文将追加到你的私有草稿，保留标题和原条目。即使最后保存失败，宿主也可能已留存这份正文。","El texto se añadirá a tu borrador privado sin cambiar el título ni los demás elementos. El servidor podría conservarlo aunque falle el guardado final.","自分の非公開下書きに追加します。タイトルと既存の項目は保持されます。最後の保存に失敗しても本文がホストに残る場合があります。","내 비공개 초안에 제목과 기존 항목을 유지한 채 추가합니다. 최종 저장에 실패해도 본문이 호스트에 남을 수 있습니다.","內文將附加到你的私人草稿，保留標題和原有項目。即使最後儲存失敗，主機也可能已保留這份內文。"],
  deliveryTarget: ["Destination","目标草稿","Destino","追加先","대상 초안","目標草稿"],
  deliverySelf: ["Your own identity","本人身份","Tu identidad","本人の識別子","내 신원","本人身分"],
  deliveryWorkspace: ["Workspace","工作区","Espacio","ワークスペース","작업 공간","工作區"],
  deliveryIds: ["Task and authority identifiers","查看任务和认证域标识","Ver ID de tarea y autoridad","タスクと認証元の識別子","작업 및 인증 기관 식별자","檢視任務和認證域識別碼"],
  deliveryTaskId: ["Task","任务","Tarea","タスク","작업","任務"],
  deliveryAuthority: ["Authority","认证域","Autoridad","認証元","인증 기관","認證域"],
  deliverySource: ["Local copy","本机副本","Copia local","ローカルコピー","로컬 사본","本機副本"],
  deliveryNote: ["Save the check file first. It includes host and identity IDs, without text or credentials. Keep it private to check a lost reply.","请先保存核对单。它包含宿主地址和身份等标识，不含正文或凭据。请妥善保管，回执丢失时可用它查询。","Guarda primero el comprobante. Incluye la dirección del servidor e identificadores, sin texto ni credenciales. Guárdalo en privado por si se pierde la respuesta.","先に照合ファイルを保存してください。ホストのアドレスと識別子を含み、本文と認証情報は含みません。応答が途切れた場合に備えて大切に保管してください。","먼저 확인 파일을 저장하세요. 호스트 주소와 식별자가 들어 있으며 본문과 인증 정보는 없습니다. 응답이 유실될 때를 대비해 안전하게 보관하세요.","請先儲存核對單。它包含主機位址和身分等識別資訊，不含內文或憑證。請妥善保管，回覆遺失時可用來查詢。"],
  deliveryDownload: ["Save check file","保存核对单","Guardar comprobante","照合ファイルを保存","확인 파일 저장","儲存核對單"],
  deliveryDownloadError: ["Could not prepare the check file. Nothing was sent.","无法生成核对单，尚未发送。","No se pudo crear el comprobante. No se envió nada.","照合ファイルを作成できません。未送信です。","확인 파일을 만들 수 없어 전송하지 않았습니다.","無法產生核對單，尚未傳送。"],
  deliverySend: ["File saved, deliver","已保存，确认交付","Ya lo guardé, entregar","保存済み・送信する","저장 완료, 전달하기","已儲存，確認交付"],
  deliveryReopen: ["Check the result here. Reopen the target before a new delivery.","可在这里核对结果。如需另一次交付，请重新打开目标。","Verifica el resultado aquí. Vuelve a abrir el destino antes de otra entrega.","ここで結果を照合できます。次の送信前に対象を開き直してください。","여기서 결과를 확인하세요. 다음 전달 전에는 대상을 다시 여세요.","可在這裡核對結果。如需再次交付，請重新開啟目標。"],
  deliveryReadOnly: ["You can check a past delivery here. New text needs an editable draft with a free slot.","可核对既往交付。追加正文需要一份可编辑且未满的草稿。","Puedes verificar entregas anteriores. Para añadir texto se requiere un borrador editable con espacio.","過去の結果を照合できます。追加には空きのある編集可能な下書きが必要です。","이전 전달을 확인할 수 있습니다. 추가하려면 빈 항목이 있는 편집 가능한 초안이 필요합니다.","可核對以往的交付。附加內文需要一份可編輯且未滿的草稿。"],
  deliveryReading: ["Checking the file…","正在核对文件…","Verificando el archivo…","ファイルを確認中…","파일 확인 중…","正在核對檔案…"],
  deliveryInvalid: ["Cannot use this copy. Choose the unchanged handoff file from the local editor.","副本无法使用。请选择本机编辑器下载的原始交付副本。","Copia no válida. Elige el archivo de entrega original del editor local.","ローカルエディターから保存した受け渡し用ファイルをそのまま選んでください。","사본을 사용할 수 없습니다. 로컬 편집기에서 받은 원본 전달 파일을 선택하세요.","副本無法使用。請選取本機編輯器下載的原始交付副本。"],
  deliveryWrongCheck: ["Choose the original check file for this host, work identity and task.","请选择与当前宿主、工作身份和任务匹配的原始核对单。","Elige el comprobante original de este servidor, identidad y tarea.","このホスト、作業用 ID、タスクに対応する元の照合ファイルを選んでください。","현재 호스트, 작업 ID, 작업과 일치하는 원본 확인 파일을 선택하세요.","請選取符合目前主機、工作身分和任務的原始核對單。"],
  deliveryPending: ["Rechecking the destination and delivering once…","正在复核目标并交付一次…","Revisando el destino para realizar una única entrega…","追加先を再確認し、一度だけ送信します…","대상을 다시 확인한 뒤 한 번만 전달합니다…","正在複核目標並交付一次…"],
  deliveryStale: ["Could not verify the destination. No text was sent. Reopen and review it.","无法确认目标，未发送正文。请重新打开并核对。","Destino sin verificar. No se envió texto. Vuelve a abrirlo y revísalo.","追加先を確認できず、本文は未送信です。開き直して確認してください。","대상을 확인할 수 없어 본문을 보내지 않았습니다. 다시 열어 검토하세요.","無法確認目標，未傳送內文。請重新開啟並核對。"],
  deliveryChanged: ["The destination changed. No text was sent. Reopen it and review again.","目标已变化，未发送正文。请重新打开目标并核对。","El destino cambió. No se envió texto. Ábrelo y revísalo de nuevo.","追加先が変わりました。本文は未送信です。開き直して確認してください。","대상이 변경되어 본문을 보내지 않았습니다. 다시 열어 확인하세요.","目標已變更，未傳送內文。請重新開啟目標並核對。"],
  deliveryConflict: ["The host reported a conflict. The text may remain on the host. Check the result before doing anything else.","宿主报告冲突，正文可能已留存。请先核对结果。","El servidor indicó un conflicto y podría conservar el texto. Verifica el resultado antes de continuar.","競合しました。本文がホストに残っている可能性があります。先に結果を照合してください。","충돌이 발생했습니다. 호스트에 본문이 남아 있을 수 있으니 먼저 결과를 확인하세요.","主機回報衝突，內文可能已留存。請先核對結果。"],
  deliveryUnknown: ["Result unknown. Keep the check file and check again when authorized. Avoid resending.","结果未知。请保留核对单，获得授权后再查，避免重复发送。","Resultado desconocido. Conserva el comprobante y verifica con autorización. Evita reenviar.","結果は不明です。照合ファイルを保管し、認証後に確認してください。再送は避けてください。","결과를 알 수 없습니다. 확인 파일을 보관하고 인증 후 다시 확인하세요. 재전송을 피하세요.","結果未知。請保留核對單，取得授權後再查，避免重複傳送。"],
  deliverySaved: ["Delivered as workspace revision {n}.","已交付到工作区第 {n} 版。","Se entregó como revisión {n} del espacio.","ワークスペースの第 {n} 版に保存しました。","워크스페이스 버전 {n}에 전달했습니다.","已交付至工作區第 {n} 版。"],
  deliveryMatched: ["Confirmed at workspace revision {n}. Later edits may exist.","已核实这次交付写入工作区第 {n} 版。之后可能还有更新。","Entrega confirmada en la revisión {n}. Puede haber cambios posteriores.","第 {n} 版への保存を確認しました。その後に変更がある場合があります。","버전 {n}에 전달된 것을 확인했습니다. 이후 변경 사항이 있을 수 있습니다.","已核實這次交付寫入工作區第 {n} 版。之後可能還有更新。"],
  deliveryOther: ["Conflict. Workspace revision {n} records another change.","交付冲突。工作区第 {n} 版记录的是另一次修改。","Conflicto. La revisión {n} corresponde a otro cambio.","競合しました。第 {n} 版には別の変更が記録されています。","충돌이 발생했습니다. 버전 {n}에는 다른 변경 사항이 기록되어 있습니다.","交付衝突。工作區第 {n} 版記錄的是另一筆修改。"],
};
if (Object.values(rows).some(row => row.length !== locales.length)) throw new Error("Incomplete delivery translations");
export const deliveryLabels = Object.freeze(Object.fromEntries(locales.map((locale, i) => [
  locale, Object.freeze(Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row[i]]))),
])));

export function createDelivery({ target, run, sessionRejected, label: sharedLabel, write, conflict, onSaved }) {
  const label = key => (deliveryLabels[document.documentElement.lang] ?? deliveryLabels.en)[key] ?? sharedLabel(key);
  const node = id => document.getElementById("delivery-" + id);
  const panel = document.getElementById("task-delivery"), dialog = node("dialog");
  const open = node("open"), check = node("check"), download = node("download"), send = node("send");
  const cancel = node("cancel"), state = node("state");
  let busy = true, revision = null, message = "", epoch = 0, controller = null;
  let picker = null, review = null, downloaded = false, needsReopen = false, focusCancel = false;
  const available = () => !busy && panel.open && !panel.hidden && !!target();
  const canAppend = snapshot => snapshot && snapshot.task.status === "draft"
    && snapshot.manifest.payload.length < 32 && snapshot.task.revision < Number.MAX_SAFE_INTEGER;

  function report(status = "idle", key = "", number = null) {
    state.dataset.state = status;
    message = key;
    revision = number;
    state.textContent = key ? label(key).replace("{n}", String(number)) : "";
    state.hidden = !key;
  }

  function controls(value) {
    busy = value;
    if (!available()) picker = null;
    node("guide").hidden = false;
    open.disabled = node("copy-file").disabled = !available() || !canAppend(target()) || !!review || needsReopen;
    check.disabled = node("check-file").disabled = !available() || !!review;
    const enabled = available() && dialog.open && review && review.snapshot === target();
    download.disabled = !enabled;
    cancel.disabled = busy;
    send.disabled = !enabled || !downloaded;
    for (const field of dialog.querySelectorAll("[data-delivery-label]"))
      field.textContent = label(field.dataset.deliveryLabel);
    node("guide").textContent = label(needsReopen ? "deliveryReopen" : canAppend(target()) ? "deliveryGuide" : "deliveryReadOnly");
    if (message) report(state.dataset.state, message, revision);
    if (!busy && focusCancel && dialog.open) { focusCancel = false; cancel.focus({ preventScroll: true }); dialog.scrollTop = 0; }
  }

  function closePreview() {
    review = null; downloaded = false; focusCancel = false;
    if (dialog.open) dialog.close();
    node("ids").open = false;
    for (const id of ["target", "next", "task-id", "owner", "host", "authority", "workspace", "filename", "edition", "text"])
      node(id).textContent = "";
    node("download-error").hidden = true;
  }

  function reset() {
    epoch++;
    picker = null;
    controller?.abort(); controller = null;
    review?.plan.stop("stale");
    closePreview();
    node("copy-file").value = node("check-file").value = "";
    needsReopen = false;
    report();
  }

  function preview(value) {
    review = value;
    const { task } = value.snapshot, { workspace, task_id } = task.reference;
    node("target").textContent = task.title;
    node("next").textContent = label("taskRevision") + " " + task.revision + " → " + value.evidence.revision;
    node("task-id").textContent = task_id;
    node("owner").textContent = task.owner.principal_id;
    node("host").textContent = location.origin;
    node("authority").textContent = workspace.authority_id;
    node("workspace").textContent = workspace.workspace_id;
    node("filename").textContent = value.copy.filename;
    node("edition").textContent = label("taskRevision") + " " + value.copy.revision + " · " + value.copy.language
      + " · " + new TextEncoder().encode(value.copy.text).length + " B";
    node("text").textContent = value.copy.text;
    focusCancel = true;
    dialog.showModal();
  }

  // Capture the chosen task, file and epoch before the first asynchronous boundary.
  // A page or Session change must retire even a file read that cannot itself be aborted.
  function perform(snapshot, action) {
    const start = ++epoch;
    void run(async parentCurrent => {
      const current = () => parentCurrent() && epoch === start && target() === snapshot;
      const denied = status => { if (current()) sessionRejected({ status, raw: "" }); };
      if (!current()) return;
      const own = new AbortController(); controller = own;
      const read = suffix => platformRequest("/platform/v1/tasks/" + snapshot.task.reference.task_id + suffix,
        "GET", { signal: own.signal, onDenied: denied });
      try {
        await action({ current, read, denied });
      } catch {
        if (current()) report("unknown", "deliveryUnknown");
      } finally {
        if (controller === own) controller = null;
      }
    });
  }

  function choose(input, file) {
    const snapshot = target();
    if (!available() || !snapshot || !file || input.disabled || review || dialog.open) return;
    const checking = input === node("check-file");
    if (!checking && (needsReopen || !canAppend(snapshot))) return;
    report("reading", "deliveryReading");
    perform(snapshot, async ({ current, read }) => {
      if (!checking) {
        try {
          const copy = await readCopy(file);
          if (!current()) return;
          const ids = { artifact_id: crypto.randomUUID(), revision_id: crypto.randomUUID() };
          const value = await prepareDelivery(snapshot, copy, ids, location.origin, epoch);
          if (!current() || !panel.open) { value.plan.stop("stale"); if (current()) report(); return; }
          report();
          preview(value);
        } catch {
          if (current()) { closePreview(); report("invalid", "deliveryInvalid"); }
        }
        return;
      }

      let check;
      try { check = await readCheck(file, snapshot.task, location.origin); }
      catch { if (current()) report("invalid", "deliveryWrongCheck"); return; }
      if (!current() || !panel.open) { if (current()) report(); return; }
      const response = await read("/delivery-receipts/" + check.revision);
      if (!current()) return;
      if (response.status !== 200) { report("unknown", "deliveryUnknown"); return; }
      const result = compareReceipt(response.raw, check);
      report(result, result === "matched" ? "deliveryMatched" : "deliveryOther", check.revision);
    });
  }

  for (const [button, id] of [[open, "copy-file"], [check, "check-file"]]) {
    button.addEventListener("click", () => {
      if (!available() || button.disabled) return;
      // A native picker can return after another one opened on the very same Task.
      // A change event carries no request ID, so give every opening its own element.
      const previous = node(id), input = previous.cloneNode(false);
      previous.replaceWith(input);
      picker = { input, snapshot: target(), epoch };
      input.addEventListener("cancel", () => { if (picker?.input === input) picker = null; }, { once: true });
      input.addEventListener("change", () => {
        const file = input.files?.length === 1 ? input.files[0] : null;
        input.value = "";
        if (picker?.input !== input) return;
        const selected = picker;
        picker = null;
        if (selected.epoch === epoch && selected.snapshot === target()) choose(input, file);
      }, { once: true });
      input.click();
    });
  }

  function dismiss() {
    if (busy || !dialog.open) return;
    review?.plan.stop("cancelled");
    closePreview(); controls(false); open.focus();
  }
  cancel.addEventListener("click", dismiss);
  dialog.addEventListener("cancel", event => { event.preventDefault(); dismiss(); });

  download.addEventListener("click", () => {
    if (!available() || !dialog.open || !review || review.snapshot !== target()) return;
    downloaded = false;
    try {
      const url = URL.createObjectURL(new Blob([review.check], { type: "application/json" }));
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = `cyanrex-check-r${review.evidence.revision}-${review.evidence.fingerprint.slice(0, 10)}.json`;
        anchor.hidden = true;
        document.body.appendChild(anchor);
        anchor.click();
        downloaded = true;
      } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch { downloaded = false; }
    // A click requests a download. Only the person can confirm they kept the file.
    node("download-error").hidden = downloaded;
    controls(false);
  });

  async function deliver(selected, { current, read, denied }) {
    const { plan, guard, snapshot } = selected;
    let started = false;
    try {
      const fresh = await read("");
      if (!current()) return;
      if (fresh.status !== 200) { report("stale", "deliveryStale"); return; }
      const matches = await sameTarget(fresh.raw, snapshot);
      if (!current()) return;
      if (!matches) { report("conflict", "deliveryChanged"); return; }
      // The existing save planner validates each exact one-shot response before it
      // permits the next step. A published artifact alone never confirms delivery.
      for (const kind of ["publish", "replace"]) {
        const step = plan.next(guard);
        if (step?.kind !== kind) throw new Error();
        started = true;
        const response = await write(step, denied);
        if (!current()) return;
        if (response.status !== (kind === "publish" ? 201 : 200)) {
          if (response.status === 409 && conflict.test(response.raw)) {
            plan.stop("conflict"); report("conflict", "deliveryConflict"); return;
          }
          throw new Error();
        }
        const receipt = decodeSaveReceipt(response.raw);
        if (!plan.confirm(step, receipt, guard)) throw new Error();
        if (kind === "replace" && plan.progress().taskConfirmed) {
          const contents = selected.edits.items.map(({ text }, index) =>
            Object.freeze({ artifact: receipt.manifest.payload[index].artifact, text }));
          const next = Object.freeze({ ...receipt, contents: Object.freeze(contents) });
          report("saved", "deliverySaved", receipt.task.revision);
          onSaved(next);
        }
      }
    } catch {
      if (current()) report(started ? "unknown" : "stale", started ? "deliveryUnknown" : "deliveryStale");
    } finally { plan.stop("unconfirmed"); }
  }

  send.addEventListener("click", () => {
    if (!available() || !dialog.open || !review || !downloaded || review.snapshot !== target() || needsReopen) return;
    const selected = review;
    closePreview();
    needsReopen = true;
    report("pending", "deliveryPending");
    perform(selected.snapshot, context => deliver(selected, context));
  });

  return Object.freeze({ controls, reset });
}
