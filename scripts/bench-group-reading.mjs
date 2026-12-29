// Opt-in local reading benchmark. Use the browser suite's real group page,
// disposable host and synthetic identity. Never accept a live endpoint.
import assert from "node:assert/strict";
import test from "node:test";
import { create, fixture, idle, open } from "./tests/helpers/groupPages.mjs";

const warmups=3, measured=21;
const screens=[{width:1180,height:860},{width:360,height:740}];
const notes=Array.from({length:512},(_,i)=>{
  const subject=[0,255,511].includes(i)?"Book club 核对引言 + 🌱":"Checklist "+i;
  const detail=i%13===1
    ? "Section A\nBookbinding and print workshop: bring supplies to the designated room.\n".repeat(12)
    : "Proofs prepared. Ask the editor about the next edition.";
  return subject+"\n"+detail;
});

function summarize(rows,field) {
  const sorted=rows.map(row=>row[field]).sort((a,b)=>a-b);
  assert.ok(sorted.every(n=>Number.isFinite(n) && n>=0),field);
  const rank=q=>Number(sorted[Math.ceil(q*sorted.length)-1].toFixed(2));
  return {p50:rank(0.5),p95:rank(0.95)};
}

// Run in the page so the measurement excludes Playwright round trips.
async function refresh() {
  const work=document.getElementById("work");
  const first=document.querySelector("#messages article");
  const done=new Promise((resolve,reject)=>{
    const observer=new MutationObserver(()=>{
      if (work.getAttribute("aria-busy")==="false") {
        clearTimeout(timer);
        observer.disconnect();
        resolve();
      }
    });
    const timer=setTimeout(()=>{
      observer.disconnect();
      reject(new Error("group refresh did not settle"));
    },15000);
    observer.observe(work,{attributeFilter:["aria-busy"]});
  });
  const start=performance.now();
  document.getElementById("refresh").click();
  await done;
  const ready=performance.now()-start;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  const frame=performance.now()-start;
  const rows=document.querySelectorAll("#messages article");
  return {ready,frame,count:rows.length,reused:rows[0]===first};
}

async function measure(page,screen) {
  await page.setViewportSize(screen);
  const rows=[];
  for(let i=0;i<warmups+measured;i++) {
    const result=await page.evaluate(refresh);
    assert.equal(result.count,notes.length);
    if(i>=warmups) rows.push(result);
  }
  assert.deepEqual(await page.locator("#messages .body").allTextContents(),notes);
  return {...screen,ready_ms:summarize(rows,"ready"),second_frame_ms:summarize(rows,"frame"),
    reused_first_row:rows.filter(row=>row.reused).length};
}

test("refresh a full discussion after reopening the host and browser context",{timeout:720000},async t=>{
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE && process.env.CYANREX_CHROMIUM_PATH,
    "Set CYANREX_PLAYWRIGHT_MODULE and CYANREX_CHROMIUM_PATH as for the group browser suite");
  const {page,host,requests}=await fixture(t);
  const writer=await page(0);
  const name="Library spring programme";
  await create(writer,name);
  for (const text of notes) {
    await writer.fill("#composer",text);
    await writer.press("#composer","Control+Enter");
    await idle(writer);
    assert.equal(await writer.getAttribute("#status","data-key"),"committed");
  }
  assert.equal(requests.filter(k=>k==="post").length,notes.length);
  await writer.context().close();
  await host.stop();
  await host.launch();
  const reader=await page(0);
  await reader.selectOption("#language","zh-CN");
  await open(reader,name);
  const before=requests.length;
  const results=[];
  for (const screen of screens) results.push(await measure(reader,screen));

  // Avoid turning on the accessibility domain during timing. A faster page
  // that loses offscreen bodies is a failed run, regardless of its timings.
  const session=await reader.context().newCDPSession(reader);
  try {
    const {nodes}=await session.send("Accessibility.getFullAXTree");
    assert.equal(nodes.filter(n=>n.role.value==="article").length,notes.length);
    assert.equal(nodes.filter(n=>n.role.value==="StaticText" &&
      /Proofs prepared|Bookbinding and print/.test(n.name.value)).length,notes.length);
  } finally { await session.detach(); }
  const reads=requests.slice(before).filter(k=>k!=="sync");
  assert.deepEqual(reads,Array(screens.length*(warmups+measured)).fill("open"));
  assert.equal((await host.ledger()).entries.length,notes.length+1);
  t.diagnostic(JSON.stringify({chrome:reader.context().browser().version(),node:process.version,
    messages:notes.length,warmups,measured,results}));
});
