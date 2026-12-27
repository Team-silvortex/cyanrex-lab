// Extra disk-backed Linux test. The usual three logins, manual picker
// substitute and SQL assertions still run. No host or network interception.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {open,statfs} from "node:fs/promises";
import {join} from "node:path";
import {card,digest,file,part} from "../../../scripts/tests/helpers/fileHandoff.mjs";

export function scalePlan(gib,available) {
  assert.ok(gib===1 || gib===4,"Use only the explicit 1 or 4 GiB test size");
  assert.ok(available >= 5*gib*1024**3, "Set a disk-backed TMPDIR with room for five copies");
  const blocks = 256*gib;
  return {blocks,length:blocks*part+19,name:gib===1 ? "OneGiB.bin" : "FourGiB.bin"};
}

async function generate(directory,{name,blocks,length}) {
  const path = join(directory, name);
  const source = await open(path, "wx", 0o600);
  const parts = createHash("sha256"), whole = createHash("sha256"), expected = [];
  const buffer = Buffer.alloc(part);
  try {
    for(let index=0;index<=blocks;++index) {
      const slice = index===blocks ? buffer.subarray(0,19) : buffer;
      slice.fill(index%251);
      slice.writeUInt32BE(index,0);
      slice.writeUInt32BE(index+1,slice.length-4);
      await source.writeFile(slice);
      const hash=digest(slice);
      parts.update(hash);
      whole.update(slice);
      expected.push(hash.toString("hex"));
    }
    assert.equal((await source.stat()).size,length);
  } finally { await source.close(); }
  const entry = {name,bytes:length,chunksSha256:parts.digest("hex"),note:"Scale test"};
  return {path,entry,expected,sha:whole.digest("hex")};
}

// Bounded milestones keep the same wall clock deadline per phase as the
// ordinary collaboration harness, even on a very slow disk or in debug.
async function monitor(page,phase,action,gib,describeFailure) {
  const local = action==="inspect" || action==="readback";
  const milestones = local ? gib-1 : gib*16;
  for (let n=1;n<=milestones;++n) {
    await page.waitForFunction(({action,minimum})=>{
      const state=document.querySelector("#files-state").dataset.state;
      const progress=document.querySelector("#file-meter");
      const active={upload:"uploading",download:"receiving",inspect:"reading",readback:"checkingSaved"}[action];
      if (state===active) return !progress.parentElement.hidden && progress.value>=minimum;
      if (state==="writing" && action==="upload") return false;
      if (action==="readback" && ["receiving","finishing"].includes(state)) return false;
      const done={
        upload:["publishing","published"], download:["finishing","checkingSaved","saved"],
        inspect:["confirm-upload"], readback:["saved"],
      };
      if (!done[action].includes(state)) throw Error("transfer stopped");
      return true;
    },{action,minimum:n*(local?256:16)*part},{timeout:32000}).catch(async error=>{
      await describeFailure(page,"scale-"+action+"-"+n);
      throw error;
    });
    await phase("scale_"+action+"_"+n);
  }
}

export async function transfer({owner,reviewer,directory,calls,count,state,phase,safety,mark,describeFailure,scale}) {
  mark("scale-source");
  const {bsize,bavail} = await statfs(directory);
  const plan=scalePlan(scale,bsize*bavail);
  const {name,blocks,length}=plan;
  const {entry,path,expected,sha}=await generate(directory,plan);
  const base=Object.fromEntries(["upload","chunk","manifest","publish"].map(action=>[action,count(calls,action)]));
  const delta=action=>count(calls,action)-base[action];
  await owner.click("#thread-files");
  await state(owner,"available");
  await owner.setInputFiles("#snapshot-input",file("scale.cyanrex",Buffer.from(JSON.stringify({...card,entries:[entry]}))));
  await state(owner,"select");
  await owner.click("#snapshot-preview");
  await state(owner,"confirm-send");
  await owner.click("#files-confirm");
  await state(owner,"snapshot");
  await owner.setInputFiles("#original-input",path);
  await owner.click("#prepare-upload");
  await monitor(owner,phase,"inspect",scale,describeFailure);
  await state(owner,"confirm-upload",{timeout:28000});
  assert.equal(await owner.textContent("#file-sha"),sha);
  assert.equal(delta("upload"),0);
  await phase("scale_ready");

  mark("scale-upload");
  await owner.click("#files-confirm");
  await monitor(owner,phase,"upload",scale,describeFailure);
  await state(owner,"published",{timeout:32000});
  assert.equal(delta("upload"),blocks+1);
  assert.equal(delta("publish"),1);
  await phase("scale_uploaded");

  mark("scale-authorize");
  await reviewer.click("#thread-files");
  await state(reviewer,"snapshot");
  assert.equal(await reviewer.textContent("#file-name"),name);
  assert.ok(await reviewer.isHidden("#pick-destination"));
  await owner.click("#allow-original");
  await state(owner,"confirm-allow");
  await owner.click("#files-confirm");
  await state(owner,"available");
  await reviewer.click("#files-refresh");
  await state(reviewer,"available");
  assert.ok(await reviewer.isHidden("#download-original"));
  await reviewer.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("scale",{create:true});
    window.showDirectoryPicker=async()=>dir;
  });
  await reviewer.fill("#output-name",name);
  await reviewer.click("#pick-destination");
  await state(reviewer,"confirm-download");
  assert.equal(delta("manifest"),0);
  assert.equal(delta("chunk"),0);
  mark("scale-download");
  await reviewer.click("#files-confirm");
  await monitor(reviewer,phase,"download",scale,describeFailure);
  await monitor(reviewer,phase,"readback",scale,describeFailure);
  await state(reviewer,"saved");
  assert.equal(delta("manifest"),1);
  assert.equal(delta("chunk"),blocks+1);
  await phase("scale_received");

  mark("scale-verify");
  // Reopen the actual committed file and check it against the independently
  // generated source without passing the whole file through the automation API.
  const result=await reviewer.evaluate(async ({name,part})=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("scale");
    const file=await (await dir.getFileHandle(name)).getFile();
    const hashes=[];
    for(let offset=0;offset<file.size;offset+=part) {
      const block=await file.slice(offset,offset+part).arrayBuffer();
      const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",block));
      hashes.push(Array.from(hash,n=>n.toString(16).padStart(2,"0")).join(""));
    }
    return {size:file.size,hashes};
  },{name,part});
  assert.deepEqual(result,{size:length,hashes:expected});
  for (const page of [owner,reviewer]) await page.click("#files-close");
  await safety();
  await phase("scale_verified");
}
