import { block, identity, node, paragraph, short, when } from "./controls.js";

function download(raw) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([raw], {type:"application/json"}));
  a.download = "cyanrex-group-v" + JSON.parse(raw).revision + ".json";
  try { a.click(); }
  finally { setTimeout(()=>URL.revokeObjectURL(a.href),30000); }
}

function body(copy) {
  return [
    node("strong",copy.filename+" · v"+copy.revision),
    node("pre",copy.text,"preview"),
    node("code","SHA-256 · "+copy.checksum,"muted"),
  ];
}

function checkedCopies(room,checks,id) {
  const rows=block("stack",id);
  for (const check of checks) {
    const item=room.archives.find(a=>a.archive===check.archive);
    rows.append(paragraph(item.filename+" · v"+item.revision+" · "+when(check.at)),
      node("code",check.checksum));
  }
  return rows;
}

function previousTransfer({ room, t }, root) {
  const receipt=room.handover;
  if (!receipt) return;
  const detail=node("details",null,"inset","last-transfer");
  const owner=room.members.find(m=>m.term===receipt.accepted_by);
  detail.append(node("summary",t("lastTransfer")+" · "+when(receipt.at)),
    paragraph(identity(receipt.previous)+" → "+identity(owner)),
    node("code",receipt.operation),
    checkedCopies(room,receipt.checks,"accepted-copies"));
  root.append(detail);
}

function transfer(c,root,checked) {
  const { room, t, button, ask, change } = c;
  const {offer,archives}=room;
  if (!offer) return;
  const handover=block("notice stack","handover");
  const target=room.members.find(m=>m.term===offer.target);
  const from=room.members.find(m=>m.term===room.owner);
  const parties=[t("owner")+" · "+identity(from),t("nominee")+" · "+identity(target)];
  const receiver=offer.target===room.me;
  const complete=checked.size===archives.length;
  const hint=receiver ? (complete?"acceptHint":"verifyHint") : (complete?"verifiedAll":"offered");
  handover.append(node("strong",t("handover")),paragraph(parties[receiver?0:1]),
    paragraph(t("until")+" "+when(offer.expires)),paragraph(t(hint)));
  const receipts=checkedCopies(room,offer.checks,"trial-receipts");
  receipts.prepend(node("strong",t("checked")+" · "+checked.size+" / "+archives.length));
  handover.append(receipts);
  if (receiver) {
    const verified=archives.filter(a=>checked.has(a.archive)).map(a=>({archive:a.archive,checksum:checked.get(a.archive)}));
    const accept=button("accept",async()=>{
      if (verified.length !== archives.length) throw new Error("invalid");
      if (await ask("accept",[room.name,...parties,t("acceptHint"),t("archive")+" · "+verified.length,
        ...archives.map(a=>a.filename+" · v"+a.revision+" · "+checked.get(a.archive))])) {
        await change({type:"accept",offer:offer.offer,verified});
      }
    },"accept","primary");
    accept.disabled=!complete;
    handover.append(accept);
  }
  handover.append(button("cancelOffer",async()=>{
    if (await ask("cancelOffer",[room.name,...parties],{danger:true})) await change({type:"cancel_offer",offer:offer.offer});
  }));
  root.append(handover);
}

export function archives(c,root) {
  const { t, room, readArchive, copies, change, ask, field, form, button, active } = c;
  const checked=new Map((room.offer?.checks || []).map(check=>[check.archive,check.checksum]));
  transfer(c,root,checked);
  previousTransfer(c,root);
  const documents=block("stack","documents");
  for (const item of room.archives) {
    const row=node("article",null,"person");
    const label=block();
    label.append(node("strong",item.filename+" · v"+item.revision),
      node("span",short(item.by)+" · "+item.bytes+" B · "+when(item.at),"muted"));
    const read=button("read",async()=>{
      const {copy,trial}=await readArchive(item.archive);
      const raw=await copies.verify(copy,item);
      active();
      const save=node("button",t("saveCopy"),null,"save-copy");
      save.type="button";
      save.onclick=()=>download(raw);
      const needsCheck=room.offer?.target===room.me && !checked.has(item.archive);
      if (needsCheck && !trial) throw new Error("stale");
      const yes=await ask("read",[room.name,identity(item.by),...body(copy),save],
        {confirm:needsCheck?"checkCopy":"done"});
      if (yes && needsCheck) await change({type:"attest",offer:room.offer.offer,archive:item.archive,
        checksum:copy.checksum,trial});
    },"read-"+item.archive,"",item.filename+" · v"+item.revision+" · "+short(item.by));
    if (checked.has(item.archive)) {
      read.textContent+=" ✓";
      read.setAttribute("aria-label",read.getAttribute("aria-label")+" · "+t("checked"));
    }
    row.append(label,read);
    documents.append(row);
  }
  if (!room.archives.length) documents.append(paragraph(t("noArchive")));
  root.append(documents);
  if (room.delivery_paused) {
    root.append(paragraph(t("paused")));
    return;
  }
  const f=form("preview-delivery","preview",async()=>{
    let copy;
    try { copy=await copies.readFile(input.files[0]); } catch { throw new Error("invalid"); }
    active();
    // The preview owns this single copy. A second delivery always needs a new choice.
    input.value="";
    const me=room.members.find(m=>m.term===room.me);
    const recipients=node("details",null,"inset");
    recipients.append(node("summary",t("visible")+" · "+room.members.length));
    for (const member of room.members) recipients.append(paragraph(identity(member)));
    if (await ask("deliver",[room.name,identity(me),recipients,
      t("deliveryHint"),...body(copy)])) await change({type:"deliver",copy});
  });
  f.form.className="inset";
  f.form.append(paragraph(t("source")));
  const input=field(f.form,"copy","delivery-file",{file:true});
  f.form.append(f.submit);
  root.append(f.form);
}
