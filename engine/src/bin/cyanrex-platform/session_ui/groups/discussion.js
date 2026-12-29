import { block, identity, node, paragraph, rawButton, short, when } from "./controls.js";
import { id } from "./projection.js";

// Match the scroll margin of .post summary. Keep a little space above the
// byline even when accumulated line heights land between CSS pixels.
const bylineInset=6;

function message(t,p,room,choosePost,restoreByline=false) {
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
  const reference=node("div",null,null,"local-message-"+p.message);
  const local=node("samp",p.message,"message-id mono");
  local.translate=false;
  reference.append(node("span",t("localMessageId"),"muted"),local);
  details.append(reference);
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
  if (restoreByline) details.open=true;
  details.ontoggle=()=>{
    // The initial opening belongs to the saved position, including when
    // the reader was midway through a byline taller than the viewport.
    if (restoreByline) { restoreByline=false; return; }
    if (!details.open || !entry.isConnected) return;
    // Keep the current byline in the log. Scrolling the whole page here also
    // moves the mobile composer, and a full message may be taller than the log.
    const log=entry.parentElement;
    const bounds=log.getBoundingClientRect(), row=entry.getBoundingClientRect();
    // A queued toggle must not undo the ID lookup's inset for an oversized
    // post. Short posts still scroll only as far as needed to fit in full.
    const inset=row.height>bounds.height ? bylineInset : 0;
    const above=row.top-bounds.top-inset, below=row.bottom-bounds.bottom;
    if (above<0 || below>0) log.scrollTop+=Math.min(above,Math.max(0,below));
  };
  entry.append(details,node("p",p.text,"body"));
  return entry;
}

function atEnd(list) { return list.scrollHeight-list.clientHeight-list.scrollTop<8; }
function readingPost(list) { return list.querySelector("summary:focus,mark,button:focus"); }

// A reading position belongs to the current open membership, never to a saved
// draft. Retain only the visible row, its offset and the start of the new tail.
export function readingPosition() {
  const list=document.getElementById("messages");
  if (!list || atEnd(list)) return null;
  const top=list.getBoundingClientRect().top;
  const rows=list.children;
  let lo=1,hi=rows.length; // the first child is the history hint
  while (lo<hi) {
    const middle=(lo+hi)>>>1;
    if (rows[middle].getBoundingClientRect().bottom<=top) lo=middle+1;
    else hi=middle;
  }
  const row=rows[lo];
  if (!row) return null;
  const details=row.querySelector("details");
  const byline=details.open && details.getBoundingClientRect().bottom>top;
  return {
    message:row.querySelector(".message-id").textContent,
    byline,
    offset:(byline?details:row.querySelector(".body")).getBoundingClientRect().top-top,
    seen:list.childElementCount-1-Number(document.getElementById("show-latest").dataset.count),
  };
}

function focusMessage(list,entry,reference) {
  const byline=entry.querySelector("summary");
  if (reference) {
    // Describe only this jump. Ordinary Tab navigation need not read every ID.
    byline.parentElement.open=true;
    byline.setAttribute("aria-describedby",reference.id);
    byline.addEventListener("blur",()=>byline.removeAttribute("aria-describedby"),{once:true});
  }
  byline.focus({preventScroll:true});
  list.scrollTop+=byline.getBoundingClientRect().top-list.getBoundingClientRect().top-bylineInset;
  // The control may be in view while the discussion itself is above the fold.
  reference?.scrollIntoView({block:"nearest"});
  byline.scrollIntoView({block:"nearest",inline:"nearest"});
}

// Native details groups close the other lookup before their queued 'toggle'
// events fire. Clear the old value and highlight before the next paint.
function lookup(kind,title,prompt,clear,search) {
  const finder=node("details",null,null,kind+"-finder");
  finder.name="discussion-lookup";
  const summary=node("summary",title);
  const label=node("label",prompt);
  // A single-line field silently joins the lines of a malformed pasted ID.
  const byId=kind==="message";
  const input=node("textarea",null,byId?"mono":"","message-"+(byId?"id":"text"));
  input.rows=byId?2:1;
  input.autocomplete="off";
  input.autocapitalize="none";
  input.spellcheck=false;
  input.enterKeyHint="search";
  label.append(input);
  const fields=block("inset stack");
  fields.append(label);
  finder.append(summary,fields);
  new MutationObserver(()=>{
    if (!finder.open) {
      input.value="";
      clear();
    }
  }).observe(finder,{attributeFilter:["open"]});
  function escape(event) {
    if (event.isComposing || event.key!=="Escape" || !finder.open) return;
    event.preventDefault();
    finder.open=false;
    summary.focus();
  }
  finder.onkeydown=escape;
  input.oninput=clear;
  input.onkeydown=event=>{
    if (event.key!=="Enter" || event.isComposing) return;
    event.preventDefault();
    search(event.shiftKey?-1:1);
  };
  return {finder,input,fields,escape};
}

