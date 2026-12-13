import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
async function source(directory) {
  return (await Promise.all((await readdir(new URL(`${directory}/`, root)))
    .filter(name => name.endsWith(".rs") && !name.endsWith("tests.rs"))
    .map(name => read(`${directory}/${name}`)))).join("\n");
}

test("F2a identity remains separate from discovery, application startup and resource authority", async () => {
  const identity = await source("engine/src/services/federation_identity");
  assert.match(identity, /pub fn create_node_identity\(/);
  assert.match(identity, /pub fn read_node_identity\(/);
  assert.doesNotMatch(identity, /\b(?:AuthorityId|AuthService|SessionToken|WorkspaceGrant|PgPool|reqwest|tokio|axum|TcpListener|TcpStream|UdpSocket)\b/);
  assert.doesNotMatch(identity, /std::env|pub\s+fn\s+(?:sign|export|delete|rotate|load_or_create)\b/);
  for (const path of ["engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/src/bin/cyanrex-platform/main.rs", "engine/src/bin/cyanrex-discovery/main.rs"])
    assert.doesNotMatch(await read(path), /federation_identity|create_node_identity|read_node_identity/, path);
  assert.match(await read("engine/src/services/federation_discovery/mod.rs"), /pub struct UnverifiedPeerCandidate/);
});

test("key persistence keeps checked parsing and create-only publication without cleanup fallback", async () => {
  const identity = await source("engine/src/services/federation_identity");
  assert.match(identity, /Ed25519KeyPair::from_pkcs8\(/);
  assert.doesNotMatch(identity, /from_pkcs8_maybe_unchecked|from_seed_unchecked/);
  assert.match(identity, /RENAME_NOREPLACE/);
  assert.match(identity, /O_EXCL/);
  assert.match(identity, /Zeroizing/);
  assert.doesNotMatch(identity, /\b(?:unlink|unlinkat|remove_file|remove_dir_all|renameat)\s*\(/);
  assert.match(identity, /MAX_KEY_BYTES: usize = 1024/);
  assert.match(identity, /node-fingerprint\.v1\\0ed25519\\0/);
  const cargo = await read("engine/Cargo.toml");
  assert.match(cargo, /^ring = "=0\.17\.14"$/m);
  assert.match(cargo, /^zeroize = "=1\.9\.0"$/m);
  const ignore = await read(".gitignore");
  for (const name of ["node-identity-v1.pk8", "node-identity-v1.pending"])
    assert.ok(ignore.split("\n").includes(name), `private identity must not be accidentally tracked: ${name}`);
});

test("node CLI retains process checks, inert bounded public output and no environment defaults", async () => {
  const main = await read("engine/src/bin/cyanrex-node/main.rs");
  assert.match(main, /prepare_platform_process/);
  assert.equal((main.match(/verify_before_runtime\(\)/g) || []).length, 3);
  assert.match(main, /bytes\.len\(\) > 512/);
  assert.match(main, /"local_only": true, "paired": false/);
  assert.doesNotMatch(main, /std::env::var|\b(?:Command|reqwest|tokio|TcpListener|UdpSocket)\b/);
  const args = await read("engine/src/bin/cyanrex-node/arguments.rs");
  assert.match(args, /take\(10\)/);
  assert.match(args, /args\.len\(\) != 9/);
});

test("F2b keeps proof states local and signs only typed transcripts", async () => {
  const proof = await read("engine/src/services/federation_identity/proof.rs");
  const storage = await read("engine/src/services/federation_identity/storage.rs");
  assert.doesNotMatch(proof, /\b(?:Serialize|Deserialize|UnverifiedPeerCandidate|DiscoveryPolicy|ConnectionHint)\b/);
  assert.doesNotMatch(proof, /pub\s+(?:async\s+)?fn\s+(?:sign\w*|from_bytes|restore|resume|retry)\b/);
  assert.match(storage, /pub\(super\) fn sign_proof\([\s\S]*?transcript: &super::proof::Transcript,/);
  assert.doesNotMatch(await read("engine/src/bin/cyanrex-node/main.rs"), /ProofChallenge|PendingVerification|::proof\b/);
  assert.doesNotMatch(await source("engine/src/services/federation_discovery"), /federation_identity|ProofChallenge/);
});

test("F2c keeps TLS ownership separate from transport setup and never accepts external bindings", async () => {
  const source = await read("engine/src/services/federation_identity/proof_tls.rs");
  assert.match(source, /pub fn begin\(\s*mut connection: Connection,/);
  assert.match(source, /\.export_keying_material\(/);
  assert.match(source, /pub fn receive\(self, input: &\[u8\]\)/);
  assert.doesNotMatch(source, /\b(?:Serialize|Deserialize|Deref|DerefMut|ClientConfig|ServerConfig|TcpStream|UdpSocket|SocketAddr|UnverifiedPeerCandidate)\b/);
  assert.doesNotMatch(source, /pub\s+(?:async\s+)?fn\s+\w*(?:binding|export|connection|into_inner|plaintext|clone|resume|retry)\w*\b/);
});

test("F2d takes only a completed TLS proof and keeps approval detached from transport and storage writes", async () => {
  const source = await read("engine/src/services/federation_identity/proof_approval.rs");
  assert.match(source, /impl TlsPeerProof\s*\{/);
  assert.match(source, /pub fn decline\(self\)/);
  assert.match(source, /pub fn approve<'a>\(\s*self,/);
  assert.match(source, /pub fn verify\(self, peer_signature: &\[u8\]\)/);
  assert.doesNotMatch(source, /\b(?:Clone|Copy|Serialize|Deserialize|Deref|Connection|UnverifiedPeerCandidate|File|OpenOptions)\b/);
  assert.doesNotMatch(source, /std::fs|storage::create|create_node_identity|\.send\(/);
});

test("F2e stores local decisions separately from discovery and covers all private files", async () => {
  const pairing = await read("engine/src/services/federation_identity/pairing.rs");
  assert.match(pairing, /pub fn pair\([\s\S]*?approval: MutualApproval/);
  assert.match(pairing, /pub fn verify_peer\(directory: &Path, proof: TlsPeerProof\)/);
  assert.doesNotMatch(pairing, /UnverifiedPeerCandidate|Serialize|Deserialize|std::env|std::net/);
  const ignore = (await read(".gitignore")).split("\n");
  for (const name of ["node-identity-v1-*.pk8", "node-pairings-v1.bin", "node-pairings-v1.head",
    "node-pairings-v1.pending"]) {
    assert.ok(ignore.includes(name), name);
  }
});

test("F2f keeps one-shot pairing separate from discovery startup and workspace authority", async () => {
  const cli = await source("engine/src/bin/cyanrex-pair");
  assert.match(cli, /prepare_platform_process/);
  assert.match(cli, /discover_once\(/);
  assert.match(cli, /TlsProof::begin\(/);
  assert.match(cli, /"remote_saved":\s*null/);
  assert.doesNotMatch(cli, /\b(?:WorkspaceGrant|AuthorityId|AuthService|SessionToken|PgPool|reqwest|tokio|axum)\b|std::env::var/);
  for (const path of ["engine/src/main.rs", "engine/src/bin/cyanrex-discovery/main.rs",
    "engine/src/bin/cyanrex-platform/main.rs", "engine/src/bin/cyanrex-node/main.rs"])
    assert.doesNotMatch(await read(path), /cyanrex-pair|\bPairings\b|\bTlsProof\b/, path);
});

test("both maintained languages describe local key proofs separately from approval and grants", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/federation-node-identity.md`);
    for (const name of ["F2a", "identity-init", "identity-show", "node-identity-v1.pending",
      "RENAME_NOREPLACE", "UnverifiedPeerCandidate", "WorkspaceGrant", "F2b", "ProofChallenge",
      "PendingVerification", "PeerKeyProof", "comparison_code", "federation_node_proof_tdd",
      "F2c", "TlsProof", "TlsPeerProof", "cyanrex-node-proof/2", "close_notify", "RFC 9266",
      "F2d", "PendingApproval", "MutualApproval", "120", "decline", "approve",
      "F2e", "Pairings::initialize", "Pairings::verify_peer", "NeedsApproval", "rotate_local_key",
      "rotate_peer_key", "revoke", "Rotated", "Revoked", "UnconfirmedWrite", "node-pairings-v1.head",
      "F2f", "cyanrex-pair", "accept-local", "connect-local", "accept-lan", "connect-lan",
      "--confirm-existing", "--replace", "rotate-local", "remote_saved", "federation_pair_cli_tdd"])
      assert.ok(doc.includes(name), `${locale}: ${name}`);
    assert.match(await read(`docs/${locale}/reference-index.md`), /\]\(federation-node-identity\.md\)/);
    assert.match(await read(`docs/${locale}/federation-discovery.md`), /\]\(federation-node-identity\.md\)/);
  }
});
