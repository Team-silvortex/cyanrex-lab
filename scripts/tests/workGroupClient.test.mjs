import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { groupClient } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/client.js";

const actor="c1".repeat(32), authority=crypto.randomUUID(), origin="http://127.0.0.1:12129";
const operation=crypto.randomUUID(), group=crypto.randomUUID(), term=crypto.randomUUID();
const secret="private content never in browser storage";
const action={type:"post",text:secret,mandate:null};
const intent={kind:"change",operation,group,term,audience:2,action};
const hash=payload=>createHash("sha256").update(payload).digest("hex");
const empty={actor,can_create:false,groups:[],invitations:[]};
const ok=body=>Response.json(body);
const fail=(status,error)=>Response.json({error},{status});
function memory() {
  const map=new Map();
  return {map,get length(){return map.size;}, key:n=>[...map.keys()][n], getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k)};
}
function setup(reply, storage=memory(), home=empty) {
  const events=[];
  let instance=authority;
  const signer={actor,close(){},async sign(c,payload){return {actor,nonce:c.nonce,payload,signature:"fake"};}};
  const channel=groupClient(signer,origin,storage,async (path,options)=>{
    assert.equal(options.method,"POST");
    assert.equal(options.credentials,"omit");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    assert.equal(options.referrerPolicy,"no-referrer");
    const input=JSON.parse(options.body);
    if(path==="/platform/groups/challenge") {
      assert.deepEqual(input,{actor});
      return ok({actor,origin,authority:instance,schema_version:1,nonce:crypto.randomUUID()});
    }
    assert.equal(path,"/platform/groups/request");
    const command=JSON.parse(input.payload);
    events.push(command.kind);
    if(command.kind==="home") return ok(home);
    return reply(command,input.payload);
  });
  return {channel, events, storage, changeHost(){instance=crypto.randomUUID();}};
}

test("missing acknowledgement records only the exact check, never resends, and survives restart", async () => {
  const first=setup(()=>{ throw new Error("lost response"); });
  await first.channel.home();
  await assert.rejects(first.channel.change(intent),{message:"unknown"});
  assert.deepEqual(first.events,["home","change"]);
  const expected={operation,digest:hash(JSON.stringify(intent))};
  assert.deepEqual(first.channel.pending(),[expected]);
  const stored=JSON.stringify([...first.storage.map]);
  for(const s of [actor,group,term,secret,authority]) assert.ok(!stored.includes(s));
  first.channel.close();
  const next=setup(cmd=>{assert.deepEqual(cmd,{kind:"receipt",...expected});return ok({...expected,result:"committed"});},first.storage);
  await next.channel.home();
  assert.deepEqual(next.channel.pending(),[expected]);
  assert.equal(await next.channel.check(expected),"committed");
  assert.deepEqual(next.events,["home","receipt"]);
  assert.deepEqual(next.channel.pending(),[]);
});

test("definite refusal clears pending, malformed successes and unknown results never do",async()=>{
  for(const [response,code] of [
    [fail(403,"denied"),"denied"],[fail(409,"stale"),"stale"],[fail(413,"other"),"unknown"],
    [ok({result:"committed",operation,digest:"0".repeat(64)}),"unknown"],
    [ok({result:"committed",operation:crypto.randomUUID(),digest:hash(JSON.stringify(intent))}),"unknown"],
    [fail(503,"unknown"),"unknown"]]){
    const {channel,events}=setup(()=>response);
    await channel.home();
    await assert.rejects(channel.change(intent),{message:code});
    assert.equal(channel.pending().length,code==="unknown"?1:0);
    assert.deepEqual(events,["home","change"]);
  }
});

test("a changed authority, a locked key or a failed receipt store cannot dispatch a write",async()=>{
  for(const step of ["switch","lock","noStore"]){
    const {channel,events,storage,changeHost}=setup(()=>{throw new Error("unexpected write");});
    await channel.home();
    if(step==="switch") changeHost();
    if(step==="lock") channel.close();
    if(step==="noStore") storage.setItem=()=>{throw new Error("full");};
    await assert.rejects(channel.change(intent));
    assert.deepEqual(events,["home"]);
  }
});

test("locking an in-flight write discards the late success and keeps the read-only check",async()=>{
  const dispatched=Promise.withResolvers(),finish=Promise.withResolvers();
  const {channel,storage}=setup(async(_,payload)=>{
    dispatched.resolve();
    await finish.promise;
    return ok({operation,digest:hash(payload),result:"committed"});
  });
  await channel.home();
  const request=channel.change(intent);
  await dispatched.promise;
  channel.close();
  finish.resolve();
  await assert.rejects(request);
  assert.equal(storage.map.size,1);
});

test("two tabs never overwrite or discard each other's independent check",async()=>{
  const shared=memory();
  const a=setup(()=>fail(503,"unknown"),shared),b=setup(()=>fail(503,"unknown"),shared);
  await Promise.all([a.channel.home(),b.channel.home()]);
  await assert.rejects(a.channel.change(intent));
  await assert.rejects(b.channel.change({...intent,operation:crypto.randomUUID()}));
  const [one,two]=a.channel.pending();
  assert.equal(shared.length,2);
  a.channel.forget(one);
  assert.deepEqual(b.channel.pending(),[two]);
});

