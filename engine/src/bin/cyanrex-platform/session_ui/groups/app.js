import { createCredential, unlockCredential, validPhrase, newGroupConfig,
  identityLabels, mountIdentity } from "./identity.js";
import * as handoff from "./task-save/taskTextHandoff.js";
import { groupClient, groupLabels, textCopies, discussionUpdates, unlockedPage,
  composeCache, reconcileComposer, settleComposer } from "./session.js";
import { draw, restoreFocus, refreshLink } from "./view.js";
import { confirmation } from "./controls.js";
import { appendUpdates, readingPosition, refreshDiscussion } from "./discussion.js";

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
  let review=null;
  const active = () => { if (!lifetime.active()) throw new Error("locked"); };

  function clearView() {
    drafts.remember(state.room,state.draft);
    state.changed=false;
    state.unseen=0;
    state.reading=null;
    state.room = state.home = null;
    state.draft = {};

    state.tab = "chat";
    state.link = state.pick = null;
    work.replaceChildren();
  }
  function notice(key,error=false) {
    state.notice = key;
    state.error = error;
  }
  // Only the public operation ID and its exact callbacks reach the view.
  function receiptActions(check) {
    function settle(accepted) {
      drafts.settle(check.operation, accepted);
      settleComposer(state.draft, check.operation, accepted);
    }
    return {
      operation: check.operation,
      async verify() {
        const result = await client.check(check);
        active();
        notice(result, result === "unknown");
        if (result === "committed") {
          settle(true);
          await refresh();
        }
      },
      dismiss() {
        active();
        client.forget(check);
        settle(false);
      },
    };
  }
  function render(previous) {
    active();
    let checks;
    try { checks = client.pending().map(receiptActions); }
    catch { checks = []; notice("storage",true); }
    if (closed) return;
    if (!previous || checks.length || !refreshDiscussion(ctx,previous,committed)) {
      work.replaceChildren(draw({ ...ctx, actor: client.actor, authority: client.authority }, checks));
    }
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
  function returnToChat() {
    // If the reader had scrolled up, keep that position and the jump button.
    // Otherwise show the start of a new batch, even if it spans many screens.
    if (!state.reading && state.unseen) {
      const first=state.room.messages.at(-state.unseen);
      if (first) state.reading={message:first.message,firstNew:true};
    }
    state.tab="chat";
    state.unseen=0;
  }
  async function open(group) {
    active();
    const old = state.room;
    const room = await client.open(group);
    active();
    if (old?.group !== room.group || old?.me !== room.me) {
      clearView();
      state.draft=drafts.take(room);
      // A lost send acknowledgement retains only the original ID in this unlock.
      // Never choose it in a different group or membership term.
      if (state.reconcile?.group===room.group) {
        if (room.exchange && state.reconcile.term===room.me) state.pick=state.reconcile.message;
        state.reconcile=null;
      }
      if (state.draft.review) notice("reviewDraft",true);
    } else {
      const reason = reconcileComposer(state.draft, old.audience, room);
      if (reason) notice(reason, true);
      if (state.tab!=="chat") {
        const same=old.messages.every((m,i)=>room.messages[i]?.message===m.message);
        state.unseen=same ? state.unseen+room.messages.length-old.messages.length : 0;
      }
    }
    state.changed=false;
    state.room = room;
    state.home = null;
    if (state.tab==="exchange") {
      if (room.exchange) await link({type:"view"});
      else {
        state.link = state.pick = null;
        returnToChat();
      }
    }
  }
  async function link(step) {
    active();
    const room=state.room;
    if (!room?.exchange || state.changed) throw new Error("stale");
    const data=await client.link(room,step);
    active();
    if (step.type==="send" && (data.connection!==state.link.connection ||
      data.note.round!==state.link.note.round || data.note.message!==state.link.note.message)) {
      throw new Error("linkSendUnknown");
    }
    state.link=data;
  }

  async function refresh() {
    if (state.room) await open(state.room.group);
    else await home();
  }

  async function perform(task,source) {
    if (busy || !lifetime.active()) return;
    const before={room:state.room,tab:state.tab};
    if (state.tab==="chat") state.reading=readingPosition();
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
      const key = ["invalid","stale","busy","full","unknown","linkSendUnknown","proof","changed","denied","storage"].includes(error?.message)
        ? error.message : "unavailable";
      if (key==="linkSendUnknown" && state.room && state.link?.phase==="approved") {
        state.reconcile={group:state.room.group,term:state.room.me,message:state.link.note.message};
      }
      if (committed || ["unknown","linkSendUnknown","unavailable","denied","changed","proof","stale"].includes(key)) {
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
          } else {
            const posting=committed && (source?.id==="composer" || source?.id==="post");
            const updating=before.tab==="chat" && (posting || source?.id==="refresh");
            render(updating ? before.room : null);
          }
        } finally { work.setAttribute("aria-busy","false"); }
        if (!closed) restoreFocus(before, source, state, committed);
        updates.schedule();
      }
    }
  }

  function ask(title, details, options={}) {
    active();
    return new Promise((resolve,reject) => {
      const scope=state.room;
      const description=scope && details[0]===scope.name
        ? [scope.name+" · "+scope.group,...details.slice(1)] : details;
      dialog = confirmation(t, title, description, options, answer => {
        const failure=review?.failure;
        if (review) updates.pause();
        dialog = review = null;
        canceled = !answer;
        if (failure) reject(failure);
        else resolve(answer && !closed);
      });
      if (options.watch && state.link?.peer) {
        // Keep one read slot during a long visible review. A changed approval
        // dismisses this dialog before any decision can use its previous text.
        const field=options.disconnect?"connection":"version";
        review={field,expected:state.link[field]};
        updates.schedule();
      }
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
      state.reading=null;
      state.draft.composer = "";
      state.draft.review = false;
    }
    if (action.type === "invite") state.draft["invite-id"] = "";
    if (["leave","decline"].includes(action.type)) await home();
    else await open(group);
  }
  const ctx = {
    state, t, ask, perform, change, refresh, open, home, notice, active,
    readArchive: client.read, copies: textCopies(handoff),
    link,
    choosePost(id,button) {
      if (!button.isConnected || !state.room?.exchange || state.changed) return;
      return perform(async()=>{
        state.pick=id;
        await ctx.tab("exchange");
      },button);
    },
    async tab(next) {
      if (next==="exchange") {
        const {exchangePanel,phaseLabel}=await import("./exchange.js");
        active();
        state.exchangePanel=exchangePanel;
        state.phaseLabel=phaseLabel;
        if (!state.changed) await link({type:"view"});
      } else state.link=null;
      if (next==="chat") returnToChat();
      else state.tab=next;
    } };
  const updates=discussionUpdates({
    current:()=>state.room,
    delay:()=>state.tab==="exchange" && state.link?.connection ? 1000 : 8000,
    async read(room,signal) {
      if (review) return {link:await client.link(room,{type:"view"},signal)};
      const delta=await client.sync(room,signal);
      if (state.tab==="exchange" && !state.changed && !delta.changed) {
        delta.link=await client.link(room,{type:"view"},signal);
      }
      return delta;
    },
    append:delta=>{
      if (review) {
        if (review.expected!==delta.link[review.field]) {
          state.link=delta.link;
          notice("linkChanged",true);
          dialog.close();
        }
        return;
      }
      appendUpdates({ t, state, choosePost:ctx.choosePost }, delta);
      if (delta.changed) feedback.textContent=t("updates");
      if (state.tab!=="exchange") return;
      if (delta.changed && state.link) {
        state.link=state.pick=null;
        refreshLink(ctx);
      } else if (delta.link && (state.link?.version!==delta.link.version || delta.messages.length)) {
        const newPhase=state.link?.phase!==delta.link.phase;
        state.link=delta.link;
        refreshLink(ctx);
        if (newPhase) feedback.textContent=t(state.phaseLabel[state.link.phase]);
      }
    },
    failed(error) {
      if (review) {
        review.failure=error;
        dialog.close();
      } else void perform(()=>{throw error;});
    },
  });
  // Do not start until the identity panel has handed off its signer and finished resetting.
  queueMicrotask(() => perform(home));
  return {
    translate() {
      if (busy || !lifetime.active()) return;
      if (state.tab==="chat") state.reading=readingPosition();
      render();
    },
    close() {
      closed = true;
      lifetime.close();
      updates.close();
      client.close();
      dialog?.close();
      dialog?.remove();
      dialog = null;
      clearView();
      state.reconcile=null;
      drafts.clear();
      feedback.textContent="";
      language.disabled = false;
      work.inert = false;
      work.removeAttribute("aria-busy");
    },
  };
}
mountIdentity({ createCredential, unlockCredential, validPhrase, newGroupConfig }, identityLabels, enter);
