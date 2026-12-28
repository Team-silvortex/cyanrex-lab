import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { buildWorkIdentity } from "../build-work-identity.mjs";
import { browserProfile } from "../../frontend/tests/helpers/personalBrowser.mjs";
import { encodeTextHandoff } from "../../engine/src/bin/cyanrex-platform/session_ui/task-save/taskTextHandoff.js";
import { groupHost } from "./helpers/groupHost.mjs";
import { action, asFile, click, confirm, create, fixture, identity, idle, invite, joinRoom, member, open, phrase, post } from "./helpers/groupPages.mjs";

const focused = (p, selector) => p.locator(selector).evaluate(el=>el===document.activeElement);
const current = p=>p.evaluate(()=>document.activeElement.id || document.activeElement.tagName);

test("a cross-site link is refused and direct group navigation still requires an identity",async t=>{
  const {launch}=await browserProfile(t,{viewport:{width:411,height:756},hasTouch:true,isMobile:true});
  const host=await groupHost(t,(await identity()).actor);
  await host.initialize();
  await host.launch();
  const context=await launch();
  const external=await context.newPage();
  const url=host.origin+"/platform/";
  // An opaque origin lets Chrome generate the navigation metadata without a second server.
  await external.goto("data:text/html,"+encodeURIComponent('<a href="'+url+'">Open group</a>'));
  const [blocked]=await Promise.all([
    external.waitForResponse(url),
    external.getByRole("link",{name:"Open group"}).tap(),
  ]);
  assert.equal(blocked.status(),403);
  assert.equal(await blocked.request().headerValue("sec-fetch-site"),"cross-site");
  assert.equal(blocked.headers()["cache-control"],"no-store");
  // Chrome may still be rendering its own 403 error page in the first tab.
  const p=await context.newPage();
  const direct=await p.goto(url);
  assert.equal(direct.status(),200);
  assert.equal(await direct.request().headerValue("sec-fetch-site"),"none");
  await p.locator("#unlock-key").waitFor();
  assert.equal(await p.locator("#work").isVisible(),false);
  assert.equal(await p.locator("#work > *").count(),0);
});

test("the offline kit points to the field to fix, clears the error and never reopens the file picker",async t=>{
  const {launch,path}=await browserProfile(t,{viewport:{width:320,height:570},hasTouch:true,isMobile:true});
  const context=await launch(true);
  const p=await context.newPage();
  const outside=[];
  p.on("request",r=>{if (!r.url().startsWith("file:")) outside.push(r.method());});
  p.on("filechooser",()=>outside.push("filechooser"));
  await p.goto(pathToFileURL(await buildWorkIdentity(path)).href);
  for (const [value,field] of [["short","new-phrase"],[phrase,"repeat-phrase"]]) {
    await p.fill("#new-phrase",value);
    await p.fill("#repeat-phrase","short");
    await p.press("#repeat-phrase","Enter");
    await p.locator("#identity-status[data-key=mismatch]").waitFor();
    assert.equal(await current(p),field);
    assert.equal(await p.getAttribute("#"+field,"aria-invalid"),"true");
    assert.equal(await p.getAttribute("#"+field,"aria-describedby"),"identity-status");
    await p.fill("#"+field,phrase);
    assert.equal(await p.locator('#start [aria-invalid="true"]').count(),0);
    assert.equal(await p.textContent("#identity-status"),"");
  }
  await p.press("#show-open","Enter");
  assert.equal(await current(p),"key-file");
  await p.setInputFiles("#key-file",asFile("unreadable.json","{}"));
  await p.fill("#phrase",phrase);
  await p.press("#phrase","Enter");
  await p.locator("#identity-status[data-key=unlockFailed]").waitFor();
  assert.equal(await current(p),"key-file");
  assert.equal(await p.getAttribute("#key-file","aria-describedby"),"identity-status");
  assert.equal(await p.inputValue("#key-file"),"");
  assert.equal(await p.inputValue("#phrase"),"");
  await p.press("#show-create","Enter");
  assert.equal(await current(p),"new-phrase");
  assert.equal(await p.textContent("#identity-status"),"");
  assert.deepEqual(outside,[]);
});

