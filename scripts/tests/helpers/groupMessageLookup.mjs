import assert from "node:assert/strict";
import { click, open } from "./groupPages.mjs";

// Publication gives the quote its own ID. Its origin is visible but is not
// another way to locate it, and the quote cannot be shared onward.
export async function findRecordedQuote(page,original,record) {
  await click(page,"#tab-chat");
  await page.click("#message-finder > summary");
  await page.fill("#message-id",original);
  await page.click("#locate-message");
  assert.match(await page.innerText("#message-error"),/not found/i);
  assert.equal(await page.locator("#messages details[open]").count(),0);
  await page.fill("#message-id",record);
  await page.click("#locate-message");
  const details=page.locator("#messages details[open]");
  assert.equal(await details.locator(".message-id").innerText(),record);
  assert.equal(await details.locator("code").filter({hasText:original}).count(),1);
  assert.equal(await details.locator(".quotation").count(),1);
  assert.equal(await details.locator("button").count(),0);
  const quoted=page.locator("#messages article:has(details[open])");
  const text=await quoted.locator(".body").textContent();
  await page.click("#text-finder summary");
  await page.fill("#message-text",original);
  await page.press("#message-text","Enter");
  assert.equal(await page.locator("#messages mark").count(),0,"the origin is attribution, not body text");
  await page.fill("#message-text",text);
  await page.press("#message-text","Enter");
  assert.equal(await quoted.locator("mark").textContent(),text);
  assert.equal(await quoted.locator("button").count(),0);
  assert.equal(await page.locator("#confirm").count(),0);
  await click(page,"#tab-exchange");
}

export async function checkAfterRestart(side,oldPage,peer,message,{connect,decide,phase}) {
  await decide(peer,"#link-end");
  await oldPage.context().close();
  await side.host.stop();
  await side.host.launch();
  const page=await side.page(0);
  const steps=[];
  page.on("request",request=>{
    if (request.method()!=="POST" || !request.url().endsWith("/request")) return;
    const payload=JSON.parse(request.postDataJSON().payload);
    if (payload.kind==="exchange" && payload.step.type!=="view") steps.push(payload.step.type);
  });
  await open(page,side.name);
  // Use only the ID shown at the time of failure, without opening the
  // other-group tab or reading any IDs from its selection menu.
  await page.click("#message-finder > summary");
  await page.fill("#message-id",message);
  await page.press("#message-id","Enter");
  const details=page.locator("#messages details[open]");
  assert.equal(await details.locator(".message-id").innerText(),message);
  assert.equal(await page.locator("#confirm,#link-start").count(),0);
  await click(page,"#messages details[open] [data-action=linkChoose]");
  await phase(page,"idle");
  assert.deepEqual(steps,[]);
  await connect(page,peer);
  assert.equal(await page.inputValue("#link-select"),message);
  assert.equal(await page.locator("#link-selection code").count(),1);
  assert.equal(await page.innerText("#link-selection code"),message);
  await decide(page,"#link-lookup",message);
  await phase(page,"confirmed");
  assert.deepEqual(steps,["start","lookup"]);
}
