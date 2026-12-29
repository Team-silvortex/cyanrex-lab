// No demo bridge, synthetic network replies or shared browser storage.
// Two normal group pages, independently created owners, real FD04 pairings.
import assert from "node:assert/strict";
import test from "node:test";
import { action, click, confirm, create, fixture, idle, invite, joinRoom, open, personAction, post } from "./helpers/groupPages.mjs";
import { groupPair } from "./helpers/groupPair.mjs";
import { checkAfterRestart, findRecordedQuote } from "./helpers/groupMessageLookup.mjs";

async function setup(t, name, alias, note, hidden) {
  const {host,page,people}=await fixture(t);
  const p=await page(0), m=await page(1);
  await create(p,name);
  await invite(p,people[1]);
  await joinRoom(m,name,alias);
  await click(p,"#refresh");
  await post(m,hidden);
  await post(p,note);
  assert.equal(await p.locator("#tab-exchange").count(),0);
  const ledger=await host.ledger();
  const room=JSON.parse(ledger.entries[0].proof.payload).group;
  const owner=people[0].actor;
  await p.context().close();
  await m.context().close();
  await host.stop();
  return {host,page,people,owner,room,name,note,hidden,authority:ledger.config.authority};
}
async function enter(side, persist=false) {
  await side.host.launch();
  const page=await side.page(0,persist);
  await open(page,side.name);
  const other=await side.page(1);
  await open(other,side.name);
  assert.equal(await other.locator("#tab-exchange").count(),0);
  await click(page,"#tab-exchange");
  await phase(page,"idle");
  return {page,other};
}
async function phase(page, stage) {
  try {
    await page.locator('#exchange-state[data-phase="'+stage+'"]').waitFor({timeout:12000});
    await idle(page);
  } catch {
    const observed=await page.evaluate(()=>{
      const code=document.querySelector("#status")?.dataset.key;
      const state=document.querySelector("#exchange-state")?.dataset.phase;
      return [
        ["invalid","stale","busy","full","unknown","unavailable","denied","changed","proof"].includes(code)?code:"-",
        ["starting","idle","setup","listening","ready","unpaired","busy","interrupted","offered","requested","sent",
          "accepted","approved","declined","preview","unknown","confirmed","posted"].includes(state)?state:"-",
        document.visibilityState,
      ].join("/");
    });
    assert.fail("Expected "+stage+", observed "+observed);
  }
}
async function decide(page,selector,text) {
  await page.locator(selector).click();
  const dialog=page.locator("#confirm");
  await dialog.waitFor();
  if (text) assert.ok((await dialog.textContent()).includes(text));
  await confirm(page);
}
async function connect(a,b) {
  await decide(b,"#link-start");
  await phase(b,"listening");
  await decide(a,"#link-start");
  await Promise.all([phase(a,"ready"),phase(b,"ready")]);
}
async function offer(source,target,note) {
  await decide(source,"#link-offer",note);
  await phase(target,"requested");
  assert.ok(!(await target.locator("#panel-exchange").textContent()).includes(note));
}
async function deliver(source,target,note) {
  await offer(source,target,note);
  await decide(target,"#link-allow");
  await phase(source,"approved");
  assert.ok(!(await target.locator("#panel-exchange").textContent()).includes(note));
  await decide(source,"#link-send",note);
  await phase(target,"preview");
  assert.equal(await target.locator("#link-preview").textContent(),note);
}
async function history(page) {
  await click(page,"#refresh");
  await click(page,"#tab-chat");
  return page.locator("#messages .body").allTextContents();
}
async function close(team,ui) {
  await ui.page.context().close();
  await ui.other.context().close();
  await team.host.stop();
}
function isolated(t) {
  // Drain clients and commands before removing the isolated material. Even a
  // failure in one teardown must not strand the other host or its browser.
  const cleanup = [];
  t.after(async () => {
    const errors = [];
    for (const fn of cleanup.reverse()) {
      try { await fn(); } catch(error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors,"group fixtures failed to close");
  });
  return {after:fn=>cleanup.push(fn),diagnostic:t.diagnostic.bind(t)};
}

test("two ordinary opt-in group entries · mutual text, owner decisions, withdrawal, durable receipts and revocation",
 {timeout:150000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"编辑组","小青","会议纪要 <i>第一版</i>","内部页码不转述");
  const b=await setup(t,"校对组","阿岚","收到，一起核对第一版。","内部校样不转述");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const left=await enter(a),right=await enter(b);
  const x=left.page,y=right.page;
  await connect(x,y);
  for (const p of [x,y]) assert.equal(await p.locator("#link-select option").count(),1);
  await decide(x,"#link-lookup",a.note);
  await phase(x,"unknown");
  await phase(y,"ready");
  await offer(x,y,a.note);
  await decide(y,"#link-decline");
  await phase(x,"declined");
  assert.deepEqual(await history(right.other),[b.hidden,b.note]);
  await deliver(x,y,a.note);
  assert.deepEqual(await history(right.other),[b.hidden,b.note]);
  assert.equal(await y.locator("#link-preview i").count(),0);
  await decide(y,"#link-publish",a.note);
  await phase(x,"confirmed");
  assert.deepEqual(await history(right.other),[b.hidden,b.note,a.note]);
  assert.equal(await right.other.locator("#messages .quotation").count(),1);
  assert.equal(await right.other.locator("#messages [data-action=linkChoose]").count(),0);
  assert.equal(await right.other.locator("#group-contact").count(),0);
  assert.equal(await right.other.locator("#messages .body i").count(),0);
  t.diagnostic("Real paired TLS · refused before content · sender releases exactly one · receiver confirms local publication");
  assert.equal(await y.locator("#link-select option").count(),1,"received notes never enter the forwarding menu");
  await deliver(y,x,b.note);
  await decide(x,"#link-publish",b.note);
  await phase(y,"confirmed");
  assert.deepEqual(await history(left.other),[a.hidden,a.note,b.note]);
  await close(a,left);
  await close(b,right);
  const coldA=await enter(a),coldB=await enter(b);
  await connect(coldA.page,coldB.page);
  await decide(coldA.page,"#link-lookup",a.note);
  await phase(coldA.page,"confirmed");
  assert.deepEqual(await history(coldB.other),[b.hidden,b.note,a.note]);
  const ledger=await b.host.ledger();
  assert.equal(ledger.entries.filter(e=>JSON.parse(e.proof.payload).action.type==="quote").length,1);
  assert.ok(!JSON.stringify(ledger).includes(a.hidden));
  t.diagnostic("Both authorities and pages reopened · read-only reconciliation found the exact original · no duplicate");
  await pair.revoke();
  await phase(coldB.page,"interrupted");
  await phase(coldA.page,"interrupted");
  await decide(coldB.page,"#link-start");
  await phase(coldB.page,"unpaired");
  assert.equal(await coldB.page.locator("#link-start").count(),0);
  await click(coldB.page,"#tab-chat");
  assert.ok((await history(coldB.page)).includes(a.note));
  await post(coldB.other,"本组继续记录");
  assert.ok((await history(coldB.other)).includes("本组继续记录"));
  await close(b,coldB);
  await pair.disable(b);
  await b.host.launch();
  const local=await b.page(0);
  await open(local,b.name);
  assert.equal(await local.locator("#tab-exchange").count(),0);
  assert.deepEqual(await history(local),[b.hidden,b.note,a.note,"本组继续记录"]);
  assert.equal(await local.locator("#messages .quotation").count(),1);
  t.diagnostic("Local revocation closed the link. Existing quotes and local work survived restart without a contact.");
});

