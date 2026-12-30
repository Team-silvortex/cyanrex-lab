import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { labels } from "../../engine/src/platform_http/review/ui/file-labels.js";
import {
  blockSize, inspectOriginal, readSnapshot, oneSnapshot, checkManifest, receiveOriginal, confirmTransfer,
} from "../../engine/src/platform_http/review/ui/file-reference.js";

const signal = new AbortController().signal;
const hex = data => createHash("sha256").update(data).digest("hex");
const bytes = Buffer.concat([Buffer.alloc(4*1024*1024,1),Buffer.from("abc")]);
const chunks = [hex(bytes.subarray(0,4194304)),hex("abc")];
const entry = { name:"minutes.mp4",bytes:bytes.length,chunksSha256:hex(Buffer.from(chunks.join(""),"hex")),note:"whiteboard" };
const text = entries => JSON.stringify({format:"cyanrex.references",version:1,title:"会议",entries});
const selection = text([entry]);
const file = new File([bytes],"renamed.mp4");
const manifest = { sha256:hex(bytes), chunk_sha256:chunks };
const read = i => bytes.subarray(i*blockSize,(i+1)*blockSize);

test("the host offers a complete file panel and consent messages in its four locales",async()=>{
  const html=await readFile(new URL("../../engine/src/platform_http/review/ui/files.html",import.meta.url),"utf8");
  for (const [,key] of html.matchAll(/data-file-label="([^"]+)"/g)) assert.ok(Object.hasOwn(labels,key),key);
  for (const action of ["send","upload","allow","revoke","download","progress"])
    assert.ok(Object.hasOwn(labels,"confirm-"+action),action);
  for (const [name,row] of Object.entries(labels)) {
    assert.equal(row.length,4,name);
    assert.ok(row.every(value=>typeof value==="string" && value.trim()),name);
  }
});

test("share one explicitly chosen reference, excluding all other names and covers",async()=>{
  const local = new File([text([entry,{...entry,name:"private.txt",cover:"A".repeat(15360)}])],"local.cyanrex");
  const snapshot = await readSnapshot(local, signal);
  assert.equal(oneSnapshot(snapshot,0),selection);
  assert.throws(()=>oneSnapshot(snapshot,2));
  assert.throws(()=>oneSnapshot({...snapshot,entries:[{...entry,name:"a:b"}]},0));
  for(const raw of [selection+" ",selection.replace("whiteboard","x\\u202e"),text([{...entry,href:"file:///no"}]),
      text([{...entry,name:"dir/file"}]),selection.replace('"version":1','"version":1,"version":1'),
      text([{...entry,bytes:2**36+1}]),text([{...entry,cover:"data:,"}]),text([{...entry,note:"a".repeat(513)}])]) {
    await assert.rejects(readSnapshot(new File([raw],"x.cyanrex"), signal));
  }
});

test("owner checks a reselected source before starting any upload, without a whole-file buffer",async()=>{
  const progress = [];
  const guarded={size:file.size,slice:(start,end)=>{ assert.ok(end-start<=4194304);return file.slice(start,end); }};
  assert.equal(blockSize,4194304);
  assert.deepEqual(await inspectOriginal(entry,guarded,signal,n=>progress.push(n)),manifest);
  assert.deepEqual(progress,[4194304,4194307]);
  await assert.rejects(inspectOriginal(entry,new File([Buffer.alloc(bytes.length)],entry.name),signal),/mismatch/);
  for(const changed of [{...manifest,chunk_sha256:[...chunks].reverse()},{...manifest,chunk_sha256:[chunks[0]]},
    {...manifest,sha256:"x"},{...manifest,extra:"unexpected"}]) await assert.rejects(checkManifest(entry,changed,signal));
});

function target() {
  let written = 0, closed = 0, aborted = 0;
  return { get stats(){return [written,closed,aborted];},
    async write(data){assert.ok(data.byteLength<=blockSize);written+=data.byteLength;},
    async close(){closed++;}, async abort(){aborted++;} };
}

