// No import or network access. The offline build receives no host callback.
export function mountIdentity({ createCredential, unlockCredential, validPhrase, newGroupConfig }, labels, enter) {
  const el = id => document.getElementById(id);
  const lang = el("language");
  const modes = ["open", "create"];
  const controls = document.querySelectorAll("#start input, #start button");
  let generation = 0, mode = enter ? "open" : "create", backup = "";
  let status = "", current = null, verifiedActor = "", config = null;
  const t = name => labels[name][lang.selectedIndex];
  const active = id => generation === id;
  function translate() {
    document.documentElement.lang = lang.value;
    lang.setAttribute("aria-label",t("language"));
    document.title = t("heading") + " · Cyanrex";
    document.querySelectorAll("[data-label]").forEach(node => { node.textContent = t(node.dataset.label); });
    el("eyebrow").textContent = t(enter ? "online" : "offline");
    el("intro").textContent = t(enter ? "use" : "private");
    el("unlock-key").textContent = t(enter ? "enter" : "verify");
    el("identity-status").textContent = status ? t(status) : "";
    current?.translate();
  }
  for (const tag of navigator.languages) {
    try {
      const { language, script, region } = new Intl.Locale(tag.replaceAll("_", "-"));
      const traditional = script === "Hant" || (!script && ["TW", "MO", "HK"].includes(region));
      const value = language === "zh" ? (traditional ? "zh-Hant" : "zh-CN") : language;
      if (Array.from(lang.options).some(o => o.value === value)) { lang.value = value; break; }
    } catch { /* Unrecognized language tag. */ }
  }
  lang.onchange = translate;
  function showStatus(key, error = false) {
    for (const field of el("start").querySelectorAll('[aria-describedby="identity-status"]')) {
      field.removeAttribute("aria-describedby");
      field.removeAttribute("aria-invalid");
    }
    status = key;
    const p = el("identity-status");
    p.dataset.key = key;
    p.textContent = key ? t(key) : "";
    p.classList.toggle("danger", error);
  }
  function focus(id) {
    if (!document.hidden && document.activeElement!==lang) el(id).focus();
  }
  function problem(key,field) {
    showStatus(key,true);
    const input=el(field);
    input.setAttribute("aria-describedby","identity-status");
    // An unsuccessful unlock cannot tell us whether the file or the phrase was wrong.
    if (key!=="unlockFailed") input.setAttribute("aria-invalid","true");
    if (!input.disabled) focus(field);
  }
  el("start").addEventListener("input",()=>{
    if (el("identity-status").classList.contains("danger")) showStatus("");
  });
  function busy(value) {
    controls.forEach(node => { node.disabled = value; });
    if (!value && document.activeElement===document.body) {
      if (status==="unlockFailed" || status==="wrongBackup") focus("key-file");
      if (status==="unsupported") focus("new-phrase");
    }
  }

  function reset(next, pending = "") {
    generation++;
    backup = pending;
    el("pending-key").hidden = !pending;
    el("public-id").value = "";
    verifiedActor = "";
    config = null;
    el("setup").open = false;
    el("setup").hidden = true;
    el("setup-form").reset();
    el("authority").hidden = true;
    el("authority").textContent = "";
    showStatus(pending ? "savedHint" : "");
    busy(false);
    mode = next;
    for (const item of modes) {
      el(item + "-form").reset();
      el(item + "-form").hidden = mode !== item;
      el("show-" + item).setAttribute("aria-pressed", String(mode === item));
    }
    el("public-card").hidden = true;
    el("start").hidden = false;
    el("lock").hidden = el("work").hidden = true;
  }
  // Starting a browser download does not prove that the file reached disk.
  // Keep the encrypted envelope in this page until the same file opens successfully.
  function switchTo(next) {
    if (el(next+"-form").hidden) {
      if (next==="create" && backup && !window.confirm(t("replace"))) return;
      reset(next,next==="open" ? backup : "");
    }
    focus(next==="open" ? "key-file" : "new-phrase");
  }
  el("discard-key").onclick = () => {
    if (backup && window.confirm(t("replace"))) { reset("open"); focus("key-file"); }
  };
  for (const item of modes) el("show-" + item).onclick = () => switchTo(item);
  el("done").onclick = () => switchTo("open");
  el("public-id").onclick = event => event.target.select();
  function publicCard(actor, file) {
    backup = file;
    el("pending-key").hidden = true;
    el("public-id").value = actor;
    el("save-key").hidden = !file;
    if (!file && !enter) {
      verifiedActor = actor;
      el("setup").hidden = false;
    }
    el("open-form").hidden = el("create-form").hidden = true;
    el("public-card").hidden = false;
    showStatus(file ? "savedHint" : "verified");
    focus("public-id");
  }
  function saveFile(name, raw) {
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(new Blob([raw], { type:"application/json" }));
    try { link.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(link.href), 30000); }
  }
  el("save-key").onclick = el("resave-key").onclick = () => {
    if (!backup) return;
    saveFile("cyanrex-work-" + JSON.parse(backup).actor.slice(0, 12) + ".json", backup);
    showStatus("savedHint");
  };
  el("origin").oninput = () => {
    el("authority").hidden = true;
    showStatus("");
  };
  el("setup-form").onsubmit = event => {
    event.preventDefault();
    if (enter || !verifiedActor) return;
    const origin = el("origin").value;
    try {
      if (config?.origin !== origin) config = newGroupConfig(verifiedActor, origin);
    } catch { return problem("badOrigin","origin"); }
    el("authority").textContent = config.authority;
    el("authority").hidden = false;
    saveFile("cyanrex-group-config.json", JSON.stringify(config));
    showStatus("keepConfig");
  };
  el("create-form").onsubmit = async event => {
    event.preventDefault();
    const phrase = el("new-phrase").value;
    if (!validPhrase(phrase)) return problem("mismatch","new-phrase");
    if (phrase !== el("repeat-phrase").value) return problem("mismatch","repeat-phrase");
    const id = ++generation;
    busy(true);
    showStatus("working");
    el("create-form").reset();
    try {
      const file = await createCredential(phrase);
      if (active(id)) publicCard(JSON.parse(file).actor, file);
    } catch { if (active(id)) showStatus("unsupported", true); }
    finally { if (active(id)) busy(false); }
  };
  function lock(reason) {
    current?.close();
    current = null;
    el("work").replaceChildren();
    reset("open");
    if (reason === "idle") showStatus("idle");
    if (reason?.type!=="pagehide") focus("key-file");
  }
  el("lock").onclick = lock;
  el("open-form").onsubmit = async event => {
    event.preventDefault();
    const file = el("key-file").files[0], phrase = el("phrase").value;
    const id = ++generation;
    busy(true);
    showStatus("working");
    el("open-form").reset();
    let signer;
    try {
      if (!file || file.size < 1 || file.size > 4096) throw new Error("file");
      const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      if (!active(id)) return;
      if (backup && raw !== backup) return problem("wrongBackup","key-file");
      signer = await unlockCredential(raw, phrase);
      if (!active(id)) return;
      if (!enter) return publicCard(signer.actor, "");
      current = enter(signer, lang, lock);
      backup = "";
      el("pending-key").hidden = true;
      signer = null;
      el("start").hidden = true;
      el("work").hidden = el("lock").hidden = false;
    } catch { if (active(id)) problem("unlockFailed","key-file"); }
    finally {
      signer?.close();
      if (active(id)) busy(false);
    }
  };
  window.addEventListener("pagehide", lock);
  window.addEventListener("beforeunload", event => {
    if (backup) { event.preventDefault(); event.returnValue = true; }
  });
  reset(mode);
  translate();
}
