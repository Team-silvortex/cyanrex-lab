// Real Chrome and shipped workspace UI/CSP. All replies are synthetic.
// The separate PostgreSQL / Chrome test uses three actual sign-ins.
import assert from "node:assert/strict";
import { test } from "node:test";
import { id } from "./reviewBrowserFixture.mjs";
import { active, open, requests, sha256, states } from "./reviewFilePanel.mjs";
import { reachable } from "./platformMobile.mjs";
import { card, file, source, original, part, digest } from "./helpers/fileHandoff.mjs";
import { setupReadback } from "./helpers/fileReadback.mjs";
import { labels } from "../../engine/src/platform_http/review/ui/file-labels.js";

const code = n => new Response("{}", { status: n });
const locales = ["en","zh-CN","ko","zh-Hant"];

async function inside(page) {
  assert.ok(await page.evaluate(() =>
    ["files-panel","files-body","files-card"].every(key => {
      const box = document.getElementById(key) ?? document.querySelector("." + key);
      return box.scrollWidth <= box.clientWidth+1;
    }) && document.documentElement.scrollWidth <= innerWidth));
}

for (const [index, locale] of locales.entries()) {
  test("mobile preserves a readable card, destination, default cancel and four-language controls · " + locale, async t => {
    const long = { ...card, title: "📎".repeat(48), entries: [{ ...card.entries[0], name: "A".repeat(124)+".bin",
      note: "<img src=private>"+"备注".repeat(244), cover: Buffer.alloc(11520,0x36).toString("base64") }] };
    const { page, calls } = await open(t, { locale, width: [320,360,375,412][index], documents:[card,long] });
    await states(page,"available");
    assert.equal(await page.textContent("#thread-files"), labels.files[index]);
    assert.equal(await page.textContent("#file-name"),long.entries[0].name);
    assert.equal(await page.locator("#files-panel img").count(),0);
    assert.ok(await page.isVisible("#file-cover"));
    await inside(page);
    await page.tap("#file-details summary");
    assert.equal(await page.textContent("#file-sha"), sha256);
    await inside(page);
    await reachable(page.locator("#download-original"));
    await page.tap("#download-original");
    await states(page,"confirm-download");
    assert.equal(await page.textContent("#files-confirm"),labels.confirmDownload[index]);
    assert.equal(await page.textContent("#file-destination"), labels.browser[index]+" · "+long.entries[0].name);
    assert.ok((await page.textContent("#file-bytes")).includes("MiB"));
    assert.ok(await page.locator("#files-cancel").evaluate(e => e === document.activeElement));
    await inside(page);
    assert.ok(await page.evaluate(() =>
      document.querySelector("#file-destination").getBoundingClientRect().bottom <=
        document.querySelector("#files-confirm").getBoundingClientRect().top),
      "the confirmation must follow the entire destination, even with a long note");
    for (const button of ["#files-cancel","#files-confirm","#files-close"]) await reachable(page.locator(button));
    await page.keyboard.press("Escape");
    await states(page,"available");
    assert.ok(await page.locator("#download-original").evaluate(button=>button===document.activeElement));
    await page.click("#files-close");
    assert.equal(await page.inputValue("#message-text"), "draft remains private");
    assert.deepEqual(requests(calls), ["files/list","files/status"]);
  });
}

test("opening a multi-item library never preselects a private first item and cancel resets the choice",async t=>{
  const {page,calls}=await open(t,{owner:true,width:360,documents:[],locale:"zh-CN"});
  await states(page,"empty");
  const selection=file("library.cyanrex",Buffer.from(JSON.stringify(source)));
  for (const value of ["1","0"]) {
    await page.setInputFiles("#snapshot-input",selection);
    await states(page,"select");
    assert.equal(await page.inputValue("#snapshot-choice"),"");
    assert.ok(await page.isDisabled("#snapshot-preview"));
    assert.ok(await page.isHidden("#files-confirm"));
    assert.ok(await page.isHidden("#files-card"));
    await page.selectOption("#snapshot-choice",value);
    assert.ok(await page.isEnabled("#snapshot-preview"));
    await page.tap("#snapshot-preview");
    await states(page,"confirm-send");
    assert.equal(await page.textContent("#file-name"),source.entries[Number(value)].name);
    assert.equal(await page.locator("#snapshot-choice option").count(),0);
    await page.keyboard.press("Escape");
    await states(page,"empty");
    assert.ok(await page.locator("#snapshot-input").evaluate(input=>input===document.activeElement));
  }
  assert.deepEqual(requests(calls),["files/list"]);
});