test("keyboard navigation keeps one active panel and a safe way back to the same group",async t=>{
  const {page,requests}=await fixture(t);
  const p=await page(0);
  assert.equal(await current(p),"groups-title");
  await create(p,"Minutes");
  assert.equal(await current(p),"room-title");
  const tabs=p.getByRole("tablist",{name:"Minutes"});
  assert.equal(await tabs.getByRole("tab").count(),3);
  const writes=requests.length;
  const panel=async name=>{
    assert.equal(await p.getByRole("tabpanel").count(),1);
    const tab=tabs.getByRole("tab",{selected:true});
    assert.equal(await tab.getAttribute("id"),"tab-"+name);
    const actual=p.getByRole("tabpanel");
    assert.equal(await actual.getAttribute("aria-labelledby"),"tab-"+name);
    assert.equal(await actual.getAttribute("id"),await tab.getAttribute("aria-controls"));
    assert.equal(await tabs.locator('[tabindex="0"]').count(),1);
  };
  await panel("chat");
  await p.keyboard.press("Tab");
  assert.equal(await current(p),"tab-chat");
  for (const [key,name] of [["ArrowLeft","archive"],["ArrowRight","chat"],["End","archive"],["Home","chat"],["ArrowRight","people"]]) {
    await p.keyboard.press(key);
    assert.equal(await current(p),"tab-"+name);
    await panel("chat");
  }
  await p.keyboard.press("Enter");
  await idle(p);
  await panel("people");
  assert.equal(await current(p),"tab-people");
  assert.equal(await p.locator("#composer").count(),0);
  await p.keyboard.press("Tab");
  assert.equal(await current(p),"invite-id");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("End");
  await p.keyboard.press("Space");
  await idle(p);
  await panel("archive");
  assert.equal(await current(p),"tab-archive");
  assert.equal(requests.length,writes);
  // Browsing backwards without selecting must not leave two stops in the tablist.
  await p.keyboard.press("ArrowLeft");
  assert.equal(await current(p),"tab-people");
  await p.keyboard.press("Tab");
  assert.equal(await current(p),"delivery-file");
  await p.keyboard.press("Shift+Tab");
  assert.equal(await current(p),"tab-archive");
  await click(p,"#home");
  assert.ok(await focused(p,"#groups button"));
  await p.keyboard.press("Enter");
  await idle(p);
  assert.equal(await current(p),"room-title");
  await p.press("#lock","Enter");
  assert.equal(await current(p),"key-file");
  assert.equal(await p.locator("#work *").count(),0);
  assert.equal(await p.textContent("#feedback"),"");
});

test("same-name members have distinct actions, cancellation preserves the right row and never offers a handover",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1), c=await page(2);
  const name="Workshop";
  await create(a,name);
  await invite(a,people[1]);
  assert.equal(await a.getByRole("heading",{name:"Pending invitations",level:2}).count(),1);
  await invite(a,people[2]);
  await joinRoom(b,name,"Zhou");
  await joinRoom(c,name,"Zhou");
  await click(a,"#refresh");
  const rows=member(a,"Zhou");
  assert.equal(await rows.count(),2);
  for (const row of await rows.all()) await row.locator("summary").press("Enter");
  for (const person of people.slice(1,3)) {
    const button=a.getByRole("button",{name:new RegExp("Offer handover.*Zhou.*"+person.actor.slice(-8))});
    assert.equal(await button.count(),1);
    await button.press("Enter");
    await a.getByRole("dialog",{name:"Offer handover"}).waitFor();
    assert.ok((await a.innerText("#confirm")).includes(person.actor));
    assert.equal(await current(a),"confirm-review");
    await a.keyboard.press("Enter");
    assert.ok(await a.isVisible("#confirm"));
    await a.keyboard.press("Escape");
    await idle(a);
    assert.ok(await button.evaluate(el=>el===document.activeElement));
    assert.equal(await rows.locator("details[open]").count(),2);
  }
  assert.equal(requests.filter(type=>type==="offer").length,0);
  const row=rows.filter({hasText:people[1].actor});
  await action(row,"delegate").press("Enter");
  await confirm(a);
  assert.ok(await row.locator("summary").evaluate(el=>el===document.activeElement));
  assert.equal(await rows.locator("details[open]").count(),0);
  assert.equal(requests.filter(type=>type==="delegate").length,1);
});