test("only a complete checked file with a fresh grant reaches the chosen destination", async()=>{
  const output=target(), events=[];
  await receiveOriginal(entry,manifest,signal,output,async i=>{events.push(i);return read(i);},
    async()=>{events.push("fresh");assert.deepEqual(output.stats,[4194307,0,0]);});
  assert.deepEqual(events,[0,1,"fresh"]);
  assert.deepEqual(output.stats,[4194307,1,0]);
  const empty={...entry,bytes:0,chunksSha256:hex("")}, zero=target();
  let checked=false;
  await receiveOriginal(empty,{sha256:hex(""),chunk_sha256:[]},signal,zero,async()=>assert.fail(),async()=>{checked=true;});
  assert.equal(checked,true);
  assert.deepEqual(zero.stats,[0,1,0]);
});

for (const event of ["revoked","truncated","corrupt","wrong-whole","canceled","denied-at-end","late-write","failed-close"]) {
  test("abort and never commit a partial result on "+event,async()=>{
    const output=target(), owner=new AbortController(), requests=[];
    const meta = event==="wrong-whole"?{...manifest,sha256:hex("wrong")}:manifest;
    if(event==="failed-close") output.close=async()=>{throw Error("unconfirmed");};
    if(event==="late-write") output.write=async()=>{owner.abort();};
    await assert.rejects(receiveOriginal(entry,meta,owner.signal,output,async i=>{
      requests.push(i);
      if(event==="canceled")owner.abort();
      if(i===1&&event==="revoked")throw Error("denied");
      if(i===1&&event==="corrupt")return Buffer.from("def");
      if(i===1&&event==="truncated")return Buffer.from("ab");
      return read(i);
    },async()=>{if(event==="denied-at-end")throw Error("denied");}));
    assert.equal(output.stats[1],0);
    assert.equal(output.stats[2],1);
    assert.deepEqual(requests,["canceled","late-write"].includes(event)?[0]:[0,1]);
  });
}

for (const problem of ["none","last-byte","replaced","changed","cancel","read-error"]) {
  test("a direct save reopens and checks the committed bytes locally · "+problem,async()=>{
    const {openOriginal}=await import("../../engine/src/platform_http/review/ui/file-output.js");
    const control=new AbortController();
    const events=[];
    const source=Buffer.from(bytes);
    let current,closed=false,stamp=123;
    const name="local.mp4";
    const file={
      name, isSameEntry:async next=>file===next,
      getFile:async()=>({
        size:closed ? entry.bytes : 0, lastModified:stamp,
        slice(start,end){
          assert.ok(closed);
          assert.ok(end-start<=blockSize);
          events.push(["read",start,end]);
          if (problem==="read-error") throw Error("private provider message");
          if (problem==="replaced") current={name};
          if (problem==="changed") ++stamp;
          if (problem==="cancel") control.abort();
          return new Blob([source.subarray(start,end)]);
        },
      }),
      createWritable:async()=>({
        async write(){},
        async abort(){events.push("abort");},
        async close(){
          events.push("close");
          closed=true;
          if (problem==="last-byte") source[source.length-1]^=1;
        },
      }),
    };
    current=file;
    const target={name:"temporary",getFileHandle:async()=>current};
    const place={file,target,name,folder:target.name};
    const output=await openOriginal(place,control.signal,entry,manifest,n=>events.push(n));
    const result=receiveOriginal(entry,manifest,control.signal,output,
      async i=>{events.push(["chunk",i]);return read(i);},async()=>{events.push("check-access");});
    if (problem==="none") await result;
    else await assert.rejects(result,/^Error: unconfirmed$/);
    assert.deepEqual(events.slice(0,5),[["chunk",0],["chunk",1],"check-access","close",0]);
    assert.deepEqual(events[5],["read",0,blockSize]);
    assert.ok(!events.includes("abort"));
    assert.equal(events.filter(item=>Array.isArray(item)&&item[0]==="chunk").length,2);
    if (["cancel","read-error"].includes(problem)) assert.equal(events.length,6);
    if (problem==="none") assert.deepEqual(events.slice(6),[blockSize,["read",blockSize,bytes.length],bytes.length]);
  });
}

