import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import * as projection from "../../engine/src/bin/cyanrex-platform/session_ui/groups/projection.js";

import {groupClient} from "../../engine/src/bin/cyanrex-platform/session_ui/groups/client.js";
import {phaseLabel} from "../../engine/src/bin/cyanrex-platform/session_ui/groups/exchange.js";
import {groupLabels} from "../../engine/src/bin/cyanrex-platform/session_ui/groups/labels.js";

test("every exchange phase and decision has a label in each group language",()=>{
  const phases="idle starting listening ready offered requested accepted approved sending receiving sent preview posted confirmed declined checking unknown interrupted unpaired setup busy".split(" ");
  assert.deepEqual(Object.keys(phaseLabel).sort(),phases.sort());
  const decisions=["Wait","Connect","Offer","Lookup","Allow","Decline","Withdraw","Send","Publish","End"]
    .map(key=>"link"+key);
  for (const key of [...Object.values(phaseLabel),...decisions,"linkSendUnknown"]) {
    assert.equal(groupLabels[key]?.length,6,key);
    assert.ok(groupLabels[key].every(label=>label.trim()),key);
  }
});

const actor="01".repeat(32), term=randomUUID(), authority=randomUUID();
const sender={actor,term,alias:"Editorial"};
const room={owner:term,me:term,group:randomUUID(),exchange:true};
const source={authority:randomUUID(),group:randomUUID(),message:randomUUID()};
const text="Minutes 会议纪要";
const base={
  group:room.group,owner:actor,local_node:"ab".repeat(32),
  peer_authority:source.authority,peer_group:source.group,peer_owner:"04".repeat(32),
  peer_node:"cd".repeat(32), label:"Proofreading",protocol:3,revision:1,
  role:"connect",phase:"preview",connection:randomUUID(),version:randomUUID(),operation:null,
  peer:{term:randomUUID(),size:2,audience:4},
  note:{message:source.message,round:randomUUID(),digest:createHash("sha256").update(text).digest("hex"),
    bytes:Buffer.byteLength(text)},text,
};

test("a quoted byline requires a complete origin and cannot also claim delegation",()=>{
  const p={sender,on_behalf:null,text,message:randomUUID(),at:123,source};
  assert.ok(projection.validMessages([p]));
  for(const invalid of [null,{}, {...source,authority:actor},{...source,group:""}, {...source,message:null},
    {...source,extra:"alias"}]) {
    assert.equal(projection.validMessages([{...p,source:invalid}]),false);
  }
  assert.equal(projection.validMessages([{...p,on_behalf:sender}]),false);
});

test("exchange views bind a verified status and one exact note to this authority and owner",()=>{
  const valid=(patch={},target=room)=>projection.validLink({...base,...patch},target,actor,authority);
  assert.ok(valid());
  for(const invalid of [{group:randomUUID()},{owner:"00".repeat(32)},{peer_authority:authority},
    {peer_node:base.local_node},{phase:"accepted"},{phase:"busy"},{role:"auto"},{version:actor},
    {connection:null},{peer:null},{peer:{...base.peer,size:5}},{text:"truncated"},{operation:randomUUID()},
    {note:{...base.note,bytes:4097}},{text:null},{note:null},{phase:"confirmed",text:null},
    {note:{...base.note,digest:text}},{phase:"ready",text:null}]) assert.equal(valid(invalid),false);
  assert.equal(valid({},{...room,exchange:false}),false);
  assert.equal(valid({},{...room,me:randomUUID()}),false);
  assert.ok(valid({phase:"requested",text:null}));
  assert.ok(valid({phase:"confirmed",operation:randomUUID(),text:null}));
  assert.ok(valid({phase:"interrupted",connection:null,note:null,text:null,peer:null}));
});

test("only an ambiguous signed release reports possible delivery and never retries",async()=>{
  const origin="http://127.0.0.1:7384";
  const original={message:source.message,text,sender};
  const here={...room,messages:[original],audience:4};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
  const sending={...base,phase:"sending",text:null};
  for(const [name,result] of [
    ["before signing","unavailable"],["stale","stale"],["missing","linkSendUnknown"],
    ["invalid","linkSendUnknown"],["unexpected status","linkSendUnknown"],
    ["unrelated success","linkSendUnknown"],["wrong digest","linkSendUnknown"],["success",null],
  ]) {
    let open=false,sends=0;
    const client=groupClient({actor,close(){},sign:async(_challenge,payload)=>({payload})},origin,null,async(path,init)=>{
      if(path.endsWith("challenge")) {
        if(open && name==="before signing") throw Error("private challenge details");
        return reply({actor,origin,authority});
      }
      const command=JSON.parse(JSON.parse(init.body).payload);
      if(command.kind==="home") return reply({actor,groups:[],invitations:[],can_create:false});
      sends++;
      assert.equal(command.step.type,"send");
      if(name==="stale") return reply({error:"stale"},409);
      if(name==="missing") throw Error("private transport details");
      if(name==="invalid") return reply({});
      if(name==="unexpected status") return reply({error:"stale"},502);
      if(name==="unrelated success") return reply({...sending,phase:"approved"});
      if(name==="wrong digest") return reply({...sending,note:{...base.note,digest:"00".repeat(32)}});
      return reply(sending);
    });
    await client.home();
    open=true;
    const attempt=client.link(here,{type:"send",version:randomUUID()});
    if(result) await assert.rejects(attempt,{message:result},name);
    else assert.deepEqual(await attempt,sending);
    assert.equal(sends,name==="before signing"?0:1);
    client.close();
  }
});
