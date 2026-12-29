// Presentation only. One existing original goes through the signed group client.
// A preview never enters the composer cache, a file input or browser storage.
import { block, messageCode, node, paragraph, when } from "./controls.js";

export const phaseLabel=Object.freeze({
  idle:"linkIdle",  starting:"linkStarting",  listening:"linkListening",
  ready:"linkReady",  offered:"linkOffered",  requested:"linkRequested",
  accepted:"linkAccepted",  approved:"linkApproved",  sent:"linkSent",
  sending:"linkSending",  receiving:"linkReceiving",
  preview:"linkPreview",  posted:"linkPosted",  confirmed:"linkConfirmed",
  declined:"linkDeclined",  checking:"linkChecking",  unknown:"linkUnknown",
  interrupted:"linkInterrupted",  unpaired:"linkUnpaired",  setup:"linkSetup",
  busy:"linkBusy",
});
const choosePhases=["ready","declined","confirmed","posted","unknown"];

function identifiers(t,link) {
  const rows=[
    ["linkNode",link.peer_node],["linkAuthority",link.peer_authority],
    ["groupId",link.peer_group],["owner",link.peer_owner],
  ];
  if (link.peer) rows.push(["linkAudience",link.peer.size],["linkRoster",link.peer.audience]);
  return rows.map(([key,value])=>t(key)+" · "+value);
}

// Keep the direction and audience visible. Subsequent decisions retain the
// complete IDs in an expandable block after the initial full comparison.
function counterpart(t,link) {
  return t("linkPartner")+" · "+link.label+" · "+link.peer_group.slice(-8)+
    (link.peer?" · "+t("linkAudience")+" "+link.peer.size:"");
}

function evidence(t,link) {
  const details=node("details");
  details.append(node("summary",t("linkDetails")));
  for (const line of identifiers(t,link)) details.append(paragraph(line,"inset mono"));
  return details;
}

function actions(c,root) {
  const {link,room,ask,t,step,button}=c;
  const {phase,note,version}=link;
  const area=block("actions link-actions");
  const review=(key,type,extra,primary=false)=>{
    area.append(button(key,async()=>{
      const {details=[],message}=extra();
      const ids=type==="start" ? identifiers(t,link) : [evidence(t,link)];
      if (await ask(key,[room.name,counterpart(t,link),...details,...ids],{danger:type==="decline"})) {
        await step({type,version,...(message?{message}:{})});
      }
    },"link-"+type,primary?"primary":""));
  };
  // A local certificate or interface may return while this host is running.
  // A new click still needs full confirmation and fresh checks on both hosts.
  if (["idle","interrupted","setup"].includes(phase)) {
    review(link.role==="listen"?"linkWait":"linkConnect","start",()=>({
      details:[t("linkStartHint"),t("linkLocal")+" · "+link.local_node],
    }),true);
  } else if (choosePhases.includes(phase)) {
    const options=room.messages.filter(p=>p.sender.term===room.me && !p.on_behalf && !p.source).reverse();
    if (options.length) {
      const label=node("label",t("linkSelect"),"stack");
      const select=node("select",null,null,"link-select");
      for (const item of options) {
        const clip=Array.from(item.text.trim().replace(/\s+/gu," "));
        const option=node("option",clip.slice(0,52).join("")+(clip.length>52?"…":"")+
          " · "+when(item.at)+" · "+item.message.slice(-8));
        option.value=item.message;
        option.selected=c.pick===item.message;
        select.append(option);
      }
      const hint=node("span",null,"muted","link-selection");
      select.setAttribute("aria-describedby",hint.id);
      label.append(select);
      root.append(label,hint);
      const describe=()=>{
        const item=options.find(row=>row.message===select.value);
        if (item) {
          c.choose(item.message);
          hint.replaceChildren(when(item.at)+" · "+t("localMessageId")+" · ",messageCode(item.message));
        }
      };
      select.onchange=describe;
      describe();
      const selection=key=>{
        const p=options.find(row=>row.message===select.value);
        if (!p) throw new Error("stale");
        c.choose(p.message);
        return {message:p.message,details:[t(key),p.text,t("linkOriginal")+" · "+p.message]};
      };
      review("linkOffer","offer",()=>selection("linkMetaHint"),true);
      review("linkLookup","lookup",()=>selection("linkLookupHint"));
    } else root.append(paragraph(t("linkEmpty")));
  } else if (phase==="approved") {
    const original=room.messages.find(p=>p.message===note.message && !p.source && !p.on_behalf && p.sender.term===room.me);
    if (original) review("linkSend","send",()=>({
      details:[t("linkSendHint"),original.text,t("linkOriginal")+" · "+note.message],
    }),true);
  } else if (["requested","accepted","receiving","preview"].includes(phase)) {
    const meta=()=>({details:[t("linkOriginal")+" · "+note.message,note.bytes+" B · "+note.digest]});
    if (phase==="requested") review("linkAllow","allow",meta,true);
    if (phase==="preview") {
      const copy=node("p",link.text,"preview inset","link-preview");
      copy.dir="auto";
      root.append(copy);
      area.append(button("linkPublish",async()=>{
        const members=node("details");
        members.append(node("summary",t("visible")+" · "+room.members.length));
        for (const m of room.members) members.append(paragraph(m.alias+" · "+m.actor,"inset"));
        if (await ask("linkPublish",[room.name,t("linkPostHint"),link.text,members,counterpart(t,link),
          ...meta().details,evidence(t,link)])) {
          await c.publish({type:"quote",text:link.text,version,
            source:{authority:link.peer_authority,group:link.peer_group,message:note.message}});
        }
      },"link-publish","primary"));
    }
    review(phase==="requested"?"linkDecline":"linkWithdraw","decline",meta);
  }
  if (area.children.length) root.append(area);
}

