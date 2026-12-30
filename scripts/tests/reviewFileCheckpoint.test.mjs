// Synthetic private directory. No user paths, browsing or retained permissions.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {openCheckpoints} from "../../engine/src/platform_http/review/ui/file-checkpoint.js";

const size=4*1024*1024;
const data=[Buffer.alloc(size,17),Buffer.alloc(size,18),Buffer.from("tail")];
const hex = bytes => createHash("sha256").update(bytes).digest("hex");
const manifest = {sha256:hex(Buffer.concat(data)),chunk_sha256:data.map(hex)};
const scope = ["https://example.invalid",{peer_id:crypto.randomUUID()},crypto.randomUUID(),
  crypto.randomUUID(),crypto.randomUUID(),2000000000,2*size+4,hex("root")];
const signal=new AbortController().signal;
const none = async()=>{};
const fail = async()=>assert.fail("Unexpected work");
function folder() {
  const files=new Map(), writes=[];
  const target={async resolve(handle){
    assert.equal(handle,directory);
    return directory.inside?[]:["Cyanrex-parts"];
  }};
  const directory={
    name:"progress",files,writes,inside:false,
    async *keys(){yield* files.keys();},
    async getFileHandle(name,{create=false}={}){
      assert.match(name,/^cyanrex-[a-z0-9-]+\.cyanrex-part$/);
      if (!files.has(name)) {
        if (!create) throw new DOMException("missing","NotFoundError");
        files.set(name,Buffer.alloc(0));
      }
      return {
        name,
        async isSameEntry(other){return this.name===other.name && directory.replaced!==name;},
        async getFile(){return new File([files.get(name)],name);},
        async createWritable(options){
          assert.deepEqual(options,{keepExistingData:false,mode:"exclusive"});
          let next;
          const target={
            async write(bytes){ next=Buffer.from(bytes);directory.beforeClose?.(); },
            async abort(){writes.push("abort");},
            async close(){
              if(directory.error) throw Error("private");
              writes.push(name);
              files.set(name,next);
              directory.committed?.(name);
            },
          };
          directory.afterLock?.(name);
          return target;
        },
      };
    },
  };
  return {directory,target,name:"personal-video.mp4"};
}
const open=(place,changes={})=>openCheckpoints(place,changes.scope??scope,changes.manifest??manifest,
  changes.signal??signal,changes.verify??none);

test("pause and reopen rechecks the grant, rehashes existing blocks and never checkpoints the tail",async()=>{
  const place=folder(),{files,writes}=place.directory;
  let checks=0;
  const first=await open(place);
  assert.equal(files.size,1);
  const [marker]=files.values();
  assert.ok(marker.length<=128);
  for(const detail of [...scope,place.name,manifest.sha256]) assert.ok(!marker.includes(String(detail)));
  assert.deepEqual(await first.block(0,async()=>data[0]),data[0]);
  assert.equal(files.size,2);
  await assert.rejects(first.block(1,async()=>{throw Error("interrupted");}),/interrupted/);
  assert.equal(files.size,2);
  const second=await open(place,{verify:async()=>{checks++;}});
  assert.deepEqual(Buffer.from(await second.block(0,fail)),data[0]);
  assert.equal(checks,1);
  assert.equal(second.reused,size);
  assert.equal(writes.length,2);
  await second.block(1,async()=>data[1]);
  await second.block(2,async()=>data[2]);
  assert.equal(files.size,3);
  assert.equal(writes.length,3);
  assert.ok([...files.keys()].every(n=>n.endsWith(".cyanrex-part")));
});

test("a different source, version, expiry, digest or explicitly chosen name cannot resume a saved prefix",async()=>{
  const place=folder();
  const first=await open(place);
  await first.block(0,async()=>data[0]);
  for(let n=0;n<scope.length;n++){
    const changed=scope.with(n,String(n));
    await assert.rejects(open(place,{scope:changed}),/wrongProgress/);
  }
  await assert.rejects(open(place,{manifest:{...manifest,sha256:hex("different")}}),/wrongProgress/);
  place.name="other.mp4";
  await assert.rejects(open(place),/wrongProgress/);
  assert.equal(place.directory.writes.length,2);
});

test("reject unrelated folders and output inside the checkpoint directory without creating anything",async()=>{
  const place=folder(),dir=place.directory;
  dir.inside=true;
  await assert.rejects(open(place),/wrongProgress/);
  dir.inside=false;
  dir.files.set("unrelated",Buffer.from("local"));
  await assert.rejects(open(place),/wrongProgress/);
  assert.deepEqual([...dir.files.keys()],["unrelated"]);
  assert.equal(dir.writes.length,0);
});

