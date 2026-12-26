// Only an explicit owner action may read this session's available reviewers.
function valid(ok) {
  if (!ok) throw new Error("Reviewer list unavailable");
}

function exact(value, keys) {
  valid(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
}

export const loadReviewers = signal => readList(signal);

export function loadAudience(signal, owner, denied) {
  valid(typeof owner === "string" && typeof denied === "function");
  return readList(signal, { owner, denied });
}

async function readList(signal, audience) {
  let reader;
  try {
    signal.throwIfAborted();
    const response = await fetch(audience ? "/platform/v1/reviews/audience" : "/platform/v1/reviews/reviewers", {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error",
      referrerPolicy: "same-origin", signal, body: JSON.stringify({ schema_version: 1 }),
      headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
    });
    reader = response.body?.getReader();
    if (audience && !signal.aborted && [401, 403].includes(response.status)) audience.denied(response.status);
    valid(reader && response.status === 200 && !response.redirected
      && /^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get("content-type")));
    const bytes = new Uint8Array(4096);
    let size = 0, chunks = 0;
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      valid(++chunks <= bytes.length && size + value.byteLength <= bytes.length);
      bytes.set(value, size);
      size += value.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size));
    const data = JSON.parse(text);
    if (audience) {
      exact(data, ["schema_version", "owner_id", "policy", "reviewers"]);
      exact(data.policy, ["name", "version"]);
      const { name, version } = data.policy;
      valid(data.owner_id === audience.owner && typeof name === "string" && name.length <= 128
        && /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(name) && Number.isSafeInteger(version) && version > 0);
    } else exact(data, ["schema_version", "reviewers"]);
    valid(JSON.stringify(data) === text && data.schema_version === 1
      && Array.isArray(data.reviewers) && data.reviewers.length <= 8);
    const ids = new Set(), names = new Set(), encoder = new TextEncoder();
    for (const row of data.reviewers) {
      exact(row, ["reviewer_id", "label"]);
      const { reviewer_id: id, label } = row;
      valid(typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
        && /[1-9a-f]/.test(id) && !ids.has(id));
      valid(typeof label === "string" && label.length && encoder.encode(label).length <= 64 && !names.has(label)
        && !/^\p{White_Space}|\p{White_Space}$/u.test(label)
        && !/[\p{Cc}\ud800-\udfff\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(label));
      ids.add(id);
      names.add(label);
    }
    if (audience) {
      valid(!ids.has(audience.owner));
      return data;
    }
    return data.reviewers;
  } catch {
    throw new Error("Reviewer list unavailable");
  } finally {
    if (reader) void reader.cancel().catch(() => {});
  }
}

export function chooseReviewLocale(languages) {
  for (const tag of languages ?? []) {
    if (typeof tag !== "string") continue;
    let locale;
    try { locale = new Intl.Locale(tag.replaceAll("_", "-")); }
    catch { continue; }
    if (locale.language === "en" || locale.language === "ko") return locale.language;
    if (locale.language === "zh") {
      const traditional = locale.script === "Hant" || (!locale.script && ["TW", "HK", "MO"].includes(locale.region));
      return traditional ? "zh-Hant" : "zh-CN";
    }
  }
  return "en";
}

const copy = {
  load: ["Load reviewers", "加载审阅者", "검토자 불러오기", "載入審閱者"],
  reload: ["Reload reviewers", "重新加载审阅者", "검토자 새로고침", "重新載入審閱者"],
  stop: ["Cancel loading", "取消加载", "불러오기 취소", "取消載入"],
  title: ["Reviewer", "审阅者", "검토자", "審閱者"],
  choose: ["Select one reviewer", "请选择一位审阅者", "검토자를 한 명 선택하세요", "請選擇一位審閱者"],
  loading: ["Loading reviewers…", "正在加载审阅者…", "검토자를 불러오는 중…", "正在載入審閱者…"],
  empty: ["No reviewers available.", "暂无可选的审阅者。", "선택할 수 있는 검토자가 없습니다.", "目前沒有可選擇的審閱者。"],
  error: ["Could not load reviewers. Check your owner session.", "无法加载审阅者，请检查所有者登录状态。", "검토자를 불러올 수 없습니다. 소유자 로그인 상태를 확인하세요.", "無法載入審閱者，請確認是否已使用擁有者帳號登入。"],
};

export function reviewerPicker(canLoad, changed) {
  const target = document.getElementById("reviewers"), locale = document.getElementById("locale");
  const button = document.createElement("button"), choice = document.createElement("select");
  const label = document.createElement("label"), info = document.createElement("p");
  const placeholder = new Option("", "");
  button.id = "load-reviewers";
  button.type = "button";
  choice.id = "reviewer-choice";
  choice.autocomplete = "off";
  label.htmlFor = choice.id;
  info.id = "reviewer-selected";
  info.className = "hint";
  info.setAttribute("role", "status");
  choice.setAttribute("aria-describedby", info.id);
  target.append(label, button, choice, info);
  let active, rows = [], notice;
  const selected = () => rows.find(row => row.reviewer_id === choice.value);
  function language() {
    const t = key => copy[key][locale.selectedIndex];
    label.textContent = t("title");
    button.textContent = t(active ? "stop" : rows.length ? "reload" : "load");
    placeholder.textContent = t("choose");
    choice.disabled = !rows.length;
    info.textContent = notice ? t(notice) : selected()?.reviewer_id || "";
  }
  function clear() {
    active?.abort();
    active = notice = undefined;
    rows = [];
    choice.replaceChildren(placeholder);
    language();
  }
  async function load() {
    if (!canLoad()) return;
    const cancel = !!active;
    clear();
    changed();
    if (cancel) return;
    const current = new AbortController();
    active = current;
    notice = "loading";
    language();
    const timer = setTimeout(() => current.abort(), 30000);
    try {
      const entries = await loadReviewers(current.signal);
      if (active !== current) return;
      current.signal.throwIfAborted();
      rows = entries;
      notice = rows.length ? undefined : "empty";
      for (const row of rows) choice.append(new Option(row.label, row.reviewer_id));
      choice.value = "";
    } catch {
      if (active === current) notice = "error";
    } finally {
      clearTimeout(timer);
      if (active === current) {
        active = undefined;
        language();
      }
    }
  }
  button.addEventListener("click", load);
  choice.addEventListener("change", () => { language(); changed(); });
  clear();
  return { selected, clear, load, language };
}

// Both review forms may be rotated while the software keyboard is open.
export function revealFocusedField() {
  const field = document.activeElement;
  if (!field?.matches("input, textarea") || !matchMedia("(pointer: coarse)").matches) return;
  const rect = field.getBoundingClientRect();
  if (rect.height <= innerHeight && (rect.top < 0 || rect.bottom > innerHeight)) {
    field.scrollIntoView({ block: "center", inline: "nearest" });
  }
}