test("a long delivery has one keyboard scroll area with reachable controls on a narrow or short screen",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), p=await page(1);
  await create(a,"Documents");
  await invite(a,people[1]);
  await joinRoom(p,"Documents","Reader");
  await click(p,"#tab-archive");
  const text="Long minutes / 纪要\n".repeat(240)+"End of minutes";
  const file=await encodeTextHandoff(7,{kind:"text",filename:"minutes.txt",language:"text",text});
  for (const [width,height,lang] of [[320,510,"zh-CN"],[568,320,"es"]]) {
    await p.setViewportSize({width,height});
    await p.selectOption("#language",lang);
    await p.setInputFiles("#delivery-file",asFile("minutes.json",file));
    await p.press("#preview-delivery","Enter");
    const dialog=p.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await current(p),"confirm-review");
    assert.equal(await dialog.getByRole("region").count(),1);
    assert.ok(await p.evaluate(()=>{
      const dialog=document.querySelector("#confirm");
      const review=document.querySelector("#confirm-review");
      const cancel=document.querySelector("#cancel-action"), yes=document.querySelector("#confirm-action");
      const height=el=>el.getBoundingClientRect().height;
      return dialog.scrollHeight<=dialog.clientHeight+1 && dialog.scrollWidth<=dialog.clientWidth+1
        && review.scrollTop===0 && review.scrollHeight>review.clientHeight && height(review)>54
        && review.getBoundingClientRect().bottom<=dialog.querySelector(".actions").getBoundingClientRect().top
        && [cancel,yes].every(el=>height(el)>=44 && el.getBoundingClientRect().bottom<=innerHeight);
    }));
    assert.equal(await p.textContent(".preview"),text);
    await p.keyboard.press("End");
    await p.waitForFunction(()=>{
      const el=document.querySelector("#confirm-review");
      return el.scrollTop>0 && Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<2;
    });
    await p.keyboard.press("Tab");
    assert.ok(await focused(p,"#confirm summary"));
    await p.keyboard.press("Tab");
    assert.equal(await current(p),"cancel-action");
    await p.keyboard.press("Enter");
    await idle(p);
    assert.equal(await current(p),"delivery-file");
    assert.equal(await p.inputValue("#delivery-file"),"");
    assert.equal(requests.filter(k=>k==="deliver").length,0);
  }
});