test("a snapshot chosen before closing the panel stays unread after reopening the same discussion", async t => {
  const { page, calls } = await open(t, { owner: true, documents: [] });
  await states(page, "empty");
  const snapshot = file("reading.cyanrex", Buffer.from(JSON.stringify(source)));
  const [late] = await Promise.all([page.waitForEvent("filechooser"), page.click("#snapshot-input")]);
  await page.click("#files-close");
  await page.click("#thread-files");
  await states(page, "empty");
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    window.snapshotReads = 0;
    File.prototype.arrayBuffer = function () { window.snapshotReads++; return read.call(this); };
  });
  await late.setFiles(snapshot);
  assert.equal(await page.evaluate(() => window.snapshotReads), 0);
  assert.equal(await page.getAttribute("#files-state", "data-state"), "empty");
  assert.equal(await page.locator("#snapshot-choice option").count(), 0);
  assert.equal(await page.inputValue("#snapshot-input"), "");
  assert.equal(await page.inputValue("#message-text"), "draft remains private");
  await page.setInputFiles("#snapshot-input", snapshot);
  await states(page, "select");
  assert.equal(await page.evaluate(() => window.snapshotReads), 1);
  assert.equal(await page.inputValue("#snapshot-choice"), "");
  assert.ok(await page.isDisabled("#snapshot-preview"));
  assert.deepEqual(requests(calls), ["files/list", "files/list"]);
});

test("a pending original choice expires even after returning to the same card", async t => {
  const first = { ...card, entries: [{ ...card.entries[0], name: "First.bin" }] };
  const { page, calls } = await open(t, { owner: true, documents: [first, card], replies: {
    "files/status": ({ thread, snapshot_id }) => ({ thread, snapshot_id, state: "snapshot", expires_at: 2100000000 }),
  } });
  await states(page, "snapshot");
  const [late] = await Promise.all([page.waitForEvent("filechooser"), page.click("#original-input")]);
  for (const [index, doc] of [[0, first], [1, card]]) {
    await page.selectOption("#files-list", { index });
    await page.locator("#file-name").filter({ hasText: doc.entries[0].name }).waitFor();
    await states(page, "snapshot");
  }
  await late.setFiles(file("old.bin", original));
  assert.ok(await page.isDisabled("#prepare-upload"));
  assert.equal(await page.inputValue("#original-input"), "");
  await page.setInputFiles("#original-input", file("current.bin", original));
  assert.ok(await page.isEnabled("#prepare-upload"));
  assert.deepEqual(requests(calls), ["files/list", "files/status", "files/status", "files/status"]);
});

test("a delayed list change cannot replace a pending download confirmation", async t => {
  const first = { ...card, entries: [{ ...card.entries[0], name: "First.bin" }] };
  const { page, calls } = await open(t, { documents: [first, card] });
  await states(page, "available");
  const chosen = await page.inputValue("#files-list");
  await page.tap("#download-original");
  await states(page, "confirm-download");
  const destination = await page.textContent("#file-destination");
  // Deliver the old field's event after the user has moved to confirmation.
  const after = await page.locator("#files-list").evaluate(list => {
    list.selectedIndex = 0;
    list.dispatchEvent(new Event("change"));
    return document.querySelector("#files-state").dataset.state;
  });
  assert.equal(after, "confirm-download");
  assert.equal(await page.textContent("#file-destination"), destination);
  await page.tap("#files-cancel");
  await states(page, "available");
  assert.equal(await page.inputValue("#files-list"), chosen);
  assert.equal(await page.textContent("#file-name"), card.entries[0].name);
  assert.deepEqual(requests(calls), ["files/list", "files/status"]);
});

