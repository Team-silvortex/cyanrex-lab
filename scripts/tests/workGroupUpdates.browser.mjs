import assert from "node:assert/strict";
import test from "node:test";
import { thirdEdition } from "./helpers/thirdEdition.mjs";
import { action, asFile, click, confirm, create, fixture, idle, invitation, invite, joinRoom, personAction, open, post, unlock } from "./helpers/groupPages.mjs";

// Use actual visibility, input focus, the ordinary update interval and the production host.
test("live additions keep the mobile composer intact and a changed audience needs review",
  {timeout:80000},async t=>{
    const {people,page,requests}=await fixture(t);
    const a=await page(0), b=await page(1), c=await page(2);
    const name="Updates";
    await create(a,name);
    await invite(a,people[1]);
    await invite(a,people[2]);
    await joinRoom(b,name,"Zhou");
    await click(a,"#refresh");
    await b.bringToFront();
    const body="保留我的光标 🐲";
    await b.fill("#composer",body);
    await b.locator("#composer").evaluate(el=>el.setSelectionRange(2,5));
    const incoming="A new line while typing";
    await post(a,incoming);
    await b.locator("#messages article").filter({hasText:incoming}).waitFor({timeout:16000});
    assert.equal(await b.inputValue("#composer"),body);
    assert.deepEqual(await b.locator("#composer").evaluate(el=>[
      el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,2,5]);
    assert.equal(await b.locator("#messages article").count(),1);
    assert.ok(requests.includes("sync"));
    await joinRoom(c,name,"Lake");
    await b.locator("#changes").waitFor({timeout:16000});
    assert.ok(await b.isDisabled("#post"));
    assert.equal(await b.inputValue("#composer"),body);
    // A keyboard shortcut must respect the same disabled state as the button.
    await b.press("#composer","Control+Enter");
    await idle(b);
    assert.ok(await b.isVisible("#review-changes"));
    assert.equal(await b.inputValue("#composer"),body);
    assert.equal(requests.filter(k=>k==="post").length,1);
    await click(b,"#review-changes");
    await b.locator('#status[data-key="audienceChanged"]').waitFor();
    await b.click("#post");
    assert.ok((await b.innerText("#confirm")).includes(people[2].actor));
    await b.click("#cancel-action");
    await idle(b);
    assert.equal(await b.inputValue("#composer"),body);
    assert.equal(requests.filter(k=>k==="post").length,1);
    await click(b,"#home");
    await open(b,name);
    assert.equal(await b.inputValue("#composer"),body);
    await b.click("#post");
    await confirm(b);
    assert.equal(await b.inputValue("#composer"),"");
    assert.equal(requests.filter(k=>k==="post").length,2);
    await click(c,"#refresh");
    assert.equal(await c.locator("#messages article").count(),1);
    assert.ok((await c.innerText("#messages")).includes(body));
    await click(a,"#refresh");
    await a.click("#tab-people");
    await b.fill("#composer","private unsent");
    await personAction(a,"Zhou","remove");
    await confirm(a);
    await b.locator('#status[data-key="denied"]').waitFor({timeout:16000});
    assert.equal(await b.locator("#messages, #composer, #groups button").count(),0);
    assert.equal(await b.evaluate(()=>localStorage.length+sessionStorage.length),0);
    await invite(a,people[1]);
    await joinRoom(b,name,"Zhou again");
    assert.equal(await b.inputValue("#composer"),"");
    assert.equal(await b.locator("#messages article").count(),0);
  });

test("a failed refresh retains only the personal unsent text for the same identity and term",async t=>{
  const {host,people,page,requests}=await fixture(t);
  const a=await page(0);
  const name="Only here";
  await create(a,name);
  await post(a,"other content");
  await a.fill("#composer","nothing to send yet");
  await host.stop();
  await click(a,"#refresh");
  await a.locator('#status[data-key="unavailable"]').waitFor();
  assert.ok(!(await a.textContent("#work")).includes("other content"));
  await host.launch();
  await click(a,"#refresh");
  await open(a,name);
  assert.equal(await a.inputValue("#composer"),"nothing to send yet");
  assert.equal(requests.filter(k=>k==="post").length,1);
  await a.click("#lock");
  await unlock(a,people[0]);
  await open(a,name);
  assert.equal(await a.inputValue("#composer"),"");
});

test("a long paste stays editable and keyboard send counts UTF-8 bytes without truncation",async t=>{
  const {page,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Daily");
  const limit="龙".repeat(1364)+"🐲";
  assert.equal(Buffer.byteLength(limit),4096);
  for (const over of ["x".repeat(4097),limit+"!"]) {
    await a.fill("#composer",over);
    assert.ok(await a.inputValue("#composer")===over);
    assert.ok(await a.isDisabled("#post"));
    assert.equal(await a.getAttribute("#composer","aria-invalid"),"true");
    assert.ok((await a.innerText("#composer-limit")).includes("4096"));
    await a.press("#composer","Control+Enter");
    await idle(a);
    assert.equal(requests.filter(x=>x==="post").length,0);
  }
  await a.fill("#composer",limit);
  assert.ok(await a.isEnabled("#post"));
  await a.press("#composer","Control+Enter");
  await idle(a);
  assert.ok((await a.textContent("#messages article .body"))===limit);
  assert.ok(await a.locator("#composer").evaluate(input=>document.activeElement===input));
  assert.equal(await a.inputValue("#composer"),"");
  assert.equal(requests.filter(x=>x==="post").length,1);
});

test("joining during an archive preview requires a new audience and a new explicit delivery",async t=>{
  const {host,page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1), c=await page(2);
  const room="Planning";
  await create(a,room);
  await invite(a,people[1]);
  await invite(a,people[2]);
  await joinRoom(b,room,"Zhou");
  await click(a,"#refresh");
  const attempts=()=>requests.filter(type=>type==="deliver").length;
  const deliveries=async()=>(await host.ledger()).entries.filter(entry=>
    JSON.parse(entry.proof.payload).action.type==="deliver");
  async function preview() {
    await a.click("#tab-archive");
    assert.equal(await a.inputValue("#delivery-file"),"");
    assert.equal(await a.locator("#documents article").count(),0);
    await a.setInputFiles("#delivery-file",asFile("third.json",JSON.stringify(thirdEdition)));
    await a.click("#preview-delivery");
    await a.locator("#confirm").filter({hasText:thirdEdition.checksum}).waitFor();
    await a.click("#confirm details summary");
    return a.innerText("#confirm details");
  }
  const before=await preview();
  assert.ok(before.includes(people[1].actor) && !before.includes(people[2].actor));
  await joinRoom(c,room,"Lake");
  assert.equal(attempts(),0);
  await confirm(a);
  await a.locator('#status[data-key="stale"]').waitFor();
  assert.equal(attempts(),1);
  assert.equal((await deliveries()).length,0);
  assert.ok(!JSON.stringify(await host.ledger()).includes(thirdEdition.checksum));
  for(const peer of [b,c]) {
    await click(peer,"#refresh");
    await peer.click("#tab-archive");
    assert.equal(await peer.locator("#documents article").count(),0);
  }
  await open(a,room);
  const after=await preview();
  for (const person of people.slice(0,3)) assert.ok(after.includes(person.actor));
  assert.equal(attempts(),1);
  await confirm(a);
  assert.equal(attempts(),2);
  assert.equal((await deliveries()).length,1);
  for(const peer of [b,c]) {
    await click(peer,"#refresh");
    await peer.click("#tab-archive");
    assert.equal(await peer.locator("#documents article").count(),1);
    assert.ok((await peer.innerText("#documents")).includes(thirdEdition.filename));
  }
  assert.equal(requests.filter(type=>type==="read").length,0);
});

test("group names and aliases keep long input intact and respect the host's UTF-8 limits",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  const title="青".repeat(42)+"ab", alias="林".repeat(32);
  assert.equal(Buffer.byteLength(title),128);
  assert.equal(Buffer.byteLength(alias),96);
  await a.fill("#creator-alias","Lin");
  for (const value of ["x".repeat(129),title+"z"]) {
    await a.fill("#group-name",value);
    assert.ok(await a.inputValue("#group-name")===value);
    assert.equal(await a.getAttribute("#group-name","aria-invalid"),"true");
    assert.ok(await a.isDisabled("#create-group"));
    assert.ok((await a.innerText("#group-name-limit")).includes("128"));
  }
  await a.fill("#group-name",title);
  await a.fill("#creator-alias",alias+"a");
  assert.ok(await a.isDisabled("#create-group"));
  await a.press("#creator-alias","Enter");
  await idle(a);
  assert.equal(await a.locator("#confirm").count(),0);
  assert.equal(requests.filter(x=>x==="create").length,0);
  await a.fill("#creator-alias",alias);
  await a.click("#create-group");
  await confirm(a);
  assert.equal(await a.textContent("#room-title"),title);
  await invite(a,people[1]);
  await click(b,"#refresh");
  const row=invitation(b,title);
  await row.locator("input").fill("龍".repeat(33));
  assert.ok(await row.locator('[data-action="join"]').isDisabled());
  assert.ok(await row.locator('[data-action="decline"]').isEnabled());
  assert.ok((await row.locator("small").innerText()).includes("96"));
  await row.locator("input").fill("龍".repeat(32));
  await row.locator('[data-action="join"]').click();
  await confirm(b);
  assert.equal(await b.textContent("#room-title"),title);
  assert.equal(requests.filter(x=>x==="join").length,1);
});

test("expanding the last byline on a narrow screen reveals the ID inside the discussion",async t=>{
  const {page,people}=await fixture(t);
  const a=await page(0);
  await a.setViewportSize({width:320,height:700});
  await create(a,"Notes");
  for(let i=0;i<5;i++) await post(a,"Short line "+i);
  const last=a.locator("#messages article").last();
  await last.locator("summary").click();
  await last.locator("code").waitFor();
  assert.ok((await last.locator("code").textContent())===people[0].actor);
  assert.ok(await last.evaluate(async row=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const contents=row.querySelector("details").getBoundingClientRect();
    const panel=row.closest("#messages").getBoundingClientRect();
    return contents.top>=panel.top-1 && contents.bottom<=panel.bottom+1;
  }));
});

