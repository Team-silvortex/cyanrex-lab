import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Panel, parseIdentity, prepare } from "../../desktop/lan/panel.mjs";

const identity = ["--uid", "1000", "--gid", "1000", "--groups", "27,1000"];
const ad = {
  schema_version: 1, node_fingerprint: "a".repeat(64),
  authority_id: "8b075b0b-8118-4c37-9224-337ba22f40c6", protocol: { min: 1, max: 2 },
  offered_capabilities: ["task.read"], required_capabilities: [],
  issued_at: 990, expires_at: 1150, hints: [{kind: "direct", address: "10.23.0.1:4433"}],
};
const form = {
  network: "enp3s0", instance: "desk", host: "desk-one", duration: 60,
  advertisement: JSON.stringify(ad, null, 2),
};
const peer = {
  verified: false, instance: "peer", claimed_node_fingerprint: "b".repeat(64),
  claimed_authority_id: ad.authority_id, negotiated_protocol: 2,
  compatible_capabilities: ["task.read"], connection_hints: ["10.23.0.2:4433"],
  advertisement_expires_at: 1100,
};
const row = (phase, revision) => JSON.stringify({
  schema_version: 1, kind: "unverified_lan_watch", snapshot_only: true,
  verified: false, name_ownership_verified: false, revision, phase,
  candidates: phase === "active" ? [peer] : null,
  outcome: ["withdrawn", "conflict"].includes(phase) ? phase : null,
  withdrawal_sent: phase === "withdrawn",
});

function fixture(pin = () => null) {
  const runs = [], clock = {unix: 1000, ms: 0};
  function launch(args, events) {
    const run = {args, ...events, stops: 0, aborts: 0,
      stop() { this.stops++; }, abort() { this.aborts++; }};
    runs.push(run);
    return run;
  }
  const panel = new Panel(identity, launch, () => {}, () => clock.unix, () => clock.ms, pin);
  const start = () => {
    const ticket = panel.review(form);
    assert.ok(panel.confirm(ticket));
    return runs.at(-1);
  };
  return {runs, clock, panel, start};
}

const guided = {
  network: form.network, instance: form.instance, host: form.host, duration: form.duration,
  profile: {authority: ad.authority_id, endpoint: ad.hints[0].address, protocol: "3"},
};

test("local review matches the offline Rust watch fixture and freezes only public fields", () => {
  const {panel, runs, clock} = fixture(() => ad.node_fingerprint);
  clock.unix = 1000.75;
  const profile = {...guided.profile};
  const ticket = panel.review({...guided, profile});
  const expected = JSON.parse(readFileSync(new URL("../../engine/tests/fixtures/desktop-watch.json", import.meta.url)));
  assert.deepEqual(ticket.args, expected);
  assert.ok(Object.isFrozen(ticket) && Object.isFrozen(ticket.args) && ticket.acceptsPairing);
  assert.equal(ticket.protocol, 3);
  assert.equal(ticket.fingerprint, ad.node_fingerprint);
  assert.equal(ticket.authority, ad.authority_id);
  profile.protocol = "4";
  clock.unix += 12;
  assert.equal(runs.length, 0);
  assert.ok(panel.confirm(ticket));
  assert.equal(panel.confirm(ticket), false);
  assert.deepEqual(runs.map(run => run.args), [expected]);
});

test("guided review requires the loaded pin and exact pairing fields without a raw declaration", () => {
  const {panel, runs} = fixture(() => ad.node_fingerprint);
  for (const pin of [null, "", "A".repeat(64), "a".repeat(63), "private"]) {
    assert.throws(() => fixture(() => pin).panel.review(guided), {message:"loadFirst"});
  }
  for (const [field, code, rejected] of [
    ["authority", "badAuthority", ["", "00000000-0000-0000-0000-000000000000", ad.authority_id.toUpperCase()]],
    ["endpoint", "badEndpoint", ["10.0.0.1:1023","10.0.0.1:65536","127.0.0.1:4433","10.0.0.01:4433",
      "192.168.0.4:01024","172.32.0.1:1234","example.org:4433","10.0.0.1:4433/private"]],
    ["protocol", "badProtocol", ["", "0", "01", "1.5", "2e1", "65536", "+3", " 3", 3]],
  ]) {
    for (const value of rejected) {
      assert.throws(() => panel.review({...guided, profile:{...guided.profile, [field]:value}}), {message:code});
    }
  }
  for (const profile of [null, {...guided.profile, fingerprint:peer.claimed_node_fingerprint},
    {...guided.profile, key:"private"}]) assert.throws(() => panel.review({...guided, profile}));
  assert.throws(() => panel.review({...form, profile:guided.profile}));
  for (const [duration, port, protocol] of [[4,1024,1],[120,65535,65535]]) {
    const profile = {...guided.profile, endpoint:"172.16.0.1:" + port, protocol:String(protocol)};
    const ticket = panel.review({...guided, duration, profile});
    assert.equal(ticket.protocol, protocol);
    assert.equal(ticket.expires - ticket.issued, duration + 63);
    assert.equal(ticket.args[18], String(port));
  }
  assert.equal(runs.length, 0);
});

