// Review requests are same-origin observations or one explicitly confirmed write.
// The server resolves account incarnations and checks the selected version again on each action.
import { chooseReviewLocale, reviewerPicker, revealFocusedField } from "./reviewers.js";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function valid(condition, field) {
  if (!condition) throw new Error(field);
}
function identifier(value, field) {
  valid(typeof value === "string" && uuidPattern.test(value) && /[1-9a-f]/.test(value), field);
  return value;
}
function revision(value, field) {
  valid(/^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)), field);
  return Number(value);
}

export function buildIntent(draft, start) {
  const task_id = identifier(draft.task_id, "task-id");
  const task_revision = revision(draft.task_revision, "task-revision");
  const reviewer_id = identifier(draft.reviewer_id, "reviewer-id");
  const name = draft.policy_name;
  valid(name.length <= 128 && /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(name), "policy-name");
  const policy = { name, version: revision(draft.policy_version, "policy-version") };
  valid(["share", "invite"].includes(draft.mode), "mode");
  valid(["900", "3600", "86400", "604800"].includes(draft.duration), "duration");
  const validity = { not_before: start, expires_at: start + Number(draft.duration) };
  valid(Number.isSafeInteger(start) && start >= 0 && validity.expires_at <= 253402300799, "duration");
  valid(draft.targets.length <= 32, "add-target");
  const seen = new Set();
  const targets = draft.targets.map((entry, index) => {
    const artifact_id = identifier(entry.artifact_id, "artifact-id-" + index);
    valid(!seen.has(artifact_id), "artifact-id-" + index);
    seen.add(artifact_id);
    const revision_id = identifier(entry.revision_id, "revision-id-" + index);
    valid(/^[a-f0-9]{64}$/.test(entry.sha256), "sha256-" + index);
    return { artifact_id, revision_id, sha256: entry.sha256 };
  });
  return { schema_version: 1, task_id, task_revision, reviewer_id, policy, validity, targets };
}

// Only compare the small, known DTOs. No server-controlled error text reaches the page.
function exact(actual, expected) {
  if (typeof expected !== "object") return actual === expected;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length
    && expected.every((entry, index) => exact(actual[index], entry));
  return actual && typeof actual === "object" && !Array.isArray(actual)
    && Object.keys(actual).length === Object.keys(expected).length
    && Object.keys(expected).every(key => Object.hasOwn(actual, key) && exact(actual[key], expected[key]));
}

function selector(delegation_id, delegation_revision) {
  return { schema_version: 1, delegation_id, delegation_revision };
}

export async function request(action, data, signal, onDenied) {
  valid(["preflight", "share", "invite", "revoke"].includes(action));
  const check = action === "preflight", revoke = action === "revoke";
  const expected = check ? {
    schema_version: 1, eligible: true, task_id: data.task_id, task_revision: data.task_revision,
    reviewer_id: data.reviewer_id, policy: data.policy,
  } : selector(data.delegation_id, revoke ? data.delegation_revision + 1 : 1);
  const response = await fetch("/platform/v1/reviews/" + action, {
    method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "same-origin",
    headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
    body: JSON.stringify(data), signal,
  });
  const reader = response.body?.getReader();
  try {
    if (!signal?.aborted && [401, 403].includes(response.status)) onDenied?.(response.status);
    valid(reader && !response.redirected && response.status === (check || revoke ? 200 : 201));
    valid(/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get("content-type")));
    const bytes = new Uint8Array(4096);
    let total = 0, count = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      valid(++count <= 4096 && total + value.byteLength <= bytes.length);
      bytes.set(value, total);
      total += value.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, total));
    const parsed = JSON.parse(text);
    // All allowed strings are whitespace-free ASCII. Reject duplicate fields, escapes
    // and rounded numeric tokens before trusting an otherwise matching response.
    valid(exact(parsed, expected) && JSON.stringify(parsed) === text.replace(/[ \t\r\n]/g, ""));
  } finally {
    if (reader) void reader.cancel().catch(() => {});
  }
}

