import assert from "node:assert/strict";
import test from "node:test";
import { PairPanel } from "../../desktop/lan/pair-panel.mjs";

const ids = ["--uid","1000","--gid","1000","--groups","none"];
const local = "a".repeat(64), peer = "b".repeat(64), other = "c".repeat(64), code = "d".repeat(64);
const signature = "4".repeat(128), remote = "9".repeat(128);
const dir = "/tmp/lan-keys";
const base = [...ids, "--directory",dir,"--local-node",local];
const choice = Object.freeze({local, pin:peer, protocol:3, network:"eth0", instance:"partner",
  listen:"10.0.2.4:4300", endpoint:"10.0.2.5:4433", acceptsPairing:true});
const connect = {role:"connect-lan", pin:peer, ca:"/tmp/ca.pem"};
const accept = {role:"accept-lan", pin:peer, cert:"/tmp/server.pem", key:"/tmp/key.pem"};
const identity = {algorithm:"ed25519",public_key:other,node_fingerprint:local,local_only:true,paired:false};
const record = (state="active", pin=peer) => ({node_fingerprint:pin, state, protocol:3, successor:null});
const registry = (peers=[], revision=peers.length, pin=local) =>
  ({kind:"registry", local_node:pin, local_only:true, peers, revision});
const pins = {local_node:local, peer_node:peer};
const review = {kind:"review", ...pins, revision:0, comparison_code:code, protocol:3, compare_independently:true,
  replace:null, confirm_existing:false, input:"approve OTHER_CODE or decline"};
const approval = {kind:"approval", signature, remote_saved:null, input:"peer OTHER_SIGNATURE"};
const saved = {kind:"saved",...pins,revision:1,remote_saved:null};
const rotate = {kind:"confirm_rotation",local_node:local,revision:1,active_peers_requiring_approval:1,
  input:"rotate LOCAL_PIN or decline"};
const revoke = {kind:"confirm_revoke",...pins,revision:1,input:"revoke PEER_PIN or decline",permanent:true};

function setup() {
  const clock = {now:50}, runs = [];
  const discovery = {busy:true, current: pick => pick === choice};
  const panel = new PairPanel(ids, (args, hooks) => {
    const run = {args, ...hooks, sent:[], aborts:0, stops:0, abort(){ this.aborts++; }, stop(){ this.stops++; },
      send(value){ this.sent.push(value); return true; },
      emit(row){ this.line(JSON.stringify({schema_version:1,...row})); },
      finish(row,status=0){ this.emit(row); this.eof(); this.closed(status); }};
    runs.push(run);
    return run;
  }, discovery, () => {}, () => clock.now);
  const last = () => runs.at(-1);
  function load(peers=[], revision) {
    assert.ok(panel.open(dir));
    last().finish(identity);
    assert.equal(panel.pin,local);
    assert.ok(panel.registry());
    last().finish(registry(peers,revision));
    assert.ok(panel.book);
  }
  return {clock, panel, runs, last, discovery, load};
}

test("startup publishes a remembered identity only after both read-only commands exit cleanly", () => {
  const {panel, runs, last} = setup();
  for (const [path, pin] of [[dir, other.slice(1)], [dir, local.toUpperCase()], ["relative",local],
    ["/tmp/../keys",local], ["/tmp/\ud800",local], [dir,local+"\n"]])
    assert.equal(panel.restore(path,pin),false);
  assert.equal(runs.length,0);
  assert.ok(panel.restore(dir,local));
  assert.deepEqual(last().args, ["identity-show",...ids,"--directory",dir]);
  assert.equal(panel.restore(dir,local),false);
  const first = last();
  first.emit(identity);
  first.eof();
  assert.equal(runs.length,1);
  first.closed(0);
  assert.deepEqual(last().args,["show",...base]);
  assert.equal(panel.pin,null);
  assert.equal(panel.busy,true);
  last().emit(registry([record("revoked")],3));
  last().eof();
  assert.equal(panel.pin,null);
  assert.equal(panel.book,null);
  last().closed(0);
  assert.equal(panel.state.phase,"restored");
  assert.equal(panel.pin,local);
  assert.equal(panel.book.revision,3);
  assert.equal(panel.recognize(choice).state,"revoked");
  assert.equal(panel.restore(dir,local),false);
  assert.equal(runs.length,2);
});