test("the live region survives a redraw and a delayed response does not take focus from Lock",async t=>{
  const {page,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Typing");
  const feedback=a.locator("#feedback");
  assert.equal(await feedback.count(),1);
  const original=await feedback.elementHandle();
  const resume=Promise.withResolvers();
  const isOpen=r=>r.url().endsWith("/platform/groups/request") && JSON.parse(r.postDataJSON().payload).kind==="open";
  const holding=async route=>{
    if (isOpen(route.request())) await resume.promise;
    await route.continue();
  };
  await a.route("**/platform/groups/request",holding);
  try {
    await a.fill("#composer","Text must stay out of status");
    await Promise.all([a.waitForRequest(isOpen),a.press("#composer","Control+Enter")]);
    assert.equal(await a.getAttribute("#work","aria-busy"),"true");
    await a.focus("#lock");
  } finally { resume.resolve(); }
  await idle(a);
  await a.unroute("**/platform/groups/request",holding);
  assert.equal(await current(a),"lock");
  assert.ok(await original.evaluate(el=>el===document.querySelector("#feedback") && el.isConnected));
  assert.equal(await feedback.getAttribute("role"),"status");
  assert.equal(await feedback.getAttribute("aria-atomic"),"true");
  assert.equal(await feedback.textContent(),await a.innerText('#status[data-key="committed"]'));
  assert.ok(!(await feedback.textContent()).includes("Text must stay out"));
  await a.keyboard.press("Enter");
  assert.equal(await current(a),"key-file");
  assert.equal(await feedback.textContent(),"");
  assert.equal(requests.filter(k=>k==="post").length,1);
});

test("from two unlocked profiles, only real tab stops and keystrokes are needed to create, invite, write and leave",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  async function move(p,selector,key="Tab") {
    for (let n=0;n<9;n++) {
      if (await p.evaluate(s=>document.activeElement.matches(s),selector)) return;
      await p.keyboard.press(key);
    }
    assert.fail("Cannot reach "+selector+" with "+key);
  }
  async function accept(p) {
    await p.keyboard.press("Enter");
    await p.getByRole("dialog").waitFor();
    assert.equal(await current(p),"confirm-review");
    await p.keyboard.press("Tab");
    assert.equal(await current(p),"cancel-action");
    await p.keyboard.press("Tab");
    assert.equal(await current(p),"confirm-action");
    await p.keyboard.press("Space");
    await idle(p);
  }
  async function refresh(p) {
    await move(p,"#refresh","Shift+Tab");
    await p.keyboard.press("Enter");
    await idle(p);
  }
  async function switchPanel(p,key,name) {
    await move(p,"[role=tab]","Shift+Tab");
    await p.keyboard.press(key);
    await p.keyboard.press("Enter");
    await idle(p);
    assert.equal(await current(p),"tab-"+name);
  }
  await a.bringToFront();
  await move(a,"#group-name");
  await a.keyboard.insertText("编辑部");
  await move(a,"#creator-alias");
  await a.keyboard.insertText("Lin");
  await move(a,"#create-group");
  await accept(a);
  await move(a,"#tab-chat");
  await switchPanel(a,"ArrowRight","people");
  await move(a,"#invite-id");
  await a.keyboard.insertText(people[1].actor);
  await move(a,"#invite");
  await accept(a);
  await b.bringToFront();
  await refresh(b);
  await move(b,"#invitations input");
  await b.keyboard.insertText("Zhou");
  await move(b,'[data-action="join"]');
  await accept(b);
  await move(b,"#skip-messages");
  await b.keyboard.press("Enter");
  await b.keyboard.insertText("请核对纪要");
  await b.keyboard.press("Control+Enter");
  await idle(b);
  await a.bringToFront();
  await refresh(a);
  await move(a,"#tab-people");
  await switchPanel(a,"Home","chat");
  assert.equal(await a.innerText("#messages article .body"),"请核对纪要");
  await move(a,"#messages summary");
  await a.keyboard.press("Enter");
  assert.ok((await a.innerText("#messages details")).includes(people[1].actor));
  await b.bringToFront();
  await switchPanel(b,"ArrowRight","people");
  await move(b,"#roster article:has(#leave) summary");
  await b.keyboard.press("Enter");
  await move(b,"#leave");
  await accept(b);
  assert.equal(await current(b),"groups-title");
  assert.equal(await b.locator("#messages, #groups button").count(),0);
  await move(b,"#lock","Shift+Tab");
  await b.keyboard.press("Space");
  assert.equal(await current(b),"key-file");
  assert.deepEqual(requests.filter(k=>!["home","open","sync"].includes(k)),
    ["create","invite","join","post","leave"]);
});