test("a snapshot download hands off only the card, a changed suggested name is visible before confirming the original",async t=>{
  const doc={...card,entries:[{...card.entries[0],name:"invoice.html"}]};
  const {page,calls}=await open(t,{documents:[doc],locale:"zh-Hant",width:320});
  await states(page,"available");
  const [copy]=await Promise.all([page.waitForEvent("download"),page.tap("#save-snapshot")]);
  assert.equal(copy.suggestedFilename(),"snapshot.cyanrex");
  assert.ok(await page.isVisible("#snapshot-handoff"));
  assert.equal(await page.textContent("#snapshot-handoff"),labels.snapshotHanded[3]);
  assert.equal(await page.getAttribute("#files-state","data-state"),"available");
  await page.tap("#download-original");
  await states(page,"confirm-download");
  assert.equal(await page.textContent("#file-name"),"invoice.html");
  assert.ok((await page.textContent("#file-destination")).endsWith("invoice.html.bin"));
  assert.ok(await page.isHidden("#snapshot-handoff"));
  await page.tap("#files-cancel");
  await states(page,"available");
  assert.ok(await page.isHidden("#snapshot-handoff"));
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});

test("a fresh snapshot can be saved during an original-store outage, but loses visibility on denial", async t => {
  let response = 503;
  const { page, calls } = await open(t, { replies: { "files/status": () => code(response) } });
  await states(page,"unavailable");
  assert.equal(await page.textContent("#file-name"),card.entries[0].name);
  assert.ok(await page.isVisible("#save-snapshot"));
  for (const button of ["download-original","pick-destination","allow-original","revoke-original"])
    assert.ok(await page.isHidden("#" + button));
  response = 404;
  await page.click("#files-refresh");
  await states(page,"denied");
  assert.equal(await page.textContent("#file-name"),"");
  assert.ok(await page.isHidden("#save-snapshot"));
  assert.deepEqual(requests(calls),["files/list","files/status","files/list","files/status"]);
});

for (const status of [401, 403]) {
  test("a session denial clears the modal, conversation and local input · " + status, async t => {
    const {page, state, calls} = await open(t,{replies:{"files/manifest":()=>code(status)}});
    await states(page,"available");
    await page.click("#download-original");
    await states(page,"confirm-download");
    await page.click("#files-confirm");
    await state("error");
    assert.ok(await page.isHidden("#files-panel"));
    assert.ok(await page.isHidden("#thread-panel"));
    for (const key of ["file-name","file-note","file-long-note","file-fingerprint","file-sha",
      "files-list","files-peer","files-context","thread-peer","thread-title"]) {
      assert.equal(await page.textContent("#"+key),"",key);
    }
    assert.equal(await page.inputValue("#message-text"), "");
    assert.deepEqual(requests(calls),["files/list","files/status","files/manifest"]);
  });
}

test("refresh after a failed change keeps the chosen card even when the next list temporarily omits it", async t => {
  const first={...card,entries:[{...card.entries[0],name:"First.bin"}]};
  let missing=false, fail=true;
  const {page,calls}=await open(t,{replies:{
    "files/list":thread=>({thread,cards:[first,card].map((doc,i)=>({
      snapshot_id:id(30+i),snapshot:JSON.stringify(doc),
    })).slice(missing?1:0)}),
    "files/status":({thread,snapshot_id})=>fail && snapshot_id===id(30)?code(503):active(thread,snapshot_id),
  }});
  await states(page,"available");
  assert.equal(await page.inputValue("#files-list"),id(31));
  await page.selectOption("#files-list",id(30));
  await states(page,"failed");
  assert.equal(await page.textContent("#file-name"),"");
  missing=true;
  fail=false;
  for (let i=0;i<2;i++) {
    await page.click("#files-refresh");
    await states(page,"denied");
    assert.ok(await page.isHidden("#download-original"));
    assert.equal(await page.textContent("#file-name"),"");
  }
  missing=false;
  await page.click("#files-refresh");
  await states(page,"available");
  assert.equal(await page.inputValue("#files-list"),id(30));
  assert.equal(await page.textContent("#file-name"),"First.bin");
  assert.deepEqual(calls.filter(x=>x.action==="files/status").map(x=>x.data.snapshot_id),[id(31),id(30),id(30)]);
  assert.deepEqual(requests(calls),["files/list","files/status","files/status","files/list","files/list","files/list","files/status"]);
});

