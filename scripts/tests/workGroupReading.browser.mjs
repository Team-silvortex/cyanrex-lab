import assert from "node:assert/strict";
import test from "node:test";
import { click, confirm, create, fixture, invite, joinRoom, open, post, unlock } from "./helpers/groupPages.mjs";

const frames=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const position=page=>page.locator("#messages").evaluate(log=>Math.round(log.scrollTop));
const results=page=>page.locator("#messages .body mark");

test("reading an earlier section survives local tab changes and refresh, not closing the group",async t=>{
  const {page,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Editorial review");
  for (let i=1;i<=3;i++) await post(a,"Chapter "+i+"\n"+"Line of a long document.\n".repeat(32));
  await a.fill("#composer","Proofreading the second section");
  const before=requests.length;
  const body=a.locator("#messages article .body").nth(1);
  const place=async()=>body.evaluate(el=>Math.round(el.getBoundingClientRect().top
    -el.closest("#messages").getBoundingClientRect().top));
  await body.evaluate(el=>{
    const list=el.closest("#messages");
    list.scrollTop+=el.getBoundingClientRect().top-list.getBoundingClientRect().top+132;
  });
  await frames(a);
  const expected=await place();
  assert.ok(Math.abs(expected+132)<=1);
  await click(a,"#tab-people");
  assert.equal(await a.locator("#messages,#composer").count(),0);
  await click(a,"#tab-archive");
  await click(a,"#tab-chat");
  await frames(a);
  assert.equal(await place(),expected,"return to the paragraph instead of jumping to the last post");
  assert.ok(await a.locator("#tab-chat:focus").count());
  await click(a,"#refresh");
  await frames(a);
  assert.equal(await place(),expected);
  assert.equal(await a.inputValue("#composer"),"Proofreading the second section");
  await click(a,"#home");
  await open(a,"Editorial review");
  await frames(a);
  assert.ok(await a.locator("#messages").evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<2));
  assert.deepEqual(requests.slice(before).filter(k=>!["home","open","sync"].includes(k)),[]);
});

test("a literal text search walks matching posts without confusing text, identity and local ID",async t=>{
  const {page,requests,people}=await fixture(t);
  const a=await page(0);
  await create(a,"Library");
  const phrase="🌱 A+b [6] <b>";
  const note=phrase+"\n"+phrase+"\nAppendix";
  await post(a,note);
  await post(a,"🌱 AAb 6 <b>\n"+"Other notes.\n".repeat(36));
  await post(a,"Later · "+phrase.toLowerCase());
  const original=await a.locator("#messages .body").allTextContents();
  const before=requests.length;
  await a.fill("#composer","A draft only");
  await a.locator("#composer").evaluate(e=>e.setSelectionRange(2,7));
  await a.press("#message-finder > summary","Tab");
  assert.ok(await a.locator("#text-finder > summary:focus").count());
  await a.keyboard.press("Enter");
  await a.keyboard.press("Tab");
  const input=a.getByRole("textbox",{name:"Search message text"});
  assert.ok(await input.evaluate(e=>e===document.activeElement && e.autocomplete==="off" && !e.spellcheck));
  const counter=a.locator("#match-count");
  assert.equal(await counter.getAttribute("role"),"status");
  for(const word of ["Lin",people[0].actor,await a.locator(".message-id").first().textContent(),"A draft only","missing"]) {
    await input.fill(word);
    await input.press("Enter");
    assert.match(await counter.innerText(),/no matching/i);
    assert.ok(!(await counter.innerText()).includes(word));
    assert.equal(await results(a).count(),0);
  }
  await input.fill(phrase);
  await input.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true});
  assert.equal(await counter.textContent(),"");
  for(const [key,index,number] of [["Enter",0,1],["Enter",2,2],["Enter",0,1],["Shift+Enter",2,2]]) {
    await input.press(key);
    assert.equal(await results(a).count(),1);
    assert.equal(await a.locator("#messages article").nth(index).locator("mark").textContent(),
      index===0?phrase:phrase.toLowerCase());
    assert.ok(await input.evaluate(e=>e===document.activeElement));
    assert.deepEqual((await counter.innerText()).match(/\d+/g),[String(number),"2"]);
    assert.deepEqual(await a.locator("#messages .body").allTextContents(),original);
    assert.equal(await a.locator("#messages b,#messages details[open],#confirm").count(),0);
  }
  await a.click("#previous-match");
  assert.equal(await results(a).textContent(),phrase);
  await a.click("#read-match");
  assert.ok(await a.locator("mark:focus").count());
  assert.ok(await a.locator("#messages article").first().locator("mark:focus").count());
  await a.keyboard.press("Enter");
  assert.ok(await a.locator("#messages article").last().locator("mark:focus").count());
  await a.keyboard.press("Shift+Enter");
  assert.ok(await a.locator("#messages article").first().locator("mark:focus").count());
  await a.keyboard.press("Escape");
  assert.ok(await a.locator("#text-finder:not([open]) > summary:focus").count());
  assert.equal(await a.inputValue("#message-text"),"");
  assert.equal(await results(a).count(),0);
  assert.deepEqual(await a.locator("#messages .body").allTextContents(),original);
  assert.equal(await a.inputValue("#composer"),"A draft only");
  assert.deepEqual(await a.locator("#composer").evaluate(e=>[e.selectionStart,e.selectionEnd]),[2,7]);
  assert.equal(await a.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(requests.slice(before).filter(k=>k!=="sync"),[]);
});

