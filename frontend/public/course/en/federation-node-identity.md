# Local federation node identity

[简体中文](../zh-CN/federation-node-identity.md)

**F2a, included in source 0.7.0; introduced on source 0.6.9, 2026-12-03.** This is the first local identity slice under
[proposal #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4), separate from
[untrusted discovery](federation-discovery.md). It is not an encrypted connection or a paired-node registry.

## Explicit local operation

The Linux-only `services::federation_identity` API has two separate synchronous operations:

- `create_node_identity(&Path)` creates one new signing identity in an already prepared directory.
- `read_node_identity(&Path)` reads its public description without creating or repairing anything.

Both return only `NodePublicIdentity`: raw 32-byte Ed25519 public key and the existing 64-lowercase-hex
`NodeFingerprint` shape. No secret handle, key export, arbitrary signing method, `AuthorityId`, Session,
membership, address or teacher role is returned. Nothing is mounted in Engine, platform host or discovery.

The separate `cyanrex-node` binary accepts exactly these fixed-order forms:

```text
cyanrex-node identity-init --uid N --gid N --groups GIDS|none --directory ABS
cyanrex-node identity-show --uid N --gid N --groups GIDS|none --directory ABS
```

The operator must prepare an existing, owned `0700` directory at an absolute canonical path and supply
the actual non-root numeric UID/GID and sorted, distinct supplementary-group allowlist. `none` means no
supplementary groups. The command reuses the platform's single-main-thread, identity/capability and
no-new-privileges gates before storage and again before output; it does not drop privileges or change
groups. `--help` performs no identity or storage operation. No environment variable supplies a directory,
credential, default mode or database. Builds can select `cargo build --manifest-path engine/Cargo.toml
--locked --bin cyanrex-node`; this does not add the binary to existing release packages or startup.

Successful stdout is one bounded JSON line, at most 512 bytes, with exactly `schema_version: 1`,
`algorithm: "ed25519"`, `public_key` (64 lowercase hex), `node_fingerprint` (64 lowercase hex),
`local_only: true` and `paired: false`. Errors are fixed and input-free: usage exits 64, process-policy
refusal 77, storage/output failure 74; unsupported platforms exit 69. A public fingerprint is linkable
metadata, not a secret or evidence of a remote peer's key possession.

## Key and fingerprint format

Generation uses the OS random source through the already locked `ring 0.17.14`. Its checked
[`Ed25519KeyPair::from_pkcs8`](https://docs.rs/ring/0.17.14/ring/signature/struct.Ed25519KeyPair.html)
requires PKCS#8 v2 with matching private/public key material. The format is limited to **1,024 bytes**:

```text
b"cyanrex.federation.node-identity.ed25519.v1\0" || PKCS#8-v2-DER
```

Unknown magic/version/algorithm, truncation, trailing DER bytes, oversized data, PKCS#8 v1 and
inconsistent keys are rejected. The checked library accepts its documented legacy v2 public-key tag;
this is not a claim that all accepted DER is canonical. The public-key bytes and fingerprint are fixed:

```text
public_key = raw 32-byte Ed25519 public key
node_fingerprint = lowerhex(SHA256(
  b"cyanrex.federation.node-fingerprint.v1\0ed25519\0" || public_key
))
```

This does not hash JSON, PEM, private-key encoding, usernames or Authority UUIDs. The public
[RFC 8032 §7.1 vector](https://www.rfc-editor.org/rfc/rfc8032.html#section-7.1) is used only in tests;
no example deployment private key is installed. `ring` and `zeroize` become explicit direct dependencies
at their already locked versions; no package versions are upgraded.

## Private filesystem and uncertainty

Path components are opened descriptor-relatively without following symlinks. Ancestors must belong
to root/current UID and not be group/other-writable, except a root-owned sticky ancestor such as `/tmp`.
The final directory must be current-UID-owned and exactly `0700`. No path normalization, alternate
directory, implicit mkdir or permission repair is performed.

Operations hold a nonblocking advisory `flock` on the original directory (exclusive create/shared
read); busy or unsupported locks fail rather than wait or fall back. This serializes cooperating
initializers without a lock file, but does not constrain same-UID/root writers ignoring the lock.

Creation reserves `node-identity-v1.pending` with `O_EXCL`, writes the bounded private envelope, makes
the newly created file `0400`, syncs and reads back the original inode, then publishes it as
`node-identity-v1.pk8` with Linux `renameat2(RENAME_NOREPLACE)`. It syncs the directory and checks the
final bytes, public identity, original inode and visible directory again before returning success.
An unsupported filesystem fails; it never falls back to overwriting rename. See the
[Linux rename contract](https://man7.org/linux/man-pages/man2/rename.2.html).

Existing final or pending entries of any kind reject initialization. A pending entry also blocks
reading; it is never treated as an identity, cleaned, repaired or resumed. Reads require a regular
owned `0400`, single-link file, bounded exact bytes and stable descriptor/path metadata before and
after decoding. Hardlinks, symlinks, special files, changed roots/inodes and widened permissions fail.

After a reservation is attempted, storage failures are conservatively unconfirmed (a known existing
entry is occupied). Partial/published files remain in place. Output or the final process check can fail
even after durable creation: retain the directory and inspect separately; do not retry initialization
or infer rollback. A later successful `identity-show` is a current observation, not delivery of the
earlier receipt. There is no cleanup, recovery, replacement, rotation, backup import or key deletion API.

**The private key is not encrypted at rest.** `0400` is access control, not disk encryption or protection
from the same UID/root. Copying it clones the identity; losing it loses that identity. Owned byte buffers
use `Zeroizing`, but library/OS copies, swap and core dumps are not guaranteed erased. Synchronous file
operations have no wall-clock deadline or general power-loss/distributed-filesystem transaction guarantee.

## Verification and next boundary

Default Cargo coverage includes public-vector/format/fault-injection units, `federation_identity_tdd`,
`federation_identity_cli_args_tdd` and real local subprocess `federation_identity_cli_tdd`. They use only
owned disposable synthetic state: create/reopen, no-overwrite/concurrent init, unsafe paths/files,
six interrupted stages, deterministic initializer interleaving, path/inode and same-inode rewrites,
bounded non-echoing arguments and broken output pipes.
Subprocess success fixtures require an ordinary non-root process environment; do not weaken ownership
checks for a sandbox that remaps filesystem owners.

No socket, SQL, certificate trust, handshake, replay protection or deployed federation is exercised.
F0/F1 still produce only `UnverifiedPeerCandidate`. Fresh mutual proof/approval, rotation/revocation,
identity-bound encrypted direct/relay transport and separately scoped `WorkspaceGrant` remain required.
