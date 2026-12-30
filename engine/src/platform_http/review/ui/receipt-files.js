// One modal per active conversation. Conversation updates may refresh text
// in the background. They never select an attachment or confirm a transfer.
import { cardView, fileActions, fileJobs, labels, quantity } from "./file-panel.js";
import { threadKey, fileApi } from "./file-api.js";
import { blockSize, checkManifest, confirmTransfer, inspectOriginal, oneSnapshot, parseSnapshot,
  readBlock, readSnapshot, receiveOriginal, valid } from "./file-reference.js";
import { browserName, browserOutput, handoff, localName, openOriginal, pickDestination, progressFolder } from "./file-output.js";

// A chooser can complete after its card, or the entire panel, has been replaced.
// A cleared value alone leaves the native input eligible for that late change.
// Listen on the panel so retired inputs no longer have a path to this session.
function filePickers(panel, el, importSnapshot, canAttach) {
  const prepare = el("prepare-upload");
  const original = () => el("original-input").files[0];
  panel.addEventListener("change", ({ target }) => {
    if (target === el("snapshot-input")) importSnapshot(target.files[0]);
    if (target === el("original-input")) prepare.disabled = !original() || !canAttach();
  });
  function reset() {
    for (const id of ["original-input", "snapshot-input"]) {
      const input = el(id);
      input.value = "";
      input.replaceWith(input.cloneNode(false));
    }
    prepare.disabled = true;
  }
  return { original, reset };
}

