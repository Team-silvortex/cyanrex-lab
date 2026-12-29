import assert from "node:assert/strict";
import test from "node:test";
import { composeCache } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/drafts.js";
import { discussionUpdates, unlockedPage } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/updates.js";
import * as discussion from "../../engine/src/bin/cyanrex-platform/session_ui/groups/discussion.js";

const initial = {group:"a", me:"term1", audience:2, mandates:[{mandate:"m",to:"term1"}]};
const draft = {composer:"writing",speaker:"m","delivery-file":"private", "invite-id":"someone"};

test("only an exact extension of the same visible history can reuse discussion rows",()=>{
  const message={message:"a",sender:{term:"term1",alias:"Lin"},at:123,text:"Chapter one",on_behalf:null};
  const previous={...initial,version:"v",messages:[message,{...message,message:"b"}]};
  const next={...structuredClone(previous),messages:[...structuredClone(previous.messages),{...message,message:"c"}]};
  const original=structuredClone(previous);
  assert.deepEqual(discussion.discussionTail(previous,structuredClone(previous)),[]);
  assert.deepEqual(discussion.discussionTail(previous,next),[next.messages[2]]);
  for(const patch of [{group:"b"},{me:"term2"},{audience:3},{version:"w"},{exchange:true},
    {mandates:[]},{messages:[message]},{messages:[...previous.messages].reverse()}]){
    assert.equal(discussion.discussionTail(previous,{...next,...patch}),null);
  }
  for(const patch of [{text:"Other text"},{message:"d"},{at:999},{on_behalf:message.sender},
    {sender:{...message.sender,alias:"Zhou"}},{source:{group:"other"}}]){
    const changed=structuredClone(next);
    Object.assign(changed.messages[0],patch);
    assert.equal(discussion.discussionTail(previous,changed),null);
  }
  assert.deepEqual(previous,original);
  assert.equal(next.messages.length,3);
});

test("compose state can move away and back but never between groups, terms or after locking",()=>{
  const cache=composeCache();
  cache.remember(initial,draft);
  assert.deepEqual(cache.take({...initial,group:"b"}),{});
  assert.deepEqual(cache.take(initial),{composer:draft.composer,speaker:"m",review:false});
  assert.deepEqual(cache.take(initial),{});
  cache.remember(initial,draft);
  assert.deepEqual(cache.take({...initial,me:"new"}),{});
  assert.deepEqual(cache.take(initial),{});
  cache.remember(initial,draft);
  cache.clear();
  assert.deepEqual(cache.take(initial),{});
  cache.remember(initial,draft);
  cache.prune([]);
  assert.deepEqual(cache.take(initial),{});
});

test("a changed audience or a withdrawn mandate always requires reviewing this personal draft again",()=>{
  const cache=composeCache();
  for (const [next,speaker] of [[{...initial,audience:3},"m"],[{...initial,mandates:[]},""]]) {
    cache.remember(initial,draft);
    const got=cache.take(next);
    assert.deepEqual(got,{composer:draft.composer,speaker,review:true});
    cache.remember(next,got);
    assert.ok(cache.take(next).review);
  }
  cache.remember(initial,draft);
  cache.remember(initial,{composer:""});
  assert.deepEqual(cache.take(initial),{});
});

function scenario() {
  const tasks=new Set(), waiting=[], received=[], failed=[];
  const doc=Object.assign(new EventTarget(),{hidden:false});
  const start=fn=>{tasks.add(fn);return fn;};
  let room=initial;
  const watcher=discussionUpdates({
    document:doc, start, cancel:fn=>tasks.delete(fn), current:()=>room,
    read:(r,signal)=>new Promise((resolve,reject)=>waiting.push({r,signal,resolve,reject})),
    append:result=>received.push(result), failed:error=>failed.push(error.message),
  });
  const tick=()=>{
    assert.equal(tasks.size,1);
    const [fn]=tasks;
    tasks.delete(fn);
    return fn();
  };
  const visibility=hidden=>{doc.hidden=hidden;doc.dispatchEvent(new Event("visibilitychange"));};
  return {tasks,waiting,received,failed,watcher,tick,visibility,set:r=>{room=r;}};
}