test("expired review, clock rollback, identity reset and rotation cannot renew or launch an old preview", () => {
  let pin = ad.node_fingerprint;
  const {panel, runs, clock} = fixture(() => pin);
  for (const change of [() => { clock.unix += 60; }, () => { clock.unix -= 1; },
    () => { clock.unix = NaN; }, () => { clock.unix = "1000"; },
    () => { pin = null; }, () => { pin = peer.claimed_node_fingerprint; }]) {
    clock.unix = 1000;
    pin = ad.node_fingerprint;
    const old = panel.review(guided);
    change();
    assert.equal(panel.confirm(old), false);
    assert.equal(panel.confirm(old), false);
  }
  assert.equal(runs.length, 0);
  clock.unix = 1200;
  const fresh = panel.review(guided);
  assert.equal(fresh.issued, 1200);
  assert.equal(fresh.fingerprint, peer.claimed_node_fingerprint);
  assert.ok(panel.confirm(fresh));
  assert.equal(runs.length, 1);
});

test("a stale click clears on re-review and a stopped or adjusted wall clock never extends the budget", () => {
  const {panel, runs, clock} = fixture(() => ad.node_fingerprint);
  const initial = panel.review(guided);
  assert.equal(panel.reviewSeconds(initial), 60);
  clock.unix += 61;
  assert.equal(panel.confirm(initial), false);
  assert.equal(panel.state.phase, "reviewExpired");
  const next = panel.review(guided);
  assert.equal(panel.state.phase, "idle");
  assert.equal(panel.reviewSeconds(initial), null);
  clock.unix += 50;
  clock.ms += 50000;
  assert.equal(panel.reviewSeconds(next), 10);
  clock.unix -= 40;
  assert.equal(panel.reviewSeconds(next), 10);
  clock.ms += 10001;
  assert.equal(panel.reviewSeconds(next), null);
  assert.equal(panel.confirm(next), false);
  assert.equal(runs.length, 0);
});

test("a custom protocol range is visible without consulting or binding a local identity", () => {
  const {panel, runs, clock} = fixture(() => assert.fail("manual declaration cannot depend on a loaded key"));
  const ticket = panel.review(form);
  assert.equal(ticket.guided, false);
  assert.equal(ticket.protocol, "1–2");
  clock.unix = ticket.expires - ticket.duration - 3;
  assert.equal(panel.confirm(ticket), true);
  assert.equal(runs[0].args[22], form.advertisement);
});

test("panel requires an explicit non-root policy and preserves the exact declaration bytes", () => {
  for (const args of [[], [...identity, "--extra"], identity.slice(1)]) assert.throws(() => parseIdentity(args));
  for (const [i, bad] of [[1,"0"],[3,"01"],[5,"0"],[5,"4,3"],[5,"4,4"],[5,"4294967295"]]) {
    const args = [...identity]; args[i] = bad;
    assert.throws(() => parseIdentity(args));
  }
  assert.deepEqual(parseIdentity(identity), identity);
  const {args, endpoint} = prepare(identity, form, 1000);
  assert.equal(endpoint, "10.23.0.1:4433");
  assert.deepEqual(args, ["watch-lan", ...identity, "--interface","enp3s0","--address","10.23.0.1",
    "--timeout-ms","2000","--instance","desk","--host","desk-one","--port","4433","--ttl","60",
    "--advertisement", form.advertisement, "--duration-seconds","60"]);
  assert.ok(Object.isFrozen(args));
});