test("incoming posts update search totals without moving a reader, including during a tab change",
  {timeout:55000},async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Catalogue");
  await post(a,"Index private section");
  await invite(a,people[1]);
  await joinRoom(b,"Catalogue","Zhou");
  await click(a,"#refresh");
  await post(a,"Index for editors");
  await post(a,"Appendix\n"+"Other material.\n".repeat(40));
  await b.bringToFront();
  await click(b,"#refresh");
  await b.fill("#composer","Unsent copy");
  await b.tap("#text-finder > summary");
  await b.fill("#message-text","index");
  await b.tap("#next-match");
  const count=async()=> (await b.innerText("#match-count")).match(/\d+/g);
  assert.deepEqual(await count(),["1","1"],"a former post must not count");
  const anchor=await position(b);
  await post(a,"Index corrections");
  await b.locator("#messages article").nth(2).waitFor({timeout:16000});
  assert.deepEqual(await count(),["1","2"]);
  assert.equal(await results(b).innerText(),"Index");
  assert.equal(await position(b),anchor);
  assert.match(await b.innerText("#show-latest"),/1/);
  await click(b,"#tab-people");
  assert.equal(await b.locator("#message-text,#match-count,mark,.post").count(),0);
  await post(a,"Index addendum");
  await b.locator("#tab-chat").filter({hasText:/1/}).waitFor({timeout:16000});
  await click(b,"#tab-chat");
  await frames(b);
  assert.equal(await b.inputValue("#message-text"),"");
  assert.equal(await results(b).count(),0);
  assert.equal(await position(b),anchor);
  assert.match(await b.innerText("#show-latest"),/2/);
  await b.tap("#show-latest");
  assert.ok(await b.locator("#messages article").nth(2).locator("summary:focus").count());
  assert.equal(await b.inputValue("#composer"),"Unsent copy");
  assert.equal(requests.filter(k=>k==="post").length,5);
  await b.tap("#text-finder > summary");
  await b.fill("#message-text","Index");
  await b.tap("#next-match");
  await b.tap("#lock");
  assert.equal(await b.locator("#text-finder,#messages,mark").count(),0);
  await unlock(b,people[1]);
  await open(b,"Catalogue");
  assert.equal(await b.inputValue("#message-text"),"");
  assert.equal(await b.inputValue("#composer"),"");
  assert.ok(await b.isHidden("#show-latest"));
});

