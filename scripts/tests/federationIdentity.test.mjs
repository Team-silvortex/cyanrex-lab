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

test("both maintained languages expose identity and keep later crypto and pairing unimplemented", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/federation-node-identity.md`);
    for (const name of ["F2a", "identity-init", "identity-show", "node-identity-v1.pending",
      "RENAME_NOREPLACE", "UnverifiedPeerCandidate", "WorkspaceGrant"])
      assert.ok(doc.includes(name), `${locale}: ${name}`);
    assert.match(await read(`docs/${locale}/reference-index.md`), /\]\(federation-node-identity\.md\)/);
    assert.match(await read(`docs/${locale}/federation-discovery.md`), /\]\(federation-node-identity\.md\)/);
  }
});