test("the last version must not silently replace a failed selection", async t => {
  let revoked = false;
  const { page, calls } = await open(t, { documents:[card, { ...card, title: "Latest" }], replies:{
    "files/status": ({thread,snapshot_id}) => revoked && snapshot_id===id(30) ?
      {thread,snapshot_id,state:"revoked",expires_at:2100000000} : active(thread,snapshot_id),
    "files/manifest": () => { revoked = true; return code(404); },
  }});
  await states(page,"available");
  await page.selectOption("#files-list",{index:0});
  await states(page,"available");
  await page.click("#download-original");
  await states(page,"confirm-download");
  await page.click("#files-confirm");
  await states(page,"denied");
  await page.click("#files-refresh");
  await states(page,"revoked");
  assert.equal(await page.inputValue("#files-list"),id(30));
  assert.equal(await page.textContent("#file-group"),card.title);
  assert.ok(await page.isHidden("#download-original"));
  assert.equal(requests(calls).filter(name=>name==="files/manifest").length,1);
});

test("only the inspected selection is sent once, then a lost reply requires a fresh list", async t => {
  const documents = [];
  const { page, calls } = await open(t,{owner:true, width:320, documents, replies:{
    "files/send": () => null,
  }});
  await states(page,"empty");
  await page.setInputFiles("#snapshot-input",file("library.cyanrex",Buffer.from(JSON.stringify(source))));
  await states(page,"select");
  await page.selectOption("#snapshot-choice","1");
  await page.tap("#snapshot-preview");
  await states(page,"confirm-send");
  await inside(page);
  assert.ok(!(await page.innerText("#files-panel")).includes("Private.bin"));
  await page.locator("#files-confirm").evaluate(button=>{button.click(); button.click();});
  await states(page,"uncertain");
  const sent = calls.filter(row=>row.action==="files/send");
  assert.equal(sent.length,1);
  assert.equal(sent[0].data.snapshot,JSON.stringify(card));
  assert.ok(await page.isHidden("#files-confirm"));
  await page.tap("#files-close");
  assert.equal(await page.inputValue("#message-text"),"draft remains private");
  assert.deepEqual(requests(calls),["files/list","files/send"]);
});

const largeCard = { ...card, entries:[{...card.entries[0], bytes:20 * 1024 ** 3}] };

test("an unmodified browser offers a large original only with a streaming destination", async t => {
  const {page,calls}=await open(t,{documents:[largeCard],locale:"zh-CN",width:360});
  const supported=await page.evaluate(()=>typeof window.showDirectoryPicker==="function");
  await states(page,supported?"available":"needsPicker");
  assert.equal(await page.isVisible("#pick-destination"),supported);
  assert.equal(await page.isVisible("#file-settings"),supported);
  assert.ok(await page.isHidden("#download-original"));
  assert.ok(await page.isVisible("#save-snapshot"));
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});

// The panel evaluates support on entry, before the first folder action.
async function openWithPicker(t, options, install, settings) {
  const ui=await open(t,{...options,beforeFiles:page=>page.evaluate(install,settings)});
  await states(ui.page,"available");
  return ui;
}

test("a 20 GiB card needs a streaming destination and never fetches bytes before confirmation", async t => {
  const {page,calls}=await openWithPicker(t,{documents:[largeCard],locale:"zh-CN",width:360},() => {
    window.showDirectoryPicker = async () => { throw new DOMException("cancelled", "AbortError"); };
  });
  assert.match(await page.textContent("#file-bytes"), /20 GiB/);
  assert.ok(await page.isHidden("#download-original"));
  await page.click("#pick-destination");
  await states(page,"stopped");
  assert.ok(await page.isHidden("#files-confirm"));
  await page.evaluate(() => { window.showDirectoryPicker = undefined; });
  await page.click("#files-refresh");
  await states(page,"needsPicker");
  for (const button of ["download-original","pick-destination","file-settings"]) assert.ok(await page.isHidden("#"+button));
  assert.ok(await page.isVisible("#save-snapshot"));
  assert.deepEqual(requests(calls),["files/list","files/status","files/list","files/status"]);
});