// Break the local response only after the normal signed write and its successful
// host reply. Neither side automatically replays the request.
async function loseResponse(page,match) {
  const path="**/platform/groups/request";
  let count=0;
  const handler=async route=>{
    const command=JSON.parse(route.request().postDataJSON().payload);
    if (!match(command)) return route.continue();
    count++;
    const response=await route.fetch({maxRetries:0,maxRedirects:0});
    assert.equal(response.status(),200);
    await response.dispose();
    await route.abort("failed");
  };
  await page.route(path,handler);
  return async()=>{
    await page.unroute(path,handler);
    assert.equal(count,1);
  };
}

test("lost local publication response, exact origin receipts, same text under a new ID and an offline restart",
 {timeout:140000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"周报","岚","确定会议时间","未定草稿");
  const b=await setup(t,"周报","青","回复会议日期","个人日历");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const left=await enter(a), right=await enter(b,true);
  const x=left.page,y=right.page;
  await click(x,"#tab-chat");
  await x.fill("#composer",a.note);
  await click(x,"#post");
  assert.deepEqual(await x.locator("#messages .body").allTextContents(),[a.hidden,a.note,a.note]);
  await x.fill("#composer","不要丢掉草稿");
  await click(x,"#tab-exchange");
  await connect(x,y);
  const options=x.locator("#link-select option");
  assert.equal(await options.count(),2);
  const [newer,older]=await options.evaluateAll(rows=>rows.map(r=>r.value));
  assert.notEqual(newer,older);
  await click(x,"#tab-chat");
  const original=x.locator("#messages article").nth(1);
  assert.equal(await x.locator("#messages [data-action=linkChoose]").count(),2);
  await original.locator("summary").click();
  await click(x,"#choose-"+older);
  await phase(x,"ready");
  assert.equal(await x.inputValue("#link-select"),older);
  await phase(y,"ready");
  await deliver(x,y,a.note);
  const lost=await loseResponse(y,cmd=>cmd.action?.type==="quote");
  await decide(y,"#link-publish",a.note);
  await y.locator('#status[data-key="unknown"]').waitFor();
  await lost();
  await phase(x,"confirmed");
  const op=await y.locator("#pending code").textContent();
  assert.ok((await x.locator("#link-details").textContent()).includes(op));
  assert.deepEqual(await history(right.other),[b.hidden,b.note,a.note]);
  assert.equal(await y.evaluate(()=>localStorage.length),1);
  assert.ok(!await y.evaluate(text=>JSON.stringify(localStorage).includes(text),a.note));
  await close(b,right);
  await phase(x,"interrupted");
  await click(x,"#tab-chat");
  assert.equal(await x.inputValue("#composer"),"不要丢掉草稿");
  await click(x,"#tab-exchange");
  const reopened=await enter(b,true);
  const z=reopened.page;
  assert.equal(await z.locator("#pending code").textContent(),op);
  await action(z.locator("#pending"),"check").click();
  await idle(z);
  await z.locator('#status[data-key="committed"]').waitFor();
  assert.equal(await z.evaluate(()=>localStorage.length),0);
  await findRecordedQuote(z,older,op);
  await connect(x,z);
  assert.equal(await x.inputValue("#link-select"),older);
  await decide(x,"#link-lookup",a.note);
  await phase(x,"confirmed");
  assert.ok((await x.locator("#link-details").textContent()).includes(op));
  await decide(x,"#link-offer",a.note);
  await phase(x,"confirmed");
  assert.equal((await b.host.ledger()).entries.length,6,"one import, no duplicate");
  await x.selectOption("#link-select",newer);
  assert.ok((await x.textContent("#link-note")).includes(older.slice(-8)));
  assert.ok((await x.textContent("#link-selection")).includes(newer.slice(-8)));
  await x.click("#link-details-title");
  assert.deepEqual(await x.locator("#link-details code").allInnerTexts(),[older,op]);
  assert.equal(await x.innerText("#link-selection code"),newer);
  await deliver(x,z,a.note);
  await decide(z,"#link-publish",a.note);
  await phase(x,"confirmed");
  assert.deepEqual(await history(reopened.other),[b.hidden,b.note,a.note,a.note]);
  const quotes=(await b.host.ledger()).entries.map(e=>JSON.parse(e.proof.payload))
    .filter(row=>row.action.type==="quote");
  assert.deepEqual(quotes.map(q=>q.action.source.message),[older,newer]);
  t.diagnostic("Original committed once after response loss. Identical text with a fresh message ID was reviewed separately.");
});

