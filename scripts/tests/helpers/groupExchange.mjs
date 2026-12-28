// MS06 experiment only. One desk owns a single local authenticated group client.
// The test fixture pins both public scopes independently of the wire. Nothing
// received over the link can select a room, confer consent or choose an action.
import { createHash, randomUUID } from "node:crypto";
import { hex, id } from "../../../engine/src/bin/cyanrex-platform/session_ui/groups/projection.js";

const hash = input => createHash("sha256").update(JSON.stringify(input)).digest("hex");
const fail = code => { throw new Error(code); };
const exact = (v, fields) => v && typeof v === "object" && !Array.isArray(v)
  && Object.keys(v).sort().join(",") === fields;
const marker = "【跨组转述 · ";
const prefix = scope => marker + scope.group.slice(-8) + "】\n";

function pin(value) {
  if (!exact(value, "audience,authority,group,roster,size,term") || !id(value.authority)
    || !id(value.group) || !id(value.term) || !hex(value.roster)
    || !Number.isSafeInteger(value.audience) || value.audience < 1
    || !Number.isInteger(value.size) || value.size < 1 || value.size > 32) fail("scope");
  const { authority, group, term, audience, roster, size } = value;
  return Object.freeze({ authority, group, term, audience, roster, size });
}

function scopeOf(client, room, group) {
  if (room.group !== group || room.delivery_paused !== false || room.owner !== room.me
    || !room.members.some(m => m.term === room.me && m.actor === client.actor)) fail("owner");
  const members = room.members.map(m => [m.term, m.actor]).sort(([a],[b]) => a.localeCompare(b));
  return pin({ authority: client.authority, group, term: room.me, audience: room.audience,
    roster: hash(members), size: members.length });
}

function eligible(message, client, scope) {
  return message && message.sender.term === scope.term && message.sender.actor === client.actor
    && message.on_behalf === null;
}

function body(text, scope) {
  return typeof text === "string" && text.trim() && !text.startsWith(marker)
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(text)
    && Buffer.byteLength(prefix(scope) + text) <= 4096;
}

// A remote UUID is never itself a local operation. A new handshake for the
// same source post and destination group must find the same durable receipt.
function operation(from, to, message) {
  const s = hash(["ms06.quote.v1", from.authority, from.group, message, to.authority, to.group]);
  return [s.slice(0,8), s.slice(8,12), "8"+s.slice(13,16), "a"+s.slice(17,20), s.slice(20,32)].join("-");
}

function bind(from, to, ticket) {
  if (from.authority === to.authority || !exact(ticket, "digest,from,message,round,to")
    || !id(ticket.message) || !hex(ticket.digest) || !id(ticket.round)
    || ticket.from !== hash(from) || ticket.to !== hash(to)) fail("scope");
  const { round, message, digest } = ticket;
  const notice = Object.freeze({ round, from: hash(from), to: hash(to), message, digest });
  const tag = hash(["ms06.text.v1", notice]);
  return { from, to, notice, tag, operation: operation(from, to, message) };
}

function quotation(plan, text) {
  const { operation, from, to } = plan;
  return { kind: "change", operation, group: to.group, term: to.term, audience: to.audience,
    action: { type: "post", text: prefix(from) + text, mandate: null } };
}