test("no late update crosses a foreground action, a background tab, a new room or a locked identity",async()=>{
  const {watcher,tasks,waiting,received,failed,tick,visibility,set}=scenario();
  assert.equal(tasks.size,0);
  watcher.schedule();
  const work=tick();
  assert.equal(waiting[0].r,initial);
  watcher.pause();
  assert.equal(waiting[0].signal.aborted,true);
  watcher.schedule();
  assert.equal(tasks.size,0,"the first read still owns the slot");
  waiting[0].resolve("late");
  await work;
  const next=tick();
  visibility(true);
  assert.ok(waiting[1].signal.aborted);
  waiting[1].reject(new Error("late abort"));
  await next;
  assert.equal(tasks.size,0);
  visibility(false);
  const other=tick();
  set({...initial,group:"other"});
  waiting[2].resolve("wrong group");
  await other;
  const locked=tick();
  watcher.close();
  visibility(false);
  waiting[3].resolve("too late");
  await locked;
  assert.equal(tasks.size,0);
  assert.deepEqual(received,[]);
  assert.deepEqual(failed,[]);
});

test("updates are read only, stop after failure, and resume only with a foreground decision",async()=>{
  const {watcher,tasks,waiting,received,failed,tick,visibility,set}=scenario();
  watcher.schedule();
  const work=tick();
  waiting[0].resolve("new");
  await work;
  const error=tick();
  waiting[1].reject(new Error("denied"));
  await error;
  visibility(true);
  visibility(false);
  assert.equal(tasks.size,0);
  assert.deepEqual(received,["new"]);
  assert.deepEqual(failed,["denied"]);
  watcher.schedule();
  assert.equal(tasks.size,1);
  watcher.pause();
  set(null);
  watcher.schedule();
  assert.equal(tasks.size,0);
  watcher.close();
});

test("a missing acknowledgement parks the draft until its own receipt is checked or explicitly dismissed",()=>{
  for(const committed of [false,true]) {
    const cache=composeCache();
    const held={...draft,hold:"operation"};
    cache.remember(initial,held);
    cache.settle("another",true);
    const again=cache.take(initial);
    assert.equal(again.hold,"operation");
    cache.remember(initial,again);
    cache.settle(again.hold,committed);
    assert.deepEqual(cache.take(initial),committed?{}:{composer:draft.composer,speaker:"m",review:true});
  }
});

test("idle deadlines survive delayed timers, guard long operations and never outlive an unlock",()=>{
  const scope=Object.assign(new EventTarget(),{document:new EventTarget()});
  const minute=60_000, timers=new Map();
  let wall=0, clock=0, locks=0;
  const watch=()=>unlockedPage(()=>{locks++;},{
    scope,wall:()=>wall,ticks:()=>clock,
    start:(fn,delay)=>{timers.set(fn,delay);return fn;},cancel:id=>timers.delete(id),
  });
  const fire=()=>{
    assert.equal(timers.size,1);
    const [task]=timers.keys();
    timers.delete(task);
    task();
  };
  const first=watch();
  wall=clock=14*minute;
  // A tab becoming visible or receiving focus is not a user gesture.
  scope.document.dispatchEvent(new Event("visibilitychange"));
  scope.dispatchEvent(new Event("focus"));
  fire();
  assert.equal(timers.size,1);
  assert.equal([...timers.values()][0],minute);
  clock=15*minute;
  assert.equal(first.active(),false);
  assert.equal(timers.size,0);
  assert.equal(locks,1);
  first.close();
  const second=watch();
  wall+=15*minute;
  fire();
  assert.equal(locks,2);
  assert.equal(second.active(),false);
  const third=watch();
  third.close();
  wall+=17*minute;
  scope.dispatchEvent(new Event("pageshow"));
  assert.equal(timers.size,0);
  assert.equal(locks,2);
});
