// Cross both real pickers. No synthetic delivery envelope, bootstrap API or session.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bookmarkServer, browserProfile } from "../../frontend/tests/helpers/personalBrowser.mjs";
import { freeBind } from "./helpers/groupHost.mjs";
import { buildWorkIdentity } from "../build-work-identity.mjs";
import { action, click, confirm, create, fixture, invite, joinRoom, phrase } from "./helpers/groupPages.mjs";

const editor="/personal/draft.html";
const by=(p,k)=>p.getByTestId("personal-"+k);
const personalPhrase="Personal synthetic draft password";
const shared="周会纪要 🐲\n已通过本次排版。\n";
const fourth="This next revision is only for my device";
const title="A private title";
const privateEditions=["private draft one","earlier private draft two",fourth,title,personalPhrase,phrase];

async function offlineFounder(t) {
  const {launch,path}=await browserProfile(t);
  const page=await (await launch(true)).newPage();
  await page.goto(pathToFileURL(await buildWorkIdentity(path)).href);
  await page.fill("#new-phrase",phrase);
  await page.fill("#repeat-phrase",phrase);
  await page.click("#create-key");
  const [download]=await Promise.all([page.waitForEvent("download"),page.click("#save-key")]);
  const backup=join(path,"offline-user.json");
  await download.saveAs(backup);
  const actor=await page.inputValue("#public-id");
  assert.equal(JSON.parse(await readFile(backup,"utf8")).actor,actor);
  assert.ok(await page.isHidden("#setup"));
  await page.click("#done");
  await page.setInputFiles("#key-file",backup);
  await page.fill("#phrase",phrase);
  await page.click("#unlock-key");
  await page.click("#setup summary");
  await page.fill("#origin","https://example.invalid:8443");
  await page.click("#save-config");
  await page.locator('#identity-status[data-key="badOrigin"]').waitFor();
  const bind=await freeBind();
  const origin="http://"+bind;
  await page.fill("#origin",origin);
  const [cfg]=await Promise.all([page.waitForEvent("download"),page.click("#save-config")]);
  const template=await readFile(await cfg.path(),"utf8");
  const authority=await page.innerText("#authority");
  assert.ok(template===JSON.stringify({schema_version:1,origin,authority,founder:actor}));
  const [repeat]=await Promise.all([page.waitForEvent("download"),page.click("#save-config")]);
  assert.ok(await readFile(await repeat.path(),"utf8")===template);
  await page.context().close();
  return {actor,path:backup,bind,template};
}

async function draft(t) {
  const {site,stop}=await bookmarkServer(t,editor,"/personal/offline.js");
  const {launch,path}=await browserProfile(t);
  const url=site+editor+"#zh-CN";
  const first=await (await launch()).newPage();
  await first.goto(url);
  await first.locator('[data-testid="personal-availability"][data-state="ready"]').waitFor();
  await by(first,"title").fill(title);
  await by(first,"body").fill(privateEditions[0]);
  await by(first,"save").click();
  for(const field of ["key","repeat"]) await by(first,field).fill(personalPhrase);
  await by(first,"confirm").click();
  await by(first,"saved").waitFor();
  await stop();
  const reopen=async()=>{
    const p=await (await launch(true)).newPage();
    assert.ok((await p.goto(url)).fromServiceWorker());
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    await by(p,"key").fill(personalPhrase);
    await by(p,"unlock").click();
    await by(p,"saved").waitFor();
    return p;
  };
  const p=await reopen();
  async function revise(version,text) {
    await by(p,"body").fill(text);
    await by(p,"save").click();
    await p.locator('[data-testid="personal-saved"][data-revision="'+version+'"]').waitFor();
  }
  await revise(2,privateEditions[1]);
  await revise(3,shared);
  await by(p,"more").click();
  await by(p,"handoff").click();
  const [download]=await Promise.all([p.waitForEvent("download"),by(p,"confirm").click()]);
  assert.equal(download.suggestedFilename(),"cyanrex-handoff-r3.json");
  const file=join(path,download.suggestedFilename());
  await download.saveAs(file);
  await revise(4,fourth);
  await p.context().close();
  return {file,reopen};
}

test("offline credential and actual local revision 3 reach a new group without disclosing revision 4",
  {timeout:60000},async t=>{
    const founder=await offlineFounder(t);
    const {file,reopen}=await draft(t);
    const expected=await readFile(file,"utf8");
    const copy=JSON.parse(expected);
    assert.equal(copy.revision,3);
    assert.ok(copy.text===shared);
    const {host,page,people,requests}=await fixture(t,founder);
    const a=await page(0),b=await page(1);
    const room="Minutes";
    await create(a,room);
    await invite(a,people[1]);
    await joinRoom(b,room,"Colleague");
    await click(a,"#refresh");
    await a.click("#tab-archive");
    const [picker]=await Promise.all([a.waitForEvent("filechooser"),a.click("#delivery-file")]);
    await picker.setFiles(file);
    await a.click("#preview-delivery");
    assert.ok((await a.innerText("#confirm")).includes(copy.checksum));
    assert.equal(requests.filter(r=>r==="deliver").length,0);
    await confirm(a);
    await click(b,"#refresh");
    await b.click("#tab-archive");
    assert.equal(requests.filter(r=>r==="read").length,0);
    assert.ok(!(await b.innerText("#work")).includes(shared));
    await action(b.locator("#documents"),"read").click();
    assert.ok((await b.textContent("#confirm")).includes(shared));
    const [download]=await Promise.all([b.waitForEvent("download"),b.click("#save-copy")]);
    assert.ok((await readFile(await download.path(),"utf8"))===expected);
    await confirm(b);
    const ledger=JSON.stringify(await host.ledger());
    for (const value of privateEditions) assert.ok(!ledger.includes(value));
    assert.equal(requests.filter(r=>r==="deliver").length,1);
    assert.equal(requests.filter(r=>r==="read").length,1);
    await host.stop();
    const original=await reopen();
    assert.ok((await by(original,"body").inputValue())===fourth);
    assert.equal(await by(original,"saved").getAttribute("data-revision"),"4");
  });