test("startup stops at a failed identity, changed fingerprint or incomplete registry without initialization", () => {
  for (const failure of ["changed","identity","registry","owner","timeout"]) {
    const {panel, runs, last, clock} = setup();
    assert.ok(panel.restore(dir, failure === "changed" ? other : local));
    last().finish(identity, failure === "identity" ? 74 : 0);
    if (failure === "owner") last().finish(registry([],0,other));
    if (failure === "registry") last().finish(registry(),74);
    if (failure === "timeout") {
      clock.now += 10001;
      panel.tick();
      last().closed(-1);
    }
    assert.equal(panel.state.phase, failure === "changed" ? "restoreChanged" : "restoreFailed");
    assert.equal(panel.pin,null);
    assert.equal(panel.book,null);
    assert.equal(panel.registry(true),false);
    assert.equal(runs.length,["changed","identity"].includes(failure) ? 1 : 2);
    assert.ok(panel.open(dir));
    last().finish(identity);
    assert.equal(panel.canInitialize,false);
  }
});

test("closing while either restore reply drains cannot publish a profile or start another command", () => {
  for (const second of [false,true]) {
    const {panel, runs, last} = setup();
    panel.restore(dir,local);
    if (second) last().finish(identity);
    const child = last();
    child.emit(second ? registry() : identity);
    child.eof();
    panel.cancel();
    child.closed(0);
    assert.equal(panel.state.phase,"cancelled");
    assert.equal(runs.length,second ? 2 : 1);
    assert.equal(panel.pin,null);
    assert.equal(panel.book,null);
    assert.equal(panel.busy,false);
  }
});

test("recognition requires the local announcement, loaded identity and completed registry read to agree", () => {
  const {panel, last, load, runs} = setup();
  assert.equal(panel.recognize(null).state, "unavailable");
  assert.equal(panel.recognize(choice).state, "unloaded");
  load([record()]);
  assert.equal(panel.recognize({...choice, local:other}).state, "mismatch");
  assert.equal(panel.recognize(choice).state, "active");
  assert.equal(panel.recognize({...choice, instance:"renamed", endpoint:"10.0.2.6:4444"}).state, "active");
  assert.equal(panel.recognize({...choice, pin:peer.slice(0,63) + "1"}).state, "unpaired");
  assert.equal(runs.length, 2);
  assert.ok(panel.registry());
  last().emit(registry([record()]));
  last().eof();
  assert.equal(panel.recognize(choice).state, "unloaded");
  last().closed(74);
  assert.equal(panel.recognize(choice).state, "unloaded");
  load();
  assert.equal(panel.recognize(choice).state, "unpaired");
  panel.reset();
  assert.equal(panel.recognize(choice).state, "unloaded");
});

test("recognition distinguishes local approval state and protocol conflicts without granting any action", () => {
  for (const [state, protocol, conflict] of [
    ["active",3,false], ["active",2,true], ["active",4,true],
    ["needs_approval",2,true], ["needs_approval",3,false], ["needs_approval",4,false],
    ["revoked",2,false], ["rotated",4,false],
  ]) {
    const {panel, runs, load} = setup();
    const peers = state === "rotated" ? [{...record(state), successor:other}, record("active",other)] : [record(state)];
    load(peers, 2);
    const match = panel.recognize({...choice, protocol});
    assert.deepEqual(match, {state, protocol:3, conflict});
    if (state === "rotated") assert.equal(panel.recognize({...choice, pin:other}).state,"active");
    assert.equal(runs.length,2);
    assert.equal(panel.busy,false);
    assert.equal(panel.pair({...choice},connect),false);
  }
});

test("a local revoke retires the match until the complete registry receipt is available", () => {
  const {panel, load, last} = setup();
  load([record()]);
  assert.ok(panel.manage(peer));
  last().emit(revoke);
  assert.ok(panel.respond(panel.state,peer));
  last().emit(registry([record("revoked")],2));
  assert.equal(panel.recognize(choice).state,"unloaded");
  last().eof();
  last().closed(0);
  assert.equal(panel.recognize(choice).state,"revoked");
  assert.equal(panel.pair(choice,{...connect,confirm:true}), false);
});

test("local identity and registry creation are separate from reading, with no implicit repair", () => {
  const {panel, runs, last} = setup();
  for (const path of ["", "/","no","/dir/","/tmp/../another","/a//b","/a\0b","/a\nb"])
    assert.equal(panel.open(path),false);
  assert.equal(runs.length,0);
  panel.open(dir);
  assert.deepEqual(last().args,["identity-show",...ids,"--directory",dir]);
  last().closed(74);
  assert.equal(panel.pin,null);
  assert.equal(panel.registry(true),false);
  assert.equal(runs.length,1);
  panel.open(dir,true);
  const init = last();
  assert.equal(init.args[0],"identity-init");
  init.emit(identity);
  init.eof();
  assert.equal(panel.pin,null);
  assert.equal(panel.open(dir),false);
  panel.cancel();
  assert.equal(init.aborts,0);
  init.closed(0);
  assert.equal(panel.pin,local);
  assert.ok(panel.registry(true));
  assert.deepEqual(last().args,["init",...base]);
  last().finish(registry());
  assert.equal(panel.book.revision,0);
  assert.equal(panel.registry(true),false);
  panel.reset();
  assert.equal(panel.pin,null);
  assert.equal(panel.book,null);
});