async function holdDecision(page,kind="quote") {
  const path="**/platform/groups/request";
  const captured=Promise.withResolvers();
  let seen=false;
  const handler=async route=>{
    const command=JSON.parse(route.request().postDataJSON().payload);
    if ((command.action?.type||command.step?.type)!==kind) return route.continue();
    assert.equal(seen,false);
    seen=true;
    captured.resolve(route);
  };
  await page.route(path,handler);
  await page.click(kind==="end"?"#link-end":"#link-publish");
  await page.click("#confirm-action");
  // The UI cannot render another decision while the signed write is dispatched.
  await page.locator('#work[aria-busy="true"]').waitFor({state:"attached"});
  const limit=setTimeout(()=>captured.reject(new Error("expected one signed decision")),6000);
  const pending=await captured.promise.finally(()=>clearTimeout(limit));
  return async(accepted=false)=>{
    await pending.continue();
    await idle(page);
    await page.unroute(path,handler);
    if (accepted) await phase(page,"idle");
    else await page.locator('#status[data-key="stale"],#status[data-key="denied"]').waitFor();
    assert.equal(await page.locator("#pending").count(),0);
    assert.equal(await page.locator("#link-preview").count(),0);
  };
}

test("new unlock cannot inherit the preview, disconnect fences a signed publication, readmission never restores consent",
 {timeout:150000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"Planning","Lin","Proposed date","Desk calendar");
  const b=await setup(t,"Copy desk","Ada","Ready for review","Review log");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const left=await enter(a), right=await enter(b);
  const x=left.page, y=right.page;
  const another=await b.page(0);
  await open(another,b.name);
  await connect(x,y);
  await offer(x,y,a.note);
  await decide(y,"#link-allow");
  await phase(x,"approved");
  await decide(y,"#link-decline");
  await phase(x,"declined");
  assert.ok(!(await y.locator("#work").textContent()).includes(a.note));
  await deliver(x,y,a.note);
  await click(another,"#tab-exchange");
  await phase(another,"busy");
  assert.ok(!(await another.locator("#work").textContent()).includes(a.note));
  assert.equal(await another.locator("#link-publish").count(),0);
  const resume=await holdDecision(y);
  await decide(another,"#link-end");
  await phase(another,"idle");
  await phase(x,"interrupted");
  await resume();
  assert.equal((await b.host.ledger()).entries.length,5);
  assert.deepEqual(await history(right.other),[b.hidden,b.note]);
  t.diagnostic("Withdrew before release. Second window saw no private preview. Held signature rejected after disconnect.");
  await open(y,b.name);
  await click(y,"#tab-exchange");
  await connect(x,y);
  await deliver(x,y,a.note);
  const stale=await holdDecision(y);
  await click(another,"#tab-people");
  await personAction(another,"Ada","remove");
  await confirm(another);
  await phase(x,"interrupted");
  await click(right.other,"#refresh");
  await right.other.locator('#status[data-key="denied"]').waitFor();
  await invite(another,b.people[1]);
  await joinRoom(right.other,b.name,"Ada");
  await stale();
  assert.deepEqual(await history(right.other),[]);
  assert.ok(!JSON.stringify(await b.host.ledger()).includes(a.note));
  await open(y,b.name);
  await click(y,"#tab-exchange");
  await connect(x,y);
  await deliver(x,y,a.note);
  await decide(y,"#link-publish",a.note);
  await phase(x,"confirmed");
  assert.deepEqual(await history(right.other),[a.note]);
  t.diagnostic("The same person rejoined under the same alias. Only a fresh exchange produced a visible post.");
});