test("a transfer confirmation is consumed exactly once, scoped to selection and destination",()=>{
  const current={}, destination={};
  const guard=confirmTransfer(current,destination);
  assert.equal(guard(current,{}),false);
  assert.equal(guard({},destination),false);
  assert.equal(guard(current,destination),true);
  assert.equal(guard(current,destination),false);
});

test("bounded browser handoff refuses oversized files and interrupted or duplicate commit",async()=>{
  const { browserLimit, browserOutput }=await import("../../engine/src/platform_http/review/ui/file-output.js");
  const saved=[];
  const save=(...args)=>saved.push(args);
  assert.equal(browserLimit,32*1024*1024);
  assert.throws(()=>browserOutput({...entry,bytes:browserLimit+1},save));
  const writer=browserOutput(entry,save);
  await writer.write(read(0));
  await writer.abort();
  await assert.rejects(writer.close());
  assert.equal(saved.length,0);
  const done=browserOutput(entry,save);
  await receiveOriginal(entry,manifest,signal,done,read,async()=>{});
  assert.equal(saved[0][0].size,bytes.length);
  assert.equal(saved[0][1],entry.name);
  await assert.rejects(done.close());
  assert.equal(saved.length,1);
});

test("a chosen destination must still be empty and have the selected identity when opened",async()=>{
  const { openDestination }=await import("../../engine/src/platform_http/review/ui/file-output.js");
  const writes=[];
  let size=1,name="minutes.mp4";
  const file={get name(){return name},getFile:async()=>({size}),createWritable:async options=>writes.push(options)};
  const place={file,name};
  await assert.rejects(openDestination(place,signal));
  assert.equal(writes.length,0);
  size=0;name="different";
  await assert.rejects(openDestination(place,signal));
  assert.equal(writes.length,0);
  name="minutes.mp4";
  await openDestination(place,signal);
  assert.deepEqual(writes,[{keepExistingData:false,mode:"exclusive"}]);
});

test("browser handoff presents a portable inert filename and uses it for the actual download",async()=>{
  const {browserOutput,browserName}=await import("../../engine/src/platform_http/review/ui/file-output.js");
  const safe="Cyanrex-"+entry.chunksSha256.slice(0,12);
  for(const [name,expected] of [["minutes.mp4","minutes.mp4"],["invoice.html","invoice.html.bin"],
    ["notes.unknown","notes.unknown.bin"],[".hidden",safe+".bin"],["NUL.pdf",safe+".pdf"],
    ["档".repeat(104)+".png",safe+".png"]]) {
    const selected={...entry,name,bytes:1};
    const files=[];
    const output=browserOutput(selected,(_blob,label)=>files.push(label));
    await output.write(Uint8Array.of(5));
    await output.close();
    assert.equal(files[0],expected);
    assert.equal(browserName(selected),expected);
  }
});

test("a local output never uses a remote path, reserved name or active suffix",async()=>{
  const {localName}=await import("../../engine/src/platform_http/review/ui/file-output.js");
  assert.equal(localName("",entry,manifest.sha256),"Cyanrex-"+manifest.sha256.slice(0,12)+".mp4");
  assert.equal(localName("",{...entry,name:"other.exe"},manifest.sha256),"Cyanrex-"+manifest.sha256.slice(0,12)+".bin");
  assert.equal(localName("会议记录.pdf",entry,manifest.sha256),"会议记录.pdf");
  assert.equal(localName("my-file.raw",entry,manifest.sha256),"my-file.raw.bin");
  for(const name of [".","..",".env","../minutes","a\\b","/","...txt","a:log","nul.txt","COM1.bin",
    " a","abc.","abc ","a\u202eb.pdf","a".repeat(129),"Cyanrex-parts"])
    assert.throws(()=>localName(name,entry,manifest.sha256),/badName/);
});