test("fresh selection, local identity and independent matching pin are required before any LAN command", () => {
  const {panel, runs, load, last} = setup();
  load();
  for (const input of [{...connect, pin:other},{...connect,pin:""},{...connect,ca:"../ca"},
    {...accept,key:accept.cert},{...accept,key:""},{...accept,role:"accept-local"},{...accept,replace:other},
    {...accept,confirm:true}]) assert.equal(panel.pair(choice,input),false);
  assert.equal(panel.pair({...choice},connect),false);
  assert.equal(runs.length,2);
  assert.ok(panel.pair(choice,connect));
  assert.deepEqual(last().args, ["connect-lan",...base,"--peer-node",peer,"--protocol","3","--port","4433",
    "--interface","eth0","--address","10.0.2.4","--peer-address","10.0.2.5","--instance","partner","--ca",connect.ca]);
  assert.equal(panel.reset(),false);
  assert.equal(panel.pair(choice,connect),false);
  assert.equal(panel.registry(),false);
});

test("accept waits on local port, never automatically approves or reflects a signature, saves only after exit", () => {
  const {panel, last, load} = setup();
  load();
  panel.pair(choice,accept);
  const child = last();
  assert.deepEqual(child.args,["accept-lan",...base,"--peer-node",peer,"--protocol","3","--port","4300",
    "--interface","eth0","--address","10.0.2.4","--peer-address","10.0.2.5","--cert",accept.cert,"--key",accept.key]);
  child.emit({kind:"ready", port:4300, seconds:60});
  assert.equal(panel.state.phase,"ready");
  child.emit(review);
  const prompt = panel.state;
  assert.equal(prompt.phase,"review");
  assert.deepEqual(child.sent,[]);
  assert.equal(panel.respond(prompt,other),false);
  assert.ok(panel.respond(prompt,code));
  assert.equal(panel.respond(prompt,code),false);
  child.emit(approval);
  assert.equal(panel.state.phase,"approval");
  assert.equal(panel.respond(prompt,remote),false);
  assert.equal(panel.respond(panel.state,signature),false);
  assert.equal(panel.respond(panel.state,remote+"\n"),false);
  assert.ok(panel.respond(panel.state,remote));
  assert.deepEqual(child.sent,["approve "+code, "peer "+remote]);
  child.emit(saved);
  child.eof();
  assert.equal(panel.busy,true);
  assert.notEqual(panel.state.phase,"saved");
  child.closed(0);
  assert.equal(panel.state.phase,"saved");
  assert.equal(panel.book,null);
  assert.equal(panel.state.row.remote_saved,null);
  assert.equal(panel.registry(true),false);
});

test("unknown write outcome clears stale local state, cannot be cancelled or retried automatically", () => {
  for (const error of ["lost","extra","exit","revision","target"]) {
    const {panel, last, load, runs} = setup();
    load();
    panel.pair(choice,connect);
    const child = last();
    child.emit(review);
    panel.respond(panel.state,code);
    child.emit(approval);
    panel.respond(panel.state,remote);
    panel.cancel();
    assert.equal(child.aborts,0);
    if (error==="extra") child.emit(saved);
    if (error!=="lost") child.emit({...saved,...(error==="revision"?{revision:2}:error==="target"?{peer_node:other}:{})});
    child.closed(error==="exit"?74:0);
    assert.equal(panel.state.phase,"unknown");
    assert.equal(panel.book,null);
    assert.equal(runs.length,3);
  }
});

test("mismatched prompts, stale registry, truncated and out of order input cannot be approved", () => {
  for (const row of [saved, approval, {...review,local_node:other}, {...review,peer_node:other},
    {...review,revision:2},{...review,protocol:2},{...review,replace:other}, {kind:"ready",port:4433,seconds:60}]) {
    const {panel, last, load} = setup();
    load();
    panel.pair(choice,connect);
    const child = last();
    child.emit(row);
    assert.equal(child.aborts,1);
    assert.deepEqual(child.sent,[]);
    child.closed(0);
    assert.equal(panel.state.phase,"failed");
  }
});