export function createWorkflow({
  clock = () => Math.floor(Date.now() / 1000),
  uuid = () => crypto.randomUUID(),
  send = request, update = () => {},
} = {}) {
  let state = { phase: "draft" }, active;
  const set = next => { state = next; update(state); };
  const inWindow = ({ validity }) => {
    const now = clock();
    return now >= validity.not_before && now < validity.expires_at;
  };
  function clear() {
    active?.abort();
    active = undefined;
    set({ phase: "draft" });
  }
  async function dispatch(action, data, success) {
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      await send(action, data, controller.signal);
      controller.signal.throwIfAborted();
      if (active === controller) set(success());
    } catch {
      if (active !== controller) return;
      if (action === "preflight") set({ phase: "error", notice: "failed" });
      else set({ phase: "unknown", notice: action === "revoke" ? "unknownRevoke" : "unknown", id: data.delegation_id });
    } finally {
      clearTimeout(timer);
      if (active === controller) active = undefined;
    }
  }
  return {
    get state() { return state; },
    clear,
    async check(draft) {
      if (!["draft", "error"].includes(state.phase)) return;
      let intent;
      try { intent = buildIntent(draft, clock()); }
      catch (error) { set({ phase: "error", notice: "invalid", field: error.message }); return; }
      const mode = draft.mode;
      set({ phase: "checking" });
      await dispatch("preflight", intent, () => inWindow(intent)
        ? { phase: "ready", intent, mode } : { phase: "error", notice: "expired" });
    },
    expire() {
      if (state.phase === "ready" && !inWindow(state.intent)) set({ phase: "error", notice: "expired" });
    },
    cancel() {
      if (state.asking) set({ ...state, asking: false });
      else if (["checking", "ready", "error"].includes(state.phase)) clear();
    },
    async confirm(draft) {
      if (state.phase !== "ready") return;
      const { intent, mode } = state;
      if (!inWindow(intent)) { set({ phase: "error", notice: "expired" }); return; }
      try {
        valid(draft.mode === mode && exact(buildIntent(draft, intent.validity.not_before), intent));
      } catch { clear(); return; }
      let id;
      try { id = identifier(uuid()); }
      catch { set({ phase: "error", notice: "secure" }); return; }
      set({ phase: "issuing", id });
      await dispatch(mode, { ...intent, delegation_id: id },
        () => ({ phase: "issued", id, receipt: selector(id, 1), notice: mode === "share" ? "shared" : "invited" }));
    },
    askRevoke() {
      if (state.phase === "issued") set({ ...state, asking: true });
    },
    async revoke() {
      if (state.phase !== "issued" || !state.asking) return;
      const { id, receipt } = state;
      set({ phase: "revoking", id });
      await dispatch("revoke", { ...receipt, confirm: true },
        () => ({ phase: "revoked", id, receipt: selector(id, receipt.delegation_revision + 1) }));
    },
  };
}