test("a directory with the proposed filename is occupied both before and after confirmation",async()=>{
  const {pickDestination,openSelected}=await import("../../engine/src/platform_http/review/ui/file-output.js");
  for (const collision of ["pick","check","create"]) {
    let attempt=0;
    const folder={name:"minutes",async getFileHandle(name,options){
      assert.equal(name,"notes.pdf");
      const phase=options?.create?"create":attempt++?"check":"pick";
      if(phase===collision) throw new DOMException("local directory","TypeMismatchError");
      throw new DOMException("no item","NotFoundError");
    }};
    await assert.rejects(async()=>{
      const target=await pickDestination("notes.pdf",false,signal,async()=>folder);
      if (collision==="pick") assert.fail("picker should have stopped");
      await openSelected(target,signal,entry.bytes);
    },{message:"occupied"});
  }
});

test("picking a directory is read-only until confirmation and occupied or replaced entries stay untouched",async()=>{
  const {pickDestination:pick,openSelected}=await import("../../engine/src/platform_http/review/ui/file-output.js");
  let contents,newFiles=0,opened=0;
  const file=size=>({name:"test.bin",getFile:async()=>({size}),createWritable:async()=>{opened++;return {};},
    async isSameEntry(other){return other===this;}});
  const folder={name:"receipts",async getFileHandle(name,{create}={}){
    assert.equal(name,"test.bin");
    if (!contents && create) { contents=file(0); newFiles++; }
    if (!contents) throw new DOMException("missing","NotFoundError");
    return contents;
  }};
  const pickDestination=(...args)=>pick(...args,async opts=>{assert.equal(opts.mode,"readwrite");return folder;});
  const first=await pickDestination("test.bin",false,signal);
  assert.equal(newFiles,0);
  contents=file(1);
  await assert.rejects(openSelected(first,signal,entry.bytes),/occupied/);
  await assert.rejects(pickDestination("test.bin",true,signal),/occupied/);
  contents=file(0);
  const empty=await pickDestination("test.bin",true,signal);
  contents=file(0);
  await assert.rejects(openSelected(empty,signal,entry.bytes),/occupied/);
  assert.equal(opened,0);
  contents=undefined;
  await openSelected(await pickDestination("test.bin",false,signal),signal,entry.bytes);
  assert.equal(opened,1);
  assert.equal(newFiles,1);
});

for(const fault of ["short","replaced","changed","lost","ok"]) {
  test("a disk receipt checks the actual destination and length after close · "+fault,async()=>{
    const {openSelected}=await import("../../engine/src/platform_http/review/ui/file-output.js");
    let size=0,current,closes=0;
    const name="notes.bin";
    const file={
      name,getFile:async()=>({size}),isSameEntry:async other=>other===file,
      createWritable:async()=>({
        async write(){},
        async abort(){},
        async close(){
          closes++;
          size=fault==="short"?entry.bytes-1:entry.bytes;
          if(fault==="replaced") current={name};
          if(fault==="lost") current=undefined;
        },
      }),
    };
    current=file;
    const target={name:"folder",async getFileHandle(){
      if(!current) throw new DOMException("gone","NotFoundError");
      return current;
    }};
    const output=await openSelected({name,target,folder:target.name,file},signal,entry.bytes);
    const result=receiveOriginal(entry,manifest,signal,output,read,async()=>{
      if(fault==="changed") size=1;
    });
    if(fault==="ok")await result;
    else await assert.rejects(result,/unconfirmed/);
    assert.equal(closes,fault==="changed"?0:1);
  });
}
