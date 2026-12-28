import assert from "node:assert/strict";
import test from "node:test";
import { click, confirm, invite, joinRoom, open, personAction, post } from "./helpers/groupPages.mjs";
import { groupPeer, reconcile } from "./helpers/groupLink.mjs";
import { messages, offer, quote, team } from "./helpers/groupTeam.mjs";

const name = "纪要校对";
const postsIn = journal => journal.entries.map(item => JSON.parse(item.proof.payload))
  .filter(command => command.action.type === "post");

async function approve(a, b, id) {
  const ticket = await offer(a, b, id);
  await b.peer.accept(ticket);
  return ticket;
}

test("MS06 · separate group hosts, bilateral text only, disconnection, reconciliation, withdrawal and restart",
  { timeout: 120000 }, async t => {
    const a = await team(t, "小岚", name), b = await team(t, "小松", name);
    assert.notEqual(a.host.origin, b.host.origin);
    assert.notEqual(a.scope.authority, b.scope.authority);
    assert.notEqual(a.people[0].actor, b.people[0].actor);
    assert.notEqual(a.peer.pid, b.peer.pid);

    const privateA = "甲组内部 · 校样明细不转发", privateB = "乙组内部 · 场地备忘不转发";
    const a1 = "纪要初稿\n周三上午十点一起核对。", b1 = "收到，双方各带两份校样。";
    await post(a.member, privateA);
    await post(b.member, privateB);
    const first = await a.write(a1);
    const notice = await offer(a, b, first);
    // A real socket with no matching approval must not carry the text.
    await assert.rejects(reconcile(a.peer, b.peer), /approval/);
    assert.equal((await a.peer.stats()).bodies, 0);
    assert.deepEqual(await messages(b.member), [privateB]);
    await b.peer.accept(notice);
    await reconcile(a.peer, b.peer);
    assert.deepEqual(await messages(b.member), [privateB, quote(a, a1)]);
    const byline = b.member.locator("#messages article").last();
    await byline.locator("summary").click();
    assert.deepEqual(await byline.locator("code").allTextContents(), [b.people[0].actor]);
    const answer = await b.write(b1);
    await approve(b, a, answer);
    await reconcile(b.peer, a.peer);
    assert.deepEqual(await messages(a.member), [privateA, a1, quote(b, b1)]);
    t.diagnostic("Two distinct owners and rosters · one-sided request withheld · both signed quotations visible");

    // There is no peer socket between rounds. Both local hosts remain writable.
    const a2 = "周三改在阅览室 <b>东区</b>。", b2 = "离线校订 · 附录排在末尾。";
    const [second, reply] = await Promise.all([a.write(a2), b.write(b2)]);
    const expectedA = [privateA, a1, quote(b, b1), a2];
    const expectedB = [privateB, quote(a, a1), b1, b2];
    assert.deepEqual(await messages(a.member), expectedA);
    assert.deepEqual(await messages(b.member), expectedB);

    await approve(a, b, second);
    const held = (await a.peer.stats()).bodies;
    await b.host.stop();
    await assert.rejects(reconcile(a.peer, b.peer), /unavailable/);
    assert.equal((await a.peer.stats()).bodies, held);
    const whileAway = "对方离线期间的本地记录";
    const whileAwayId = await a.write(whileAway);
    expectedA.push(whileAway);
    assert.deepEqual(await messages(a.member), expectedA);
    await b.host.launch();
    assert.deepEqual(await messages(b.member), expectedB);
    await assert.rejects(reconcile(a.peer, b.peer, "lose-local-reply"), /unknown/);
    assert.equal((await a.peer.stats()).state, "unknown");
    await b.host.stop();
    await b.host.launch();
    const before = await a.peer.stats();
    await reconcile(a.peer, b.peer);
    assert.equal((await a.peer.stats()).bodies, before.bodies);
    assert.equal((await b.peer.stats()).writes, 2);
    assert.equal((await a.peer.stats()).state, "confirmed");
    expectedB.push(quote(a, a2));
    assert.deepEqual(await messages(b.member), expectedB);
    assert.equal(await b.member.locator("#messages .body b").count(), 0);

    await approve(b, a, reply);
    await assert.rejects(reconcile(b.peer, a.peer, "lose-peer-ack"), /link/);
    const sent = await b.peer.stats();
    assert.equal(sent.state, "unknown");
    await reconcile(b.peer, a.peer);
    assert.equal((await b.peer.stats()).bodies, sent.bodies);
    assert.equal((await a.peer.stats()).writes, 2);
    expectedA.push(quote(b, b2));
    assert.deepEqual(await messages(a.member), expectedA);
    t.diagnostic("Both groups worked offline · local reply and peer ACK lost · no second body or second write");

    const canceled = "乙组撤回了接收同意";
    const old = await approve(a, b, await a.write(canceled));
    await b.peer.withdraw();
    await assert.rejects(reconcile(a.peer, b.peer), /approval/);
    await assert.rejects(b.peer.accept(old), /withdrawn/);
    expectedA.push(canceled);
    assert.deepEqual(await messages(b.member), expectedB);

    const recalled = "甲组取消转述，只在本组保存";
    await approve(a, b, await a.write(recalled));
    expectedA.push(recalled);
    await a.peer.withdraw();
    await assert.rejects(reconcile(a.peer, b.peer), /approval/);
    assert.deepEqual(await messages(b.member), expectedB);
    await b.peer.withdraw();

    const blocked = "名单变动前核对的那一条";
    await approve(a, b, await a.write(blocked));
    expectedA.push(blocked);
    await b.owner.click("#tab-people");
    await personAction(b.owner, "小松", "remove");
    await confirm(b.owner);
    await click(b.member, "#refresh");
    await b.member.locator('#status[data-key="denied"]').waitFor();
    await invite(b.owner, b.people[1]);
    await joinRoom(b.member, name, "小松");
    await click(b.owner, "#refresh");
    assert.deepEqual(await messages(b.member), []);
    const count = (await a.peer.stats()).bodies;
    await assert.rejects(reconcile(a.peer, b.peer), /scope/);
    assert.equal((await a.peer.stats()).bodies, count);
    await b.peer.withdraw();
    assert.deepEqual(await messages(b.owner), expectedB);
    assert.deepEqual(await messages(a.member), expectedA);

    b.scope = await b.peer.scope();
    const fresh = "重新核对名单 · 只转述这一条";
    const freshId = await a.write(fresh);
    await approve(a, b, freshId);
    await reconcile(a.peer, b.peer);
    expectedA.push(fresh);
    expectedB.push(quote(a, fresh));
    assert.deepEqual(await messages(b.member), [quote(a, fresh)]);
    t.diagnostic("Receiver withdrew · same member rejoined · old text stayed local · fresh opt-in delivered one new line");

    const next = "校对意见下周再整理。";
    const nextId = await a.write(next);
    expectedA.push(next);
    for (const [side, expected] of [[a, expectedA], [b, expectedB]]) {
      await side.peer.close();
      await side.owner.context().close();
      await side.member.context().close();
      await side.host.stop();
      await side.host.launch();
      const owner = await side.page(0);
      side.reopened = owner;
      await open(owner, name);
      assert.deepEqual(await messages(owner), expected);
      const journal = await side.host.ledger();
      const posts = postsIn(journal);
      assert.deepEqual(posts.map(c => c.action.text), expected);
      assert.equal(new Set(posts.map(c => c.operation)).size, expected.length);
      assert.ok(!JSON.stringify(journal).includes(side === a ? privateB : privateA));
      assert.ok(!JSON.stringify(journal).includes((side === a ? b : a).people[0].actor));
      side.peer = await groupPeer(t, side.host, side.people[0], side.group);
      assert.deepEqual(await side.peer.scope(), side.scope);
    }
    t.diagnostic("Independent cold reopen and journal readback · no foreign membership or unrelated private history");

    // No in-memory grant or delivery cache survived on either side. A new
    // decision about the same original must use the receiver's durable receipt.
    await assert.rejects(reconcile(a.peer, b.peer), /approval/);
    await approve(a, b, freshId);
    await reconcile(a.peer, b.peer);
    assert.equal((await a.peer.stats()).bodies, 0);
    assert.equal((await b.peer.stats()).writes, 0);
    assert.equal((await b.peer.stats()).checks, 1);
    assert.deepEqual(await messages(b.reopened), expectedB);
    assert.deepEqual(await messages(a.reopened), expectedA);
    t.diagnostic("Fresh peer processes · no inherited consent · previous transfer recognized from one original receipt");

    // Change the actual audience *after* the receiving owner has signed.
    // The host must reject the old scope even if both peers already checked it.
    const late = await b.page(2);
    await invite(b.reopened, b.people[2]);
    b.scope = await b.peer.scope();
    assert.equal(b.scope.size, 2);
    await approve(a, b, nextId);
    await assert.rejects(reconcile(a.peer, b.peer, {
      beforeLocalPost: () => joinRoom(late, name, "小禾"),
    }), /^Error: stale$/);
    assert.equal((await b.peer.scope()).size, 3);
    assert.equal((await a.peer.stats()).state, "unknown");
    assert.equal((await b.peer.stats()).writes, 1);
    assert.deepEqual(await messages(late), []);
    assert.deepEqual(await messages(b.reopened), expectedB);
    await assert.rejects(reconcile(a.peer, b.peer), /scope/);
    assert.equal((await a.peer.stats()).bodies, 1);
    assert.equal((await b.peer.stats()).writes, 1);
    t.diagnostic("Member joined between signature and local post · host returned stale · no new copy or automatic retry");

    // The selected text has already reached the receiving peer here. Local
    // withdrawal can still prevent publication, but cannot undo transmission.
    await b.peer.withdraw();
    b.scope = await b.peer.scope();
    await approve(a, b, whileAwayId);
    await assert.rejects(reconcile(a.peer, b.peer, { beforeLocalPost: b.peer.withdraw }), /unknown/);
    assert.equal((await b.peer.stats()).state, "idle");
    assert.equal((await a.peer.stats()).bodies, 2);
    assert.equal((await b.peer.stats()).writes, 1);
    assert.deepEqual(await messages(late), []);
    assert.deepEqual(postsIn(await b.host.ledger()).map(c => c.action.text), expectedB);
    t.diagnostic("Local withdrawal after signing · body had crossed · no dispatch to the room or new journal post");
  });