export const labels = {
  centerLink: ["Message center ↗", "消息中心 ↗", "메시지 센터 ↗", "訊息中心 ↗"],
  openReceipt: ["Activity, mailboxes & receipts ↗", "活动中心、收发件箱与回执 ↗", "활동 센터, 편지함 및 확인서 ↗", "活動中心、收寄件匣與回執 ↗"],
  title: ["Share a task revision · Cyanrex", "分享任务版本 · Cyanrex", "작업 버전 공유 · Cyanrex", "分享任務版本 · Cyanrex"],
  language: ["Language", "语言", "언어", "語言"],
  owner: ["TASK OWNER", "任务所有者", "작업 소유자", "任務擁有者"],
  heading: ["Share a task revision", "分享任务版本", "작업 버전 공유", "分享任務版本"],
  intro: ["Use your existing platform session. You can check the details before anyone gets access.", "使用当前平台会话。先检查分享条件，确认后才会授予访问权。", "현재 플랫폼 세션을 사용합니다. 세부 정보를 확인한 후에 접근 권한을 부여하세요.", "使用目前的平台工作階段。請先檢查分享條件，確認後才會授予存取權。"],
  selection: ["Choose the revision", "选择任务版本", "버전 선택", "選擇任務版本"],
  task: ["Task ID", "任务 ID", "작업 ID", "任務 ID"],
  revision: ["Revision", "任务版本", "버전", "任務版本"],
  reviewer: ["Recipient’s public ID", "收件人的公开主体 ID", "받는 사람의 공개 ID", "收件人的公開 ID"],
  policy: ["Policy name", "策略名称", "정책 이름", "原則名稱"],
  version: ["Version", "策略版本", "정책 버전", "原則版本"],
  access: ["Access", "访问权限", "접근 권한", "存取權限"],
  share: ["Read only", "只读分享", "읽기 전용", "唯讀分享"],
  invite: ["Read and review once", "读取并提交一次审阅", "읽기 및 1회 검토", "可閱讀並提交一次審閱意見"],
  duration: ["Valid from check", "有效期（自检查起）", "확인 시점부터", "有效期限（從檢查時起算）"],
  quarter: ["15 minutes", "15 分钟", "15분", "15 分鐘"],
  hour: ["1 hour", "1 小时", "1시간", "1 小時"],
  day: ["24 hours", "24 小时", "24시간", "24 小時"],
  week: ["7 days", "7 天", "7일", "7 天"],
  attachments: ["Attachments", "附件", "첨부 파일", "附件"],
  add: ["+ Add attachment", "+ 添加附件", "+ 첨부 파일 추가", "+ 新增附件"],
  ordered: ["Include every attachment in task order, up to 32. Leave empty for a task without attachments.", "按任务中的顺序添加所有附件，最多 32 个。没有附件时留空。", "작업의 모든 첨부 파일을 순서대로 최대 32개까지 추가하세요. 첨부 파일이 없으면 비워 두세요.", "請依照任務中的順序加入所有附件，最多 32 個。若任務沒有附件，請留空。"],
  attachment: ["Attachment", "附件", "첨부 파일", "附件"],
  artifact: ["Artifact ID", "附件 ID", "아티팩트 ID", "附件 ID"],
  revisionId: ["Revision ID", "附件版本 ID", "버전 ID", "附件版本 ID"],
  remove: ["Remove", "移除", "삭제", "移除"],
  check: ["Check details", "检查分享条件", "세부 정보 확인", "檢查分享條件"],
  decision: ["Review and confirm", "核对并确认", "검토 및 확인", "核對並確認"],
  draft: ["Check the selected revision before sharing it.", "请先检查要分享的版本。", "공유할 버전을 먼저 확인하세요.", "請先檢查要分享的版本。"],
  checking: ["Checking this revision…", "正在检查此版本…", "버전 확인 중…", "正在檢查此版本…"],
  stop: ["Cancel check", "取消检查", "확인 취소", "取消檢查"],
  ready: ["Eligible at the time of the check. Confirm the recipient, access and exact revision.", "检查时满足条件。请核对收件人、权限和版本。", "확인 시점에 공유 가능합니다. 받는 사람과 권한, 버전을 확인하세요.", "檢查時符合分享條件。請核對收件人、存取權限和確切的版本。"],
  validity: ["Valid from (UTC)", "生效时间（UTC）", "시작 시간 (UTC)", "生效時間（UTC）"],
  expiry: ["Expires at (UTC)", "失效时间（UTC）", "만료 시간 (UTC)", "到期時間（UTC）"],
  caution: ["Revocation blocks future access. Copies already delivered cannot be recalled.", "撤销只会阻止后续访问。已交付的内容无法收回。", "권한을 취소하면 이후 접근을 막습니다. 이미 전달한 사본은 회수할 수 없습니다.", "撤銷權限後，對方將無法再存取此版本。已送達的副本無法收回。"],
  cancel: ["Cancel", "取消", "취소", "取消"],
  confirmShare: ["Confirm read-only access", "确认只读分享", "읽기 전용 공유 확인", "確認以唯讀方式分享"],
  confirmInvite: ["Confirm review invitation", "确认邀请审阅", "검토 초대 확인", "確認邀請審閱"],
  issuing: ["Waiting for confirmation…", "正在等待签发确认…", "처리 결과 대기 중…", "正在等候授權確認…"],
  shared: ["Read-only access granted.", "已授予只读权限。", "읽기 전용 권한을 부여했습니다.", "已授予唯讀權限。"],
  invited: ["The recipient may now read and submit one review.", "已允许收件人读取并提交一次审阅。", "받는 사람이 읽고 검토 의견을 한 번 제출할 수 있습니다.", "收件人現在可以閱讀並提交一次審閱意見。"],
  delegation: ["Delegation ID", "委托 ID", "위임 ID", "委派 ID"],
  selector: ["Receipt", "回执", "처리 내역", "回執"],
  delivery: ["The recipient can open My inbox or use this receipt privately. Track this share in My outbox.", "对方登录后可以在「我的收件箱」查看。你也可以私下把回执发给对方，并在「我的发件箱」跟进进度。", "받는 사람은 로그인 후 내 받은편지함에서 확인할 수 있습니다. 확인서를 비공개로 전달해도 됩니다. 진행 상황은 내 보낸편지함에서 확인하세요.", "收件人登入後可在「我的收件匣」查看任務。你也可以私下將回執傳給對方，並在「我的寄件匣」追蹤進度。"],
  revoke: ["Revoke access", "撤销访问权", "접근 권한 취소", "撤銷存取權"],
  question: ["Stop access to this revision now? Copies already delivered cannot be recalled.", "现在撤销此版本的访问权吗？已经交付的内容无法收回。", "이 버전에 대한 접근을 지금 차단할까요? 이미 전달한 사본은 회수할 수 없습니다.", "確定要立即撤銷此版本的存取權嗎？已送達的副本無法收回。"],
  keep: ["Keep access", "保留权限", "권한 유지", "保留存取權"],
  confirmRevoke: ["Confirm revocation", "确认撤销", "권한 취소 확인", "確認撤銷"],
  revoking: ["Waiting for revocation…", "正在等待撤销确认…", "권한 취소 처리 중…", "正在等候撤銷確認…"],
  revoked: ["Access revoked.", "访问权已撤销。", "접근 권한이 취소되었습니다.", "已撤銷存取權。"],
  invalid: ["Check the highlighted field. Use lowercase UUIDs, positive version numbers, a dotted policy name and a distinct ID per attachment.", "请检查标出的字段。使用小写 UUID、正整数版本号和含点的策略名。附件 ID 不能重复。", "표시된 항목을 확인하세요. 소문자 UUID, 양의 정수 버전, 점으로 구분한 정책 이름 및 서로 다른 첨부 파일 ID가 필요합니다.", "請檢查標示的欄位。UUID 請使用小寫，版本號須為正整數，原則名稱須包含句點，各附件的 ID 不得重複。"],
  failed: ["Could not verify this revision. Check your session, recipient, policy and attachment order. No sharing request was sent.", "未能核实此版本。请检查会话、收件人、策略和附件顺序。本次未发出分享请求。", "버전을 확인할 수 없습니다. 세션, 받는 사람, 정책 및 첨부 순서를 확인하세요. 공유 요청은 보내지 않았습니다.", "無法驗證此版本。請檢查工作階段、收件人、原則和附件順序。這次未送出分享要求。"],
  expired: ["The time window changed. Check the details again.", "已超出有效时段，请重新检查。", "유효 시간 범위를 벗어났습니다. 다시 확인하세요.", "已超出有效時段，請重新檢查。"],
  secure: ["A secure browser context is required to create an ID.", "请在安全浏览器环境中创建委托 ID。", "ID를 만들려면 보안 브라우저 환경이 필요합니다.", "請在安全的瀏覽器環境中建立委派 ID。"],
  unknown: ["Sharing outcome unknown. Save this ID and verify with the operator before any new request.", "分享结果未知。请保存此 ID，先与管理员核实，避免重复签发。", "공유 결과를 알 수 없습니다. ID를 저장하고 새 요청 전에 운영자에게 확인하세요.", "無法確認分享結果。請儲存此 ID，並先向管理員查證，以免重複授權。"],
  unknownRevoke: ["Revocation outcome unknown. Access may still be active. Save this ID and check with the operator.", "撤销结果未知，访问权可能仍然有效。请保存此 ID 并与管理员核实。", "취소 결과를 알 수 없어 권한이 남아 있을 수 있습니다. ID를 저장하고 운영자에게 확인하세요.", "無法確認撤銷結果，存取權可能仍然有效。請儲存此 ID 並向管理員查證。"],
  ephemeral: ["Save the ID before leaving. This page does not keep a history.", "离开前请保存 ID。本页不会保留操作历史。", "나가기 전에 ID를 저장하세요. 이 페이지는 기록을 보관하지 않습니다.", "離開前請儲存 ID。此頁面不會保留操作記錄。"],
  clear: ["Clear and start over", "清空并重新开始", "지우고 다시 시작", "清空並重新開始"],
};