test("sync binds the current term, visible projection and tail, never changes receipts",async()=>{
  const last=crypto.randomUUID(), version=hash("projection"), next=crypto.randomUUID();
  const room={group,me:term,version,messages:[{message:last}]};
  const post={message:next,at:12,text:"hello",sender:{term,alias:"Sam",actor},on_behalf:null};
  const envelope={group,term,version,after:last,changed:false,messages:[post]};
  for (const fragment of [{},{group:crypto.randomUUID()},{term:crypto.randomUUID()},{version:hash("stale")},
    {after:null},{messages:[post,post]},{messages:[{...post,message:last}]},{messages:[{}]},{changed:true}]) {
    const {channel,storage}=setup(cmd=>{
      assert.deepEqual(cmd,{kind:"sync",group,term,version,after:last});
      return ok({...envelope,...fragment});
    });
    await channel.home();
    if (!Object.keys(fragment).length) assert.deepEqual((await channel.sync(room)).messages,[post]);
    else await assert.rejects(channel.sync(room),{message:"unavailable"});
    assert.equal(storage.length,0);
    assert.equal(room.messages.length,1);
  }
  const {channel}=setup(()=>ok({group,term,version,changed:true,after:null}));
  await channel.home();
  assert.equal((await channel.sync({...room,messages:[]})).changed,true);
});

test("a discarded read must not go on to sign a request after the challenge arrives",async()=>{
  let release, count=0;
  const channel=groupClient({actor,sign:async()=>{count++;return {};},close(){}},origin,memory(),async path=>{
    if (path.endsWith("request")) return ok(empty);
    if (count) await new Promise(resolve=>{release=resolve;});
    return ok({actor,origin,authority,schema_version:1,nonce:crypto.randomUUID()});
  });
  await channel.home();
  const ctl=new AbortController();
  const resolve=channel.sync({group,me:term,version:hash("v"),messages:[]},ctl.signal);
  ctl.abort();
  release();
  await assert.rejects(resolve);
  assert.equal(count,1);
});

test("a live unknown change retains a way to check even after a second tab removed the shared record",async()=>{
  const first=setup(()=>fail(503,"unknown"));
  await first.channel.home();
  await assert.rejects(first.channel.change(intent),{message:"unknown"});
  const [check]=first.channel.pending();
  const other=setup(()=>ok({...check,result:"committed"}),first.storage);
  await other.channel.home();
  await other.channel.check(check);
  assert.equal(first.storage.length,0);
  assert.deepEqual(first.channel.pending(),[check]);
  first.channel.forget(check);
  assert.deepEqual(first.channel.pending(),[]);
});

test("ambiguous membership or a partial inbox never opens an interactive home",async()=>{
  const entry={group,name:"Weekly",alias:"Lin",term,owner:true};
  const invitation={group,name:"Weekly",alias:"Second",sender:"a5".repeat(32),expires:123,invitation:crypto.randomUUID()};
  for (const patch of [
    {groups:[null]},{groups:[entry,entry]},{groups:[{...entry,owner:"maybe"}]},
    {groups:[entry],invitations:[invitation]},{invitations:[{}]},{invitations:[{...invitation,sender:"unknown"}]},
  ]) {
    const {channel}=setup(null,memory(),{...empty,...patch});
    await assert.rejects(channel.home(),{message:"unavailable"});
    assert.equal(channel.authority,null);
  }
});

test("only coherent membership, delegation and custody references enter group controls",async()=>{
  const uid=()=>crypto.randomUUID();
  const me={term,alias:"Lin",actor};
  const peer={term:uid(),alias:"Lin",actor:"a2".repeat(32)};
  // A former member's post and copy remain readable, regardless of the current roster.
  const by={term:uid(),alias:"Oak",actor:"b3".repeat(32)};
  const archive={archive:uid(),by,filename:"minutes.md",bytes:20,revision:3,at:10};
  const check={operation:uid(),archive:archive.archive,checksum:hash("doc"),at:11};
  const offer={offer:uid(),target:peer.term,expires:123,checks:[check]};
  const mandate={mandate:uid(),from:peer.term,to:term};
  const value={group,version:hash("v"),name:"Weekly",members:[me,peer],me:term,owner:term,audience:4,
    messages:[{message:uid(),sender:by,on_behalf:null,at:10,text:"earlier"}],archives:[archive],
    mandates:[mandate],invitations:[],offer,delivery_paused:true,handover:null};
  const {channel}=setup(()=>ok(value));
  await channel.home();
  assert.deepEqual(await channel.open(group),value);
  for(const patch of [
    {members:[me,me,peer]},{members:[me,{...peer,actor}]},{members:[me,{...peer,term}]},
    {mandates:[{...mandate,from:uid()}]},{mandates:[mandate,mandate]},{invitations:[null]},
    {archives:[archive,archive]},{archives:[{...archive,by:null}]},{archives:[{...archive,revision:-1}]},
    {offer:{...offer,target:uid()}},{offer:{...offer,checks:[{...check,archive:uid()}]}},
    {offer:{...offer,checks:[check,check]}},{offer:{...offer,checks:[{...check,checksum:""}]}},
    {delivery_paused:false},{handover:{...offer,previous:by,accepted_by:uid(),at:10,operation:uid()}},
    {owner:peer.term,handover:{...offer,previous:by,accepted_by:peer.term,at:10,operation:uid()}},
  ]) {
    const {channel}=setup(()=>ok({...value,...patch}));
    await channel.home();
    await assert.rejects(channel.open(group),{message:"unavailable"});
  }
});