export function exchangePanel(c,root) {
  const {link,t,ask,step,button}=c;
  const {phase,peer,note,operation}=link;
  const header=block("stack link-head");
  const title=block("row");
  title.append(node("h2",link.label+" · "+link.peer_node.slice(-8)));
  if (peer) title.append(node("span",t("linkAudience")+" · "+peer.size,"muted"));
  const status=node("p",t(phaseLabel[phase]),["interrupted","setup","unpaired"].includes(phase)?"danger":null,"exchange-state");
  status.tabIndex=-1;
  status.dataset.phase=phase;
  header.append(title,status);
  // A receipt still names the previous original if the selection changes.
  if (note) {
    const caption=t("linkOriginal")+" · "+note.message.slice(-8)+" · "+note.bytes+" B";
    header.append(node("p",caption,"muted","link-note"));
    status.setAttribute("aria-describedby","link-note");
  }
  root.append(header);
  actions(c,root);
  const footer=block("row link-footer");
  const details=node("details",null,"","link-details");
  details.append(node("summary",t("linkDetails"),null,"link-details-title"));
  const lines=identifiers(t,link);
  lines.push(t("linkLocal")+" · "+link.local_node,t("linkRevision")+" · "+link.revision);
  for (const line of lines) details.append(paragraph(line,"mono"));
  function reference(key,value) {
    const line=paragraph(t(key)+" · ","mono");
    line.append(messageCode(value));
    details.append(line);
  }
  if (note) {
    reference("linkOriginal",note.message);
    details.append(paragraph(note.digest,"mono"));
  }
  if (operation) reference("linkReceipt",operation);
  footer.append(details);
  if (link.connection) {
    footer.append(button("linkEnd",async()=>{
      if (await ask("linkEnd",[c.room.name,counterpart(t,link),t("linkEndHint"),evidence(t,link)],{danger:true,disconnect:true})) {
        await step({type:"end",connection:link.connection});
      }
    },"link-end","danger"));
  }
  root.append(footer);
}
