import assert from "node:assert/strict";
import test from "node:test";
import { WatchModel } from "../../desktop/lan/model.mjs";

// Shape and example values from federation_watch_cli_output_tdd.rs.
const peer = {
  verified: false,
  instance: "peer",
  claimed_node_fingerprint: "b".repeat(64),
  claimed_authority_id: "8b075b0b-8118-4c37-9224-337ba22f40c6",
  negotiated_protocol: 2,
  compatible_capabilities: ["cyanrex.task.v1"],
  connection_hints: ["10.23.0.2:4433"],
  advertisement_expires_at: 1100,
};

function watch(revision, phase, changes = {}) {
  return {
    schema_version: 1,
    kind: "unverified_lan_watch",
    snapshot_only: true,
    verified: false,
    name_ownership_verified: false,
    revision,
    phase,
    candidates: phase === "active" ? [peer] : null,
    outcome: ["withdrawn", "conflict"].includes(phase) ? phase : null,
    withdrawal_sent: phase === "withdrawn",
    ...changes,
  };
}

const line = (...args) => JSON.stringify(watch(...args));
const error = { name: "Error", message: "Invalid LAN watch stream" };
const reject = raw => assert.throws(() => new WatchModel().accept(raw), error);

test("watch panel replaces lists on observed revisions, then needs both a final row and exit", () => {
  const model = new WatchModel();
  const rows = [
    watch(1, "probing"),
    watch(2, "active", { candidates: [] }),
    watch(3, "active"),
    watch(6, "active", { candidates: [] }),
    watch(7, "stopping"),
    watch(8, "withdrawn"),
  ];
  for (const row of rows) assert.deepEqual(model.accept(JSON.stringify(row)), row);
  assert.deepEqual(model.finish(true), rows.at(-1));
  assert.throws(() => model.finish(true), error);
  assert.throws(() => model.accept(line(9, "active")), error);
});

test("slow readers can first see a complete active or terminal row, including each conflict", () => {
  for (const outcome of ["existing_response", "competing_probe", "conflict", "withdrawn"]) {
    const model = new WatchModel();
    const row = watch(23, outcome === "withdrawn" ? "withdrawn" : "conflict", { outcome });
    model.accept(JSON.stringify(row));
    assert.deepEqual(model.finish(true), row);
  }
  const model = new WatchModel();
  model.accept(line(8, "active"));
  model.accept(line(10, "conflict"));
  assert.equal(model.finish(true).withdrawal_sent, false);
});

test("a missing final row, a failed command or a second commit permanently invalidates the run", () => {
  for (const success of [false, 1, "true", null, undefined]) {
    const model = new WatchModel();
    model.accept(line(4, "withdrawn"));
    assert.throws(() => model.finish(success), error);
    assert.throws(() => model.finish(true), error);
  }
  for (const phase of [null, "probing", "active", "stopping"]) {
    const model = new WatchModel();
    if (phase) model.accept(line(4, phase));
    assert.throws(() => model.finish(true), error);
    assert.throws(() => model.accept(line(5, "withdrawn")), error);
  }
});

test("invalid input never recovers on a later good row, leaks input in errors or mutates another run", () => {
  const bad = new WatchModel();
  const good = new WatchModel();
  bad.accept(line(10, "active"));
  assert.throws(() => bad.accept("private streamed text"), error);
  assert.throws(() => bad.accept(line(11, "withdrawn")), error);
  assert.throws(() => bad.finish(true), error);
  assert.deepEqual(good.accept(line(1, "probing")), watch(1, "probing"));
});

test("regressions, repeats, early conflicts after activation and post-terminal rows invalidate a run", () => {
  for (const [phase, next] of [
    ["probing", line(8, "probing")],
    ["active", line(4, "active")],
    ["active", line(3, "withdrawn")],
    ["active", line(6, "probing")],
    ["active", line(7, "conflict", { outcome: "existing_response" })],
    ["stopping", line(5, "active")],
    ["stopping", line(8, "stopping")],
    ["conflict", line(5, "active")],
    ["withdrawn", line(5, "withdrawn")],
  ]) {
    const model = new WatchModel();
    model.accept(line(4, phase));
    assert.throws(() => model.accept(next), error);
    assert.throws(() => model.finish(true), error);
  }
});