test("cancel and expiry retire the prompt but never release the slot until physical exit", () => {
  for (const mode of ["cancel","timeout","eof","fault"]) {
    const {panel, last, load, clock} = setup();
    load();
    panel.pair(choice,connect);
    const old = last();
    old.emit(review);
    const prompt = panel.state;
    if (mode==="cancel") panel.cancel();
    if (mode==="fault") old.fault();
    if (mode==="eof") old.eof();
    if (mode==="timeout") clock.now += 120001;
    assert.equal(panel.respond(prompt,code),false);
    panel.tick();
    assert.equal(panel.open(dir),false);
    assert.equal(panel.busy,true);
    old.closed(0);
    assert.equal(panel.busy,false);
    assert.notEqual(panel.state.phase,"saved");
    panel.open(dir);
    old.emit(approval); old.closed(0);
    assert.equal(panel.pin,null);
    assert.equal(panel.busy,true);
    last().finish(identity);
    assert.equal(panel.pin,local);
  }
});

test("offline rotation and revocation bind the whole decision to the reviewed registry", () => {
  for (const rotation of [true,false]) {
    const {panel, discovery, load, last} = setup();
    load([record()]);
    assert.equal(panel.manage(),false);
    discovery.busy = false;
    assert.equal(panel.manage(other),false);
    assert.ok(panel.manage(rotation?null:peer));
    const child=last();
    child.emit(rotation?rotate:revoke);
    assert.equal(panel.respond(panel.state,other),false);
    assert.ok(panel.respond(panel.state,rotation?local:peer));
    assert.deepEqual(child.sent,[rotation?"rotate "+local:"revoke "+peer]);
    child.finish(registry([record(rotation?"needs_approval":"revoked")],2,rotation?other:local));
    assert.equal(panel.pin,rotation?other:local);
    assert.equal(panel.book.revision,2);
    assert.equal(panel.state.phase,rotation?"rotated":"revoked");
  }
});

test("explicit replacement and fresh confirmation have different CLI arguments and receipts", () => {
  for (const confirm of [false,true]) {
    const {panel, load, last} = setup();
    load([record("active",confirm?peer:other)]);
    if (confirm) assert.equal(panel.pair(choice,connect),false);
    assert.ok(panel.pair(choice,{...connect,confirm,replace:confirm?"":other}));
    const child = last(), command = confirm?"confirm-existing":"replace "+other;
    assert.deepEqual(child.args.slice(-2),confirm?["--confirm-existing","1"]:["--replace",other]);
    child.emit({...review, revision:1, replace:confirm?null:other, confirm_existing:confirm,
      input:command.split(" ")[0]+(confirm?"":" OLD_PEER_PIN")+" OTHER_CODE or decline"});
    assert.ok(panel.respond(panel.state,code));
    assert.equal(child.sent[0],command+" "+code);
    child.emit(approval);
    panel.respond(panel.state,remote);
    child.finish({...saved,kind:confirm?"confirmed_existing":"saved",revision:confirm?1:2});
    assert.equal(panel.state.phase,confirm?"confirmed_existing":"saved");
    assert.equal(panel.book?.revision,confirm?1:undefined);
  }
});

test("displayed proof budget carries across both approval steps and late signatures are never sent", () => {
  const {panel,load,last,clock} = setup();
  load();
  panel.pair(choice,connect);
  const child = last();
  child.emit(review);
  assert.equal(panel.secondsLeft,120);
  clock.now += 118500;
  panel.respond(panel.state,code);
  child.emit(approval);
  assert.equal(panel.secondsLeft,2);
  clock.now += 1500;
  assert.equal(panel.respond(panel.state,remote),false);
  child.closed(-1);
  assert.equal(panel.state.phase,"interrupted");
  assert.deepEqual(child.sent,["approve "+code]);
});

test("a stalled writer stays owned and an invalid rotation or revocation receipt cannot replace the book", () => {
  for (const kind of ["timeout","different-peer","unchanged","channel"]) {
    const {panel,load,last,clock} = setup();
    load([record()]);
    panel.manage(peer);
    const child = last();
    child.emit(revoke);
    if (kind === "channel") child.send = () => { child.fault(); throw new Error("private"); };
    panel.respond(panel.state,peer);
    if (kind === "timeout") {
      clock.now += 10001;
      panel.tick();
      panel.tick();
      assert.equal(child.aborts,1);
    } else if (kind !== "channel") {
      child.emit(registry([kind === "unchanged" ? record() : record("revoked",other)],2));
      assert.equal(child.stops,1);
      assert.equal(child.aborts,0);
    }
    assert.equal(panel.open(dir),false);
    child.closed(0);
    assert.equal(panel.state.phase,"unknown");
    assert.equal(panel.pin,null);
    assert.equal(panel.book,null);
  }
});