test("never starts on invalid form or out-of-scope input", () => {
  const {panel, runs} = fixture();
  for (const patch of [{network:"-e"}, {host:"Host"}, {instance:"lab.local"}, {duration: 3},
    {duration:121}, {duration:4.1}, {advertisement:"x".repeat(4097)}, {advertisement:"{}"}]) {
    assert.throws(() => panel.review({...form, ...patch}));
  }
  for (const patch of [{issued_at: 1001}, {expires_at: 1062}, {extra: "not-public"},
    {hints:[...ad.hints,...ad.hints]}, {hints:[{kind:"direct", address:"127.0.0.1:1"}]},
    {hints:[{kind:"relay",relay_id:"name"}]}, {hints:[{kind:"direct",address:"10.1.1.1:0"}]}]) {
    const advertisement = JSON.stringify({...ad, ...patch});
    assert.throws(() => panel.review({...form, advertisement}));
  }
  assert.equal(runs.length, 0);
});

test("review can be revoked, replayed tickets and expired approval never launch a worker", () => {
  const {panel, runs, clock} = fixture();
  const old = panel.review(form);
  panel.discard();
  const fresh = panel.review(form);
  assert.equal(panel.confirm(old), false);
  clock.unix = 1090;
  assert.equal(panel.confirm(fresh), false);
  assert.equal(panel.state.phase, "expired");
  assert.equal(runs.length, 0);
});

test("stop clears the live list and reserves the slot until exit, late events cannot repopulate it", () => {
  const {panel, runs, start} = fixture();
  const run = start();
  run.line(row("active", 3));
  assert.equal(panel.state.candidates.length, 1);
  panel.stop(); panel.stop();
  assert.equal(run.stops, 1);
  run.line(row("active", 4));
  assert.deepEqual(panel.state.candidates, []);
  assert.equal(panel.state.phase, "stopping");
  run.line(row("withdrawn", 7));
  assert.equal(panel.state.phase, "draining");
  assert.throws(() => panel.review(form));
  assert.equal(runs.length, 1);
  run.closed(0);
  assert.equal(panel.state.phase, "withdrawn");
  const other = start();
  run.line(row("active", 10)); run.fault(); run.closed(0);
  assert.equal(panel.state.phase, "starting");
  assert.equal(other.aborts, 0);
  other.line(row("conflict", 5));
  other.closed(0);
  assert.equal(panel.state.phase, "conflict");
  assert.equal(panel.busy, false);
});

test("an invalid stream, missing final row, late exit or lost acknowledgment cannot report withdrawal", () => {
  for (const problem of ["invalid", "partial", "lost", "hung", "pipe"]) {
    const {panel, start, clock, runs} = fixture();
    const run = start();
    run.line(row("active", 2));
    if (problem === "invalid") run.line("invalid record");
    if (problem === "pipe") run.fault();
    if (problem === "lost") run.line(row("withdrawn", 4));
    if (problem === "hung") { clock.ms = 100000; panel.tick(); panel.tick(); }
    if (!["lost", "partial"].includes(problem)) {
      assert.ok(panel.busy);
      assert.equal(run.aborts, 1);
      assert.deepEqual(panel.state.candidates, []);
      run.line(row("withdrawn", 9));
    }
    run.closed(problem === "lost" ? 74 : 0);
    assert.equal(panel.state.phase, "failed");
    assert.deepEqual(panel.state.candidates, []);
    assert.equal(runs.length, 1);
  }
});

test("graceful stop and worker exit have bounded waits, no automatic restart or premature reuse", () => {
  for (const phase of ["stopping", "draining"]) {
    const {panel, start, clock} = fixture();
    const run = start();
    if (phase === "stopping") panel.stop(); else run.line(row("withdrawn", 6));
    clock.ms += 5000;
    panel.tick();
    assert.equal(run.aborts, 1);
    assert.equal(panel.busy, true);
    run.closed(0);
    assert.equal(panel.state.phase, "failed");
  }
});

test("EOF retires prior observations before process exit and preserves explicit rejection codes", () => {
  for (const [code, phase] of [[77, "identity"], [64, "invalid"], [0, "failed"]]) {
    const {panel, start} = fixture();
    const run = start();
    if (code === 0) run.line(row("active", 2));
    run.eof();
    assert.equal(panel.state.phase, "draining");
    assert.deepEqual(panel.state.candidates, []);
    assert.ok(panel.busy);
    run.closed(code);
    assert.equal(panel.state.phase, phase);
  }
});

test("wall expiry and a hung output pipe retire a run without waiting for a new revision", () => {
  const {panel, clock, start} = fixture();
  const run = start();
  run.line(row("active", 2));
  clock.unix = 1151;
  panel.tick();
  assert.equal(run.aborts, 1);
  assert.deepEqual(panel.state.candidates, []);
  assert.ok(panel.busy);
  run.closed(-1);
  assert.equal(panel.state.phase, "failed");
});

