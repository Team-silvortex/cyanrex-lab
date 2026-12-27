// Opt-in Linux scale check. Requires sparse file support, Chrome and Playwright.
// Exercise the real source inspection at 64-bit offsets. No network transfer,
// no user data and no full-size byte allocation or performance threshold.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,open as createFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {open, requests, states} from "./reviewFilePanel.mjs";
import {digest, part} from "./helpers/fileHandoff.mjs";

const blocks=5120, tail=Buffer.from("meeting-2026-12-end");
const bytes=blocks*part+tail.length;
async function sample(path) {
  const handle=await createFile(path,"wx+",0o600);
  try {
    // Distinguish each side of 4 GiB, 16 GiB and the end, avoiding a
    // false pass if a reader wraps to an earlier run of identical zeroes.
    const special=new Set([0,1023,1024,4095,4096,blocks-1]);
    await handle.truncate(bytes);
    const zero=Buffer.alloc(part), zeroDigest=digest(zero);
    const root=createHash("sha256"), whole=createHash("sha256");
    for(let i=0;i<blocks;++i) {
      if (!special.has(i)) {
        root.update(zeroDigest);
        whole.update(zero);
        continue;
      }
      const block=Buffer.alloc(part);
      block.writeUInt32BE(i+1);
      block.writeUInt32BE(i+2,part-4);
      await handle.write(block,0,4,i*part);
      await handle.write(block,part-4,4,(i+1)*part-4);
      whole.update(block);
      root.update(digest(block));
    }
    await handle.write(tail,0,tail.length,blocks*part);
    assert.ok((await handle.stat()).blocks*512<=part);
    return {sha256:whole.update(tail).digest("hex"),chunksSha256:root.update(digest(tail)).digest("hex")};
  } finally {await handle.close();}
}

test("20 GiB plus tail, real sequential reads in the owner UI stop at upload confirmation",
  {timeout:900000},async t=>{
    const directory=await mkdtemp(join(tmpdir(),"cyanrex-sparse-review-"));
    t.after(()=>rm(directory,{force:true,recursive:true}));
    const path=join(directory,"recording.bin");
    const {sha256,chunksSha256}=await sample(path);
    const doc={format:"cyanrex.references",version:1,title:"Recording",
      entries:[{name:"recording.bin",bytes,chunksSha256,note:"Synthetic"}]};
    const {page,calls}=await open(t,{owner:true,width:1100,documents:[doc],replies:{
      "files/status":({thread,snapshot_id})=>({thread,snapshot_id,state:"snapshot",expires_at:2100000000}),
    }});
    await states(page,"snapshot");
    await page.setInputFiles("#original-input",path);
    await page.evaluate(part=>{
      const file=document.querySelector("#original-input").files[0];
      const slice=file.slice.bind(file);
      const measured=window.inspection={offset:0,reads:0,largest:0};
      file.arrayBuffer=()=>{throw Error("unbounded read");};
      file.slice=(start,end)=>{
        if(start!==measured.offset || end<=start || end>file.size || end-start>part)
          throw Error("nonsequential read");
        measured.offset=end;
        measured.largest=Math.max(measured.largest,end-start);
        ++measured.reads;
        return slice(start,end);
      };
    },part);
    const start=performance.now();
    await page.click("#prepare-upload");
    await page.locator('#files-state[data-state="confirm-upload"]').waitFor({timeout:840000});
    t.diagnostic("Inspection wall time "+Math.round((performance.now()-start)/1000)+" s");
    assert.deepEqual(await page.evaluate(()=>window.inspection),{offset:bytes,reads:blocks+1,largest:part});
    await page.click("#file-details summary");
    assert.equal(await page.textContent("#file-fingerprint"),chunksSha256);
    assert.equal(await page.textContent("#file-sha"),sha256);
    await page.click("#files-cancel");
    await states(page,"snapshot");
    assert.deepEqual(requests(calls),["files/list","files/status"]);
  });
