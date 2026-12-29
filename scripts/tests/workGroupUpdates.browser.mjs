import assert from "node:assert/strict";
import test from "node:test";
import { thirdEdition } from "./helpers/thirdEdition.mjs";
import { action, asFile, click, confirm, create, fixture, idle, invitation, invite, joinRoom, personAction, open, post, unlock } from "./helpers/groupPages.mjs";

test("find a message by its full local ID with the keyboard, without posting, leaving the room or saving a query",async t=>{
  const {page,requests,people,host}=await fixture(t);
  const a=await page(0);
  const note="Minutes · venue agreed";
  await create(a,"Planning");
  await post(a,note);
  await click(a,"#home");
  await create(a,"Editing");
  await post(a,note);
  await post(a,"Appendix\n"+"A long agenda.\n".repeat(45));
  await a.fill("#composer",note);
  await click(a,"#post");
  const ids=(await host.ledger()).entries.map(e=>JSON.parse(e.proof.payload))
    .filter(e=>e.action.type==="post").map(e=>e.operation);
  const [foreign,first,,last]=ids;
  assert.equal(new Set(ids).size,4);
  const before=requests.length;
  const draft="Unsent draft";
  await a.fill("#composer",draft);
  await a.locator("#composer").evaluate(el=>el.setSelectionRange(2,5));
  await a.press("#tab-chat","Tab");
  await a.keyboard.press("Tab");
  assert.ok(await a.locator("#message-finder > summary:focus").count());
  await a.keyboard.press("Enter");
  await a.keyboard.press("Tab");
  const query=a.getByRole("textbox",{name:"Message ID in this group"});
  assert.ok(await query.evaluate(e=>document.activeElement===e && e.autocomplete==="off"));
  const error=a.locator("#message-error");
  for (const bad of ["",note,first.slice(-8),first+"x",first.slice(0,12)+"\n"+first.slice(12),foreign]) {
    await query.fill(bad);
    await query.press("Enter");
    assert.equal(await query.getAttribute("aria-invalid"),"true");
    assert.ok((await query.getAttribute("aria-describedby")).split(" ").includes("message-error"));
    assert.match(await error.innerText(),bad===foreign?/not found/i:/full message ID/i);
    assert.ok(!bad || !(await error.innerText()).includes(bad));
    assert.equal(await a.locator("#messages details[open],#confirm").count(),0);
  }
  await query.fill(first);
  assert.equal(await error.textContent(),"");
  await query.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true});
  assert.equal(await query.inputValue(),first,"IME confirmation must not navigate");
  await query.press("Escape");
  assert.ok(await a.locator("#message-finder:not([open]) > summary:focus").count());
  assert.equal(await a.inputValue("#message-id"),"");
  for (const [value,index] of [[first,0],[last,2],[first,0]]) {
    await a.press("#message-finder > summary","Enter");
    await query.fill(" "+value+" ");
    await query.press("Enter");
    const row=a.locator("#messages article").nth(index);
    assert.equal(await row.locator("details[open] .message-id").innerText(),value);
    assert.equal(await row.locator(".body").innerText(),note);
    assert.ok(await row.locator("summary:focus").count());
    assert.ok(await row.locator("summary").evaluate((el,id)=>{
      const label=document.getElementById(el.getAttribute("aria-describedby"));
      return label?.innerText.includes("Message ID in this group") && label.innerText.includes(id);
    },value),"announce the matched local ID even when author and timestamp are identical");
    assert.ok(!(await a.textContent("#feedback")).includes(value));
    assert.ok(await row.locator("summary").evaluate(el=>{
      const box=el.getBoundingClientRect(), log=el.closest("#messages").getBoundingClientRect();
      return box.top>=Math.max(0,log.top) && box.bottom<=Math.min(innerHeight,log.bottom);
    }));
    assert.equal(await a.inputValue("#message-id"),"");
  }
  assert.equal(await a.inputValue("#composer"),draft);
  assert.deepEqual(await a.locator("#composer").evaluate(e=>[e.selectionStart,e.selectionEnd]),[2,5]);
  assert.equal(await a.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(requests.slice(before).filter(k=>k!=="sync"),[]);
  await a.click("#message-finder > summary");
  assert.equal(await a.locator("#messages summary[aria-describedby]").count(),0);
  await query.fill(first);
  await a.click("#lock");
  assert.equal(await a.locator("#message-finder,#messages").count(),0);
  await unlock(a,people[0]);
  await open(a,"Editing");
  assert.equal(await a.inputValue("#message-id"),"");
  assert.equal(await a.locator("#messages details[open],#message-finder[open]").count(),0);
});

