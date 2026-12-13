// Exact public rows from cyanrex-node and cyanrex-pair. Ordering, command bindings and
// confirmation lifetimes belong to the controller. No row conveys workspace authority.
import { exact, matches, positive } from "./model.mjs";

// Match pairing.rs and pairing_format.rs. A rotation can require every peer to reapprove.
const MAX_PEERS = 256;
const MAX_LOCAL_ROTATIONS = 32;
const MAX_REVISION = MAX_PEERS * (MAX_LOCAL_ROTATIONS + 2) + MAX_LOCAL_ROTATIONS;
const hex = value => matches(value, /^[0-9a-f]{64}$/);
const protocol = value => positive(value, 65535);
const revision = value => value === 0 || positive(value, MAX_REVISION);
const shape = (row, keys) => exact(row, ["schema_version", "kind", ...keys]);
const peers = row => hex(row.local_node) && hex(row.peer_node) && row.local_node !== row.peer_node;

function registry(row) {
  if (!shape(row, ["local_node", "revision", "local_only", "peers"])
      || row.local_only !== true || !hex(row.local_node) || !revision(row.revision)
      || !Array.isArray(row.peers) || row.peers.length > MAX_PEERS) return false;
  const indices = new Map();
  let rotatedLocally = false;
  for (const [i, peer] of row.peers.entries()) {
    if (!exact(peer, ["node_fingerprint", "protocol", "state", "successor"])) return false;
    const { node_fingerprint: pin, state, successor } = peer;
    if (!hex(pin) || pin === row.local_node || indices.has(pin) || !protocol(peer.protocol)
        || !["active", "needs_approval", "rotated", "revoked"].includes(state)
        || (state === "rotated" ? !hex(successor) : successor !== null)) return false;
    if (state === "needs_approval") rotatedLocally = true;
    indices.set(pin, i);
  }
  if (row.revision < row.peers.length + Number(rotatedLocally)) return false;
  const targets = new Set();
  for (const [i, peer] of row.peers.entries()) {
    if (peer.state !== "rotated") continue;
    const next = indices.get(peer.successor);
    if (next === undefined || next <= i || targets.has(next)
        || row.peers[next].protocol < peer.protocol) return false;
    targets.add(next);
  }
  return true;
}

function review(row) {
  if (!shape(row, ["local_node", "peer_node", "revision", "protocol", "comparison_code",
    "compare_independently", "replace", "confirm_existing", "input"])
      || !peers(row) || !revision(row.revision) || !protocol(row.protocol)
      || !hex(row.comparison_code) || row.compare_independently !== true) return false;
  if (row.confirm_existing === true) {
    return row.revision > 0 && row.replace === null && row.input === "confirm-existing OTHER_CODE or decline";
  }
  if (row.confirm_existing !== false) return false;
  if (row.replace === null) return row.input === "approve OTHER_CODE or decline";
  return row.revision > 0 && hex(row.replace) && row.replace !== row.local_node && row.replace !== row.peer_node
    && row.input === "replace OLD_PEER_PIN OTHER_CODE or decline";
}

function valid(row, length) {
  if (row?.schema_version !== 1) return false;
  switch (row.kind) {
    case undefined:
      return length < 512 && exact(row, ["schema_version", "algorithm", "public_key",
        "node_fingerprint", "local_only", "paired"]) && row.algorithm === "ed25519"
        && row.local_only === true && row.paired === false && hex(row.public_key) && hex(row.node_fingerprint);
    case "registry":
      return registry(row);
    case "ready":
      return shape(row, ["port", "seconds"]) && positive(row.port, 65535) && row.port >= 1024 && row.seconds === 60;
    case "review":
      return review(row);
    case "approval":
      return shape(row, ["signature", "input", "remote_saved"]) && matches(row.signature, /^[0-9a-f]{128}$/)
        && row.input === "peer OTHER_SIGNATURE" && row.remote_saved === null;
    case "saved":
    case "confirmed_existing":
      return shape(row, ["local_node", "peer_node", "revision", "remote_saved"]) && peers(row)
        && positive(row.revision, MAX_REVISION) && row.remote_saved === null;
    case "confirm_rotation":
      return shape(row, ["local_node", "revision", "active_peers_requiring_approval", "input"])
        && hex(row.local_node) && revision(row.revision) && row.input === "rotate LOCAL_PIN or decline"
        && (row.active_peers_requiring_approval === 0
          || positive(row.active_peers_requiring_approval, Math.min(MAX_PEERS, row.revision)));
    case "confirm_revoke":
      return shape(row, ["local_node", "peer_node", "revision", "permanent", "input"])
        && peers(row) && positive(row.revision, MAX_REVISION) && row.permanent === true
        && row.input === "revoke PEER_PIN or decline";
    case "declined":
      return shape(row, ["remote_saved"]) && row.remote_saved === null;
    default:
      return false;
  }
}

export function parsePairLine(line) {
  // Count the consumed LF. No emitted string needs escapes. Keep spaces inside the literal
  // prompts while rejecting duplicate fields and number spellings that JSON.parse would lose.
  if (typeof line === "string" && line.length < 65536 && !/[^\t -~]|\\/.test(line)) {
    let row;
    try { row = JSON.parse(line); } catch { /* Never echo untrusted worker output. */ }
    if (valid(row, line.length)
        && JSON.stringify(row) === line.replace(/"[^"]*"|[ \t]+/g, s => s[0] === '"' ? s : "")) {
      return row.kind === undefined ? { ...row, kind: "identity" } : row;
    }
  }
  throw new Error("Invalid pairing response");
}
