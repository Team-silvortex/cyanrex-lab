import * as credential from "./credential.js";
import { identityLabels } from "./identity-labels.js";
import { mountIdentity } from "./identity-panel.js";
import { groupClient } from "./client.js";
import { groupLabels } from "./labels.js";
import { discussionUpdates, composeCache, unlockedPage } from "./updates.js";
import { draw, confirmation, appendUpdates } from "./view.js";

// One UI generation per unlock. Every operation holds the foreground slot until its
// last callback. Locking aborts reads, disposes dialogs, and detaches the old generation.
function enter(signer, language, lock) {
  const work = document.getElementById("work");
  const feedback = document.getElementById("feedback");
  let storage;
  try { storage = window.localStorage; } catch { /* Reading remains possible without a check store. */ }
  const lifetime = unlockedPage(()=>lock("idle"));
  const client = groupClient(signer, location.origin, storage, window.fetch.bind(window), lifetime.active);
  const t = key => groupLabels[key][language.selectedIndex];
  const drafts = composeCache();
  const state = { changed:false, unseen:0, home:null, room:null, tab:"chat", draft:{}, notice:"", error:false };
  let closed = false, busy = false, dialog = null, committed = false, canceled = false;
  const active = () => { if (!lifetime.active()) throw new Error("locked"); };

  function clearView() {
    drafts.remember(state.room,state.draft);
    state.changed=false;
    state.unseen=0;
    state.room = state.home = null;
    state.draft = {};

    state.tab = "chat";
    work.replaceChildren();
  }
  function notice(key,error=false) {
    state.notice = key;
    state.error = error;
  }
  function render() {
    active();
    let checks;
    try { checks = client.pending(); }
    catch { checks = []; notice("storage",true); }
    if (closed) return;
    work.replaceChildren(draw(ctx, checks));
    // Only fixed, localized notices go to the persistent live region, never the projection.
    feedback.textContent=state.notice?t(state.notice):"";
  }
  async function home() {
    active();
    const next = await client.home();
    active();
    const same = !state.room && state.home;
    if (!same) clearView();
    state.home = next;
    drafts.prune(next.groups);
    if (same) {
      // Keep in-progress names on refresh, but never carry an alias to another invitation.
      for (const key of Object.keys(state.draft)) {
        if (key.startsWith("join-") && !next.invitations.some(i => "join-"+i.invitation === key)) delete state.draft[key];
      }
    }
  }
  async function open(group) {
    active();
    const old = state.room;
    const room = await client.open(group);
    active();
    if (old?.group !== room.group || old?.me !== room.me) {
      clearView();
      state.draft=drafts.take(room);
      if (state.draft.review) notice("reviewDraft",true);
    } else {
      const draft=state.draft;
      if (draft.speaker && !room.mandates.some(g=>g.to===room.me && g.mandate===draft.speaker)) {
        draft.speaker="";
        if (draft.composer) draft.review=true;
        notice("delegateChanged",true);
      }
      if (old.audience!==room.audience && draft.composer) {
        draft.review=true;
        notice("audienceChanged",true);
      }
    }
    state.changed=false;
    state.room = room;
    state.home = null;
  }
  async function refresh() {
    if (state.room) await open(state.room.group);
    else await home();
  }

  function restoreFocus(before,source) {
    // Leave focus with a user who moved to Lock while the host was replying.
    if (closed || document.hidden || (document.activeElement!==document.body && document.activeElement!==source)) return;
    const find=id=>document.getElementById(id);
    const {room,tab}=state;
    let target;
    if (state.error) target=find("status");
    else if (!room) {
      target=before.room ? find("open-"+before.room.group) : find(source?.id);
      target ||= find("groups-title");
    } else if (room.group!==before.room?.group || room.me!==before.room.me) target=find("room-title");
    else if (before.tab!==tab) target=find("tab-"+tab);
    else if (source?.id==="preview-delivery") target=find("delivery-file");
    else if (source?.id==="post" && committed) target=find("composer");
    else if (source?.isConnected) target=source;
    else {
      const row=source?.closest(".member")?.querySelector("summary");
      target=find(row?.id || source?.id);
      if (!target || target.disabled) target=find("tab-"+tab);
    }
    target?.focus({preventScroll:target?.id==="composer" && source?.id==="composer"});
  }

  async function perform(task,source) {
    if (busy || !lifetime.active()) return;
    const before={room:state.room,tab:state.tab};
    canceled=false;
    busy = true;
    updates.pause();
    committed = false;
    work.setAttribute("aria-busy","true");
    work.inert = true;
    language.disabled = true;
    notice("");
    feedback.textContent="";
    try {
      await task();
    } catch (error) {
      if (closed) return;
      const key = ["invalid","stale","busy","full","unknown","proof","changed","denied","storage"].includes(error?.message)
        ? error.message : "unavailable";
      if (committed || ["unknown","unavailable","denied","changed","proof","stale"].includes(key)) {
        // Drop private projections immediately. A fresh home may restore navigation, never the old room.
        clearView();
        if (key === "denied" || key === "stale") {
          try { await home(); } catch { /* Still show the original refusal. */ }
        }
      }
      notice(committed ? "committedOffline" : key, true);
    } finally {
      if (lifetime.active()) {
        busy = false;
        language.disabled = false;
        work.inert = false;
        try {
          // A dismissed dialog made no change. Keep expanded rows, the text
          // selection and scroll position owned by this exact view.
          if (canceled && !committed && !state.notice && state.room===before.room) {
            const status=work.querySelector("#status");
            status.textContent="";
            status.dataset.key="";
          } else render();
        } finally { work.setAttribute("aria-busy","false"); }
        restoreFocus(before,source);
        updates.schedule();
      }
    }
  }

  function ask(title, details, options={}) {
    active();
    return new Promise(resolve => {
      const scope=state.room;
      const description=scope && details[0]===scope.name
        ? [scope.name+" · "+scope.group,...details.slice(1)] : details;
      dialog = confirmation(t, title, description, options, answer => {
        dialog = null;
        canceled = !answer;
        resolve(answer && !closed);
      });
    });
  }
  async function change(action, invitation) {
    active();
    if (state.changed) throw new Error("stale");
    const operation = crypto.randomUUID();
    const room = state.room;
    const group = room?.group || invitation?.group || operation;
    try {
      await client.change({ kind:"change", operation, group, term:room?.me || null, audience:room?.audience || 0, action });
    } catch (error) {
      if (!closed && action.type==="post" && error.message==="unknown") state.draft.hold=operation;
      throw error;
    }
    active();
    committed = true;
    notice("committed");
    if (action.type === "post") {
      state.draft.composer = "";
      state.draft.review = false;
    }
    if (action.type === "invite") state.draft["invite-id"] = "";
    if (["leave","decline"].includes(action.type)) await home();
    else await open(group);
  }
  const ctx = { state, client, t, ask, perform, change, refresh, open, home, notice, active,
    settle(operation,accepted) {
      active();
      drafts.settle(operation,accepted);
      if (state.draft.hold!==operation) return;
      delete state.draft.hold;
      if (accepted) Object.assign(state.draft,{composer:"",speaker:"",review:false});
      else state.draft.review=true;
    },
    tab(next) {
      state.tab = next;
      if (next==="chat") state.unseen=0;
    } };
  const updates=discussionUpdates({
    current:()=>state.room,
    read:client.sync,
    append:delta=>{
      appendUpdates(ctx,delta);
      if (delta.changed) feedback.textContent=t("updates");
    },
    failed:error=>perform(()=>{throw error;}),
  });
  // Do not start until the identity panel has handed off its signer and finished resetting.
  queueMicrotask(() => perform(home));
  return {
    translate() { if (!busy && lifetime.active()) render(); },
    close() {
      closed = true;
      lifetime.close();
      updates.close();
      client.close();
      dialog?.close();
      dialog?.remove();
      dialog = null;
      clearView();
      drafts.clear();
      feedback.textContent="";
      language.disabled = false;
      work.inert = false;
      work.removeAttribute("aria-busy");
    },
  };
}
mountIdentity(credential,identityLabels,enter);