async function ownerTab(side) {
  await side.host.launch();
  const page=await side.page(0);
  await open(page,side.name);
  const contact=JSON.parse(await page.locator("#group-contact").textContent());
  assert.deepEqual(contact,{peer_authority:side.authority,peer_group:side.room,peer_owner:side.owner});
  await page.locator("#tab-chat").focus();
  await page.keyboard.press("End");
  assert.equal(await page.evaluate(()=>document.activeElement.id),"tab-exchange");
  await page.keyboard.press("Enter");
  await phase(page,"idle");
  return page;
}

test("actual owner pages · small viewport, long review, identical labels and a new group without this contact",
 {timeout:150000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"资料整理","Alice","校样已完成。"+"长段落仅供测试。".repeat(100),"目录结构草稿");
  const b=await setup(t,"资料整理","Bob","索引页已经收到。","内部修订说明");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const x=await ownerTab(a),y=await ownerTab(b);
  await connect(x,y);
  await x.click("#link-offer");
  const review=x.locator("#confirm");
  assert.ok((await review.textContent()).includes(a.note));
  assert.ok((await review.textContent()).includes(b.room));
  const sameView=await x.waitForResponse(r=>{
    if (!r.url().endsWith("/platform/groups/request") || r.status()!==200) return false;
    const cmd=JSON.parse(r.request().postDataJSON().payload);
    return cmd.kind==="exchange" && cmd.step.type==="view";
  });
  assert.equal(sameView.status(),200);
  assert.equal(await review.count(),1);
  await x.keyboard.press("Escape");
  await idle(x);
  assert.equal(await x.evaluate(()=>document.activeElement.id),"link-offer");
  await phase(y,"ready");
  await deliver(x,y,a.note);
  await y.setViewportSize({width:360,height:780});
  await y.evaluate(()=>document.documentElement.style.fontSize="200%");
  for (const locale of ["en","zh-CN","es","ja","ko","zh-Hant"]) {
    await y.selectOption("#language",locale);
    await phase(y,"preview");
    assert.equal(await y.locator("#link-preview").textContent(),a.note);
    assert.ok(await y.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),locale);
    await y.locator("#link-publish").focus();
    await y.keyboard.press("Enter");
    await y.locator("#confirm").waitFor();
    assert.equal(await y.evaluate(()=>document.activeElement.id),"confirm-review");
    assert.ok(await y.evaluate(()=>{
      const modal=document.getElementById("confirm");
      const button=document.getElementById("confirm-action").getBoundingClientRect();
      return modal.scrollWidth<=modal.clientWidth && button.top>=0 && button.bottom<=innerHeight;
    }),locale);
    await y.keyboard.press("Escape");
    await idle(y);
    assert.equal(await y.evaluate(()=>document.activeElement.id),"link-publish");
  }
  await y.click("#link-publish");
  const seen=[];
  const capture=async r=>{
    if (!r.url().endsWith("/platform/groups/request") || r.status()!==200) return;
    const state=(await r.json().catch(()=>null))?.phase;
    if (["preview","interrupted","busy","idle"].includes(state)) seen.push(state);
  };
  y.on("response",capture);
  await decide(x,"#link-end");
  await phase(x,"idle");
  try { await y.locator("#confirm").waitFor({state:"detached"}); }
  catch {
    const visibility=await y.evaluate(()=>document.visibilityState);
    assert.fail("Review did not close, "+visibility+", observed phases "+seen.join(","));
  } finally { y.off("response",capture); }
  await phase(y,"interrupted");
  assert.ok(!(await y.textContent("#work")).includes(a.note));
  assert.equal((await b.host.ledger()).entries.length,5);
  await click(x,"#home");
  await create(x,"另一组");
  assert.equal(await x.locator("#tab-exchange").count(),0);
  t.diagnostic("6 languages at 200% in 360 CSS pixels. A visible review kept its read lease and closed on withdrawal.");
});

