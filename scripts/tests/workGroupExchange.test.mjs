import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { exchangeDesk } from "./helpers/groupExchange.mjs";
import { assertDocumentationReference } from "./helpers/documentation-navigation.mjs";

const hash = s => createHash("sha256").update(s).digest("hex");
const note = "会议纪要\n周三带两套校样。";
const member = () => ({ actor: hash(randomUUID()), alias: "Lin", term: randomUUID() });

// Unit double for one local signed client. Real host receipts are exercised separately.
function group() {
  const me = member(), other = member();
  const room = { group: randomUUID(), name: "Minutes", owner: me.term, me: me.term, audience: 2,
    members: [me, other], messages: [], delivery_paused: false };
  const post = (text = note, sender = me, on_behalf = null) => {
    const message = randomUUID();
    room.messages.push({ message, sender, on_behalf, text, at: 100 });
    return message;
  };
  const writes = [], checks = [], receipts = new Map(), pending = new Map();
  const client = {
    authority: randomUUID(), actor: me.actor,
    async open(id) { assert.equal(id, room.group); return structuredClone(room); },
    pending: () => [...pending.values()],
    async check(check) {
      checks.push(check);
      if (receipts.get(check.operation) !== check.digest) return "unknown";
      pending.delete(check.operation);
      return "committed";
    },
    async change(command) {
      const { operation, term, group, audience, action } = command;
      assert.equal(group, room.group);
      assert.equal(term, room.me);
      assert.equal(audience, room.audience);
      assert.equal(command.kind, "change");
      assert.deepEqual(action, { type: "post", text: action.text, mandate: null });
      assert.ok(!receipts.has(operation));
      writes.push(command);
      const digest = hash(JSON.stringify(command));
      pending.set(operation, { operation, digest });
      if (client.lost === "before") throw new Error("unknown");
      receipts.set(operation, digest);
      room.messages.push({ message: operation, sender: me, on_behalf: null, text: action.text, at: 101 });
      if (client.lost === "after") throw new Error("unknown");
      pending.delete(operation);
      return { operation, digest, result: "committed" };
    },
  };
  const desk = () => exchangeDesk(client, room.group);
  return { me, other, client, room, writes, checks, receipts, pending, post, desk };
}

async function pair() {
  const a = group(), b = group(), left = a.desk(), right = b.desk();
  const from = await left.scope(), to = await right.scope();
  const id = a.post();
  const notice = await left.select(from, to, id);
  const accept = async () => right.accept(await right.review(to, from, structuredClone(notice)));
  const share = async () => {
    const parcel = await left.release(await right.ready());
    if (parcel) left.confirm(await right.record(parcel));
  };
  return { a, b, left, right, from, to, id, notice, accept, share };
}

test("only a jointly selected owner post crosses, as a new attributed local quotation", async () => {
  const { a, b, left, right, notice, accept, share } = await pair();
  const secret = "private note";
  a.post(secret);
  b.post(secret);
  assert.ok(!JSON.stringify(notice).includes(note.split("\n")[0]));
  await assert.rejects(right.ready(), /approval/);
  await accept();
  const ready = await right.ready();
  assert.ok(!JSON.stringify(ready).includes(secret));
  const packet = await left.release(ready);
  assert.deepEqual(Object.keys(packet).sort(), ["tag", "text"]);
  assert.equal(packet.text, note);
  const reply = await right.record(packet);
  left.confirm(reply);
  assert.equal(left.state, "confirmed");
  assert.equal(b.writes.length, 1);
  assert.equal(b.room.messages.at(-1).sender.actor, b.me.actor);
  assert.ok(b.writes[0].action.text.endsWith("\n" + note));
  for (const value of [a.other.actor, a.me.actor, b.other.actor, b.me.actor, secret, "Lin"]) {
    assert.ok(!JSON.stringify([notice, ready, packet, reply]).includes(value));
  }
  await share();
  assert.equal(b.writes.length, 1);
  assert.equal(a.writes.length, 0);
});