export function exchangeDesk(client, group) {
  let current = null, generation = 0;
  const retired = new Set();
  function withdraw() {
    if (current) retired.add(current.notice.round);
    current = null;
    generation++;
  }
  function active(plan, role) {
    if (!plan || current !== plan || plan.role !== role) fail("approval");
  }
  async function inspect(expected) {
    const room = await client.open(group);
    const scope = scopeOf(client, room, group);
    if (expected && hash(expected) !== hash(scope)) fail("scope");
    return { scope, room };
  }
  function original(room, scope, id) {
    const m = room.messages.find(p => p.message === id);
    if (!eligible(m, client, scope) || !body(m.text, scope)) fail("selection");
    return m.text;
  }

  async function select(local, remote, message) {
    withdraw();
    const version = generation;
    const from = pin(local), to = pin(remote);
    const { room } = await inspect(from);
    if (generation !== version) fail("approval");
    const text = original(room, from, message);
    const plan = bind(from, to, { round: randomUUID(), from: hash(from), to: hash(to), message, digest: hash(text) });
    current = { ...plan, role: "send", state: "selected", receipt: hash(quotation(plan, text)) };
    return plan.notice;
  }

  async function selectedText(plan) {
    active(plan, "send");
    const { room } = await inspect(plan.from);
    active(plan, "send");
    const text = original(room, plan.from, plan.notice.message);
    if (hash(text) !== plan.notice.digest) fail("conflict");
    return text;
  }

  async function offer() {
    const plan = current;
    await selectedText(plan);
    active(plan, "send");
    return plan.notice;
  }

  async function review(local, remote, notice) {
    const version = generation;
    const plan = bind(pin(remote), pin(local), notice);
    if (retired.has(plan.notice.round)) fail("withdrawn");
    await inspect(plan.to);
    if (generation !== version) fail("approval");
    if (current?.notice.round === plan.notice.round) {
      if (current.tag !== plan.tag || current.role !== "receive") fail("conflict");
    } else {
      if (current && ["unknown", "checking", "accepted", "ready", "selected"].includes(current.state)) fail("approval");
      withdraw();
      current = { ...plan, role: "receive", state: "proposed" };
    }
    return plan.notice.round;
  }

  async function accept(round) {
    if (retired.has(round)) fail("withdrawn");
    const plan = current;
    active(plan, "receive");
    if (plan.state !== "proposed" || plan.notice.round !== round) fail("approval");
    await inspect(plan.to);
    active(plan, "receive");
    plan.state = "accepted";
  }

  async function receipt(plan, room) {
    const find = room => room.messages.find(item => item.message === plan.operation);
    let m = find(room), checked = false;
    const pending = (await client.pending()).find(check => check.operation === plan.operation);
    active(plan, "receive");
    if (!m && pending) {
      // A commit may have crossed the read. Only the original local check
      // can establish it. Even then require a fresh matching room projection.
      plan.state = "unknown";
      checked = await client.check(pending) === "committed";
      active(plan, "receive");
      if (!checked) fail("unknown");
      m = find((await inspect(plan.to)).room);
      active(plan, "receive");
    }
    if (!m) {
      if (pending || plan.state === "unknown" || plan.state === "confirmed") fail("unknown");
      return null;
    }
    const label = prefix(plan.from);
    const text = m.text.slice(label.length);
    if (!eligible(m, client, plan.to) || !m.text.startsWith(label) || !body(text, plan.from)
      || hash(text) !== plan.notice.digest) fail("conflict");
    const digest = hash(quotation(plan, text));
    if (pending && pending.digest !== digest) fail("conflict");
    const status = checked || await client.check({ operation: plan.operation, digest }) === "committed";
    active(plan, "receive");
    if (!status) fail("unknown");
    plan.state = "confirmed";
    return { tag: plan.tag, receipt: digest };
  }

  async function ready() {
    const plan = current;
    active(plan, "receive");
    if (plan.state === "proposed" || plan.state === "checking") fail("approval");
    const { room } = await inspect(plan.to);
    active(plan, "receive");
    const present = await receipt(plan, room);
    active(plan, "receive");
    if (present) return present;
    if (plan.state !== "accepted" && plan.state !== "ready") fail("unknown");
    plan.state = "ready";
    return { tag: plan.tag };
  }

  function confirm(reply) {
    const plan = current;
    active(plan, "send");
    if (!exact(reply, "receipt,tag") || reply.tag !== plan.tag || reply.receipt !== plan.receipt) fail("frame");
    plan.state = "confirmed";
  }

  async function release(frame) {
    const plan = current;
    active(plan, "send");
    if (frame?.tag !== plan.tag) fail("frame");
    const text = await selectedText(plan);
    active(plan, "send");
    if (exact(frame, "receipt,tag")) {
      confirm(frame);
      return null;
    }
    if (!exact(frame, "tag")) fail("frame");
    if (plan.state !== "selected") fail("unknown");
    plan.state = "unknown";
    return { tag: plan.tag, text };
  }

  async function record(frame) {
    const plan = current;
    active(plan, "receive");
    if (plan.state !== "ready" || !exact(frame, "tag,text") || frame.tag !== plan.tag
      || !body(frame.text, plan.from) || hash(frame.text) !== plan.notice.digest) fail("frame");
    const command = quotation(plan, frame.text);
    plan.state = "checking";
    const { room } = await inspect(plan.to);
    active(plan, "receive");
    const present = await receipt(plan, room);
    active(plan, "receive");
    if (present) return present;
    // One attempt. The local client persists the operation and digest before
    // dispatch. A lost reply is reconciled from the original signed write.
    plan.state = "unknown";
    const result = await client.change(command, () => current === plan);
    active(plan, "receive");
    if (result.operation !== plan.operation || result.digest !== hash(command)
      || result.result !== "committed") fail("unknown");
    const reopened = await inspect(plan.to);
    active(plan, "receive");
    return await receipt(plan, reopened.room) || fail("unknown");
  }

  return Object.freeze({
    async scope() { return (await inspect()).scope; },
    get state() { return current?.state || "idle"; },
    select, offer, review, accept, withdraw, ready, release, record, confirm,
  });
}