test("large text on a narrow touch screen reaches the actual phrase in a long note in six languages",
  {timeout:45000},async t=>{
  const {page,people}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Publishing");
  await invite(a,people[1]);
  await joinRoom(b,"Publishing","Alex");
  await click(a,"#refresh");
  await post(a,"Line for editing.\n".repeat(45)+"目録 🌱"+"\nAfter".repeat(30));
  await b.bringToFront();
  await click(b,"#refresh");
  await b.setViewportSize({width:320,height:640});
  await b.evaluate(()=>{document.documentElement.style.fontSize="200%";});
  for (const lang of ["en","zh-CN","es","ja","ko","zh-Hant"]) {
    await b.selectOption("#language",lang);
    await b.tap("#text-finder summary");
    await b.fill("#message-text","目録 🌱");
    await b.tap("#next-match");
    assert.equal(await results(b).innerText(),"目録 🌱");
    assert.ok(await b.locator("#panel-chat").evaluate(panel=>{
      const controls=panel.querySelectorAll("#text-finder summary,#text-finder button,#message-text");
      return document.documentElement.scrollWidth<=innerWidth &&
        Array.from(controls).every(el=>el.offsetHeight>=44 && el.scrollWidth<=el.clientWidth+1);
    }),lang);
    await b.tap("#read-match");
    await frames(b);
    assert.ok(await results(b).evaluate(el=>{
      const rect=el.getBoundingClientRect(), log=el.closest("#messages").getBoundingClientRect();
      return el===document.activeElement && rect.top>=Math.max(log.top,0)
        && rect.bottom<=Math.min(log.bottom,innerHeight);
    }),lang+" exact text visible");
    await b.tap("#message-finder summary");
    assert.equal(await b.inputValue("#message-text"),"");
    assert.equal(await results(b).count(),0);
    assert.ok(await b.locator("#message-finder[open]").count());
  }
});

test("reading a pasted passage taller than the screen starts on its first line",async t=>{
  const {page,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Library");
  await a.selectOption("#language","zh-CN");
  await a.setViewportSize({width:320,height:640});
  await a.evaluate(()=>{document.documentElement.style.fontSize="200%";});
  const phrase="书目核对\n"+"请核对书目，准备春季读书会的文稿。\n".repeat(6)+"以上是第一篇纪要。";
  for(const chapter of ["上册","下册"]) {
    await post(a,chapter+"\n"+"上周的安排。\n".repeat(8)+phrase+"\n借阅记录已更新。".repeat(10));
  }
  const before=requests.length;
  await a.click("#text-finder summary");
  await a.fill("#message-text",phrase);
  await a.click("#next-match");
  await a.click("#read-match");
  for(const index of [0,1]) {
    if (index) await a.keyboard.press("Enter");
    await frames(a);
    const hit=a.locator("#messages article").nth(index).locator("mark");
    assert.equal(await hit.textContent(),phrase);
    assert.ok(await hit.evaluate(el=>{
      const line=el.getClientRects()[0], log=el.closest("#messages").getBoundingClientRect();
      return el===document.activeElement && el.getBoundingClientRect().height>innerHeight &&
        line.top>=Math.max(log.top,0)-1 && line.bottom<=Math.min(log.bottom,innerHeight);
    }),"show the beginning of the match on both click and keyboard navigation");
  }
  assert.deepEqual(requests.slice(before).filter(k=>k!=="sync"),[]);
});

test("a newly available match waits for navigation and does not pretend to be result zero",
  {timeout:35000},async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Book club");
  await invite(a,people[1]);
  await joinRoom(b,"Book club","Liu");
  await click(a,"#refresh");
  await b.bringToFront();
  await b.tap("#text-finder summary");
  await b.fill("#message-text","Review edition");
  await b.tap("#next-match");
  assert.match(await b.innerText("#match-count"),/no matching/i);
  await post(a,"Review edition 2");
  await b.locator("#messages article").waitFor({timeout:16000});
  assert.deepEqual((await b.innerText("#match-count")).match(/\d+/g),["1"]);
  assert.equal(await results(b).count(),0);
  assert.ok(await b.isHidden("#read-match"));
  await b.tap("#next-match");
  assert.equal(await results(b).innerText(),"Review edition");
  await b.fill("#message-text","unpublished query");
  assert.equal(await results(b).count(),0);
  assert.equal(await b.innerText("#match-count"),"");
  assert.equal(requests.filter(k=>k==="post").length,1);
});

