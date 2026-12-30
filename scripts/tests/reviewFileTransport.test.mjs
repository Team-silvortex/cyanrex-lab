import test from "node:test";
import assert from "node:assert/strict";
import { fileApi, threadKey } from "../../engine/src/platform_http/review/ui/file-api.js";

const thread = threadKey("inbox", { delegation_id: crypto.randomUUID(), delegation_revision: 1,
  task_id: crypto.randomUUID(), task_revision: 3, owner_id: crypto.randomUUID() });
const id = crypto.randomUUID();
const sha256 = "a".repeat(64);
const snapshot = JSON.stringify({ format:"cyanrex.references", version:1, title:"Meeting",
  entries:[{name:"minutes.pdf",bytes:1,chunksSha256:"f".repeat(64),note:"hello"}] });
const rows = { thread, cards:[{snapshot_id:id, snapshot}] };
const json = body => new Response(typeof body === "string" ? body : JSON.stringify(body),
  {headers:{"content-type":"application/json","cache-control":"no-store"}});
const signal = new AbortController().signal;

test("opening files never asks for a manifest or the original",async()=>{
  const paths=[];
  const api=fileApi(thread, async(path,request)=>{
    paths.push(path);
    assert.equal(request.method,"POST");
    assert.equal(request.credentials,"same-origin");
    assert.equal(request.mode,"same-origin");
    assert.equal(request.referrerPolicy,"strict-origin");
    assert.equal(request.redirect,"error");
    assert.equal(request.cache,"no-store");
    assert.equal(request.headers["X-Cyanrex-Platform-Request"],"1");
    assert.deepEqual(JSON.parse(request.body),thread);
    return json(rows);
  });
  assert.equal((await api.list(signal))[0].snapshot,snapshot);
  assert.deepEqual(paths,["/platform/v1/reviews/files/list"]);
});

for(const [label,raw] of Object.entries({
  peer:{...rows,thread:{...thread,peer_id:crypto.randomUUID()}},
  edition:{...rows,thread:{...thread,task_revision:4}},
  extra:{...rows,source:"private"},
  repeated:{...rows,cards:[...rows.cards,...rows.cards]},
  limit:{...rows,cards:Array.from({length:17},()=>({snapshot_id:crypto.randomUUID(),snapshot}))},
  field:'{"thread":{},"thread":'+JSON.stringify(thread)+',"cards":[]}',
  document:{...rows,cards:[{snapshot_id:id,snapshot:snapshot+" "}]},
})) test("reject a malformed snapshot receipt · "+label,async()=>{
  await assert.rejects(fileApi(thread,async()=>json(raw)).list(signal));
});

test("reject redirection, different card, missing digest and stale state",async()=>{
  const ok={thread,snapshot_id:id,state:"available",expires_at:2400000000,sha256};
  for(const data of [{...ok,snapshot_id:crypto.randomUUID()},{...ok,sha256:null},{...ok,state:"published"},
    {...ok,state:"revoked"},{...ok,expires_at:0}]){
    await assert.rejects(fileApi(thread,async()=>json(data)).status(id,signal));
  }
  const response=json(ok);
  Object.defineProperty(response,"redirected",{ value:true });
  await assert.rejects(fileApi(thread,async()=>response).status(id,signal));
});

test("each outgoing block is an immutable binary copy of only the checked view",async()=>{
  const owner=threadKey("outbox",{ ...thread,reviewer_id:thread.peer_id });
  const backing=Uint8Array.of(0xaa,0,255,17,0xbb);
  let count=0;
  const api=fileApi(owner,async(path,request)=>{
    assert.equal(path,"/platform/v1/reviews/files/upload");
    assert.equal(++count,1);
    const meta={thread:owner,snapshot_id:id,sha256,confirm:true,index:7};
    assert.deepEqual(JSON.parse(request.headers["X-Cyanrex-Transfer"]),meta);
    assert.equal(request.headers["Content-Type"],"application/octet-stream");
    assert.equal(request.cache,"no-store");
    assert.ok(request.body instanceof Blob);
    assert.equal(request.body.type,"application/octet-stream");
    backing.fill(42);
    assert.deepEqual(new Uint8Array(await request.body.arrayBuffer()),Uint8Array.of(0,255,17));
    return json({thread:owner,snapshot_id:id,sha256,index:7,progress:"confirmed"});
  });
  assert.equal(await api.upload(id,sha256,7,backing.subarray(1,4),signal),"confirmed");
});

test("a missing, empty or oversized block cannot switch to a progress request or issue a write",async()=>{
  const owner=threadKey("outbox",{ ...thread,reviewer_id:thread.peer_id });
  let count=0;
  const api=fileApi(owner,async()=>{count++;throw Error("unreachable");});
  for(const bytes of [undefined,null,new Uint8Array(),new Uint8Array(4194305),"text",new ArrayBuffer(4)]) {
    await assert.rejects(api.upload(id,sha256,0,bytes,signal));
  }
  assert.equal(count,0);
});

test("a lost upload acknowledgement or an interrupted response is never retried",async()=>{
  let calls=0;
  const api=fileApi(thread,async()=>{calls++; throw Error("synthetic")});
  await assert.rejects(api.upload(id,sha256,0,new Uint8Array([1]),signal));
  assert.equal(calls,1);
  const ctrl=new AbortController();
  ctrl.abort();
  await assert.rejects(api.list(ctrl.signal));
  assert.equal(calls,1);
});

