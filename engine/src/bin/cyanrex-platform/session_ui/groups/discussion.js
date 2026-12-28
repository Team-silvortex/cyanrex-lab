import { block, identity, node, paragraph, rawButton, short, when } from "./controls.js";

function message(t,p,room,choosePost) {
  const entry=node("article",null,"post");
  const by=short(p.sender)+(p.on_behalf ? " · "+t("for")+" "+short(p.on_behalf) : "");
  // Attribution belongs to the message. Names and memberships can change later.
  const details=node("details");
  const summary=node("summary");
  summary.append(node("strong",by),node("time",when(p.at)));
  details.append(summary);
  function person(key,who) {
    details.append(node("span",t(key)+" · "+who.alias,"muted"),node("code",who.actor));
  }
  person("postedBy",p.sender);
  if (p.on_behalf) person("for",p.on_behalf);
  if (p.source) {
    summary.append(node("span", t("quoteByline"), "quotation"));
    for (const [key,value] of [["linkAuthority",p.source.authority],["groupId",p.source.group],
      ["linkOriginal",p.source.message]]) {
      details.append(node("span",t(key),"muted"),node("code",value));
    }
  }
  if (room.exchange && p.sender.term===room.me && !p.on_behalf && !p.source) {
    const b=rawButton(t("linkChoose"),"choose-"+p.message,"",()=>choosePost(p.message,b));
    b.dataset.action="linkChoose";
    b.setAttribute("aria-label",t("linkChoose")+" · "+when(p.at)+" · "+p.message.slice(-8));
    details.append(b);
  }
  details.ontoggle=()=>{
    if (!details.open || !entry.isConnected) return;
    // Keep the current byline in the log. Scrolling the whole page here also
    // moves the mobile composer, and a full message may be taller than the log.
    const log=entry.parentElement;
    const bounds=log.getBoundingClientRect(), row=entry.getBoundingClientRect();
    const above=row.top-bounds.top, below=row.bottom-bounds.bottom;
    if (above<0 || below>0) log.scrollTop+=Math.min(above,Math.max(0,below));
  };
  entry.append(details,node("p",p.text,"body"));
  return entry;
}

function atEnd(list) { return list.scrollHeight-list.clientHeight-list.scrollTop<8; }

function conversation(t,list) {
  const log=block("conversation");
  const jump=rawButton("","show-latest","",()=>{
    const first=list.children[list.children.length-Number(jump.dataset.count)];
    clear();
    const byline=first.querySelector("summary");
    byline.focus({preventScroll:true});
    list.scrollTop+=byline.getBoundingClientRect().top-list.getBoundingClientRect().top-6;
    // The button may be in view while the discussion itself is above the fold.
    byline.scrollIntoView({block:"nearest",inline:"nearest"});
  });
  function clear() {
    jump.hidden=true;
    jump.dataset.count="0";
    jump.textContent="";
  }
  clear();
  list.onscroll=()=>{
    if (jump.hidden || !atEnd(list)) return;
    if (document.activeElement===jump) list.focus({preventScroll:true});
    clear();
  };
  // Keep both controls outside the live log. The focus-only shortcut sits
  // above its viewport so tabbing in cannot push the newest line out of view.
  const skip=rawButton(t("skipMessages"),"skip-messages","",()=>{
    (document.querySelector("#speaker:enabled") || document.getElementById("composer")).focus();
  });
  log.append(list,jump);
  return [skip,log];
}

// Keep the live composer, cursor/IME and scroll position intact. Structural changes
// need a user-initiated refresh before the next action can use a new projection.
export function appendUpdates({ t, state, choosePost }, delta) {
  if (delta.changed) {
    state.changed=true;
    document.getElementById("changes").hidden=false;
    const send=document.getElementById("post");
    if (send) send.disabled=true;
    return;
  }
  if (state.changed || !delta.messages.length) return;
  state.room.messages.push(...delta.messages);
  if (state.tab!=="chat") {
    state.unseen+=delta.messages.length;
    document.getElementById("tab-chat").textContent=t("chat")+" · "+state.unseen;
    return;
  }
  const list=document.getElementById("messages");
  const follow=atEnd(list) && !list.querySelector("summary:focus");
  for (const p of delta.messages) list.append(message(t,p,state.room,choosePost));
  if (follow) list.scrollTop=list.scrollHeight;
  else if (!atEnd(list)) {
    const jump=document.getElementById("show-latest");
    const count=Number(jump.dataset.count)+delta.messages.length;
    jump.dataset.count=String(count);
    jump.textContent=t("viewNew").replace("{n}",count);
    jump.hidden=false;
  }
}

