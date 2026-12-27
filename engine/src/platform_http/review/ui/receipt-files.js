// One modal per active conversation. Conversation updates may refresh text
// in the background. They never select an attachment or confirm a transfer.
import { labels } from "./file-labels.js";
import { threadKey, fileApi } from "./file-api.js";
import { blockSize, checkManifest, confirmTransfer, inspectOriginal, oneSnapshot, parseSnapshot,
  readBlock, readSnapshot, receiveOriginal, valid } from "./file-reference.js";
import { browserLimit, browserName, browserOutput, handoff, localName, openOriginal, pickDestination, progressFolder } from "./file-output.js";

function cover(canvas, data) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,96,60);
  canvas.hidden = !data;
  if (!data) return;
  const bytes = atob(data), image = ctx.createImageData(96,60);
  for (let i=0; i<bytes.length; i+=2) {
    const rgb = (bytes.charCodeAt(i)<<8) | bytes.charCodeAt(i+1);
    image.data.set([(rgb>>11)*255/31, ((rgb>>5)&63)*255/63, (rgb&31)*255/31,255],i*2);
  }
  ctx.putImageData(image,0,0);
}

// Report only known local filesystem causes. Never echo provider details,
// paths, exception text or transport errors into the conversation.
const storageFailures = new Map([
  ["QuotaExceededError","storageLimit"],
  ["NotAllowedError","folderDenied"],
  ["NoModificationAllowedError","busyFile"],
  ["NotFoundError","folderGone"],
]);

const units = ["B","KiB","MiB","GiB"];
function quantity(size, locale) {
  const i = Math.min(3,Math.max(0,Math.floor(Math.log(Math.max(size,1))/Math.log(1024))));
  return (size/1024**i).toLocaleString(locale,{maximumFractionDigits:2})+" "+units[i];
}