test("reading a live route for display cannot select it, retire another choice or revive a stale row", () => {
  const {panel, start, clock} = fixture();
  assert.equal(panel.announcedPin, null);
  const run = start();
  const update = (revision, candidates) => run.line(JSON.stringify({...JSON.parse(row("active", revision)), candidates}));
  const other = {...peer, instance:"neighbor", claimed_node_fingerprint:"c".repeat(64),
    connection_hints:["10.23.0.3:4433"], advertisement_expires_at:1005};
  update(1, [peer, other]);
  const [a, b] = panel.state.candidates;
  const selected = panel.select(a);
  const route = panel.proposal(b);
  assert.equal(panel.announcedPin, ad.node_fingerprint);
  assert.equal(route.local, panel.announcedPin);
  assert.equal(route.pin, other.claimed_node_fingerprint);
  assert.equal(route.protocol, other.negotiated_protocol);
  assert.ok(Object.isFrozen(route));
  assert.equal(panel.current(route), false);
  assert.ok(panel.current(selected));
  assert.equal(panel.proposal({...a}), null);
  clock.unix = 1005;
  assert.equal(panel.proposal(b), null);
  assert.ok(panel.current(selected));
  update(2, [peer]);
  assert.equal(panel.proposal(a), null);
  assert.ok(panel.current(selected));
  panel.stop();
  assert.equal(panel.proposal(a), null);
  run.closed(74);
  assert.equal(panel.announcedPin, null);
});

test("display excludes ambiguous fingerprints, names and routes, multiple hints and self claims", () => {
  const {panel, start} = fixture();
  const run = start();
  const other = {...peer, instance:"neighbor", claimed_node_fingerprint:"c".repeat(64),
    connection_hints:["10.23.0.3:4433"]};
  let revision = 0;
  for (const candidates of [
    [peer, {...other, instance:peer.instance}],
    [peer, {...other, claimed_node_fingerprint:peer.claimed_node_fingerprint}],
    [peer, {...other, connection_hints:peer.connection_hints}],
    [{...peer, claimed_node_fingerprint:ad.node_fingerprint}],
    [{...peer, connection_hints:["10.23.0.1:5700"]}],
    [{...peer, connection_hints:[...peer.connection_hints, ...other.connection_hints]}],
  ]) {
    run.line(JSON.stringify({...JSON.parse(row("active", ++revision)), candidates}));
    assert.equal(panel.state.candidates.length, candidates.length);
    for (const item of panel.state.candidates) {
      assert.equal(panel.proposal(item), null);
      assert.equal(panel.select(item), null);
    }
  }
});

test("a selection belongs to one run and one unambiguous live observation, never a copied row", () => {
  const {panel, start, clock} = fixture();
  const run = start();
  const update = (revision, candidates) => run.line(JSON.stringify({...JSON.parse(row("active", revision)), candidates}));
  update(1, [peer]);
  assert.equal(panel.select(peer), null);
  const selected = panel.select(panel.state.candidates[0]);
  assert.equal(selected.pin, peer.claimed_node_fingerprint);
  assert.equal(selected.network, form.network);
  assert.equal(selected.local, ad.node_fingerprint);
  assert.equal(selected.listen, ad.hints[0].address);
  assert.equal(selected.endpoint, peer.connection_hints[0]);
  assert.ok(Object.isFrozen(selected));
  update(2, [peer]);
  assert.ok(panel.current(selected));
  update(3, []);
  update(4, [peer]);
  assert.equal(panel.current(selected), false);
  update(5, [peer, {...peer, instance: "alias"}]);
  assert.equal(panel.select(panel.state.candidates[0]), null);
  update(6, [peer]);
  const later = panel.select(panel.state.candidates[0]);
  clock.unix = 1100;
  assert.equal(panel.current(later), false);
  assert.equal(panel.select(panel.state.candidates[0]), null);
});

test("edits to a peer claim and stopping discovery both invalidate the pending choice", () => {
  const {panel, start} = fixture();
  const run = start();
  run.line(row("active", 2));
  const first = panel.select(panel.state.candidates[0]);
  assert.ok(panel.current(first));
  run.line(row("active", 3).replace("10.23.0.2", "10.23.0.3"));
  assert.equal(panel.current(first), false);
  const second = panel.select(panel.state.candidates[0]);
  assert.ok(panel.current(second));
  panel.stop();
  assert.equal(panel.current(second), false);
});