for (const [index, locale] of locales.entries()) {
  test("optional resume is off until chosen and cancellation never opens or writes a file · "+locale,async t=>{
    const dir="专用保存目录".repeat(24);
    const {page,calls}=await openWithPicker(t,{locale,width:[320,360,375,412][index]},name=>{
      window.folderCalls=[];
      window.showSaveFilePicker=()=>{throw Error("save picker may truncate");};
      window.showDirectoryPicker=async opts=>({
        name,
        async getFileHandle(candidate,options){
          window.folderCalls.push([opts.mode,candidate,!!options?.create]);
          throw new DOMException("empty","NotFoundError");
        },
      });
    },dir);
    assert.ok(!(await page.isChecked("#keep-progress")));
    assert.ok(await page.isHidden("#pick-destination"));
    assert.ok(await page.isHidden("#parts-info"));
    await page.tap("#file-settings summary");
    await page.fill("#output-name","纪要.bin");
    await page.locator("#keep-progress").check();
    assert.ok(await page.isVisible("#parts-info"));
    assert.ok(await page.isHidden("#download-original"));
    await inside(page);
    await page.tap("#pick-destination");
    await states(page,"confirm-progress");
    const to=await page.textContent("#file-destination");
    assert.ok(to.includes(dir) && to.includes("纪要.bin") && to.includes("Cyanrex-parts"));
    assert.equal(await page.textContent("#files-confirm"),labels.confirmProgress[index]);
    assert.ok(await page.locator("#files-cancel").evaluate(button=>button===document.activeElement));
    await inside(page);
    await page.keyboard.press("Escape");
    await states(page,"available");
    assert.ok(await page.locator("#file-settings summary").evaluate(control=>control===document.activeElement));
    assert.ok(!(await page.isChecked("#keep-progress")));
    assert.equal(await page.inputValue("#output-name"),"");
    assert.deepEqual(await page.evaluate(()=>window.folderCalls),[["readwrite","纪要.bin",false]]);
    assert.deepEqual(requests(calls),["files/list","files/status"]);
  });
}

for (const pagehide of [false,true]) {
  test("a late folder selection cannot read files or revive a closed confirmation · "+
    (pagehide?"pagehide":"close"),async t=>{
    const {page,calls}=await openWithPicker(t,{width:375},()=>{
      window.lookups=0;
      window.showDirectoryPicker=()=>new Promise(resolve=>{
        window.finishPick=()=>resolve({
          name:"private-folder",
          async getFileHandle(){++window.lookups;throw new DOMException("absent","NotFoundError");},
        });
      });
    });
    await page.tap("#file-settings summary");
    await page.fill("#output-name","private-name.bin");
    await page.tap("#pick-destination");
    await page.waitForFunction(()=>typeof window.finishPick==="function");
    if(pagehide) await page.evaluate(()=>dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true})));
    else await page.tap("#files-close");
    assert.ok(await page.isHidden("#files-panel"));
    assert.ok(await page.isDisabled("#thread-files"));
    assert.equal(await page.inputValue("#output-name"),"");
    await page.evaluate(async()=>{
      window.finishPick();
      await new Promise(resolve=>requestAnimationFrame(resolve));
    });
    assert.equal(await page.evaluate(()=>window.lookups),0);
    assert.equal(await page.textContent("#file-destination"),"");
    assert.equal(await page.textContent("#file-name"),"");
    assert.ok(await page.isHidden("#files-confirm"));
    assert.deepEqual(requests(calls),["files/list","files/status"]);
    if(pagehide) {
      assert.ok(await page.isHidden("#thread-panel"));
      assert.equal(await page.inputValue("#message-text"),"");
    } else {
      assert.ok(await page.isEnabled("#thread-files"));
      await page.tap("#thread-files");
      await states(page,"available");
      assert.equal(await page.inputValue("#output-name"),"");
      assert.ok(await page.isHidden("#files-confirm"));
      assert.deepEqual(requests(calls),["files/list","files/status","files/list","files/status"]);
    }
  });
}

test("reject nonempty local outputs before asking for a download or creating progress",async t=>{
  const {page,calls}=await openWithPicker(t,{},()=>{
    window.touched=0;
    window.showDirectoryPicker=async()=>({name:"local",
      getFileHandle:async(name,opts)=>{
        if(opts?.create) window.touched++;
        return {name,getFile:async()=>({size:100}),createWritable:async()=>{window.touched++;}};
      }});
  });
  await page.click("#file-settings summary");
  await page.fill("#output-name","local.pdf");
  await page.click("#pick-destination");
  await states(page,"occupied");
  assert.equal(await page.inputValue("#output-name"),"local.pdf");
  assert.ok(await page.isVisible("#output-name"));
  assert.equal(await page.evaluate(()=>window.touched),0);
  assert.ok(await page.isHidden("#files-confirm"));
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});