test("a refreshed card can be viewed alone only if its original status is unavailable", async () => {
  for (const code of [503,404,401,409,400]) {
    const api=fileApi(thread, async () => new Response(null,
      {status:code,headers:{"cache-control":"no-store"}}));
    const message = code===503?"unavailable":code===409?"conflict":[401,404].includes(code)?"denied":"invalid";
    await assert.rejects(api.status(id,signal),{message});
  }
});

test("a conversation selection requires the retained first delegation revision and a nonzero peer", () => {
  const item = { ...thread, owner_id:thread.peer_id };
  assert.throws(() => threadKey("inbox",{ ...item, delegation_revision:2 }));
  assert.throws(() => threadKey("inbox",{ ...item, owner_id:"00000000-0000-0000-0000-000000000000" }));
});

test("a file response has bounded framing as well as a byte budget",async()=>{
  const doc=JSON.parse(snapshot);
  doc.entries[0].cover="A".repeat(15360);
  const encoded=new TextEncoder().encode(JSON.stringify({thread,cards:[id,crypto.randomUUID()].map(snapshot_id=>
    ({snapshot_id,snapshot:JSON.stringify(doc)}))}));
  assert.ok(encoded.length>16385);
  for (const empty of [true,false]) {
    const body=new ReadableStream({start(controller){
      if (empty) controller.enqueue(new Uint8Array());
      else for (let n=0;n<16385;n++) controller.enqueue(encoded.subarray(n,n+1));
      controller.enqueue(encoded.subarray(empty?0:16385));
      controller.close();
    }});
    const response=new Response(body,{headers:{"content-type":"application/json","cache-control":"no-store"}});
    await assert.rejects(fileApi(thread,async()=>response).list(signal));
    assert.ok(!response.body.locked);
  }
});

const transfer = () => {
  const file = crypto.randomUUID(), version = crypto.randomUUID();
  const card = {id,entry:{bytes:4194305}};
  const headers = {
    "x-cyanrex-file-id":file, "x-cyanrex-file-version-id":version,
    "x-cyanrex-file-transfer-version":"1","x-cyanrex-chunk-sha256":sha256,"x-cyanrex-file-sha256":sha256,
    "content-type":"application/octet-stream","cache-control":"no-store",
    "content-disposition":'attachment; filename="chunk.bin"',
  };
  let changed={}, changeManifest={}, calls=0;
  const api=fileApi(thread,async (url,{body})=>{
    calls++;
    if (url.endsWith("/manifest")) return json({thread,snapshot_id:id,sha256,chunk_sha256:[sha256,sha256],
      file_id:file,version_id:version,expires_at:2000000000,...changeManifest});
    const {index}=JSON.parse(body);
    const size=index===0?4194304:1;
    return new Response(new Uint8Array(size),{headers:{
      ...headers, "content-length":String(size),"x-cyanrex-chunk-index":String(index),...changed,
    }});
  });
  return {card,api,change: value=>{changed=value;},metadata:value=>{changeManifest=value;},get calls(){return calls;}};
};

test("a checked manifest is scoped to its own card and transfer, before any bytes are requested",async()=>{
  const t=transfer();
  const manifest=await t.api.manifest(id,sha256,signal,2000000000);
  for (const [target,m,index] of [[{...t.card,id:crypto.randomUUID()},manifest,0],[t.card,{...manifest},0],
      [t.card,manifest,-1],[t.card,manifest,2],[t.card,manifest,0.5]]) {
    await assert.rejects(t.api.chunk(target,m,index,signal));
  }
  assert.equal(t.calls,1);
});

for (const [header,value] of Object.entries({
  "x-cyanrex-file-id":crypto.randomUUID(),"x-cyanrex-file-version-id":crypto.randomUUID(),
  "content-disposition":"inline","content-range":"bytes 0-0/1","content-encoding":"br",
  "x-cyanrex-chunk-index":"0","x-cyanrex-chunk-sha256":"b".repeat(64),
  "content-length":"2","x-cyanrex-file-sha256":"b".repeat(64),
})) test("refuse a changed block response · "+header,async()=>{
  const t=transfer();
  const manifest=await t.api.manifest(id,sha256,signal,2000000000);
  const first=await t.api.chunk(t.card,manifest,0,signal);
  assert.equal(first.length,4194304);
  t.change({[header]:value});
  await assert.rejects(t.api.chunk(t.card,manifest,1,signal));
  assert.equal(t.calls,3);
});

test("retired responses cannot clear the next session or emit private response text",async()=>{
  const ctrl=new AbortController();
  let expired=0;
  const api=fileApi(thread,async()=>{
    ctrl.abort();
    return new Response("private",{status:401});
  },()=>expired++);
  await assert.rejects(api.status(id,ctrl.signal),error=>!String(error).includes("private"));
  assert.equal(expired,0);
});

for (const [key,value] of [
  ["file_id",undefined],["version_id","00000000-0000-0000-0000-000000000000"],
  ["expires_at",2000000001],["expires_at",null],["unexpected",true],
]) test("a resumed manifest refuses unpinned download identity · "+key+" "+value,async()=>{
  const t=transfer();
  t.metadata({[key]:value});
  await assert.rejects(t.api.manifest(id,sha256,signal,2000000000));
  assert.equal(t.calls,1);
});

for(const header of ["x-cyanrex-file-id","x-cyanrex-file-version-id"]) {
  test("a resumed first network block must match the authorized manifest · "+header,async()=>{
    const t=transfer();
    const manifest=await t.api.manifest(id,sha256,signal,2000000000);
    t.change({[header]:crypto.randomUUID()});
    await assert.rejects(t.api.chunk(t.card,manifest,0,signal));
    await assert.rejects(t.api.chunk(t.card,manifest,0,signal));
    assert.equal(t.calls,2);
  });
}