export function filePanel({el,locale,node,show,expire}) {
  const panel = el("files-panel"), trigger = node("button"), state = el("files-state");
  const t = key => labels[key][locale.selectedIndex];
  const click = (id,fn) => el(id).addEventListener("click",fn);
  const update = (id,text) => { el(id).textContent = text ?? ""; };
  const input = el("snapshot-input"), original = el("original-input");
  const list = el("files-list"), choice = el("snapshot-choice");
  const canPick = () => typeof window.showDirectoryPicker === "function";
  trigger.id = "thread-files";
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup","dialog");
  trigger.setAttribute("aria-controls",panel.id);
  el("thread-heading").insertBefore(trigger,el("thread-back"));

  let bound, current, job, language;
  const live = session => current === session && panel.open;
  function clearInputs() {
    el("file-settings").open=false;
    el("keep-progress").checked=false;
    el("output-name").value="";
    el("output-name").placeholder="";
    original.value = "";
    input.value = "";
    el("prepare-upload").disabled = true;
    choice.replaceChildren();
    el("snapshot-preview").disabled = true;
  }
  function notice(code, warning=false) {
    state.dataset.state = code;
    state.textContent = t(code);
    state.toggleAttribute("data-warning",warning);
  }
  function paint(card, sha, sending=false) {
    const entry = card?.entry;
    el("file-details").open = false;
    show("files-card",card);
    cover(el("file-cover"),entry?.cover);
    update("file-name",entry?.name);
    // Never collapse the text a sender is about to disclose.
    const long = !sending && entry?.note.length>96;
    show("file-annotation",long);
    el("file-annotation").open = false;
    update("file-note",long ? "" : entry?.note);
    update("file-long-note",long ? entry?.note : "");
    update("file-group",card?.title);
    update("file-fingerprint",entry?.chunksSha256);
    update("file-sha",sha);
    show("file-sha",sha);
    show("file-sha-label",sha);
    update("file-bytes",entry && quantity(entry.bytes,locale.value)+" · "+
      entry.bytes.toLocaleString(locale.value)+" "+t("bytes"));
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
    const receive = !s.owner && status === "available";
    const small = receive && card.entry.bytes <= browserLimit;
    const attach = s.owner && ["snapshot","reserved"].includes(status);
    controls("files-refresh",s.cards.length>1 && "files-choose",card && "file-actions",
      receive && canPick() && "file-settings",receive && canPick() && "folder-hint",
      attach && "file-attach",s.owner && s.cards.length<16 && "file-import",status==="available" && "file-expiry");
    if (receive && canPick()) {
      const canKeep=card.entry.bytes>blockSize;
      show("file-resume",canKeep);
      el("file-settings").open=!small;
      el("file-settings").querySelector("summary").textContent=t(canKeep?"resumable":"settings");
      el("output-name").placeholder=localName("",card.entry,s.status.sha256);
    }
    if (status==="available") expiry(s);
    show("download-original",small);
    show("pick-destination",receive && canPick());
    el("pick-destination").classList.toggle("primary",receive && !small);
    show("allow-original",s.owner && status==="published");
    show("revoke-original",s.owner && status==="available");
    notice(message || (receive && !small && !canPick() ? "needsPicker" : status || "empty"),warning);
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
  function progress(s,n) {
    if (!live(s) || job?.controller.signal.aborted) return;
    const total = s.card.entry.bytes;
    const meter = el("file-meter");
    meter.max = total || 1;
    meter.value = n;
    update("file-position",quantity(n,locale.value)+" / "+quantity(total,locale.value));
    show("file-progress",true);
  }
  function stop() {
    if (!job || job.finishing) return;
    job.controller.abort();
    notice("stopping");
    show("files-cancel",false);
  }
  function dismiss() {
    if (!job?.finishing) job?.controller.abort();
    current = undefined;
    panel.close();
    clearInputs();
    paint();
    controls();
    list.replaceChildren();
    for (const id of ["files-context","files-peer","file-position","files-state"]) update(id);
    trigger.disabled = !!job || !bound;
  }
  function failed(s, error, action) {
    const code = error?.message;
    const storage = (action.name==="pick" || action.direct) && storageFailures.get(error?.name);
    if (action.name==="pick" && (storage || ["badName","occupied"].includes(code))) {
      const typed=el("output-name").value;
      idle(s,storage || code,true);
      el("file-settings").open=true;
      el("output-name").value=typed;
      el("output-name").focus();
      return;
    }
    if (code==="denied" || code==="conflict" || action.writing || action.name==="loading") {
      clearInputs();
      s.pending = s.local = s.status = s.card = undefined;
      s.cards = [];
      list.replaceChildren();
      paint();
      controls("files-refresh");
      notice(code==="unknownBlock" ? code : action.writing || code==="conflict" ? "uncertain" :
        code==="denied" ? "denied" : "failed",true);
    } else if (action.committed) idle(s,"checkSavedFailed",true);
    else if (code==="unconfirmed") idle(s,code,true);
    else if (action.controller.signal.aborted || error?.name==="AbortError") idle(s,"stopped");
    else if (storage) idle(s,storage,true);
    else if (["needsPicker","occupied","mismatch","portable","wrongProgress","badName"].includes(code)) idle(s,code,true);
    else idle(s,action.name==="import" ? "invalid" : "failed",true);
    if (action.keep) state.append(" "+t("partsRemain"));
    state.focus();
  }
  async function start(s,name,fn) {
    if (!s || !live(s) || job) return;
    const action = {name,controller:new AbortController(),writing:name==="write",finishing:false};
    const {signal} = action.controller;
    job = action;
    trigger.disabled = true;
    busy(({import:"reading",check:"reading",write:"writing",download:"receiving"})[name] ?? "loading");
    try {
      const finish = await fn(signal,action);
      if (!action.finishing) signal.throwIfAborted();
      if (live(s)) finish();
    } catch (error) {
      if (live(s)) failed(s,error,action);
    } finally {
      // Closing the dialog invalidates callbacks, not the still-unwinding operation.
      if (job === action) job = undefined;
      trigger.disabled = !bound;
    }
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
  function select(s,id,refresh) {
    start(s,"loading",async signal => {
      const cards = refresh ? await s.api.list(signal) : s.cards;
      // A failed download drops all prior permissions. A refresh may only
      // reselect the same reference, never silently switch to a newer one.
      const card = id ? cards.find(item=>item.id===id) : cards.at(-1);
      if (id && !card) {
        s.selected = undefined;
        throw Error("denied");
      }
      const status = card && await availability(s,card.id,signal,refresh);
      return () => {
        Object.assign(s,{cards,card,status,selected:card?.id});
        list.replaceChildren(...cards.map((item,i)=>new Option((i+1)+" · "+item.entry.name,item.id)));
        if (card) list.value = card.id;
        idle(s);
      };
    });
  }
  function ask(s,action,button,place,execute,preview) {
    s.pending = {card:s.card,place,execute,consume:confirmTransfer(s.card,place)};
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
    if (!bound || current || job) return;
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
  click("files-refresh",() => select(current,current?.selected,true));
  list.addEventListener("change",() => select(current,list.value,false));
  const cancel = () => {
    if (job) stop();
    else if (current?.pending || current?.local) idle(current);
    else dismiss();
  };
  panel.addEventListener("cancel",event=>{event.preventDefault();cancel();});
  click("files-cancel",cancel);
  click("files-confirm",() => {
    const s = current, pending = s?.pending;
    if (job || !pending || !live(s) || !pending.consume(s.card,pending.place)) return;
    s.pending = undefined;
    pending.execute();
  });

  input.addEventListener("change",() => {
    const s = current, file = input.files[0];
    if (!s?.owner || !file) return;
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
  });
  choice.addEventListener("change",()=>{ el("snapshot-preview").disabled=!choice.value; });
  click("snapshot-preview",() => {
    const s=current;
    if (!s?.local || job || !choice.value) return;
    try {
      const snapshot=oneSnapshot(s.local,Number(choice.value));
      const doc=parseSnapshot(snapshot);
      const id=crypto.randomUUID();
      ask(s,"send","send",null,()=>start(s,"write",async signal=>{
        s.selected=id;
        const cards=await s.api.share(id,snapshot,signal);
        const status=await availability(s,id,signal,true);
        return ()=>{
          Object.assign(s,{cards,card:cards.at(-1),status,selected:id});
          list.replaceChildren(...cards.map((item,i)=>new Option((i+1)+" · "+item.entry.name,item.id)));
          list.value=id;
          idle(s);
        };
      }),{title:doc.title,entry:doc.entries[0]});
    } catch (error) { notice(error?.message==="portable"?"portable":"invalid",true); }
  });
  click("save-snapshot",() => {
    if (job || !current?.card || current.pending) return;
    try {
      handoff(new Blob([current.card.snapshot],{type:"application/octet-stream"}),"snapshot.cyanrex");
      update("snapshot-handoff",t("snapshotHanded"));
    } catch { update("snapshot-handoff",t("snapshotUnconfirmed")); }
    show("snapshot-handoff",true);
  });

  original.addEventListener("change",()=>{el("prepare-upload").disabled = !original.files[0];});
  click("prepare-upload",()=>{
    const s=current, file=original.files[0];
    if (!file || !s?.owner || !s.card || !["snapshot","reserved"].includes(s.status?.state)) return;
    const resume=s.status.state==="reserved";
    start(s,"check",async signal=>{
      const manifest=await inspectOriginal(s.card.entry,file,signal,n=>progress(s,n));
      if (resume) valid(manifest.sha256===s.status.sha256,"mismatch");
      const place={digest:manifest.sha256,label:t("selected")+" · "+file.name+" → "+t("workspace")+" · "+location.origin};
      return ()=>ask(s,"upload",resume?"resume":"upload",place,()=>upload(s,file,manifest,resume));
    });
  });

  function upload(s,file,manifest,resume) {
    start(s,"write",async signal=>{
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
        progress(s,Math.min(entry.bytes,(i+1)*blockSize));
      }
      signal.throwIfAborted();
      busy("publishing");
      const status=await s.api.publish(id,sha256,signal);
      return ()=>{s.status=status;idle(s);};
    });
  }

  for (const name of ["allow","revoke"]) click(name+"-original",()=>{
    const s=current;
    if (!s?.owner || !s.card || job || s.pending ||
        s.status?.state !== (name==="allow"?"published":"available")) return;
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
      action.direct=!!place.target;
      let progressStore;
      if (place.keep) {
        action.keep=true;
        signal.throwIfAborted();
        const directory=await place.target.getDirectoryHandle(progressFolder,{create:true});
        progressStore=await s.api.prepareProgress(card,manifest,{...place,directory},signal,verify);
      }
      const output=place.target ? await openOriginal(place,signal,card.entry,manifest,n=>{
        // The file has been committed. Stopping now only cancels the local
        // readback. Never delete it or claim that the write was rolled back.
        if (!live(s)) throw Error("unconfirmed");
        if (!n) {
          action.committed=true;
          action.finishing=false;
          busy("checkingSaved");
        }
        progress(s,n);
      }) : browserOutput(card.entry);
      await receiveOriginal(card.entry,manifest,signal,output,
        i=>s.api.chunk(card,manifest,i,signal),verify,n=>progress(s,n),()=>{
          action.finishing=true;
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
    if (s && !job && !s.owner && s.status?.state==="available" && s.card.entry.bytes<=browserLimit)
      offer(s,{label:t("browser")+" · "+browserName(s.card.entry)});
  });
  click("pick-destination",()=>{
    const s=current;
    if (!s || s.owner || s.status?.state!=="available") return;
    start(s,"pick",async signal=>{
      const {entry}=s.card;
      const name=localName(el("output-name").value,entry,s.status.sha256);
      const keep=entry.bytes>blockSize && el("keep-progress").checked;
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
      trigger.disabled=!bound || !!job;
    },
  };
}
