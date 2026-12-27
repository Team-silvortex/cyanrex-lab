import { block, identity, node, paragraph, short, when } from "./controls.js";
import { hex } from "./projection.js";

export function people({ t, room, actor, change, ask, field, form, button }, root) {
  const me=room.me, owner=room.owner===me;
  if (owner) {
    const valid=recipient=>hex(recipient) && recipient!==actor;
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