test("same names, other authority, wrong group, expired term and a changed roster cannot stand in for consent", async () => {
  for (const field of ["authority", "group", "term", "audience", "roster"]) {
    const { right, from, to, notice } = await pair();
    const wrong = { ...from, [field]: field === "audience" ? 3 : field === "roster" ? hash("x") : randomUUID() };
    await assert.rejects(right.review(to, wrong, notice), /scope/);
    await assert.rejects(right.ready(), /approval/);
  }
  const { a, b, left, right, from, to, id, notice } = await pair();
  await assert.rejects(left.select(from, from, id), /scope/);
  await assert.rejects(right.review(to, from, { ...notice, body: note }), /scope/);
  await assert.rejects(right.review(to, from, { ...notice, sender: a.other.actor }), /scope/);
  assert.equal(b.writes.length, 0);
});

test("membership is not ownership, delegated posts, someone else's notes and received quotations stay local", async () => {
  const { a, b, left, right, from, to, accept, share } = await pair();
  await accept();
  await share();
  for (const id of [a.post(note, a.me, a.other), a.post(note, a.other), randomUUID()]) {
    await assert.rejects(left.select(from, to, id), /selection/);
  }
  await assert.rejects(right.select(to, from, b.room.messages.at(-1).message), /selection/);
  a.room.owner = a.other.term;
  await assert.rejects(left.scope(), /owner/);
});

test("withdrawal on either side, including after readiness, invalidates the old exchange", async () => {
  for (const side of ["source", "destination"]) {
    const { b, left, right, accept } = await pair();
    await accept();
    const ready = await right.ready();
    if (side === "source") {
      left.withdraw();
      await assert.rejects(left.release(ready), /approval/);
    } else {
      const payload = await left.release(ready);
      right.withdraw();
      await assert.rejects(right.record(payload), /approval/);
      await assert.rejects(accept(), /withdrawn/);
    }
    assert.equal(b.writes.length, 0);
  }
});

test("both desks recheck pinned scope at the body boundary, even if the visible aliases did not change", async () => {
  for (const side of ["source", "destination"]) {
    for (const change of [
      g => g.room.audience++,
      g => { g.room.members[1].term = randomUUID(); },
      g => { g.room.members[1].actor = hash("replacement"); },
      g => { g.client.authority = randomUUID(); },
      g => { g.room.delivery_paused = true; },
    ]) {
      const { a, b, left, right, accept } = await pair();
      await accept();
      const ready = await right.ready();
      change(side === "source" ? a : b);
      await assert.rejects(async () => right.record(await left.release(ready)), /scope|owner/);
      assert.equal(b.writes.length, 0);
    }
  }
});

test("unrelated readiness, changed text, extra fields and an unbound acknowledgement cannot commit", async () => {
  const { left, right, b, accept } = await pair();
  await accept();
  const ready = await right.ready();
  await assert.rejects(left.release({ ...ready, tag: hash("wrong") }), /frame/);
  const packet = await left.release(ready);
  for (const altered of [{ ...packet, text: "different" }, { ...packet, action: "join" },
    { ...packet, tag: hash("other") }]) {
    await assert.rejects(right.record(altered), /frame/);
  }
  assert.throws(() => left.confirm({ ...ready, tag: hash("other") }), /frame/);
  assert.notEqual(left.state, "confirmed");
  assert.equal(b.writes.length, 0);
});

test("losing an acknowledgement after commit needs one exact readback, never another post or body", async () => {
  const { left, right, b, accept, share, from, to, notice } = await pair();
  await accept();
  b.client.lost = "after";
  await assert.rejects(share(), /unknown/);
  assert.equal(left.state, "unknown");
  const reopened = b.desk();
  await reopened.accept(await reopened.review(to, from, notice));
  assert.equal(await left.release(await reopened.ready()), null);
  assert.equal(left.state, "confirmed");
  assert.equal(b.pending.size, 0);
  assert.equal(b.checks.length, 1);
  assert.equal(b.writes.length, 1);
  await assert.rejects(right.record({}), /frame|approval/);
});