test("invitations with the same visible names can be checked and answered independently",async t=>{
  const {host,page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  const name="Same team";
  await create(a,name);
  await invite(a,people[1]);
  await click(a,"#home");
  await create(a,name);
  await invite(a,people[1]);
  const groups=(await host.ledger()).entries.map(entry=>JSON.parse(entry.proof.payload))
    .filter(command=>command.action.type==="create").map(command=>command.group);
  assert.equal(new Set(groups).size,2);
  await click(b,"#refresh");
  const rows=invitation(b,name);
  assert.equal(await rows.count(),2);
  const first=rows.filter({hasText:groups[0]}), second=rows.filter({hasText:groups[1]});
  assert.equal(await first.count(),1);
  assert.equal(await second.count(),1);
  assert.ok((await first.innerText()).includes(groups[0]));
  assert.ok((await second.innerText()).includes(groups[1]));
  await second.locator("input").fill("Only here");
  await action(first,"decline").click();
  assert.ok((await b.innerText("#confirm")).includes(groups[0]));
  await confirm(b);
  assert.equal(await rows.count(),1);
  assert.equal(await second.locator("input").inputValue(),"Only here");
  await action(second,"join").click();
  assert.ok((await b.innerText("#confirm")).includes(groups[1]));
  await confirm(b);
  await b.click(".who summary");
  assert.ok((await b.innerText(".who")).includes(groups[1]));
  assert.equal(requests.filter(x=>x==="decline").length,1);
  assert.equal(requests.filter(x=>x==="join").length,1);
});