if (typeof document !== "undefined" && document.getElementById("task-id")) mount();

function mount() {
  const el = id => document.getElementById(id);
  const fields = el("fields"), targets = el("targets"), locale = el("locale");
  const translate = key => labels[key][locale.selectedIndex];
  const translateAll = root => root.querySelectorAll("[data-t]").forEach(node => {
    node.textContent = translate(node.dataset.t);
  });
  const status = el("status");
  const flow = createWorkflow({ update: render });
  const listed = document.documentElement.hasAttribute("data-reviewers");
  el("center-link").hidden = !document.documentElement.matches("[data-threads][data-messages][data-live]");
  const picker = listed && reviewerPicker(() => ["draft", "error", "ready"].includes(flow.state.phase), () => {
    flow.cancel();
    render(flow.state, false);
  });
  el("reviewer-id").disabled = listed;
  el("reviewer-id").closest("label").hidden = listed;
  el("reviewers").hidden = !listed;
  let timer;

  function draft() {
    return {
      task_id: el("task-id").value, task_revision: el("task-revision").value,
      reviewer_id: picker ? picker.selected()?.reviewer_id : el("reviewer-id").value,
      mode: el("mode").value, duration: el("duration").value,
      policy_name: el("policy-name").value, policy_version: el("policy-version").value,
      targets: Array.from(targets.children, row => ({
        artifact_id: row.querySelector(".artifact-id").value,
        revision_id: row.querySelector(".revision-id").value, sha256: row.querySelector(".sha256").value,
      })),
    };
  }

  function summarize({ intent, mode }) {
    const summary = el("summary");
    const time = seconds => new Date(seconds * 1000).toISOString().replace("T", " ").slice(0, 19);
    for (const [key, value] of [
      ["access", translate(mode)], ["reviewer", picker ? picker.selected().label + " · " + intent.reviewer_id : intent.reviewer_id],
      ["task", intent.task_id],
      ["revision", intent.task_revision], ["policy", intent.policy.name], ["version", intent.policy.version],
      ["validity", time(intent.validity.not_before)], ["expiry", time(intent.validity.expires_at)],
      ["attachments", intent.targets.length],
    ]) {
      const term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = translate(key);
      detail.textContent = value;
      summary.append(term, detail);
    }
    for (const target of intent.targets) {
      const item = document.createElement("li");
      for (const value of [translate("artifact") + " · " + target.artifact_id,
        translate("revisionId") + " · " + target.revision_id, "SHA-256 · " + target.sha256]) {
        const row = document.createElement("div");
        row.textContent = value;
        item.append(row);
      }
      el("inputs").append(item);
    }
    el("confirm").textContent = translate(mode === "share" ? "confirmShare" : "confirmInvite");
    timer = setTimeout(() => flow.expire(), Math.max(0, intent.validity.expires_at * 1000 - Date.now()) + 1);
  }

  function render(state, focus = true) {
    const { phase, notice, receipt, id, asking } = state;
    clearTimeout(timer);
    fields.disabled = !["draft", "ready", "error"].includes(phase);
    el("preflight").disabled = phase === "ready" || (picker && !picker.selected());
    status.dataset.state = phase;
    status.textContent = translate(notice || phase);
    el("confirmation").hidden = phase !== "ready";
    el("summary").replaceChildren();
    el("inputs").replaceChildren();
    if (phase === "ready") summarize(state);
    el("stop").hidden = phase !== "checking";
    el("result").hidden = !id;
    el("delegation-id").textContent = id || "";
    el("receipt").hidden = !receipt;
    el("selector").textContent = receipt ? JSON.stringify(receipt, null, 2) : "";
    el("delivery").hidden = phase !== "issued";
    el("revoke").hidden = phase !== "issued" || Boolean(asking);
    el("revoke-question").hidden = !asking;
    el("reset").hidden = !["issued", "revoked", "unknown"].includes(phase) || Boolean(asking);
    fields.querySelectorAll("[aria-invalid]").forEach(field => field.removeAttribute("aria-invalid"));
    const field = state.field && el(state.field);
    if (field) field.setAttribute("aria-invalid", "true");
    if (!focus || phase === "draft") return;
    if (asking) el("cancel-revoke").focus();
    else if (field) field.focus();
    else status.focus();
  }

  function renumber() {
    Array.from(targets.children).forEach((row, index) => {
      row.querySelector(".number").textContent = index + 1;
      row.querySelectorAll("input").forEach(field => { field.id = field.className + "-" + index; });
    });
    el("add-target").disabled = targets.children.length >= 32;
  }

  function reset() {
    if (picker) picker.clear();
    targets.replaceChildren();
    renumber();
    fields.querySelectorAll("input").forEach(field => { field.value = ""; });
    el("mode").value = "share";
    el("duration").value = "3600";
    flow.clear();
  }

  function language() {
    document.documentElement.lang = locale.value;
    translateAll(document);
    if (picker) picker.language();
    render(flow.state, false);
  }

  locale.value = chooseReviewLocale(navigator.languages);
  locale.addEventListener("change", language);
  fields.addEventListener("input", () => flow.cancel());
  fields.addEventListener("change", () => flow.cancel());
  el("add-target").addEventListener("click", () => {
    if (targets.children.length >= 32) return;
    flow.cancel();
    const row = el("attachment").content.firstElementChild.cloneNode(true);
    translateAll(row);
    row.querySelector(".remove").addEventListener("click", () => {
      flow.cancel();
      row.remove();
      renumber();
      el("add-target").focus();
    });
    targets.append(row);
    renumber();
    row.querySelector("input").focus();
  });
  el("preflight").addEventListener("click", () => flow.check(draft()));
  el("confirm").addEventListener("click", () => flow.confirm(draft()));
  for (const name of ["cancel", "stop", "cancel-revoke"]) {
    el(name).addEventListener("click", () => {
      flow.cancel();
      el(name === "cancel-revoke" ? "revoke" : "preflight").focus();
    });
  }
  el("revoke").addEventListener("click", () => flow.askRevoke());
  el("confirm-revoke").addEventListener("click", () => flow.revoke());
  el("reset").addEventListener("click", () => { reset(); el("task-id").focus(); });
  window.addEventListener("resize", revealFocusedField);
  window.addEventListener("pagehide", reset);
  window.addEventListener("pageshow", event => { if (event.persisted) reset(); });
  language();
}
