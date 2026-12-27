import { archives } from "./archive.js";
import { hex } from "./projection.js";

// The host returns data, never markup. Use full public identifiers for confirmation even
// when an alias and a short suffix suffice in the scrolling discussion.
export function node(tag, text, cls, id) {
  const element = document.createElement(tag);
  if (id) element.id = id;
  if (cls) element.className = cls;
  if (text !== undefined && text !== null) element.textContent = text;
  return element;
}
function block(cls="stack", id) { return node("div",null,cls,id); }
function paragraph(text,cls="muted") { return node("p",text,cls); }
function identity(m) { return m.alias + " · " + m.actor; }
function short(m) { return m.alias + " · " + m.actor.slice(-8); }
function when(seconds) { return new Date(seconds * 1000).toLocaleString(document.documentElement.lang); }
function rawButton(label,id,cls,click) {
  const b = node("button",label,cls,id);
  b.type = "button";
  b.onclick = click;
  return b;
}

export function confirmation(t, title, details, options, resolve) {
  const dialog = node("dialog",null,"","confirm");
  const heading = node("h2",t(title),"","confirm-title");
  dialog.setAttribute("aria-labelledby",heading.id);
  const review=block("stack","confirm-review");
  review.setAttribute("role","region");
  review.setAttribute("aria-labelledby",heading.id);
  review.tabIndex=0;
  review.autofocus=true;
  dialog.append(heading,review);
  for (const item of details) {
    if (item instanceof Node) review.append(item);
    else if (item !== undefined) review.append(paragraph(item,"inset"));
  }
  const controls = block("actions");
  let settled = false;
  function finish(answer) {
    if (settled) return;
    settled = true;
    dialog.close();
    dialog.remove();
    resolve(answer);
  }
  const cancel = rawButton(t("cancel"),"cancel-action","",()=>finish(false));
  controls.append(cancel,rawButton(t(options.confirm || title),"confirm-action",options.danger ? "danger" : "primary",
    () => finish(true)));
  dialog.append(controls);
  // The native close event can arrive after the user has picked another file.
  // Resolve the active dialog now, before any subsequent input can target the old form.
  dialog.oncancel = event => { event.preventDefault(); finish(false); };
  dialog.onclose = () => finish(false);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function controls(ctx) {
  const {t,state,perform} = ctx;
  function button(key,fn,id,cls="",subject) {
    const b = rawButton(t(key),id,cls,()=>perform(fn,b));
    if (subject) b.setAttribute("aria-label",t(key)+" · "+subject);
    b.dataset.action = key;
    return b;
  }
  function field(parent,key,id,options={}) {
    const label = node("label",t(key));
    const input = node(options.area ? "textarea" : "input",null,options.cls,id);
    if (options.area) input.rows = options.rows || 3;
    if (options.file) {
      input.type = "file";
      input.accept = ".json,application/json";
    } else {
      input.autocomplete = "off";
      input.value = state.draft[id] || "";
      input.oninput = () => { state.draft[id] = input.value; };
    }
    label.append(input);
    parent.append(label);
    return input;
  }
  function form(id,key,submit) {
    const form = node("form");
    form.autocomplete = "off";
    const b = node("button",t(key),"primary",id);
    b.type = "submit";
    form.onsubmit = event => {
      event.preventDefault();
      const source=document.activeElement;
      if (!b.disabled) void perform(submit,form.contains(source)?source:b);
    };
    return {form,submit:b};
  }
  return { ...ctx, node, block, paragraph, identity, short, when, button, field, form };
}

// Validate the trimmed names actually sent to the host. Never silently clip a
// pasted name, particularly where a single character uses multiple UTF-8 bytes.
function checkNames(t,submit,...fields) {
  const encoder=new TextEncoder();
  const checks=fields.map(([input,max])=>{
    const hint=node("small",null,"danger",input.id+"-limit");
    input.after(hint);
    return ()=>{
      const name=input.value.trim();
      const over=name.length>max || encoder.encode(name).length>max;
      const invalid=over || /[\p{Cc}\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(name);
      hint.hidden=!invalid;
      if (invalid) {
        hint.textContent=over?t("nameLimit").replace("{n}",max):t("invalid");
        input.setAttribute("aria-describedby",hint.id);
      } else input.removeAttribute("aria-describedby");
      input.setAttribute("aria-invalid",String(invalid));
      return !invalid && !!name;
    };
  });
  function refresh() { submit.disabled=!checks.map(check=>check()).every(Boolean); }
  for (const [input] of fields) input.addEventListener("input",refresh);
  refresh();
}

function pending(c,root,checks) {
  if (!checks.length) return;
  const {t,button,ask,client,notice}=c;
  const list=block("notice stack","pending");
  list.append(node("strong",t("pending")),node("span",t("checkHint")));
  for (const check of checks) {
    const row=block("row");
    row.append(node("code",check.operation),button("check",async()=>{
      const result=await client.check(check);
      notice(result,result==="unknown");
      if (result==="committed") {
        c.settle(check.operation,true);
        await c.refresh();
      }
    },"check-"+check.operation,"",check.operation),button("forget",async()=>{
      if (await ask("forget",[t("forgetHint"),check.operation],{danger:true})) {
        client.forget(check);
        c.settle(check.operation,false);
      }
    },"forget-"+check.operation,"",check.operation));
    list.append(row);
  }
  root.append(list);
}

function lobby(c,root) {
  const {t,state:{home},ask,change,button,field,form}=c;
  const groups=block("stack","groups");
  const section=block("card stack");
  const heading=node("h1",t("groups"),null,"groups-title");
  heading.tabIndex=-1;
  section.append(heading,groups);
  if (!home.groups.length) groups.append(paragraph(t(home.can_create?"startGroup":"empty")));
  for (const item of home.groups) {
    const b=button("open",()=>c.open(item.group),"open-"+item.group,"room-link");
    b.replaceChildren(node("strong",item.name),node("span",
      item.alias+" · "+t(item.owner?"owner":"member")+" · "+item.group.slice(-8),"muted"));
    groups.append(b);
  }
  root.append(section);
  const inbox=block("stack","invitations");
  if (home.invitations.length) inbox.append(node("h2",t("invitations")));
  for (const item of home.invitations) {
    const row=node("article",null,"stack card");
    const who=item.alias+" · "+item.sender;
    row.append(node("h3",item.name),paragraph(t("groupId")+" · "+item.group,"muted mono"),
      paragraph(t("invitedBy")+" "+who),paragraph(t("until")+" "+when(item.expires)));
    const subject=item.name+" · "+item.group;
    const name=field(row,"alias","join-"+item.invitation);
    name.setAttribute("aria-label",t("alias")+" · "+subject);
    const actions=block("actions");
    const join=button("join",async()=>{
      const alias=name.value.trim();
      if (!alias) throw new Error("invalid");
      if (await ask("join",[item.name,item.group,who,alias,t("joinHint")])) {
        await change({type:"join",invitation:item.invitation,alias},item);
      }
    },"accept-"+item.invitation,"primary",subject);
    checkNames(t,join,[name,96]);
    actions.append(join,button("decline",async()=>{
      if (await ask("decline",[item.name,item.group,who],{danger:true})) await change({type:"decline",invitation:item.invitation},item);
    },"decline-"+item.invitation,"",subject));
    row.append(actions);
    inbox.append(row);
  }
  root.append(inbox);
  if (home.can_create) {
    const create=node("details",null,"card","create-panel");
    create.open=!home.groups.length || !!c.state.draft["group-name"];
    create.append(node("summary",t("create")));
    const f=form("create-group","create",async()=>{
      const name=title.value.trim(),alias=me.value.trim();
      if (!name || !alias) throw new Error("invalid");
      if (await ask("create",[name,alias,c.client.actor,t("createHint")])) await change({type:"create",name,alias});
    });
    const title=field(f.form,"name","group-name"),me=field(f.form,"alias","creator-alias");
    checkNames(t,f.submit,[title,128],[me,96]);
    f.form.append(f.submit);
    create.append(f.form);
    root.append(create);
  }
}

function people(c,root) {
  const {t,state:{room},change,ask,field,form,button}=c;
  const me=room.me, owner=room.owner===me;
  if (owner) {
    const valid=recipient=>hex(recipient) && recipient!==c.client.actor;
    const f=form("invite","invite",async()=>{
      const recipient=input.value.trim();
      if (!valid(recipient)) throw new Error("invalid");
      if (await ask("invite",[room.name,recipient,t("inviteHint")])) await change({type:"invite",recipient});
    });
    f.form.className="inset invite-row";
    const input=field(f.form,"recipient","invite-id",{area:true,rows:2,cls:"mono"});
    input.spellcheck=false;
    input.autocapitalize="none";
    const hint=node("small",t("inviteError"),"danger","invite-error");
    function validate() {
      const value=input.value.trim();
      f.submit.disabled=!valid(value);
      hint.hidden=!value || !f.submit.disabled;
      input.setAttribute("aria-invalid",String(!hint.hidden));
      if (hint.hidden) input.removeAttribute("aria-describedby");
      else input.setAttribute("aria-describedby",hint.id);
    }
    input.addEventListener("input",validate);
    validate();
    f.form.append(f.submit,hint);
    root.append(f.form);
  }
  const list=block("stack","roster");
  for (const m of room.members) {
    const item=node("article");
    const record=node("details",null,"member");
    const summary=node("summary");
    const actions=block("actions");
    const role=m.term===room.owner?"owner":"member";
    const target=m.term;
    summary.id="member-"+target;
    const mine=room.mandates.find(g=>g.from===me && g.to===target);
    const incoming=room.mandates.find(g=>g.from===target && g.to===me);
    summary.append(node("strong",m.alias+" · "+t(role)+(target===me?" · "+t("you"):"")),
      node("span"," · "+m.actor.slice(-8),"muted"));
    if (mine) summary.append(node("span"," · "+t("maySpeak"),"muted"));
    if (incoming) summary.append(node("span"," · "+t("mayRepresent"),"muted"));
    const content=block();
    content.append(node("code",m.actor,"muted"),actions);
    record.append(summary,content);
    item.append(record);
    if (me===target) {
      if (!owner) actions.append(button("leave",async()=>{
        if (await ask("leave",[room.name,identity(m),t("leaveHint")],{danger:true})) await change({type:"leave"});
      },"leave","danger"));
    } else {
      const withdraw=(grant,label)=>button(label,async()=>{
        if (await ask(label,[room.name,identity(m),t("withdrawHint")],{danger:true})) {
          await change({type:"withdraw",mandate:grant.mandate});
        }
      });
      if (incoming) actions.append(withdraw(incoming,"returnMandate"));
      if (mine) actions.append(withdraw(mine,"withdraw"));
      else actions.append(button("delegate",async()=>{
        if (await ask("delegate",[room.name,identity(m),t("delegateHint")])) await change({type:"delegate",target});
      }));
      if (owner) {
        if (!room.offer) actions.append(button("offer",async()=>{
          if (await ask("offer",[room.name,identity(m),t("offerHint"),
            t("archive")+" · "+room.archives.length,...room.archives.map(a=>a.filename+" · v"+a.revision+" · "+a.archive)])) {
            await change({type:"offer",target,archives:room.archives.map(a=>a.archive)});
          }
        }));
        actions.append(button("remove",async()=>{
          if (await ask("remove",[room.name,identity(m),t("removeHint")],{danger:true})) await change({type:"remove",target});
        },null,"danger"));
      }
    }
    for (const action of actions.children) {
      action.setAttribute("aria-label",action.textContent+" · "+short(m));
    }
    list.append(item);
  }
  root.append(list);
  if (room.invitations.length) root.append(node("h2",t("sent")));
  for (const i of room.invitations) {
    const row=block("inset stack");
    row.append(node("code",i.recipient),paragraph(t("until")+" "+when(i.expires)),button("cancelInvite",async()=>{
      if (await ask("cancelInvite",[room.name,i.recipient],{danger:true})) await change({type:"cancel_invite",invitation:i.invitation});
    },"cancel-"+i.invitation,"",i.recipient));
    root.append(row);
  }
}

function message(t,p) {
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
export function appendUpdates(c,delta) {
  const {t,state}=c;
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
  for (const p of delta.messages) list.append(message(t,p));
  if (follow) list.scrollTop=list.scrollHeight;
  else if (!atEnd(list)) {
    const jump=document.getElementById("show-latest");
    const count=Number(jump.dataset.count)+delta.messages.length;
    jump.dataset.count=String(count);
    jump.textContent=t("viewNew").replace("{n}",count);
    jump.hidden=false;
  }
}

function chat(c,root) {
  const {t,state,ask,change,field,form}=c;
  const {room,draft}=state;
  const list=block("messages","messages");
  list.tabIndex=0;
  list.setAttribute("role","log");
  list.setAttribute("aria-label",t("chat"));
  list.append(paragraph(t("history")));
  for (const p of room.messages) list.append(message(t,p));
  root.append(...conversation(t,list));
  requestAnimationFrame(()=>{ if (list.isConnected) list.scrollTop=list.scrollHeight; });
  const f=form("post","post",async()=>{
    if (draft.hold) return c.notice("unknown",true);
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
    f.submit.disabled=state.changed || !!draft.hold || over || !text.trim();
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
    if (c.hasReceipt(draft.hold)) {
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

function roomView(c,root) {
  const {room,tab}=c.state;
  const {t,button}=c;
  const panel=block("card stack");
  const me=room.members.find(m=>m.term===room.me);
  const heading=block("row");
  const title=node("h1",room.name,null,"room-title");
  title.tabIndex=-1;
  heading.append(title,node("span",short(me)+" · "+t(me.term===room.owner?"owner":"member"),"muted"));
  const alert=block("notice stack","changes");
  alert.hidden=!c.state.changed;
  alert.append(paragraph(t("updates")),button("refresh",c.refresh,"review-changes"));
  panel.append(heading,alert);
  const tabs=block("switch");
  tabs.setAttribute("role","tablist");
  tabs.setAttribute("aria-labelledby",title.id);
  const keys=["chat","people","archive"];
  for (const key of keys) {
    const b=rawButton(t(key),"tab-"+key,"",()=>{
      if (tab!==key) c.perform(()=>c.tab(key),b);
    });
    b.dataset.action=key;
    b.setAttribute("role","tab");
    b.setAttribute("aria-controls","panel-"+key);
    b.setAttribute("aria-selected",String(tab===key));
    b.tabIndex=tab===key?0:-1;
    if (key==="chat" && c.state.unseen) b.textContent+=" · "+c.state.unseen;
    if (key==="archive" && room.offer) {
      b.textContent+=" •";
      b.setAttribute("aria-label",t("archive")+" · "+t("handover"));
    }
    tabs.append(b);
  }
  // Let Tab leave in either direction after browsing without activation.
  // The selected panel remains the entry point when focus returns.
  const stopAt=choice=>{
    for (const item of tabs.children) item.tabIndex=item===choice?0:-1;
  };
  tabs.addEventListener("focusin",event=>stopAt(event.target));
  tabs.addEventListener("focusout",event=>{
    if (!tabs.contains(event.relatedTarget)) stopAt(tabs.querySelector('[aria-selected="true"]'));
  });
  tabs.onkeydown=event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const index=keys.indexOf(event.target.dataset.action);
    const count=keys.length;
    const next={Home:0,End:count-1,ArrowLeft:(index+count-1)%count,ArrowRight:(index+1)%count}[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    tabs.children[next].focus();
  };
  panel.append(tabs);
  if (room.offer && tab!=="archive") {
    panel.append(button("handover",()=>c.tab("archive"),null,"notice"));
  }
  for (const key of keys) {
    // All tab targets exist, but only the active panel contains private projections.
    const content=block("stack","panel-"+key);
    content.setAttribute("role","tabpanel");
    content.setAttribute("aria-labelledby","tab-"+key);
    content.hidden=key!==tab;
    panel.append(content);
    if (content.hidden) continue;
    if (key==="chat") chat(c,content);
    else if (key==="people") people(c,content);
    else archives(c,content);
  }
  root.append(panel);
}

export function draw(ctx,checks) {
  const c=controls({...ctx,hasReceipt:id=>checks.some(check=>check.operation===id)});
  const {state,t,client,button}=c;
  const root=block("stack");
  const top=block("row toolbar");
  if (state.room) top.append(button("groups",c.home,"home"));
  const info=node("details",null,"who");
  const id=node("summary",t("publicId"));
  id.append(node("span"," · "+client.actor.slice(-8),"key-suffix"));
  info.append(id,node("code",client.actor),
    paragraph(location.origin),paragraph(client.authority || "","mono"));
  if (state.room) info.append(paragraph(t("groupId")+" · "+state.room.group,"mono"));
  top.append(info,button("refresh",c.refresh,"refresh"));
  root.append(top);
  const status=paragraph(state.notice?t(state.notice):"",state.error?"danger":"");
  status.id="status";
  status.dataset.key=state.notice;
  status.tabIndex=-1;
  root.append(status);
  pending(c,root,checks);
  if (state.room) roomView(c,root);
  else if (state.home) lobby(c,root);
  return root;
}