test("long discussions keep every body in the accessibility tree and both finders reach offscreen text",
  {timeout:45000},async t=>{
  const {page,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Reading circle");
  for (let i=1;i<=32;i++) {
    const lines=("Chapter outline.\n").repeat(i%2===0 ? 2 : 49);
    await post(a,"Part "+i+"\n"+lines+(i%8===1?"Bookbinding":"Binding reference")+"\nFinal line "+i);
  }
  await click(a,"#home");
  await a.setViewportSize({width:360,height:720});
  await open(a,"Reading circle");
  await frames(a);
  const log=a.locator("#messages");
  assert.equal(await log.locator("article").count(),32);
  assert.ok(await log.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<=2));
  const cdp=await a.context().newCDPSession(a);
  try {
    const {nodes}=await cdp.send("Accessibility.getFullAXTree");
    assert.equal(nodes.filter(n=>n.role.value==="article").length,32);
    assert.equal(nodes.filter(n=>n.role.value==="StaticText" && n.name.value.includes("Chapter outline.")).length,32,
      "every byline must be accompanied by its body, even offscreen");
  } finally { await cdp.detach(); }
  const ids=await log.locator(".message-id").allTextContents();
  const before=requests.length;
  await a.click("#text-finder summary");
  await a.fill("#message-text","bookbinding");
  for(const index of [0,8,16,24,0]){
    await a.press("#message-text","Enter");
    await frames(a);
    const row=log.locator("article").nth(index);
    assert.ok(await row.locator("mark").evaluate(el=>{
      const rect=el.getBoundingClientRect(), viewport=el.closest("#messages").getBoundingClientRect();
      return rect.top>=viewport.top && rect.bottom<=viewport.bottom;
    }),"jump to the actual match in row "+index);
  }
  await a.press("#message-text","Escape");
  async function checkById(index){
    await a.click("#message-finder summary");
    await a.fill("#message-id",ids[index]);
    const row=log.locator("article").nth(index);
    // A frame can precede the queued toggle that scrolls the log a second time.
    await row.locator("details").evaluate(el=>{
      el.addEventListener("toggle",()=>{ el.dataset.opened=String(el.open); },{once:true});
    });
    await a.press("#message-id","Enter");
    await row.locator('details[open][data-opened="true"] .message-id').waitFor({state:"visible"});
    await frames(a);
    assert.ok(await row.locator("summary:focus").evaluate(el=>{
      const viewport=el.closest("#messages").getBoundingClientRect();
      const box=el.getBoundingClientRect(), id=el.parentElement.querySelector(".message-id").getBoundingClientRect();
      return [box,id].every(rect=>rect.width>0 && rect.height>0 &&
        rect.top>=Math.max(0,viewport.top) && rect.bottom<=Math.min(innerHeight,viewport.bottom));
    }),"keep byline and ID together in row "+index);
  }
  for(const index of [16,0,31,8]) await checkById(index);
  const target=log.locator("article .body").nth(16);
  await target.evaluate(el=>el.scrollIntoView({block:"start"}));
  await frames(a);
  const offset=()=>target.evaluate(el=>el.getBoundingClientRect().top-el.closest("#messages").getBoundingClientRect().top);
  const start=await offset();
  assert.ok(Math.abs(start)<2);
  await click(a,"#tab-people");
  await click(a,"#tab-chat");
  await frames(a);
  assert.ok(Math.abs((await offset())-start)<2,"return to the same body after reading expanded details");
  await a.setViewportSize({width:320,height:640});
  await a.evaluate(()=>{document.documentElement.style.fontSize="200%";});
  const byline=log.locator("article").nth(8);
  await a.click("#message-finder summary");
  await a.fill("#message-id",ids[8]);
  await a.press("#message-id","Enter");
  await frames(a);
  const anchor=()=>byline.evaluate(el=>el.getBoundingClientRect().top-el.closest("#messages").getBoundingClientRect().top);
  const top=await anchor();
  await click(a,"#tab-people");
  await click(a,"#tab-chat");
  await frames(a);
  assert.ok(Math.abs((await anchor())-top)<2,"return to the byline even when its details exceed the viewport");
  assert.equal(await byline.locator("details[open] .message-id").innerText(),ids[8]);

  // Opening a previously collapsed, much taller post queues a second scroll.
  // A flush top edge can clip the heading when scrollTop rounds a subpixel.
  await a.setViewportSize({width:360,height:720});
  await a.evaluate(()=>{ document.documentElement.style.fontSize="150%"; });
  await checkById(12);
  const room=await log.locator("article").nth(12).locator("summary:focus").evaluate(el=>
    el.getBoundingClientRect().top-el.closest("#messages").getBoundingClientRect().top);
  assert.ok(room>=1,"keep space above a long post after its details toggle, got "+room);
  assert.equal(await a.inputValue("#message-id"),"");
  assert.deepEqual(requests.slice(before).filter(k=>k!=="sync"),[]);
});

