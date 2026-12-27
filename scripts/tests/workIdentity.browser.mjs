import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import test from "node:test";
import { browserProfile } from "../../frontend/tests/helpers/personalBrowser.mjs";
import { asFile, identity, phrase } from "./helpers/groupPages.mjs";
import { buildWorkIdentity } from "../build-work-identity.mjs";

test("offline portable work identity, six languages, cold restart and a second isolated browser profile", async t => {
  const mobile = { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true };
  const { launch, path } = await browserProfile(t, mobile);
  const offline = pathToFileURL(await buildWorkIdentity(path)).href;
  const requests = [];
  const first = async runner => {
    const context = await runner(true);
    context.on("request", req => { if (!req.url().startsWith("file:")) requests.push(req.method()); });
    const page = await context.newPage();
    await page.goto(offline);
    return page;
  };
  const page = await first(launch);
  for (const locale of ["en","zh-CN","es","ja","ko","zh-Hant"]) {
    await page.selectOption("#language", locale);
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    assert.ok(await page.locator("#start h1").innerText());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const phrase = "a local test for the key file";
  await page.click("#show-create");
  await page.fill("#new-phrase",phrase);
  await page.fill("#repeat-phrase","wrong phrase");
  await page.click("#create-key");
  await page.locator("#identity-status[data-key=mismatch]").waitFor();
  await page.fill("#repeat-phrase", phrase);
  await page.click("#create-key");
  const download = page.waitForEvent("download");
  await page.click("#save-key");
  const file = join(path,"portable.json");
  await (await download).saveAs(file);
  const content = await readFile(file,"utf8");
  assert.ok(!content.includes(phrase));
  const actor = JSON.parse(content).actor;
  assert.equal(await page.inputValue("#public-id"),actor);
  assert.equal(await page.inputValue("#new-phrase"),"");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const other = await browserProfile(t);
  for (const runner of [launch,other.launch]) {
    const reopened = await first(runner);
    assert.ok(await reopened.isHidden("#public-card"));
    await reopened.click("#show-open");
    await reopened.setInputFiles("#key-file",file);
    await reopened.fill("#phrase",phrase + "x");
    await reopened.click("#unlock-key");
    await reopened.locator("#identity-status[data-key=unlockFailed]").waitFor();
    assert.ok(await reopened.isHidden("#public-card"));
    await reopened.setInputFiles("#key-file",file);
    await reopened.fill("#phrase",phrase);
    await reopened.click("#unlock-key");
    await reopened.locator("#public-id").waitFor();
    assert.equal(await reopened.inputValue("#public-id"),actor);
    assert.equal(await reopened.inputValue("#phrase"),"");
    assert.ok(await reopened.isHidden("#save-key"));
    await reopened.click("#setup summary");
    await reopened.fill("#origin","http://127.0.0.1:17543");
    const [config]=await Promise.all([reopened.waitForEvent("download"),reopened.click("#save-config")]);
    const raw=await readFile(await config.path(),"utf8");
    const authority=await reopened.innerText("#authority");
    assert.ok(raw===JSON.stringify({schema_version:1,origin:"http://127.0.0.1:17543",authority,founder:actor}));
    assert.ok(await reopened.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await reopened.click("#done");
    assert.ok(await reopened.isHidden("#setup"));
    assert.equal(await reopened.innerText("#authority"),"");
    assert.ok(await reopened.evaluate(() => !localStorage.length && !sessionStorage.length));
  }
  assert.deepEqual(requests,[]);
});

test("an unverified download can be saved again until its own file and passphrase reopen",async t=>{
  const {launch,path}=await browserProfile(t,{viewport:{width:320,height:660},isMobile:true,hasTouch:true});
  const context=await launch(true);
  const page=await context.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(pathToFileURL(await buildWorkIdentity(path)).href);
  await page.fill("#new-phrase",phrase);
  await page.fill("#repeat-phrase",phrase);
  await page.click("#create-key");
  const [first]=await Promise.all([page.waitForEvent("download"),page.click("#save-key")]);
  const key=await readFile(await first.path(),"utf8");
  const expected=await page.inputValue("#public-id");
  // The browser may discard a transfer even though the click reached the page.
  await first.delete();
  await page.click("#done");
  assert.ok(await page.isVisible("#resave-key"));
  assert.ok(await page.isHidden("#setup"));
  let prompted=false;
  page.once("dialog",async d=>{prompted=d.type()==="confirm";await d.dismiss();});
  await page.click("#show-create");
  assert.ok(prompted);
  assert.ok(await page.isVisible("#open-form"));
  const different=await identity();
  await page.setInputFiles("#key-file",asFile("different.json",different.file));
  await page.fill("#phrase",phrase);
  await page.click("#unlock-key");
  await page.locator('#identity-status[data-key="wrongBackup"]').waitFor();
  assert.ok(!(await page.textContent("body")).includes(different.actor));
  assert.ok(await page.isHidden("#setup"));
  for(const locale of ["en","zh-CN","es","ja","ko","zh-Hant"]) {
    await page.selectOption("#language",locale);
    assert.ok(await page.isVisible("#resave-key"));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  const [second]=await Promise.all([page.waitForEvent("download"),page.click("#resave-key")]);
  assert.ok((await readFile(await second.path(),"utf8"))===key);
  for(const typed of [phrase+"x",phrase]){
    await page.setInputFiles("#key-file",await second.path());
    await page.fill("#phrase",typed);
    await page.click("#unlock-key");
    if(typed!==phrase){
      await page.locator('#identity-status[data-key="unlockFailed"]').waitFor();
      assert.ok(await page.isVisible("#resave-key"));
    }
  }
  await page.locator('#identity-status[data-key="verified"]').waitFor();
  assert.equal(await page.inputValue("#public-id"),expected);
  assert.ok(await page.isHidden("#resave-key"));
  assert.ok(await page.isVisible("#setup"));
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await page.click("#show-create");
  assert.ok(await page.isVisible("#create-form"));
});