test("a reader can skip the bylines or jump to the first new message without losing a mobile draft", {timeout:45000},async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  const name="Review";
  await create(a,name);
  await invite(a,people[1]);
  await joinRoom(b,name,"Zhou");
  await click(a,"#refresh");
  for (let i=1;i<=3;i++) await post(a,"Part "+i+"\n"+"Example of a long discussion.\n".repeat(12));
  await b.bringToFront();
  await click(b,"#refresh");
  await b.locator("#messages article").nth(2).waitFor();
  await b.waitForFunction(()=>{
    const log=document.querySelector("#messages");
    return log.scrollHeight-log.clientHeight-log.scrollTop<2;
  });
  await b.press("#tab-chat","Tab");
  assert.equal(await current(b),"skip-messages");
  assert.ok(await b.locator("#messages").evaluate(log=>log.scrollHeight-log.clientHeight-log.scrollTop<2),
    "showing the keyboard shortcut must keep the newest line visible");
  await b.keyboard.press("Enter");
  assert.equal(await current(b),"composer");
  assert.equal(await b.getAttribute("#composer","aria-describedby"),"audience");
  const draft="Mobile · 正在编辑";
  await b.fill("#composer",draft);
  const before=await b.evaluate(()=>{
    document.querySelector("#messages").scrollTop=5;
    const input=document.querySelector("#composer");
    input.setSelectionRange(2,6);
    return input.getBoundingClientRect().top;
  });
  await post(a,"First new line");
  await post(a,"Second new line");
  await b.locator("#messages article").filter({hasText:"Second new line"}).waitFor({timeout:16000});
  assert.ok(await b.isVisible("#show-latest"));
  assert.match(await b.innerText("#show-latest"),/2/);
  assert.equal(await current(b),"composer");
  assert.deepEqual(await b.evaluate(()=>{
    const input=document.querySelector("#composer");
    return [document.querySelector("#messages").scrollTop,input.selectionStart,input.selectionEnd,input.getBoundingClientRect().top];
  }),[5,2,6,before]);
  // The button can still be on screen when the top of the discussion has
  // scrolled past it, for instance with a short landscape viewport.
  await b.setViewportSize({width:568,height:320});
  await b.locator("#show-latest").evaluate(el=>el.scrollIntoView({block:"start"}));
  assert.ok(await b.locator("#messages").evaluate(el=>el.getBoundingClientRect().top<0));
  await b.press("#show-latest","Enter");
  assert.ok(await b.isHidden("#show-latest"));
  const first=b.locator("#messages article").filter({hasText:"First new line"});
  assert.ok(await first.locator("summary").evaluate(el=>{
    const box=el.getBoundingClientRect(), style=getComputedStyle(el);
    const edge=box.bottom+parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
    return el===document.activeElement && style.outlineStyle!=="none"
      && box.top>=document.querySelector("#messages").getBoundingClientRect().top
      && edge<=el.closest("article").querySelector(".body").getBoundingClientRect().top;
  }),"the focus ring must not cover the beginning of the message");
  assert.ok(await first.locator("summary").evaluate(el=>{
    const box=el.getBoundingClientRect();
    return box.top>=4 && box.bottom<=innerHeight-4;
  }),"the focused byline must also be visible in the page viewport");
  assert.equal(await b.inputValue("#composer"),draft);
  assert.equal(requests.filter(k=>k==="post").length,5);
  await click(b,"#home");
  assert.equal(await b.locator("#show-latest").count(),0);
  await open(b,name);
  assert.equal(await b.inputValue("#composer"),draft);
  assert.ok(await b.isHidden("#show-latest"));
});

test("invalid invite text stays editable and cannot open a confirmation or send a request",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0);
  await create(a,"Workshop");
  await click(a,"#tab-people");
  for (const raw of ["short",people[0].actor,"g".repeat(64),"a".repeat(65)]) {
    await a.fill("#invite-id",raw);
    assert.equal(await a.inputValue("#invite-id"),raw);
    assert.equal(await a.getAttribute("#invite-id","aria-invalid"),"true");
    assert.equal(await a.getAttribute("#invite-id","aria-describedby"),"invite-error");
    assert.ok(await a.isVisible("#invite-error"));
    assert.ok(await a.isDisabled("#invite"));
  }
  await a.fill("#invite-id"," "+people[1].actor+" ");
  assert.equal(await a.getAttribute("#invite-id","aria-invalid"),"false");
  assert.ok(await a.isHidden("#invite-error"));
  assert.ok(await a.isEnabled("#invite"));
  await a.press("#invite","Enter");
  await a.getByRole("dialog").waitFor();
  await a.keyboard.press("Escape");
  await idle(a);
  assert.equal(await a.inputValue("#invite-id")," "+people[1].actor+" ");
  assert.equal(await current(a),"invite");
  assert.equal(requests.filter(k=>k==="invite").length,0);
});