test("a send and a same-room refresh extend the live log in place, but a changed audience replaces it",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Editors");
  await invite(a,people[1]);
  await joinRoom(b,"Editors","Liu");
  await click(a,"#refresh");
  await post(a,"Morning notes");
  const row=await a.locator("#messages article").elementHandle();
  await a.click("#messages summary");
  await a.fill("#composer","Afternoon notes");
  await a.press("#composer","Control+Enter");
  await a.locator("#messages article").nth(1).waitFor();
  assert.ok(await row.evaluate(el=>el===document.querySelector("#messages article")),
    "posting must not replay the old history into a new live log");
  assert.ok(await a.locator("#messages details[open]").count());
  assert.equal(await a.inputValue("#composer"),"");
  assert.ok(await a.isDisabled("#post"));
  assert.ok(await a.locator("#composer:focus").count());
  await a.fill("#composer","Draft pending");
  await a.locator("#composer").evaluate(e=>e.setSelectionRange(2,6));
  await post(b,"Evening notes");
  await click(a,"#refresh");
  assert.ok(await row.evaluate(el=>el.isConnected));
  assert.deepEqual(await a.locator("#messages .body").allTextContents(),["Morning notes","Afternoon notes","Evening notes"]);
  assert.deepEqual(await a.locator("#composer").evaluate(e=>[e.value,e.selectionStart,e.selectionEnd]),["Draft pending",2,6]);
  await a.click("#text-finder summary");
  await a.fill("#message-text","notes");
  await a.press("#message-text","Shift+Enter");
  assert.ok(await a.locator("#messages article:last-child mark").count());
  await click(b,"#tab-people");
  await b.click("#roster article:has(#leave) summary");
  await b.click("#leave");
  await confirm(b);
  await click(a,"#refresh");
  assert.ok(await row.evaluate(el=>!el.isConnected));
  assert.equal(await a.inputValue("#message-text"),"");
  assert.equal(await results(a).count(),0);
  assert.equal(await a.inputValue("#composer"),"Draft pending");
  await a.click("#post");
  assert.ok(await a.isVisible("#confirm"));
  await a.press("#confirm","Escape");
  assert.equal(requests.filter(k=>k==="post").length,3);
});

test("a narrower viewport keeps the latest line only when already following the end",async t=>{
  const {page}=await fixture(t);
  const a=await page(0);
  await create(a,"Edition");
  await post(a,"First section\n"+"Chapter one.\n".repeat(42));
  await post(a,"Final section\n"+"Chapter two.\n".repeat(42));
  await frames(a);
  const gap=()=>a.locator("#messages").evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
  assert.ok(Math.abs(await gap())<2);
  await a.setViewportSize({width:360,height:680});
  await frames(a);
  assert.ok(Math.abs(await gap())<2,"the newest line should still be in view");
  await a.locator("#messages").evaluate(el=>{el.scrollTop=40;});
  await frames(a);
  await a.setViewportSize({width:880,height:760});
  await frames(a);
  assert.ok(await gap()>900,"a reader of old posts must not jump to the end");
});

test("coming back from another panel starts at the first new note when several screens arrived",
  {timeout:35000},async t=>{
  const {page,people}=await fixture(t);
  const a=await page(0),b=await page(1);
  await create(a,"Quarterly review");
  await invite(a,people[1]);
  await joinRoom(b,"Quarterly review","Jin");
  await click(a,"#refresh");
  await post(a,"Earlier edition");
  await b.bringToFront();
  await click(b,"#refresh");
  await frames(b);
  await click(b,"#tab-archive");
  for(const n of [1,2]) await post(a,"Revision "+n+"\n"+"Review the footnotes.\n".repeat(30));
  await b.locator("#tab-chat").filter({hasText:/2/}).waitFor({timeout:16000});
  await click(b,"#tab-chat");
  await frames(b);
  assert.ok(await b.locator("#tab-chat:focus").count());
  const first=b.locator("#messages article").nth(1);
  assert.ok(await first.locator("summary").evaluate(el=>{
    const r=el.getBoundingClientRect(), box=el.closest("#messages").getBoundingClientRect();
    return r.top>=box.top && r.bottom<=box.bottom;
  }),"do not skip the first unread note");
  assert.equal(await b.locator("#messages article").count(),3);
  assert.ok(await b.isHidden("#show-latest"));
});
