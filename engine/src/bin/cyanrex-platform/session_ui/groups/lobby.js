import { block, node, paragraph, when } from "./controls.js";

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

export function lobby({ t, home, draft, actor, open, ask, change, button, field, form }, root) {
  const groups=block("stack","groups");
  const section=block("card stack");
  const heading=node("h1",t("groups"),null,"groups-title");
  heading.tabIndex=-1;
  section.append(heading,groups);
  if (!home.groups.length) groups.append(paragraph(t(home.can_create?"startGroup":"empty")));
  for (const item of home.groups) {
    const b=button("open",()=>open(item.group),"open-"+item.group,"room-link");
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
    create.open=!home.groups.length || !!draft["group-name"];
    create.append(node("summary",t("create")));
    const f=form("create-group","create",async()=>{
      const name=title.value.trim(),alias=me.value.trim();
      if (!name || !alias) throw new Error("invalid");
      if (await ask("create",[name,alias,actor,t("createHint")])) await change({type:"create",name,alias});
    });
    const title=field(f.form,"name","group-name"),me=field(f.form,"alias","creator-alias");
    checkNames(t,f.submit,[title,128],[me,96]);
    f.form.append(f.submit);
    create.append(f.form);
    root.append(create);
  }
}