export function chat({ t, room, draft, choosePost, changed, ask, change, notice, hasReceipt, field, form }, root) {
  const list=block("messages","messages");
  list.tabIndex=0;
  list.setAttribute("role","log");
  list.setAttribute("aria-label",t("chat"));
  list.append(paragraph(t("history")));
  for (const p of room.messages) list.append(message(t,p,room,choosePost));
  root.append(...conversation(t,list));
  requestAnimationFrame(()=>{ if (list.isConnected) list.scrollTop=list.scrollHeight; });
  const f=form("post","post",async()=>{
    if (draft.hold) return notice("unknown",true);
    const text=input.value;
    if (!text.trim()) throw new Error("invalid");
    const mandate=select.value || null;
    if (mandate || draft.review) {
      const speaker=room.members.find(m=>m.term===room.me);
      const target=room.mandates.find(g=>g.mandate===mandate && g.to===room.me)?.from;
      if (mandate && !target) throw new Error("stale");
      const by=target ? t("for")+" "+identity(room.members.find(m=>m.term===target)) : t("myself");
      const readers=draft.review ? [t("visible")+" · "+room.members.length,...room.members.map(identity)] : [];
      if (!await ask("post",[room.name,identity(speaker),by,text,...readers])) return;
    }
    await change({type:"post",text,mandate});
    draft.speaker="";
  });
  const speaker=node("label",t("speaker"));
  const select=node("select",null,null,"speaker");
  select.add(new Option(t("myself"),""));
  for (const m of room.mandates.filter(m=>m.to===room.me)) {
    select.add(new Option(t("for")+" "+short(room.members.find(x=>x.term===m.from)),m.mandate));
  }
  select.value=draft.speaker || "";
  select.onchange=()=>{ draft.speaker=select.value; };
  speaker.append(select);
  if (select.options.length>1) f.form.append(speaker);
  // HTML maxlength counts UTF-16 code units and silently truncates a paste. Keep
  // the whole draft and check the same UTF-8 byte budget as the group service.
  const input=field(f.form,"write","composer",{area:true});
  const limit=node("small",t("tooLong"),"danger","composer-limit");
  f.submit.setAttribute("aria-keyshortcuts","Control+Enter Meta+Enter");
  const encoder=new TextEncoder();
  function validate() {
    const text=input.value;
    const over=text.length>4096 || encoder.encode(text).length>4096;
    input.setAttribute("aria-invalid",String(over));
    limit.hidden=!over;
    const description=draft.hold?"hold-reason audience":"audience";
    input.setAttribute("aria-describedby",over?"composer-limit "+description:description);
    f.submit.disabled=changed() || !!draft.hold || over || !text.trim();
  }
  input.addEventListener("input",validate);
  validate();
  f.form.append(limit);
  input.onkeydown=event=>{
    if (event.key==="Enter" && (event.ctrlKey||event.metaKey) && !event.isComposing) {
      event.preventDefault();
      // Native button activation also respects a pending receipt or a changed audience.
      f.submit.click();
    }
  };
  const controls=block("row");
  if (draft.hold) {
    input.readOnly=true;
    select.disabled=true;
    const note=block("notice stack");
    note.append(node("p",t("unknown"),null,"hold-reason"));
    if (hasReceipt(draft.hold)) {
      // Navigation only. Checking the receipt is a separate, explicit action.
      const id="check-"+draft.hold;
      const locate=rawButton(t("locateReceipt"),"locate-receipt","",()=>document.getElementById(id)?.focus());
      locate.setAttribute("aria-controls",id);
      note.append(locate);
    }
    f.form.append(note);
  }
  controls.append(node("small",t("visible")+" · "+room.members.length,"muted","audience"),f.submit);
  f.form.append(controls);
  root.append(f.form);
}