// Only the current log, including live additions. An origin ID in a quote, a
// suffix or identical text cannot identify a local record. Never cache the query.
function messageFinder(t,list) {
  const {finder,input,fields}=lookup("message",t("findMessage"),t("localMessageId"),clearError,locate);
  const hint=node("small",t("findHint"),"muted","message-scope");
  const error=node("small",null,"danger","message-error");
  error.setAttribute("role","status");
  input.setAttribute("aria-describedby",error.id+" "+hint.id);
  function clearError() {
    error.textContent="";
    input.removeAttribute("aria-invalid");
  }
  function locate() {
    const value=input.value.trim();
    const valid=id(value);
    const reference=valid && document.getElementById("local-message-"+value);
    if (!reference || !list.contains(reference)) {
      error.textContent=valid?t("messageNotFound"):t("invalidMessageId");
      input.setAttribute("aria-invalid","true");
      input.focus();
      return;
    }
    finder.open=false;
    focusMessage(list,reference.closest(".post"),reference);
  }
  fields.append(error,hint,rawButton(t("locateMessage"),"locate-message","",locate));
  return finder;
}

// Search only the displayed posts. Every post counts once, even when a word
// repeats. The cursor and offsets live only as long as the open search control.
function textFinder(t,list) {
  const {finder,input,fields,escape}=lookup("text",t("findText"),t("searchText"),reset,move);
  const bodies=list.getElementsByClassName("body");
  input.setAttribute("aria-describedby","text-hint match-count");
  const hint=node("small",t("textHint"),"muted","text-hint");
  const count=node("small",null,"muted","match-count");
  count.setAttribute("role","status");
  count.setAttribute("aria-atomic","true");
  const actions=block("actions");
  const previous=rawButton(t("previousMatch"),"previous-match","",()=>move(-1));
  const next=rawButton(t("nextMatch"),"next-match","",()=>move(1));
  function readCurrent() {
    mark.focus({preventScroll:true});
    // Center short phrases in their context. For a pasted passage longer
    // than the reader, centering would hide its first lines.
    const fits=mark.getBoundingClientRect().height<=Math.min(list.clientHeight,innerHeight);
    mark.scrollIntoView({block:fits?"center":"start",inline:"nearest"});
  }
  const read=rawButton(t("readMatch"),"read-match","",readCurrent);
  read.hidden=true;
  actions.append(previous,next,read);
  fields.append(hint,actions,count);

  let pattern,mark,scanned=0,current=-1;
  const matches=[];
  function unmark() {
    if (mark) {
      const body=mark.parentNode;
      mark.replaceWith(mark.textContent);
      body.normalize();
    }
    mark=null;
    read.hidden=true;
  }
  function reset() {
    unmark();
    matches.length=scanned=0;
    current=-1;
    pattern=null;
    count.textContent="";
  }
  function scan() {
    for (;scanned<bodies.length;scanned++) {
      const body=bodies[scanned];
      const hit=pattern.exec(body.textContent);
      if (hit) matches.push({body,start:hit.index,end:hit.index+hit[0].length});
    }
  }
  function report() {
    const label=!matches.length?"noMatches":current<0?"matchesReady":"matchCount";
    count.textContent=t(label).replace("{i}",current+1).replace("{n}",matches.length);
  }
  function move(step) {
    const value=input.value.trim();
    if (!value || value.length>4096) {
      count.textContent=value?t("noMatches"):t("searchText");
      input.focus();
      return;
    }
    if (!pattern) {
      pattern=new RegExp(value.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&"),"iu");
      scan();
    }
    if (!matches.length) return report();
    unmark();
    current=current<0?(step>0?0:matches.length-1):(current+step+matches.length)%matches.length;
    const {body,start,end}=matches[current];
    const text=body.textContent;
    mark=node("mark",text.slice(start,end));
    mark.tabIndex=-1;
    mark.setAttribute("aria-describedby",count.id);
    mark.setAttribute("aria-keyshortcuts","Enter Shift+Enter Escape");
    mark.onkeydown=event=>{
      if (event.key!=="Enter" || event.isComposing) return escape(event);
      event.preventDefault();
      move(event.shiftKey?-1:1);
      readCurrent();
    };
    body.replaceChildren(text.slice(0,start),mark,text.slice(end));
    read.hidden=false;
    report();
    // Keep focus in the search controls for repeated Enter / Shift+Enter.
    const first=mark.getClientRects()[0];
    if (first) list.scrollTop+=first.top-list.getBoundingClientRect().top-list.clientHeight/3;
  }
  list.addEventListener("postsadded",()=>{
    if (!pattern) return;
    const total=matches.length;
    scan();
    if (matches.length!==total) report();
  });
  return finder;
}

function showNew(jump,t,count) {
  jump.dataset.count=String(count);
  jump.textContent=t("viewNew").replace("{n}",count);
  jump.hidden=false;
}

function conversation(t,list,messages,reading) {
  const log=block("conversation");
  const jump=rawButton("","show-latest","",()=>{
    const first=list.children[list.children.length-Number(jump.dataset.count)];
    clear();
    focusMessage(list,first);
  });
  function clear() {
    jump.hidden=true;
    jump.dataset.count="0";
    jump.textContent="";
  }
  clear();
  // A resize may fire scroll before the new dimensions are reported. Only a
  // scroll at the known size should change whether we follow the last line.
  let width,height,pinned=false;
  const resize=new ResizeObserver(()=>{
    if (!list.isConnected) return resize.disconnect();
    width=list.clientWidth;
    height=list.clientHeight;
    if (pinned && jump.hidden && !readingPost(list)) list.scrollTop=list.scrollHeight;
    pinned=atEnd(list);
  });
  resize.observe(list);
  list.onscroll=()=>{
    if (width===list.clientWidth && height===list.clientHeight) pinned=atEnd(list);
    if (jump.hidden || !atEnd(list)) return;
    if (document.activeElement===jump) list.focus({preventScroll:true});
    clear();
  };
  // Keep controls outside the live log. The focus-only shortcut sits
  // above its viewport so tabbing in cannot push the newest line out of view.
  const skip=rawButton(t("skipMessages"),"skip-messages","",()=>{
    (document.querySelector("#speaker:enabled") || document.getElementById("composer")).focus();
  });
  log.append(list,jump);
  const reader=block("reader");
  const finders=block("finders");
  finders.append(messageFinder(t,list),textFinder(t,list));
  reader.append(finders,log);
  requestAnimationFrame(()=>{
    if (!list.isConnected || list.contains(document.activeElement)) return;
    const index=reading ? messages.findIndex(m=>m.message===reading.message) : -1;
    if (index<0) {
      list.scrollTop=list.scrollHeight;
      return;
    }
    const row=list.children[index+1];
    if (reading.firstNew) {
      list.scrollTop+=row.getBoundingClientRect().top-list.getBoundingClientRect().top-bylineInset;
      return;
    }
    const anchor=row.querySelector(reading.byline?"details":".body");
    if (messages.length>reading.seen) showNew(jump,t,messages.length-reading.seen);
    list.scrollTop+=anchor.getBoundingClientRect().top-list.getBoundingClientRect().top-reading.offset;
  });
  return [skip,reader];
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
  addRows(t,state.room,choosePost,delta.messages,false);
}

function addRows(t,room,choosePost,messages,sent) {
  const list=document.getElementById("messages");
  const follow=sent || (atEnd(list) && !readingPost(list));
  for (const p of messages) list.append(message(t,p,room,choosePost));
  list.dispatchEvent(new Event("postsadded"));
  if (follow) list.scrollTop=list.scrollHeight;
  else if (!atEnd(list)) {
    const jump=document.getElementById("show-latest");
    const count=Number(jump.dataset.count)+messages.length;
    showNew(jump,t,count);
  }
}

// The room version covers the roster and other metadata, not the log. Both
// projections have passed the client's full read checks. Only reuse visible
// rows when every field, including attribution and quoted sources, agrees.
export function discussionTail(previous,room) {
  const {messages:prior,...before}=previous;
  const {messages:next,...after}=room;
  if (prior.length>next.length || JSON.stringify(before)!==JSON.stringify(after)) return null;
  if (prior.some((post,i)=>JSON.stringify(post)!==JSON.stringify(next[i]))) return null;
  return next.slice(prior.length);
}

export function refreshDiscussion({t,state,choosePost},previous,sent) {
  const {room,tab,error,draft}=state;
  if (!room || tab!=="chat" || error || draft.hold || !document.getElementById("messages")
    || document.querySelector("#pending,#changes:not([hidden]),#hold-reason")) return false;
  const extra=discussionTail(previous,room);
  if (!extra || (sent && extra.length===0)) return false;
  if (sent) {
    const input=document.getElementById("composer");
    input.form.reset();
    document.getElementById("post").disabled=true;
    for (const finder of document.querySelectorAll(".finders details[open]")) finder.open=false;
  }
  if (extra.length) addRows(t,room,choosePost,extra,sent);
  const status=document.getElementById("status");
  status.classList.remove("danger");
  status.dataset.key=state.notice;
  status.textContent=state.notice?t(state.notice):"";
  return true;
}

export function chat({ t, room, draft, reading, choosePost, changed, ask, change, notice, hasReceipt, field, form }, root) {
  const list=block("messages","messages");
  list.tabIndex=0;
  list.setAttribute("role","log");
  list.setAttribute("aria-label",t("chat"));
  list.append(paragraph(t("history")));
  for (const p of room.messages) list.append(message(t,p,room,choosePost,reading?.byline && p.message===reading.message));
  root.append(...conversation(t,list,room.messages,reading));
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