export function filePanel({el,locale,node,show,expire}) {
  const panel = el("files-panel"), trigger = node("button"), state = el("files-state");
  const t = key => labels[key][locale.selectedIndex];
  const click = (id,fn) => el(id).addEventListener("click",fn);
  const update = (id,text) => { el(id).textContent = text ?? ""; };
  const list = el("files-list"), choice = el("snapshot-choice");
  const actions = session => fileActions(session, typeof window.showDirectoryPicker === "function");
  trigger.id = "thread-files";
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup","dialog");
  trigger.setAttribute("aria-controls",panel.id);
  el("thread-heading").insertBefore(trigger,el("thread-back"));

  let bound, current, language;
  const live = session => current === session && panel.open;
  const { paint, progress } = cardView({ el, locale, t, show, update });
  const jobs = fileJobs({
    live, progress, failed,
    started(name) {
      trigger.disabled = true;
      busy(({import:"reading",check:"reading",write:"writing",download:"receiving"})[name] ?? "loading");
    },
    released() { trigger.disabled = !bound; },
  });
  const { start } = jobs;
  const pickers = filePickers(panel, el, importSnapshot, () => available(current)?.attach);

  function available(session) {
    if (!session || !live(session) || session.pending || session.local || jobs.active) return null;
    return actions(session);
  }

  function clearInputs() {
    el("file-settings").open=false;
    el("keep-progress").checked=false;
    el("output-name").value="";
    el("output-name").placeholder="";
    pickers.reset();
    choice.replaceChildren();
    el("snapshot-preview").disabled = true;
  }
  function notice(code, warning=false) {
    state.dataset.state = code;
    state.textContent = t(code);
    state.toggleAttribute("data-warning",warning);
  }
  function controls(...visible) {
    for (const part of ["files-choose","file-actions","file-attach","file-import","file-selection",
      "file-destination","file-settings","folder-hint","file-expiry","file-progress","files-refresh","files-cancel","files-confirm"])
      show(part,visible.includes(part));
    show("snapshot-handoff",false);
    update("snapshot-handoff");
    if (!visible.includes("file-destination")) update("file-destination");
    if (!visible.includes("file-expiry")) update("file-expiry");
    el("files-close").disabled = false;
    update("files-cancel",t("cancel"));
  }
  function idle(s, message, warning=false) {
    s.pending = s.local = undefined;
    clearInputs();
    const status = s.status?.state, card = s.card;
    paint(card,s.status?.sha256);
    const options = actions(s);
    controls("files-refresh",s.cards.length>1 && "files-choose",card && "file-actions",
      options.folder && "file-settings",options.folder && "folder-hint",
      options.attach && "file-attach",options.add && "file-import",status==="available" && "file-expiry");
    if (options.folder) {
      show("file-resume",options.keepProgress);
      el("file-settings").open = !options.browser;
      el("file-settings").querySelector("summary").textContent=t(options.keepProgress?"resumable":"settings");
      el("output-name").placeholder=localName("",card.entry,s.status.sha256);
    }
    if (status==="available") expiry(s);
    show("download-original",options.browser);
    show("pick-destination",options.folder);
    el("pick-destination").classList.toggle("primary",options.folder && !options.browser);
    show("allow-original",options.allow);
    show("revoke-original",options.revoke);
    notice(message || (options.needsPicker ? "needsPicker" : status || "empty"),warning);
  }
  function expiry(s) {
    const date = new Date(s.status.expires_at*1000);
    update("file-expiry",t("expiry")+" · "+date.toLocaleString(locale.value));
  }
  function busy(code) {
    controls("files-cancel");
    update("files-cancel",t("stop"));
    notice(code);
    state.scrollIntoView({block:"nearest"});
  }
  function stop() {
    if (!jobs.cancel()) return;
    notice("stopping");
    show("files-cancel",false);
  }
  function dismiss() {
    jobs.cancel();
    current = undefined;
    panel.close();
    clearInputs();
    paint();
    controls();
    list.replaceChildren();
    for (const id of ["files-context","files-peer","file-position","files-state"]) update(id);
    trigger.disabled = jobs.active || !bound;
  }
  function failed(s, { mode, code, keep }) {
    if (mode === "picker") {
      const typed=el("output-name").value;
      idle(s,code,true);
      el("file-settings").open=true;
      el("output-name").value=typed;
      el("output-name").focus();
      return;
    }
    if (mode === "clear") {
      clearInputs();
      s.pending = s.local = s.status = s.card = undefined;
      s.cards = [];
      list.replaceChildren();
      paint();
      controls("files-refresh");
      notice(code,true);
    } else idle(s,code,code !== "stopped");
    if (keep) state.append(" "+t("partsRemain"));
    state.focus();
  }

  async function availability(s,id,signal,freshList) {
    try { return await s.api.status(id,signal); }
    catch (error) {
      // Only a freshly authorized list or send receipt can stand alone. A
      // rejection, stale card or malformed reply always clears the selection.
      if (freshList && error?.message==="unavailable") return {state:"unavailable"};
      throw error;
    }
  }
  function showCards(s,cards,card,status) {
    Object.assign(s,{cards,card,status,selected:card?.id});
    list.replaceChildren(...cards.map((item,i)=>new Option((i+1)+" · "+item.entry.name,item.id)));
    if (card) list.value = card.id;
    idle(s);
  }
  function select(s,id,refresh) {
    start(s,"loading",async signal => {
      const cards = refresh ? await s.api.list(signal) : s.cards;
      // Keep only the requested ID through a failed read. A refresh must
      // recheck that exact card, even if it disappeared from an earlier list.
      const card = id ? cards.find(item=>item.id===id) : cards.at(-1);
      if (id && !card) throw Error("denied");
      s.selected=card?.id;
      const status = card && await availability(s,card.id,signal,refresh);
      return () => showCards(s,cards,card,status);
    });
  }
  function ask(s,action,button,place,execute,preview) {
    s.pending = {action,card:s.card,place,execute,consume:confirmTransfer(s.card,place)};
    clearInputs();
    s.local = undefined;
    controls("files-confirm","files-cancel",place && "file-destination",action==="allow" && "file-expiry");
    if (place) update("file-destination",place.label);
    if (action==="allow") expiry(s);
    paint(preview || s.card,preview ? undefined : place?.digest ?? s.status?.sha256,action==="send");
    notice("confirm-"+action,action==="revoke");
    update("files-confirm",t(button));
    el("files-confirm").toggleAttribute("data-danger",action==="revoke");
    panel.querySelector(".files-body").scrollTop = 0;
    el("files-cancel").focus({preventScroll:true});
  }

  click("thread-files",() => {
    if (!bound || current || jobs.active) return;
    const s = {...bound,cards:[]};
    s.api = fileApi(bound.thread,fetch,()=>{ if (live(s)) expire(); });
    current = s;
    const peer = el("files-peer");
    peer.replaceChildren(t(bound.owner?"to":"from")+" · ");
    if (bound.label) peer.append(node("bdi",bound.label)," · ");
    peer.append(node("bdi",bound.thread.peer_id));
    el("files-context").replaceChildren(node("bdi",bound.title)," · "+t("revision")+" "+bound.thread.task_revision);
    panel.showModal();
    select(current,undefined,true);
  });
  click("files-close",dismiss);
  click("files-refresh",() => {
    if (available(current)) select(current, current.selected, true);
  });
  list.addEventListener("change",() => {
    // A queued event from the hidden list must not replace a preview or a
    // pending confirmation. Keep the selector in sync when the user returns.
    if (available(current)) select(current, list.value, false);
    else if (current?.card) list.value = current.card.id;
  });
  function cancel() {
    if (jobs.active) return stop();
    if (!current?.pending && !current?.local) return dismiss();
    const {action,place}=current.pending ?? {};
    idle(current);
    // Resetting the panel replaces file inputs and can collapse the folder
    // settings. Return to a visible entry point, never a retired confirmation.
    let target;
    if (place?.target && !el("file-settings").hidden) {
      const settings=el("file-settings");
      target=settings.open ? el("pick-destination") : settings.querySelector("summary");
    } else {
      const id={send:"snapshot-input",upload:"original-input",download:"download-original",
        allow:"allow-original",revoke:"revoke-original"}[action] ?? "snapshot-input";
      target=el(id);
    }
    (target.closest("[hidden]") ? state : target).focus();
  }
  panel.addEventListener("cancel",event=>{event.preventDefault();cancel();});
  click("files-cancel",cancel);
  click("files-confirm",() => {
    const s = current, pending = s?.pending;
    if (jobs.active || !pending || !live(s) || !pending.consume(s.card,pending.place)) return;
    s.pending = undefined;
    pending.execute();
  });

  function importSnapshot(file) {
    const s = current;
    if (!file || !available(s)?.add) return;
    start(s,"import",async signal => {
      const doc = await readSnapshot(file,signal);
      return () => {
        clearInputs();
        paint();
        s.local = doc;
        const items=doc.entries.map((item,i)=>new Option((i+1)+" · "+item.name,String(i)));
        if (items.length>1) {
          // Never turn the first item of a private collection into an
          // implicit sharing choice. Use the original index as the value.
          const placeholder=new Option(t("one"),"",true,true);
          placeholder.disabled=true;
          items.unshift(placeholder);
        }
        choice.replaceChildren(...items);
        el("snapshot-preview").disabled=!choice.value;
        controls("file-selection","files-cancel");
        notice("select");
        choice.focus();
      };
    });
  }
  choice.addEventListener("change",()=>{ el("snapshot-preview").disabled=!choice.value; });
  click("snapshot-preview",() => {
    const s=current;
    if (!s?.local || jobs.active || !choice.value) return;
    try {
      const snapshot=oneSnapshot(s.local,Number(choice.value));
      const doc=parseSnapshot(snapshot);
      const id=crypto.randomUUID();
      ask(s,"send","send",null,()=>start(s,"write",async signal=>{
        s.selected=id;
        const cards=await s.api.share(id,snapshot,signal);
        const status=await availability(s,id,signal,true);
        return () => showCards(s,cards,cards.at(-1),status);
      }),{title:doc.title,entry:doc.entries[0]});
    } catch (error) { notice(error?.message==="portable"?"portable":"invalid",true); }
  });
  click("save-snapshot",() => {
    if (!current?.card || !available(current)) return;
    try {
      handoff(new Blob([current.card.snapshot],{type:"application/octet-stream"}),"snapshot.cyanrex");
      update("snapshot-handoff",t("snapshotHanded"));
    } catch { update("snapshot-handoff",t("snapshotUnconfirmed")); }
    show("snapshot-handoff",true);
  });

  click("prepare-upload",()=>{
    const s=current, file=pickers.original();
    if (!file || !available(s)?.attach) return;
    const resume=s.status.state==="reserved";
    start(s,"check",async (signal,task)=>{
      const manifest=await inspectOriginal(s.card.entry,file,signal,task.progress);
      if (resume) valid(manifest.sha256===s.status.sha256,"mismatch");
      const place={digest:manifest.sha256,label:t("selected")+" · "+file.name+" → "+t("workspace")+" · "+location.origin};
      return ()=>ask(s,"upload",resume?"resume":"upload",place,()=>upload(s,file,manifest,resume));
    });
  });

  function upload(s,file,manifest,resume) {
    start(s,"write",async (signal,task)=>{
      const {id,entry}=s.card;
      const {sha256,chunk_sha256:parts}=manifest;
      if (!resume) await s.api.reserve(id,manifest,signal);
      signal.throwIfAborted();
      busy("uploading");
      for (let i=0;i<parts.length;++i) {
        const state=resume ? await s.api.progress(id,sha256,i,signal) : "missing";
        valid(state!=="unknown","unknownBlock");
        if (state==="missing") {
          const {data}=await readBlock(file,entry,i,signal,parts[i]);
          await s.api.upload(id,sha256,i,data,signal);
        }
        task.progress(Math.min(entry.bytes,(i+1)*blockSize));
      }
      signal.throwIfAborted();
      busy("publishing");
      const status=await s.api.publish(id,sha256,signal);
      return ()=>{s.status=status;idle(s);};
    });
  }

  for (const name of ["allow","revoke"]) click(name+"-original",()=>{
    const s=current;
    if (!available(s)?.[name]) return;
    ask(s,name,name,null,()=>start(s,"write",async signal=>{
      const status=await s.api[name](s.card.id,s.status.sha256,signal);
      return ()=>{s.status=status;idle(s);};
    }));
  });

  function offer(s,place) {
    ask(s,place.keep?"progress":"download",place.keep?"confirmProgress":"confirmDownload",place,
      ()=>start(s,"download",async (signal,action)=>{
      const card=s.card, digest=s.status.sha256;
      const expires=s.status.expires_at;
      const manifest=await s.api.manifest(card.id,digest,signal,expires);
      await checkManifest(card.entry,manifest,signal);
      const verify=async()=>{
        const fresh=await s.api.status(card.id,signal);
        valid(fresh.state==="available" && fresh.sha256===digest && fresh.expires_at===expires,"denied");
      };
      action.destination(place);
      let progressStore;
      if (place.keep) {
        signal.throwIfAborted();
        let directory;
        try { directory=await place.target.getDirectoryHandle(progressFolder,{create:true}); }
        catch (error) {
          if (error?.name==="TypeMismatchError") throw Error("partsOccupied");
          throw error;
        }
        progressStore=await s.api.prepareProgress(card,manifest,{...place,directory},signal,verify);
      }
      const output=place.target ? await openOriginal(place,signal,card.entry,manifest,n=>{
        // The file has been committed. Stopping now only cancels the local
        // readback. Never delete it or claim that the write was rolled back.
        if (!live(s)) throw Error("unconfirmed");
        if (!n) {
          action.beginReadback();
          busy("checkingSaved");
        }
        action.progress(n);
      }) : browserOutput(card.entry);
      await receiveOriginal(card.entry,manifest,signal,output,
        i=>s.api.chunk(card,manifest,i,signal),verify,action.progress,()=>{
          action.beginClose();
          controls();
          el("files-close").disabled=true;
          notice("finishing");
        });
      return ()=>{
        idle(s,place.keep?"savedParts":place.target?"saved":"handed");
        if (progressStore?.reused)
          state.append(" "+t("reused")+" "+quantity(progressStore.reused,locale.value));
      };
    }));
  }
  click("download-original",()=>{
    const s=current;
    if (available(s)?.browser)
      offer(s,{label:t("browser")+" · "+browserName(s.card.entry)});
  });
  click("pick-destination",()=>{
    const s=current;
    const options = available(s);
    if (!options?.folder) return;
    start(s,"pick",async signal=>{
      const {entry}=s.card;
      const name=localName(el("output-name").value,entry,s.status.sha256);
      const keep=options.keepProgress && el("keep-progress").checked;
      const place=await pickDestination(name,keep,signal);
      place.label=t(place.file?"existing":"picked")+" · "+place.folder+" / "+name;
      if (keep) {
        const maxParts=Math.floor((entry.bytes-1)/blockSize)*blockSize;
        place.label+="\n"+progressFolder+" · "+t("extraSpace")+" "+quantity(maxParts,locale.value);
      }
      return ()=>offer(s,place);
    });
  });

  return {
    bind(next,reviewer) {
      if (language!==locale.value) {
        language=locale.value;
        for (const part of panel.querySelectorAll("[data-file-label]"))
          part.textContent=t(part.dataset.fileLabel);
        trigger.textContent=t("files");
      }
      const thread=next.phase==="thread" && next.thread ? threadKey(next.box,next.thread.entry) : null;
      const key=JSON.stringify(thread);
      if (current && current.key!==key) dismiss();
      bound=thread && {thread,key,title:next.thread.entry.title,owner:next.box==="outbox",
        label:reviewer?.reviewer_id===thread.peer_id ? reviewer.label : undefined};
      trigger.disabled=!bound || jobs.active;
    },
  };
}