test("a missing outcome stays unknown, even when a new desk has the pending operation", async () => {
  const { left, b, from, to, notice, accept, share } = await pair();
  await accept();
  b.client.lost = "before";
  await assert.rejects(share(), /unknown/);
  const reopened = b.desk();
  await reopened.accept(await reopened.review(to, from, notice));
  await assert.rejects(reopened.ready(), /unknown/);
  assert.equal(left.state, "unknown");
  assert.equal(b.writes.length, 1);
  assert.equal(b.pending.size, 1);
});

test("a receipt overtaking the room read must be corroborated by a fresh view of the same quotation", async () => {
  for (const visible of [true, false]) {
    const { left, right, b, accept, share } = await pair();
    await accept();
    b.client.lost = "after";
    await assert.rejects(share(), /unknown/);
    const open = b.client.open;
    let reads = 0;
    b.client.open = async id => {
      const snapshot = await open(id);
      if (++reads === 1 || !visible) snapshot.messages = [];
      return snapshot;
    };
    if (visible) {
      assert.equal(await left.release(await right.ready()), null);
      assert.equal(left.state, "confirmed");
    } else {
      await assert.rejects(right.ready(), /unknown/);
      assert.equal(left.state, "unknown");
    }
    assert.equal(reads, 2);
    assert.equal(b.writes.length, 1);
    assert.equal(b.checks.length, 1);
  }
});

test("a reused operation with different bytes, author or receipt cannot count as delivered", async () => {
  for (const change of [
    b => { b.room.messages[0].text += "changed"; },
    b => { b.room.messages[0].sender = b.other; },
    b => { b.room.messages[0].on_behalf = b.other; },
    b => b.receipts.clear(),
  ]) {
    const { b, right, accept, share } = await pair();
    await accept();
    await share();
    change(b);
    await assert.rejects(right.ready(), /conflict|unknown/);
    assert.equal(b.writes.length, 1);
  }
});

test("same bytes are distinct selections, but reselecting an already transferred original is idempotent", async () => {
  const { a, b, left, right, from, to, id, accept, share } = await pair();
  await accept();
  await share();
  for (const next of [id, a.post(note)]) {
    const ticket = await left.select(from, to, next);
    await right.accept(await right.review(to, from, ticket));
    await share();
  }
  assert.equal(b.writes.length, 2);
  assert.notEqual(b.writes[0].operation, b.writes[1].operation);
});

test("a late receipt or a response to an abandoned read cannot authorize the replacement selection", async () => {
  const { a, b, left, right, from, to, accept } = await pair();
  await accept();
  const ack = await right.record(await left.release(await right.ready()));
  await left.select(from, to, a.post());
  assert.throws(() => left.confirm(ack), /frame|approval/);
  assert.notEqual(left.state, "confirmed");
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  const open = b.client.open;
  b.client.open = async id => { started.resolve(); await gate.promise; return open(id); };
  const reading = right.ready();
  await started.promise;
  right.withdraw();
  gate.resolve();
  await assert.rejects(reading, /approval/);
});

test("the local quotation, including attribution, has a 4096-byte limit without truncation", async () => {
  const { a, b, left, from, to, accept, share } = await pair();
  await accept();
  await share();
  const room = 4096 - Buffer.byteLength(b.writes[0].action.text) + Buffer.byteLength(note);
  const body = "资".repeat(Math.floor(room / 3)) + "x".repeat(room % 3);
  await left.select(from, to, a.post(body));
  await assert.rejects(left.select(from, to, a.post(body + "x")), /selection/);
});

test("receiving a notice is not permission, and an older click cannot accept a replacement", async () => {
  const { a, b, left, right, from, to, notice } = await pair();
  const first = await right.review(to, from, await left.offer());
  assert.equal(first, notice.round);
  await assert.rejects(right.ready(), /approval/);
  await assert.rejects(right.accept(randomUUID()), /approval/);
  const next = await left.select(from, to, a.post("另一次提议"));
  const second = await right.review(to, from, next);
  await assert.rejects(right.accept(first), /withdrawn/);
  await assert.rejects(right.ready(), /approval/);
  right.withdraw();
  await assert.rejects(right.accept(second), /withdrawn/);
  assert.equal(b.writes.length, 0);
});

