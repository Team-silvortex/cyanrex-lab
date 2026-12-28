import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createCredential } from "../../../engine/src/bin/cyanrex-platform/session_ui/groups/credential.js";
import { groupHost } from "./groupHost.mjs";

export const phrase = "an isolated synthetic test identity";
export async function identity() {
  const file = await createCredential(phrase);
  return { actor:JSON.parse(file).actor, file };
}
export const asFile = (name,raw) => ({name,mimeType:"application/json",buffer:Buffer.from(raw)});
export const idle = p=>p.locator('#work[aria-busy="false"]').waitFor();
export const member = (p,alias) => p.locator("#roster article").filter({hasText:alias});
export const invitation = (p,name) => p.locator("#invitations article").filter({hasText:name});
export const action = (p,name)=>p.locator('[data-action="'+name+'"]');
export async function personAction(p,alias,name) {
  const row=member(p,alias);
  const item=row.locator("details");
  await item.locator("summary").click();
  assert.ok(await item.locator("code").isVisible());
  await action(row,name).click();
}
export async function confirm(p) {
  await p.click("#confirm-action");
  await idle(p);
}
export async function click(p,selector) {
  await p.click(selector);
  await idle(p);
}
export async function open(p,name) {
  await p.locator("#groups button").filter({hasText:name}).click();
  await idle(p);
  await p.locator("#room-title").filter({hasText:name}).waitFor();
}
export async function create(p,name) {
  await p.locator("#create-panel").evaluate(panel=>{panel.open=true;});
  await p.fill("#group-name",name);
  await p.fill("#creator-alias","Lin");
  await p.click("#create-group");
  await confirm(p);
  await p.locator("#room-title").filter({hasText:name}).waitFor();
}
export async function invite(p,person) {
  await p.click("#tab-people");
  await p.fill("#invite-id",person.actor);
  await p.click("#invite");
  assert.ok((await p.locator("#confirm").textContent()).includes(person.actor));
  await confirm(p);
}
export async function joinRoom(p,name,alias) {
  await click(p,"#refresh");
  const row=invitation(p,name);
  await row.locator("input").fill(alias);
  await action(row,"join").click();
  await confirm(p);
  await p.locator("#room-title").filter({hasText:name}).waitFor();
}
export async function post(p,text) {
  await p.click("#tab-chat");
  await p.fill("#composer",text);
  await click(p,"#post");
  await p.locator("#messages article").filter({hasText:text}).waitFor();
}
export async function unlock(p,person) {
  await p.click("#show-open");
  await p.setInputFiles("#key-file",person.path || asFile("work.json",person.file));
  await p.fill("#phrase",phrase);
  await p.click("#unlock-key");
  await idle(p);
}
export async function fixture(t,founder,{managedShutdown=false}={}) {
  const people=await Promise.all([founder || identity(),identity(),identity(),identity()]);
  const errors=[],requests=[];
  let persistent, browser;
  const host=await groupHost(t,people[0].actor,founder?.bind,async()=>{
    try { await persistent?.close(); } finally { await browser?.close(); }
    assert.deepEqual(errors,[]);
  },founder?.template);
  await host.initialize();
  await host.launch();
  const {chromium}=await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  const launch={headless:true, executablePath:process.env.CYANREX_CHROMIUM_PATH,
    // The interactive demo must drain both hosts before the launcher exits.
    ...(managedShutdown?{handleSIGINT:false,handleSIGTERM:false,handleSIGHUP:false}:{}),
    env:{...process.env,XDG_CONFIG_HOME:join(host.directory,"chrome-config"),
      XDG_CACHE_HOME:join(host.directory,"chrome-cache"),XDG_DATA_HOME:join(host.directory,"chrome-data")}};
  browser=await chromium.launch(launch);
  async function page(index,keep=false) {
    const options={locale:"en",serviceWorkers:"block",acceptDownloads:true,
      ...(index===1?{viewport:{width:360,height:790},hasTouch:true,isMobile:true}:{viewport:{width:1180,height:860}})};
    if(keep) await persistent?.close();
    const context=keep ? await chromium.launchPersistentContext(join(host.directory,"profile"),{...launch,...options})
      : await browser.newContext(options);
    if(keep) persistent=context;
    await context.route(url=>url.origin!==host.origin,route=>{
      errors.push("external");
      return route.abort();
    });
    const p=await context.newPage();
    p.setDefaultTimeout(6000);
    p.on("pageerror",()=>errors.push("page"));
    p.on("websocket",()=>errors.push("socket"));
    p.on("request",r=>{
      const url=new URL(r.url());
      if(url.origin!==host.origin || !url.pathname.startsWith("/platform/") || url.search || r.headers().authorization
        || r.headers().cookie || r.postData()?.includes(phrase) || r.postData()?.includes("wrapped")) errors.push("scope");
      if(r.method()==="POST" && url.pathname.endsWith("/request")) {
        const command=JSON.parse(JSON.parse(r.postData()).payload);
        requests.push(command.action?.type || command.kind);
      }
    });
    // A slow bootstrap must fail loudly without logging paths, credentials or content.
    const pending=new Set();
    const failed=[];
    let coldScripts = 0;
    const track = r => {
      pending.add(r);
      if (r.resourceType() === "script") coldScripts++;
    };
    const finish = r => pending.delete(r);
    const reject=r=>{failed.push(r.resourceType());finish(r);};
    p.on("request",track).on("requestfinished",finish).on("requestfailed",reject);
    try {
      const entry=await p.goto(host.origin+"/platform/");
      assert.equal(entry?.status(),200);
      assert.ok(coldScripts <= 13, "cold group script requests: " + coldScripts);
    } catch (error) {
      t.diagnostic("group load pending="+Array.from(pending,r=>r.resourceType()).join(",")+" failed="+failed.join(","));
      throw error;
    } finally { p.off("request",track).off("requestfinished",finish).off("requestfailed",reject); }
    await unlock(p,people[index]);
    await p.locator("#groups").waitFor();
    return p;
  }
  return { people,host,page,requests,errors };
}