test("lost permissions never fall through to network, disclosing old data or changing local parts",async()=>{
  const place=folder(),dir=place.directory;
  const first=await open(place);
  await first.block(0,async()=>data[0]);
  const fresh=await open(place,{verify:async()=>{throw Error("denied");}});
  await assert.rejects(fresh.block(0,fail),/denied/);
  const original=dir.getFileHandle;
  dir.getFileHandle=async()=>{ throw new DOMException("private","NotAllowedError"); };
  await assert.rejects(open(place));
  dir.getFileHandle=original;
  assert.equal(dir.writes.length,2);
});

test("wrong lengths or bytes and a malformed marker cannot be adopted, overwritten or silently downloaded again",async()=>{
  const place=folder(),dir=place.directory;
  const first=await open(place);
  await assert.rejects(first.block(0,async()=>data[1]),/mismatch/);
  assert.equal(dir.files.size,1);
  const fresh=await open(place);
  await fresh.block(0,async()=>data[0]);
  const [tag,part]=dir.files.keys();
  for(const changed of [Buffer.alloc(1),data[1],Buffer.alloc(size+1)]){
    dir.files.set(part,changed);
    const next=await open(place);
    await assert.rejects(next.block(0,fail),/mismatch/);
    assert.equal(dir.files.get(part),changed);
  }
  // A crash after empty creation left zero bytes. Fetch once and leave that entry alone.
  dir.files.set(part,Buffer.alloc(0));
  const next=await open(place);
  assert.deepEqual(await next.block(0,async()=>data[0]),data[0]);
  assert.equal(dir.files.get(part).length,0);
  dir.files.set(tag,Buffer.alloc(129));
  await assert.rejects(open(place),/wrongProgress/);
  assert.equal(dir.writes.length,2);
});

test("refuse replaced new parts while taking an exclusive writer and do not close after cancellation", async()=>{
  for(const event of ["occupied","stop","lost"]){
    const place=folder(),dir=place.directory,ctrl=new AbortController();
    const store=await open(place,{signal:ctrl.signal});
    if(event==="stop") dir.beforeClose=()=>ctrl.abort();
    if(event==="occupied") dir.afterLock=name=>dir.files.set(name,Buffer.from("other"));
    if(event==="lost") dir.error=true;
    await assert.rejects(store.block(0,async()=>data[0]));
    assert.equal(dir.writes.at(-1),"abort");
    assert.equal([...dir.files.values()][1].length,event==="occupied"?5:0);
  }
});

test("a cancelled or nonsequential checkpoint cannot read or create a different block", async()=>{
  const place=folder(),ctrl=new AbortController();
  const first=await open(place,{signal:ctrl.signal});
  for(const n of [-1,0.1,1,3]) await assert.rejects(first.block(n,fail));
  ctrl.abort();
  await assert.rejects(first.block(0,fail));
  await assert.rejects(open(place,{signal:ctrl.signal}));
  assert.equal(place.directory.files.size,1);
});

for(const step of ["marker","part"]) {
  for(const collision of ["lookup","create","reopen"]) {
    test("directory occupying a "+step+" filename · "+collision,async()=>{
      const place=folder(), dir=place.directory;
      const store=step==="part" ? await open(place) : undefined;
      const before=dir.writes.length;
      const get=dir.getFileHandle;
      dir.getFileHandle=async(name,options)=>{
        if(collision==="lookup" || (collision==="create" && options?.create) ||
            (collision==="reopen" && dir.writes.length>before)) {
          throw new DOMException("private local path","TypeMismatchError");
        }
        return get(name,options);
      };
      let requests=0;
      const attempt=store ? store.block(0,async()=>{requests++;return data[0];}) : open(place);
      await assert.rejects(attempt,{message:collision==="reopen"?"unconfirmed":"wrongProgress"});
      assert.equal(dir.writes.length-before,collision==="reopen"?1:0);
      assert.equal(requests,store && collision!=="lookup"?1:0);
      if (store) await assert.rejects(store.block(0,fail));
    });
  }

  for (const event of ["short","removed","replaced"]) {
    test("verify the committed "+step+" before proceeding · "+event,async()=>{
      const place=folder(), dir=place.directory;
      const store=step==="part" ? await open(place) : undefined;
      dir.committed=name=>{
        if(event==="removed") dir.files.delete(name);
        if(event==="replaced") dir.replaced=name;
        if(event==="short") dir.files.set(name,dir.files.get(name).subarray(1));
      };
      const attempt=store ? store.block(0,async()=>data[0]) : open(place);
      await assert.rejects(attempt,/unconfirmed/);
      if(store) await assert.rejects(store.block(1,fail));
      assert.equal(dir.writes.filter(w=>w!=="abort").length,store?2:1);
    });
  }
}