test("a same-named subdirectory keeps the typed filename available for correction",async t=>{
  const {page,calls}=await openWithPicker(t,{locale:"zh-CN",width:320},()=>{
    window.showDirectoryPicker=async()=>({name:"sample",getFileHandle:async()=>{
      throw new DOMException("Private local path","TypeMismatchError");
    }});
  });
  await page.click("#file-settings summary");
  await page.fill("#output-name","纪要.pdf");
  await page.click("#pick-destination");
  await states(page,"occupied");
  assert.equal(await page.inputValue("#output-name"),"纪要.pdf");
  assert.ok(await page.locator("#output-name").evaluate(input=>input===document.activeElement));
  assert.ok(!(await page.innerText("#files-panel")).includes("Private local path"));
  assert.ok(await page.isHidden("#files-confirm"));
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});

test("an invalid local name never calls a picker, retains the input for correction and clears on dismissal", async t=>{
  const {page,calls}=await openWithPicker(t,{width:320,locale:"zh-CN"},()=>{
    window.picks=0;
    window.showDirectoryPicker=async()=>{window.picks++;};
  });
  await page.tap("#file-settings summary");
  await page.fill("#output-name","../personal");
  await page.tap("#pick-destination");
  await states(page,"badName");
  assert.equal(await page.evaluate(()=>window.picks),0);
  assert.equal(await page.inputValue("#output-name"),"../personal");
  assert.ok(await page.isVisible("#output-name"));
  await page.tap("#files-close");
  assert.equal(await page.inputValue("#output-name"),"");
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});

test("the owner sees the locally computed whole digest before first upload and it clears on cancellation",async t=>{
  const {page,calls}=await open(t,{owner:true,replies:{
    "files/status":({thread,snapshot_id})=>({thread,snapshot_id,state:"snapshot",expires_at:2100000000}),
  }});
  await states(page,"snapshot");
  await page.setInputFiles("#original-input",file("renamed.bin",original));
  await page.click("#prepare-upload");
  await states(page,"confirm-upload");
  await page.tap("#file-details summary");
  assert.equal(await page.textContent("#file-sha"),sha256);
  assert.ok(await page.isVisible("#file-sha"));
  await page.tap("#files-cancel");
  await states(page,"snapshot");
  assert.ok(await page.locator("#original-input").evaluate(input=>input===document.activeElement));
  assert.equal(await page.textContent("#file-sha"),"");
  assert.deepEqual(requests(calls),["files/list","files/status"]);
});


// The synthetic server always sends the right bytes. Only the local writer
// changes a byte or pauses a read after the local file has been committed.
for (const fault of ["corrupt","stop","ok"]) {
  test("direct save checks local bytes after commit before reporting success · "+fault,async t=>{
    const bytes=Buffer.from("shared minutes");
    const hash=digest(bytes).toString("hex");
    const doc={...card,entries:[{name:"minutes.txt",bytes:bytes.length,
      chunksSha256:digest(digest(bytes)).toString("hex"),note:""}]};
    let output;
    const {page,calls}=await open(t,{width:320,locale:"zh-CN",documents:[doc],
      beforeFiles:async page=>{ output=await setupReadback(t,page,fault,bytes); },replies:{
      "files/status":({thread,snapshot_id})=>({...active(thread,snapshot_id),sha256:hash}),
      "files/manifest":({thread,snapshot_id})=>({
        thread,snapshot_id,sha256:hash,expires_at:2100000000,file_id:id(75),version_id:id(76),chunk_sha256:[hash],
      }),
      "files/chunk":()=>new Response(bytes,{headers:{
        "content-type":"application/octet-stream","content-disposition":'attachment; filename="chunk.bin"',
        "content-length":String(bytes.length),"x-cyanrex-file-transfer-version":"1","x-cyanrex-chunk-index":"0",
        "x-cyanrex-file-id":id(75),"x-cyanrex-file-version-id":id(76),
        "x-cyanrex-chunk-sha256":hash,"x-cyanrex-file-sha256":hash,
      }}),
    }});
    await states(page,"available");
    await page.tap("#file-settings summary");
    await page.fill("#output-name","received.txt");
    await page.tap("#pick-destination");
    await states(page,"confirm-download");
    await page.tap("#files-confirm");
    await output.commit();
    if(fault==="stop") {
      await page.waitForFunction(()=>typeof window.finishRead==="function" ||
        document.querySelector("#files-state").dataset.state==="saved");
      assert.equal(await page.getAttribute("#files-state","data-state"),"checkingSaved");
      await page.tap("#files-cancel");
      await states(page,"stopping");
      await page.evaluate(()=>window.finishRead());
    }
    await page.waitForFunction(()=>["saved","checkSavedFailed","unconfirmed","failed"].includes(
      document.querySelector("#files-state").dataset.state));
    assert.equal(await page.getAttribute("#files-state","data-state"),fault==="ok"?"saved":"checkSavedFailed");
    assert.equal(await page.evaluate(()=>window.localReads),1);
    await output.verify();
    assert.deepEqual(requests(calls),["files/list","files/status","files/manifest","files/chunk","files/status"]);
    assert.equal(await page.locator("#files-state[data-warning]").count(),fault==="ok"?0:1);
    await inside(page);
  });
}