// Use actual visibility, input focus, the ordinary update interval and the production host.
test("mobile ID lookup handles a live addition and all six locales at double text size", {timeout:45000},async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Review");
  await post(a,"Minutes before joining");
  const previous=await a.textContent("#messages .message-id");
  await invite(a,people[1]);
  await joinRoom(b,"Review","Zhou");
  await click(a,"#refresh");
  await b.bringToFront();
  await b.setViewportSize({width:320,height:640});
  await b.evaluate(()=>{document.documentElement.style.fontSize="200%";});
  await b.fill("#composer","Private draft");
  await b.tap("#message-finder > summary");
  await b.fill("#message-id",previous);
  await b.tap("#locate-message");
  assert.match(await b.innerText("#message-error"),/not found/i);
  await post(a,"Minutes after joining");
  const message=await a.locator("#messages .message-id").last().textContent();
  await b.locator("#messages article").waitFor({timeout:16000});
  assert.equal(await b.inputValue("#message-id"),previous);
  assert.equal(await b.locator("#messages details[open]").count(),0);
  assert.doesNotMatch(await b.innerText("#messages"),/before joining/);
  // Resolve the appended row before a language change can rebuild the log.
  await b.fill("#message-id",message);
  await b.tap("#locate-message");
  assert.equal(await b.innerText("#messages details[open] .message-id"),message);
  const fits=()=>b.evaluate(()=>{
    const elements=document.querySelectorAll("#message-finder, #message-finder summary, #locate-message, #messages, .post, .message-id");
    return document.documentElement.scrollWidth<=320 && Array.from(elements).filter(el=>el.getClientRects().length)
      .every(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=320);
  });
  for (const lang of ["es","en","ja","ko","zh-CN","zh-Hant"]) {
    await b.selectOption("#language",lang);
    await b.tap("#message-finder > summary");
    await b.fill("#message-id",previous);
    await b.tap("#locate-message");
    assert.ok(await b.isVisible("#message-error"));
    assert.ok(await fits(),lang+" lookup");
    await b.fill("#message-id",message);
    assert.ok(await b.locator("#message-id").evaluate(el=>el.scrollHeight<=el.clientHeight+1),
      lang+" the full ID fits before submission");
    await b.tap("#locate-message");
    assert.equal(await b.innerText("#messages details[open] .message-id"),message);
    assert.ok(await b.locator("#messages summary:focus").count());
    assert.ok(await fits(),lang+" message");
    assert.ok(await b.locator("#messages details[open]").evaluate(async details=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const log=details.closest("#messages").getBoundingClientRect();
      const top=details.querySelector("summary").getBoundingClientRect().top;
      const bottom=details.querySelector(".message-id").getBoundingClientRect().bottom;
      return top>=Math.max(log.top,0)-1 && bottom<=Math.min(log.bottom,innerHeight)+1;
    }),lang+" a touch lookup reveals the byline and complete local message ID");
    assert.equal(await b.inputValue("#composer"),"Private draft");
    assert.equal(await b.locator("#messages [data-action=linkChoose]").count(),0);
  }
  await b.emulateMedia({forcedColors:"active"});
  await b.tap("#message-finder > summary");
  await b.fill("#message-id",message);
  await b.tap("#locate-message");
  assert.ok(await b.locator("#messages summary:focus").evaluate(el=>{
    const style=getComputedStyle(el);
    return style.outlineStyle!=="none" && parseFloat(style.outlineWidth)>=2 && parseFloat(style.outlineOffset)<0;
  }),"touch navigation still marks the result when the system replaces its background color");
  assert.equal(requests.filter(k=>k==="post").length,2);
});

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
    const previous=await b.textContent("#messages article:last-child .message-id");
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
    await b.click("#message-finder > summary");
    await b.fill("#message-id",previous);
    await b.press("#message-id","Enter");
    assert.match(await b.innerText("#message-error"),/not found/i);
    assert.equal(await b.locator("#messages article").count(),0);
    assert.equal(requests.filter(k=>k==="post").length,2);
  });

test("a failed refresh retains only the personal unsent text for the same identity and term",async t=>{
  const {host,people,page,requests}=await fixture(t);
  const a=await page(0);
  const name="Only here";
  await create(a,name);
  await post(a,"other content");
  await a.fill("#composer","nothing to send yet");
  await a.click("#text-finder summary");
  await a.fill("#message-text","other");
  await a.press("#message-text","Enter");
  assert.equal(await a.locator("#messages mark").textContent(),"other");
  await host.stop();
  await click(a,"#refresh");
  await a.locator('#status[data-key="unavailable"]').waitFor();
  assert.ok(!(await a.textContent("#work")).includes("other content"));
  assert.equal(await a.locator("#messages,#message-text,#match-count,mark").count(),0);
  await host.launch();
  await click(a,"#refresh");
  await open(a,name);
  assert.equal(await a.inputValue("#composer"),"nothing to send yet");
  assert.equal(await a.inputValue("#message-text"),"");
  assert.equal(await a.locator("#messages mark").count(),0);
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