test("disconnect belongs to one connection even when a new approval arrives during dispatch",
 {timeout:90000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"Archive","Lane","Assemble the minutes","Notes in progress");
  const b=await setup(t,"Editor","Sky","Review tomorrow","Working notes");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const x=await ownerTab(a),y=await ownerTab(b);
  const other=await a.page(0);
  await open(other,a.name);
  await connect(x,y);
  await offer(x,y,a.note);
  await click(other,"#tab-exchange");
  await phase(other,"busy");
  const end=await holdDecision(other,"end");
  await decide(y,"#link-allow");
  await phase(x,"approved");
  await end(true);
  await phase(x,"idle");
  await phase(y,"interrupted");
  assert.equal((await b.host.ledger()).entries.length,5);
  await connect(x,y);
  await click(other,"#refresh");
  await phase(other,"busy");
  const oldEnd=await holdDecision(other,"end");
  await decide(x,"#link-end");
  await phase(y,"interrupted");
  await connect(x,y);
  await oldEnd(false);
  await decide(x,"#link-lookup",a.note);
  await phase(x,"unknown");
  t.diagnostic("Late disconnect for the same channel took effect. An older channel’s disconnect could not touch its replacement.");
});

test("correct node pins but a mismatched group cannot connect, locking expires the corrected private preview",
 {timeout:120000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"Minutes","Lane","Public library meeting","Personal notes");
  const b=await setup(t,"Minutes","Sky","Agreed on time","Reviewers only");
  await pair.configure(a,{...b,room:crypto.randomUUID()},false);
  await pair.configure(b,a,true);
  const wrong=await ownerTab(a),y=await ownerTab(b);
  await decide(y,"#link-start");
  await phase(y,"listening");
  await decide(wrong,"#link-start");
  await Promise.all([phase(wrong,"interrupted"),phase(y,"interrupted")]);
  for(const p of [wrong,y]) {
    assert.equal(await p.locator("#link-offer,#link-send,#link-preview,#link-publish").count(),0);
  }
  assert.equal((await b.host.ledger()).entries.length,5);
  await wrong.context().close();
  await a.host.stop();
  await pair.configure(a,b,false);
  const x=await ownerTab(a);
  await connect(x,y);
  await deliver(x,y,a.note);
  await y.click("#lock");
  await y.locator("#work").waitFor({state:"hidden"});
  assert.equal(await y.locator("#link-preview").count(),0);
  assert.ok(!(await y.textContent("body")).includes(a.note));
  await x.locator('#exchange-state[data-phase="interrupted"]').waitFor({timeout:30000});
  assert.equal((await b.host.ledger()).entries.length,5);
  const locked=await b.page(0);
  await open(locked,b.name);
  await click(locked,"#tab-exchange");
  await phase(locked,"interrupted");
  assert.equal(await locked.locator("#link-preview").count(),0);
  assert.deepEqual(await history(locked),[b.hidden,b.note]);
  t.diagnostic("The same label and a valid pairing did not override a mismatched group. Lock dropped the preview and the sender saw disconnect.");
});