const originalReplies = {
  "files/manifest":({thread,snapshot_id,sha256})=>({
    thread,snapshot_id,sha256,expires_at:2100000000,file_id:id(75),version_id:id(76),
    chunk_sha256:[original.subarray(0,part),original.subarray(part)].map(bytes=>digest(bytes).toString("hex")),
  }),
};

for (const [index,locale] of locales.entries()) {
  test("an existing file in place of the resume directory explains which folder to change · "+locale,async t=>{
    const {page,calls}=await openWithPicker(t,{width:320,locale,replies:originalReplies},()=>{
      window.lookups=[];
      window.showDirectoryPicker=async()=>({name:"sample",
        async getFileHandle(name,options){
          window.lookups.push(["file",name,!!options?.create]);
          throw new DOMException("missing","NotFoundError");
        },
        async getDirectoryHandle(name,options){
          window.lookups.push(["folder",name,!!options?.create]);
          throw new DOMException("private local file","TypeMismatchError");
        },
      });
    });
    await page.tap("#file-settings summary");
    await page.fill("#output-name","notes.txt");
    await page.check("#keep-progress");
    await page.tap("#pick-destination");
    await states(page,"confirm-progress");
    assert.deepEqual(await page.evaluate(()=>window.lookups),[["file","notes.txt",false]]);
    await page.tap("#files-confirm");
    await page.locator("#files-state[data-warning]").waitFor();
    assert.equal(await page.getAttribute("#files-state","data-state"),"partsOccupied");
    assert.equal(await page.innerText("#files-state"),labels.partsOccupied[index]);
    assert.doesNotMatch(await page.innerText("#files-panel"),/private local file/);
    assert.deepEqual(await page.evaluate(()=>window.lookups),[["file","notes.txt",false],["folder","Cyanrex-parts",true]]);
    assert.deepEqual(requests(calls),["files/list","files/status","files/manifest"]);
    await inside(page);
  });
}

for (const [failure,reason,locale] of [
  ["QuotaExceededError","storageLimit","zh-CN"],
  ["NotAllowedError","folderDenied","en"],
  ["NoModificationAllowedError","busyFile","ko"],
  ["NotFoundError","folderGone","zh-Hant"],
]) {
  test("a local write error stops before the first chunk and explains the next step · "+failure,async t=>{
    const {page,calls}=await openWithPicker(t,{locale,width:320,replies:originalReplies},kind=>{
      window.showDirectoryPicker=async()=>({name:"temporary",
        async getFileHandle(name,options){
          if(!options?.create) throw new DOMException("none","NotFoundError");
          return {name,getFile:async()=>({size:0}),createWritable:async()=>{
            throw new DOMException("private destination must not be shown",kind);
          }};
        },
      });
    },failure);
    await page.tap("#file-settings summary");
    await page.fill("#output-name","example.bin");
    await page.tap("#pick-destination");
    await states(page,"confirm-download");
    await page.tap("#files-confirm");
    await page.locator('#files-state[data-warning]').waitFor();
    assert.equal(await page.getAttribute("#files-state","data-state"),reason);
    assert.equal(await page.innerText("#files-state"),labels[reason][locales.indexOf(locale)]);
    assert.doesNotMatch(await page.innerText("#files-panel"),/private destination/);
    await inside(page);
    assert.ok(await page.isHidden("#files-confirm"));
    assert.deepEqual(requests(calls),["files/list","files/status","files/manifest"]);
  });
}