test("watch rows must fit one output line and have exact, unambiguous fields", () => {
  const active = line(2, "active");
  assert.deepEqual(new WatchModel().accept(active.padEnd(256 * 1024 - 1)), watch(2, "active"));
  for (const raw of [
    undefined, null, {}, "", "null", "[]", "42", '{"private":"input"}',
    active + "\n", active + "\r", active + active,
    active.padEnd(256 * 1024),
    active.replace('"verified":false', '"verified":true,"verified":false'),
    active.replace('"instance":"peer"', '"instance":"hidden","instance":"peer"'),
    active.replace('"revision":2', '"revision":2.00000000000000001'),
  ]) reject(raw);
  for (const field of Object.keys(watch(2, "active"))) reject(line(2, "active", { [field]: undefined }));
  for (const changes of [
    { kind: "unverified_lan_presence" }, { schema_version: "1" }, { extra: false },
    { snapshot_only: false }, { verified: true }, { name_ownership_verified: 0 },
    { revision: 0 }, { revision: 2.5 }, { revision: "2" }, { revision: Number.MAX_SAFE_INTEGER + 1 },
    { candidates: null }, { candidates: Array(65).fill(peer) }, { outcome: "withdrawn" },
    { withdrawal_sent: true }, { phase: "cancelled" }, { phase: "failed" }, { phase: "toString" },
  ]) reject(line(2, "active", changes));
  for (const phase of ["probing", "stopping", "conflict", "withdrawn"]) {
    reject(line(4, phase, { candidates: [] }));
    reject(line(4, phase, { withdrawal_sent: phase !== "withdrawn" }));
    reject(line(4, phase, { outcome: "unexpected" }));
  }
});

test("the model rejects the whole list for one invalid candidate, including undisplayed fields", () => {
  const invalid = changes => reject(line(5, "active", { candidates: [peer, { ...peer, ...changes }] }));
  for (const field of Object.keys(peer)) invalid({ [field]: undefined });
  for (const changes of [
    { verified: 0 }, { unexpected: "private" }, { instance: "-bad" }, { instance: "x".repeat(64) },
    { instance: "node\n" }, { instance: ["node"] }, { instance: "<b>node</b>" },
    { claimed_node_fingerprint: "B".repeat(64) }, { claimed_node_fingerprint: "a".repeat(63) },
    { claimed_authority_id: "00000000-0000-0000-0000-000000000000" }, { claimed_authority_id: "A" },
    { negotiated_protocol: 0 }, { negotiated_protocol: 65536 }, { negotiated_protocol: "2" },
    { compatible_capabilities: ["abc"] }, { compatible_capabilities: ["a.b", "a.b"] },
    { compatible_capabilities: ["a." + "x".repeat(127)] },
    { compatible_capabilities: Array.from({ length: 17 }, (_, i) => "a.b" + i) },
    { advertisement_expires_at: 0 }, { advertisement_expires_at: Number.MAX_SAFE_INTEGER + 1 },
    { connection_hints: [] }, { connection_hints: ["10.0.0.2:1", "10.0.0.2:1"] },
    { connection_hints: Array.from({ length: 9 }, (_, i) => "10.0.0.1:" + (i + 1)) },
  ]) invalid(changes);
  for (const endpoint of [
    "172.15.0.1:80", "172.32.0.1:80", "192.167.1.2:4433", "10.0.0.256:1", "10.0.00.1:1",
    "10.0.0.2:65536", "10.0.0.2:0", "10.0.0.2:01", "localhost:80", "https://10.1.1.1", "[::1]:1",
  ]) invalid({ connection_hints: [endpoint] });
});

test("the model accepts output limits, preserves distinct observations and leaves expiry to the worker", () => {
  const candidates = Array.from({ length: 64 }, (_, i) => ({
    ...peer,
    instance: "x".repeat(61) + String(i).padStart(2, "0"),
    negotiated_protocol: 65535,
    compatible_capabilities: Array.from({ length: 16 }, (_, k) => "a.b_" + k),
    connection_hints: [["172.16.1.1:1"], ["172.31.1.2:65535"], ["192.168.0.2:4433"]][i % 3],
  }));
  const row = watch(42, "active", { candidates });
  assert.deepEqual(new WatchModel().accept(JSON.stringify(row)), row);
});