test("a corrected local setup can start only after a fresh decision in the same group page",
 {timeout:100000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"Readers","Lane","Library opening hours","Staff notes");
  const b=await setup(t,"Desk","Sky","Schedule confirmed","Draft layout");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const x=await ownerTab(a),y=await ownerTab(b);
  const steps=[];
  y.on("request",request=>{
    if (request.method()!=="POST" || !request.url().endsWith("/request")) return;
    const payload=JSON.parse(request.postDataJSON().payload);
    if(payload.kind==="exchange" && payload.step.type!=="view") steps.push(payload.step.type);
  });
  await pair.withoutListenerCertificate(async()=>{
    await decide(y,"#link-start");
    await phase(y,"setup");
    assert.equal(await y.locator("#link-end,#link-offer,#link-send,#link-preview").count(),0);
  });
  await click(y,"#refresh");
  await phase(y,"setup");
  assert.equal(await y.locator("#link-start").count(),1);
  await y.click("#link-start");
  await y.locator("#confirm").waitFor();
  await y.keyboard.press("Escape");
  await phase(y,"setup");
  assert.deepEqual(steps,["start"]);
  await connect(x,y);
  assert.deepEqual(steps,["start","start"]);
  await decide(y,"#link-end");
  await phase(x,"interrupted");
  assert.deepEqual(await history(y),[b.hidden,b.note]);
});

test("a lost sender response can be checked by exact ID in this unlock and again after a cold restart",
 {timeout:110000},async t=>{
  t=isolated(t);
  const pair=await groupPair(t);
  const a=await setup(t,"Library","Sky","Hours confirmed","Personal note");
  const b=await setup(t,"Calendar","Ann","Ready","Keep local");
  await pair.configure(a,b,false);
  await pair.configure(b,a,true);
  const x=await ownerTab(a),y=await ownerTab(b);
  await click(x,"#tab-chat");
  await x.fill("#composer",a.note);
  await click(x,"#post");
  assert.deepEqual(await x.locator("#messages .body").allTextContents(),[a.hidden,a.note,a.note]);
  await click(x,"#tab-exchange");
  await connect(x,y);
  const [newer,older]=await x.locator("#link-select option").evaluateAll(rows=>rows.map(r=>r.value));
  assert.ok(newer && older && newer!==older);
  await x.selectOption("#link-select",older);
  await offer(x,y,a.note);
  await decide(y,"#link-allow");
  await phase(x,"approved");
  const lost=await loseResponse(x,cmd=>cmd.kind==="exchange" && cmd.step.type==="send");
  await decide(x,"#link-send",a.note);
  await lost();
  await phase(y,"preview");
  assert.equal(await x.locator("#status").getAttribute("data-key"),"linkSendUnknown");
  assert.ok((await x.locator("#status").textContent()).includes(older));
  const shown=await x.innerText("#status code");
  assert.equal(shown,older,"the original ID can be selected without its label");
  assert.equal(await x.locator("#pending,#link-send,#panel-exchange").count(),0);
  assert.equal(await x.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await decide(y,"#link-publish",a.note);
  await phase(y,"posted");
  await decide(y,"#link-end");
  await click(x,"#refresh");
  await open(x,a.name);
  await click(x,"#tab-exchange");
  await phase(x,"interrupted");
  await connect(x,y);
  assert.equal(await x.inputValue("#link-select"),older);
  await decide(x,"#link-lookup",a.note);
  await phase(x,"confirmed");
  await checkAfterRestart(a,x,y,shown,{connect,decide,phase});
  assert.deepEqual(await history(y),[b.hidden,b.note,a.note]);
  assert.equal((await b.host.ledger()).entries.length,6);
});
