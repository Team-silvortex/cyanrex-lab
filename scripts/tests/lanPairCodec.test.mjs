import assert from "node:assert/strict";
import test from "node:test";
import { parsePairLine } from "../../desktop/lan/pair-codec.mjs";

// Rows from cyanrex-node/main.rs and cyanrex-pair/{main,network,decisions}.rs.
const local = "a".repeat(64), peer = "b".repeat(64), prior = "c".repeat(64);
const identity = {
  schema_version: 1, algorithm: "ed25519", public_key: "d".repeat(64),
  node_fingerprint: local, local_only: true, paired: false,
};
const both = { local_node: local, peer_node: peer, revision: 2 };
const entry = { node_fingerprint: peer, protocol: 3, state: "active", successor: null };
const old = { ...entry, node_fingerprint: prior, state: "rotated", successor: peer };
const book = { schema_version: 1, kind: "registry", local_node: local, revision: 2,
  local_only: true, peers: [old, entry] };
const review = {
  schema_version: 1, kind: "review", ...both, protocol: 3, comparison_code: "f".repeat(64),
  compare_independently: true, input: "approve OTHER_CODE or decline",
  replace: null, confirm_existing: false,
};
const replace = { ...review, replace: prior, input: "replace OLD_PEER_PIN OTHER_CODE or decline" };
const confirm = { ...review, confirm_existing: true, input: "confirm-existing OTHER_CODE or decline" };
const ready = { schema_version: 1, kind: "ready", port: 4433, seconds: 60 };
const approval = { schema_version: 1, kind: "approval", signature: "01".repeat(64),
  input: "peer OTHER_SIGNATURE", remote_saved: null };
const rotation = { schema_version: 1, kind: "confirm_rotation", revision: 2, local_node: local,
  active_peers_requiring_approval: 1, input: "rotate LOCAL_PIN or decline" };
const revoke = { schema_version: 1, kind: "confirm_revoke", ...both, permanent: true,
  input: "revoke PEER_PIN or decline" };
const decline = { schema_version: 1, kind: "declined", remote_saved: null };
const saved = { schema_version: 1, kind: "saved", ...both, remote_saved: null };
const existing = { ...saved, kind: "confirmed_existing" };
const rows = [identity, book, ready, review, replace, confirm, approval, saved, existing, rotation, revoke, decline];
const parse = row => parsePairLine(JSON.stringify(row));
const rejectLine = raw => assert.throws(() => parsePairLine(raw), { name: "Error", message: "Invalid pairing response" });
const reject = row => rejectLine(JSON.stringify(row));

test("pairing accepts exactly the public identity, registry, review, approval and receipt formats", () => {
  for (const row of rows) {
    assert.deepEqual(parse(row), row === identity ? { ...row, kind: "identity" } : row);
    for (const key of Object.keys(row)) reject({ ...row, [key]: undefined });
    reject({ ...row, private_key: "private output never echoed" });
    reject({ ...row, schema_version: 2 });
    reject({ ...row, kind: "identity" });
  }
  assert.equal(parse({ ...book, peers: [], revision: 0 }).revision, 0);
  assert.equal(parse({ ...review, revision: 0 }).revision, 0);
  assert.equal(parse({ ...rotation, revision: 0, active_peers_requiring_approval: 0 }).revision, 0);
});

test("line limits include LF and reject duplicate keys, lossy numbers and ambiguous syntax", () => {
  const id = JSON.stringify(identity);
  const raw = JSON.stringify(review);
  assert.equal(parsePairLine(id.padEnd(511)).kind, "identity");
  assert.equal(parsePairLine(raw.padEnd(65535)).kind, "review");
  for (const line of [
    {}, null, undefined, 1, "", "null", "[]", "false", "{", "private test input",
    raw + "\n", raw + "\r", raw + raw, raw + "\u00a0", raw.padEnd(65536), id.padEnd(512),
    raw.replace('"kind":', '"kind":"approval","kind":'),
    raw.replace('"revision":2', '"revision":2.00000000000000001'),
    raw.replace('"revision":2', '"revision":2e0'),
    raw.replace('"review"', '"re\\u0076iew"'),
    raw.replace('"replace":null', '"__proto__":{}, "replace":null'),
    JSON.stringify(book).replace('"successor":null', '"successor":null,"successor":null'),
  ]) rejectLine(line);
});

test("registry ties each successor to one later record without a protocol downgrade", () => {
  const next = { ...entry, node_fingerprint: "d".repeat(64), protocol: 4 };
  const chain = [old, { ...entry, state: "rotated", successor: next.node_fingerprint }, next];
  for (const state of ["active", "revoked", "needs_approval"]) {
    const peers = [...chain.slice(0, 2), { ...next, state }];
    assert.deepEqual(parse({ ...book, peers, revision: 4 }).peers, peers);
  }
  const peers = Array.from({ length: 257 }, (_, i) => ({
    ...entry, node_fingerprint: i.toString(16).padStart(64, "0"),
  }));
  assert.equal(parse({ ...book, peers: peers.slice(1), revision: 8736 }).peers.length, 256);
  for (const invalid of [
    peers, null, [null], [{ ...entry, state: "trusted" }], [{ ...entry, protocol: 65536 }],
    [{ ...entry, node_fingerprint: local }], [{ ...entry, node_fingerprint: "b".repeat(63) }],
    [{ ...entry, secret: null }], [entry, entry], [entry, old], [old], [{ ...old, successor: null }],
    [old, { ...entry, protocol: 2 }], [old, { ...entry, state: "revoked", successor: prior }],
    [old, { ...entry, state: "rotated", successor: prior }],
    [old, { ...old, node_fingerprint: next.node_fingerprint }, entry],
  ]) reject({ ...book, peers: invalid, revision: 257 });
  reject({ ...book, revision: 1 });
  reject({ ...book, peers: [old, { ...entry, state: "needs_approval" }] });
});

test("malformed identities, bounds and confirmations fail without exposing received fields", () => {
  for (const [row, changes] of [
    [identity, { algorithm: "rsa" }], [identity, { public_key: "A".repeat(64) }],
    [identity, { paired: true }], [identity, { local_only: false }],
    [book, { local_only: false }], [book, { revision: 8737 }], [review, { revision: -1 }],
    [ready, { port: 1023 }], [ready, { port: 65536 }], [ready, { seconds: 61 }],
    [review, { protocol: 0 }], [review, { comparison_code: "f".repeat(63) }],
    [review, { compare_independently: false }], [review, { local_node: peer }],
    [review, { replace: prior }], [review, { confirm_existing: "false" }],
    [replace, { replace: local }], [replace, { replace: peer }], [replace, { revision: 0 }],
    [confirm, { replace: prior }], [confirm, { input: review.input }], [confirm, { revision: 0 }],
    [approval, { signature: "0".repeat(127) }], [approval, { input: "peer OTHER_SIGNATURE\n" }],
    [rotation, { active_peers_requiring_approval: 3 }], [rotation, { input: revoke.input }],
    [revoke, { permanent: false }], [revoke, { revision: 0 }], [saved, { peer_node: local }],
    [existing, { revision: 0 }], [saved, { revision: 0 }], [revoke, { local_node: "a".repeat(63) }],
  ]) reject({ ...row, ...changes });
  for (const row of [approval, saved, existing, decline])
    for (const remote_saved of [false, true, "unknown"]) reject({ ...row, remote_saved });
});