test("lock, tabs and the read confirmation remain reachable at double text size in all six locales",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  await create(a,"Workshop");
  await invite(a,people[1]);
  await joinRoom(b,"Workshop","Zhou");
  await click(a,"#refresh");
  await click(a,"#tab-archive");
  const note=await encodeTextHandoff(1,{kind:"text",filename:"minutes.txt",language:"text",text:"Agenda"});
  await a.setInputFiles("#delivery-file",asFile("agenda.json",note));
  await a.click("#preview-delivery");
  await confirm(a);
  await click(a,"#tab-people");
  await member(a,"Zhou").locator("summary").press("Enter");
  await action(a,"offer").press("Enter");
  await confirm(a);
  await click(b,"#refresh");
  await b.setViewportSize({width:320,height:640});
  await b.evaluate(()=>{document.documentElement.style.fontSize="200%";});
  await click(b,"#tab-archive");
  for (const lang of ["es","en","ja","ko","zh-CN","zh-Hant"]) {
    await b.selectOption("#language",lang);
    assert.ok(await b.evaluate(()=>{
      const q=s=>document.querySelector(s);
      return document.documentElement.scrollWidth<=320 && q(".crest").offsetWidth===q(".crest").offsetHeight
        && [q(".bar"),q("#lock"),...document.querySelectorAll('[role="tab"]')].every(el=>
          el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=320);
    }),lang+" navigation");
    await action(b,"read").press("Enter");
    await b.getByRole("dialog").waitFor();
    assert.ok(await b.evaluate(()=>{
      const bounds=s=>document.querySelector(s).getBoundingClientRect();
      return bounds("#confirm-title").top>=0 && bounds("#confirm-review").height>=60 &&
        bounds("#confirm-action").right<=320 && bounds("#confirm-action").bottom<=640;
    }),lang+" review");
    await b.keyboard.press("Escape");
    await idle(b);
    assert.ok(await action(b,"read").evaluate(el=>el===document.activeElement));
    assert.ok(await b.isDisabled("#accept"));
  }
  assert.equal(requests.filter(k=>k==="attest" || k==="accept").length,0);
  await b.emulateMedia({forcedColors:"active"});
  const selected=b.getByRole("tab",{selected:true});
  await selected.focus();
  assert.ok(await selected.evaluate(el=>getComputedStyle(el).textDecorationLine.includes("underline")));
});

test("manual send returns to the writer and cancelling a delegated send keeps the original selection",async t=>{
  const {page,people,requests}=await fixture(t);
  const a=await page(0), b=await page(1);
  const name="Editing";
  await create(a,name);
  await invite(a,people[1]);
  await joinRoom(b,name,"Zhou");
  await click(a,"#refresh");
  const row=member(a,"Zhou");
  await row.locator("summary").press("Enter");
  await action(row,"delegate").press("Enter");
  await confirm(a);
  await click(b,"#refresh");
  await b.fill("#composer","First post");
  await b.press("#post","Enter");
  await idle(b);
  assert.equal(await current(b),"composer");
  await b.press("#tab-chat","Tab");
  await b.keyboard.press("Enter");
  assert.equal(await current(b),"speaker");
  await b.selectOption("#speaker",{index:1});
  const text="Review · 新闻";
  await b.fill("#composer",text);
  await b.locator("#composer").evaluate(el=>el.setSelectionRange(1,4));
  await b.keyboard.press("Control+Enter");
  await b.getByRole("dialog").waitFor();
  assert.ok((await b.innerText("#confirm")).includes(people[0].actor));
  await b.keyboard.press("Escape");
  await idle(b);
  assert.equal(await current(b),"composer");
  assert.equal(await b.inputValue("#composer"),text);
  assert.deepEqual(await b.locator("#composer").evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,4]);
  assert.equal(await b.locator("#speaker").evaluate(el=>el.selectedIndex),1);
  assert.equal(requests.filter(k=>k==="post").length,1);
});
