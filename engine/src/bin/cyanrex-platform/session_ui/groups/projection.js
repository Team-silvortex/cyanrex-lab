// Validate the UI's references before replacing a live view. The host remains
// responsible for enforcing access on every read, post and change of membership.
const encoder = new TextEncoder();
const label = (s,limit) => typeof s==="string" && s.length>0 && s.length<=limit && encoder.encode(s).length<=limit;
const time = n => Number.isSafeInteger(n) && n>=0 && n<=8640000000000;
const list = (entries,max) => Array.isArray(entries) && entries.length<=max;
const unique = (entries,field) => new Set(entries.map(item=>item[field])).size===entries.length;
export const id = value => typeof value === "string" && value.length === 36 &&
  /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value) && /[1-9a-f]/.test(value);
export const hex = value => typeof value === "string" && value.length === 64 && !/[^a-f0-9]/.test(value);
const source = s => id(s?.authority) && id(s.group) && id(s.message) && Object.keys(s).length===3;
const member = m => id(m?.term) && hex(m.actor) && label(m.alias,96);
export function validMessages(list,previous=[]) {
  if (!Array.isArray(list) || list.length+previous.length>512) return false;
  const seen=new Set(previous.map(p=>p.message));
  for (const p of list) {
    if (!id(p?.message) || seen.has(p.message) || !member(p.sender)
      || !(p.on_behalf===null || member(p.on_behalf))
      || ("source" in p && (p.on_behalf!==null || !source(p.source)))
      || typeof p.text!=="string" || !p.text.trim() || encoder.encode(p.text).length>4096
      || !time(p.at)) return false;
    seen.add(p.message);
  }
  return true;
}

const closedPhases=["idle","starting","listening","interrupted","unpaired","setup"];
const notePhases=["offered","requested","accepted","approved","sending","receiving","sent","preview","posted","confirmed","declined","checking","unknown"];
export function validLink(data,room,actor,authority) {
  if (!room.exchange || room.owner!==room.me || room.delivery_paused || data.group!==room.group
    || data.owner!==actor || !hex(data.local_node) || !hex(data.peer_node) || data.local_node===data.peer_node
    || !id(data.peer_authority) || data.peer_authority===authority || !id(data.peer_group) || !hex(data.peer_owner)
    || !label(data.label,128) || !Number.isSafeInteger(data.protocol) || data.protocol<1 || data.protocol>65535
    || !Number.isSafeInteger(data.revision) || data.revision<1 || !id(data.version)
    || !["connect","listen"].includes(data.role)) return false;
  const {phase,peer,note,text,operation}=data;
  const active=!["idle","interrupted","unpaired","setup"].includes(phase);
  if (active ? !id(data.connection) : data.connection!==null) return false;
  if (phase==="busy") return ["peer","note","text","operation"].every(k=>!(k in data));
  if (closedPhases.includes(phase)) return (phase!=="listening" || data.role==="listen")
    && peer===null && note===null && text===null && operation===null;
  if (!id(peer?.term) || !Number.isSafeInteger(peer.size) || peer.size<1 || peer.size>32
    || !Number.isSafeInteger(peer.audience) || peer.audience<peer.size) return false;
  if (phase==="ready") return note===null && text===null && operation===null;
  if (!notePhases.includes(phase) || !id(note?.message) || !id(note.round) || !hex(note.digest)
    || !Number.isInteger(note.bytes) || note.bytes<1 || note.bytes>4096) return false;
  if (phase==="preview" ? !label(text,4096) || !text.trim() || encoder.encode(text).length!==note.bytes
    : text!==null) return false;
  return ["confirmed","posted"].includes(phase) ? id(operation) : operation===null;
}

export function validHome(data,actor) {
  const {groups,invitations}=data;
  if (data.actor!==actor || typeof data.can_create!=="boolean" || !list(groups,16)
    || !list(invitations,16-groups.length)) return false;
  return groups.every(g=>id(g?.group) && id(g.term) && label(g.name,128) && label(g.alias,96) &&
      typeof g.owner==="boolean")
    && invitations.every(i=>id(i?.group) && id(i.invitation) && label(i.name,128) && label(i.alias,96)
      && hex(i.sender) && time(i.expires))
    && unique(invitations,"invitation") && unique([...groups,...invitations],"group");
}

function validChecks(checks,archives) {
  if (!list(checks,archives.length)) return false;
  const copies=new Set(archives.map(a=>a.archive));
  return checks.every(c=>id(c?.operation) && copies.has(c.archive) && hex(c.checksum) && time(c.at))
    && unique(checks,"archive") && unique(checks,"operation");
}

export function validRoom(data,group,actor) {
  const {me,owner,members,invitations,mandates,archives,offer,handover,delivery_paused:paused}=data;
  if (data.group!==group || !id(group) || !label(data.name,128) || !hex(data.version)
    || ("exchange" in data && (data.exchange!==true || me!==owner || paused))
    || !Number.isSafeInteger(data.audience) || data.audience<1 || !validMessages(data.messages)
    || !list(members,32) || !members.every(member) || !unique(members,"term") || !unique(members,"actor")
    || !members.some(m=>m.term===me && m.actor===actor)) return false;
  const terms=new Set(members.map(m=>m.term));
  if (!terms.has(owner) || !list(invitations,me===owner?32-members.length:0)
    || !invitations.every(i=>id(i?.invitation) && hex(i.recipient) && time(i.expires))
    || !unique(invitations,"invitation") || !unique(invitations,"recipient")) return false;
  if (!list(mandates,32) || !mandates.every(m=>id(m?.mandate) && m.from!==m.to
    && terms.has(m.from) && terms.has(m.to) && (m.from===me || m.to===me))
    || !unique(mandates,"mandate")) return false;
  // Authors can have left. Their names and keys remain part of the archive.
  if (!list(archives,32) || !archives.every(a=>id(a?.archive) && member(a.by) && label(a.filename,512)
    && Number.isSafeInteger(a.bytes) && a.bytes>=0 && a.bytes<=256*1024
    && Number.isSafeInteger(a.revision) && a.revision>0 && time(a.at))
    || !unique(archives,"archive")) return false;
  // Unrelated members only see that delivery is paused during a handover.
  if (typeof paused!=="boolean" || (me===owner && paused!==(offer!==null))) return false;
  if (offer!==null && (!paused || !id(offer?.offer) || !terms.has(offer.target) || offer.target===owner
    || (me!==owner && me!==offer.target) || !time(offer.expires) || !validChecks(offer.checks,archives))) return false;
  return handover===null || (me===owner && handover?.accepted_by===me && member(handover.previous)
    && id(handover.offer) && id(handover.operation) && time(handover.at) && validChecks(handover.checks,archives));
}