test("declining or retiring a source invalidates earlier consent before the next fresh link", async () => {
  const { left, right, from, to, notice } = await pair();
  const round = await right.review(to, from, notice);
  right.withdraw();
  await assert.rejects(right.review(to, from, notice), /withdrawn/);
  await assert.rejects(right.accept(round), /withdrawn/);
  left.withdraw();
  await assert.rejects(left.offer(), /approval/);
});

test("a second attempt may not send the body again or approve an in-flight replacement", async () => {
  const { left, right, b, accept } = await pair();
  await accept();
  const ready = await right.ready();
  const packets = await Promise.allSettled([left.release(ready), left.release(ready)]);
  const good = packets.filter(s => s.status === "fulfilled");
  assert.equal(good.length, 1);
  assert.equal(packets.find(s => s.status === "rejected").reason.message, "unknown");
  const packet = good[0].value;
  const writes = await Promise.allSettled([right.record(packet), right.record(packet)]);
  assert.equal(writes.filter(s => s.status === "fulfilled").length, 1);
  assert.equal(b.writes.length, 1);
});

test("withdrawal during signing prevents dispatch; after commit it cannot turn a late reply into fresh consent", async () => {
  for (const after of [false, true]) {
    const { left, right, b, accept } = await pair();
    await accept();
    const started = Promise.withResolvers(), resume = Promise.withResolvers();
    const write = b.client.change;
    b.client.change = async (command, eligible) => {
      const result = after && await write(command);
      started.resolve();
      await resume.promise;
      if (!after && !eligible()) throw new Error("approval");
      return result || write(command);
    };
    const recording = right.record(await left.release(await right.ready()));
    await started.promise;
    right.withdraw();
    resume.resolve();
    await assert.rejects(recording, /approval/);
    assert.equal(right.state, "idle");
    assert.equal(left.state, "unknown");
    assert.equal(b.writes.length, Number(after));
    assert.equal(b.room.messages.length, Number(after));
  }
});

test("an unknown write with no visible post is checked read-only before staying unresolved", async () => {
  const { b, right, accept, share } = await pair();
  await accept();
  b.client.lost = "before";
  await assert.rejects(share(), /unknown/);
  await assert.rejects(right.ready(), /unknown/);
  assert.deepEqual(b.checks, [...b.pending.values()]);
  assert.equal(b.writes.length, 1);
});

test("scope metadata and selected bytes are snapshots, not references kept across awaits", async () => {
  const { a, left, right, from, to, notice, id } = await pair();
  const mutable = structuredClone(notice), target = structuredClone(to);
  const reading = right.review(target, from, mutable);
  mutable.round = randomUUID();
  target.audience++;
  assert.equal(await reading, notice.round);
  await right.accept(notice.round);
  a.room.messages.find(m => m.message === id).text = "edited";
  await assert.rejects(left.offer(), /conflict/);
  await assert.rejects(left.release(await right.ready()), /conflict/);
});

test("the two-node experiment is reproducible from both guides and stays outside the shipped group entry", async () => {
  const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");
  for (const [language, fragment] of [["en", "ms06-local-experiment"], ["zh-CN", "ms06-本机演练"]]) {
    const path = language + "/work-groups.md";
    await assertDocumentationReference("docs/" + language + "/development-order.md",
      "docs/" + path + "#" + fragment, { maxDepth: 1 });
    const guide = await read("docs/" + path);
    assert.ok(guide.includes("node scripts/group-demo.mjs --check"));
    assert.equal(await read("frontend/public/course/" + path), guide);
  }
  for (const path of ["groups/assets.rs", "groups/http.rs", "session_ui/groups/index.html"]) {
    assert.doesNotMatch(await read("engine/src/bin/cyanrex-platform/" + path), /group-demo|groupExchange|stepDemo/);
  }
});
