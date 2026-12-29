import { archives } from "./archive.js";
import { block, controls, messageCode, node, paragraph, rawButton, short } from "./controls.js";
import { chat } from "./discussion.js";
import { lobby } from "./lobby.js";
import { people } from "./members.js";

export function restoreFocus(before, source, state, committed) {
  // Leave focus with a user who moved to Lock while the host was replying.
  if (document.hidden || (document.activeElement!==document.body && document.activeElement!==source)) return;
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
  else if (tab==="exchange" && source?.id?.startsWith("link-")) target=find("exchange-state") || find("tab-exchange");
  else {
    const row=source?.closest(".member")?.querySelector("summary");
    target=find(row?.id || source?.id);
    if (!target || target.disabled) target=find("tab-"+tab);
  }
  target?.focus({preventScroll:target?.id==="composer" && source?.id==="composer"});
}

function pending(c,root,checks) {
  if (!checks.length) return;
  const {t,button,ask}=c;
  const list=block("notice stack","pending");
  list.append(node("strong",t("pending")),node("span",t("checkHint")));
  for (const check of checks) {
    const row=block("row");
    row.append(node("code",check.operation),button("check",check.verify,"check-"+check.operation,"",check.operation),button("forget",async()=>{
      if (await ask("forget",[t("forgetHint"),check.operation],{danger:true})) {
        check.dismiss();
      }
    },"forget-"+check.operation,"",check.operation));
    list.append(row);
  }
  root.append(list);
}

function renderLink(c,root) {
  const {room,link,exchangePanel,pick}=c.state;
  if (!link || c.state.changed) return;
  exchangePanel({
    room,link,pick,t:c.t,button:c.button,step:c.link,
    ask:(key,details,options)=>c.ask(key,details,{...options,watch:true}),
    choose:id=>{ c.state.pick=id; }, publish:action=>c.change(action),
  },root);
}

// A remote status change never redraws the toolbar, pending receipts or tab list.
export function refreshLink(ctx) {
  const panel=document.getElementById("panel-exchange");
  if (!panel || panel.hidden) return;
  const focused=panel.contains(document.activeElement) ? document.activeElement.id : null;
  const expanded=panel.querySelector("#link-details")?.open;
  panel.replaceChildren();
  renderLink({...ctx,...controls(ctx)},panel);
  const details=panel.querySelector("#link-details");
  if (expanded && details) details.open=true;
  if (focused!==null && !document.hidden) {
    const target=document.getElementById(focused) || document.getElementById("exchange-state") ||
      document.getElementById("review-changes");
    target?.focus({preventScroll:target.id===focused});
  }
}

function roomView(c,root) {
  const {room,tab}=c.state;
  const {t,button,ask,change,field,form}=c;
  // Each panel receives only its presentation data and the operations it uses.
  // All writes still go through the same foreground action and receipt handling.
  const shared = { room, t, ask, change, field, form };
  const panels = {
    chat: target => chat({ ...shared, draft: c.state.draft, reading: c.state.reading, notice: c.notice, choosePost:c.choosePost,
      changed: () => c.state.changed, hasReceipt: c.hasReceipt }, target),
    people: target => people({ ...shared, button, actor: c.actor }, target),
    archive: target => archives({ ...shared, button, active: c.active, copies: c.copies,
      readArchive: id => c.readArchive(room, id) }, target),
  };
  if (room.exchange && room.me===room.owner) panels.exchange=target=>renderLink(c,target);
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
  const keys = Object.keys(panels);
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
    panels[key](content);
  }
  root.append(panel);
}

export function draw(ctx,checks) {
  const c = { ...ctx, ...controls(ctx), hasReceipt: id => checks.some(check => check.operation === id) };
  const {state,t,actor,authority,button}=c;
  const root=block("stack");
  const top=block("row toolbar");
  if (state.room) top.append(button("groups",c.home,"home"));
  const info=node("details",null,"who");
  const id=node("summary",t("publicId"));
  id.append(node("span"," · "+actor.slice(-8),"key-suffix"));
  info.append(id,node("code",actor),
    paragraph(location.origin),paragraph(authority || "","mono"));
  if (state.room) info.append(paragraph(t("groupId")+" · "+state.room.group,"mono"));
  if (state.room && state.room.me===state.room.owner && !state.room.delivery_paused && !state.changed) {
    const card=node("details",null,"contact-info");
    const values={peer_authority:authority,peer_group:state.room.group,peer_owner:actor};
    const fields=node("pre",JSON.stringify(values,null,2),"mono inset","group-contact");
    fields.setAttribute("aria-label",t("linkCard"));
    fields.tabIndex=0;
    card.append(node("summary",t("linkCard")),paragraph(t("linkCardHint")),fields);
    info.append(card);
  }
  top.append(info,button("refresh",c.refresh,"refresh"));
  root.append(top);
  const status=paragraph(state.notice?t(state.notice):"",state.error?"danger":"");
  if (state.notice==="linkSendUnknown" && state.reconcile) {
    status.append(node("br"),t("linkOriginal")+" · ",messageCode(state.reconcile.message));
  }
  status.id="status";
  status.dataset.key=state.notice;
  status.tabIndex=-1;
  root.append(status);
  pending(c,root,checks);
  if (state.room) roomView(c,root);
  else if (state.home) lobby({ t, actor, home: state.home, draft: state.draft, open: c.open,
    ask: c.ask, change: c.change, button, field: c.field, form: c.form }, root);
  return root;
}
