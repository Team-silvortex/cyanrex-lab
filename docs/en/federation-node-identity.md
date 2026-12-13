# Federation node identity and key possession

[简体中文](../zh-CN/federation-node-identity.md)

[Proposal #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4) separates [discovery](federation-discovery.md),
key possession and operator approval. **F2a** shipped in source 0.7.0 and provides Linux key storage and inspection.
Source **0.8.0** includes F2b through F2f. **F2b** verifies keys offline and **F2c** binds that proof to a dedicated TLS connection.
**F2d** lets both operators approve that round. **F2e** saves pairings locally and supports key
rotation and revocation. **[F2f](#f2f-pair-two-nodes)** adds a standalone Linux command for both operators.
**[F2g](#f2g-desktop-pairing-and-key-management)** adds LAN pairing and local key management to the Linux desktop panel in 0.8.1.

## Explicit local operation

The Linux-only `services::federation_identity` API provides two basic identity operations:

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
`paired: false` means the command itself performed no pairing. To inspect peer records use
`Pairings::read` or `cyanrex-pair show`. The identity command shows the current public key, including after rotation.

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
earlier receipt. The initializer never replaces a key. There is no cleanup, recovery, backup import or key deletion API.

**The private key is not encrypted at rest.** `0400` is access control, not disk encryption or protection
from the same UID/root. Copying it clones the identity; losing it loses that identity. Owned byte buffers
use `Zeroizing`, but library/OS copies, swap and core dumps are not guaranteed erased. Synchronous file
operations have no wall-clock deadline or general power-loss/distributed-filesystem transaction guarantee.

## F2b one-round key proof

Both sides independently select a local public identity, the expected peer fingerprint and an exact
nonzero protocol version. A fingerprint copied from discovery is still a claim. The caller must
recheck the candidate lease and local policy separately. F2f requires the F2c connection proof and never pairs with an offline proof.

1. Each side calls `ProofChallenge::begin` in `services::federation_identity::proof` and exchanges
   only `as_bytes()`. The challenge includes a fresh 32-byte OS-random nonce.
2. Each calls `respond(directory, peer_challenge)` once. It checks the other key, both targets and
   protocol before opening storage. The F2a read checks stay in force during signing. A different
   local key, unsafe file or pending reservation blocks output. Exchange only the 64-byte response.
3. Each calls `PendingVerification::verify(peer_response)` once. A successful `PeerKeyProof` reports
   both public identities, protocol and the same full public `comparison_code()` on both sides.
   Compare through an independent trusted channel. The code is public and carries no permission.

Each side has one 30-second window starting before nonce generation. Linux
[`CLOCK_BOOTTIME`](https://man7.org/linux/man-pages/man3/clock_gettime.3.html) counts suspension.
Clock failure, rollback or reaching the deadline discards the result. Synchronous I/O may return late.
Both calls consume their state even on failure. Drop the state to cancel. A replayed challenge may
appear in another explicitly started round, but an old signature cannot complete that fresh round.
There is no persistent replay database.

### Experimental byte format

| Bytes | Contents |
|---|---|
| 0–4 | ASCII `CXNP` and one format byte `01` |
| 5–6 | Selected protocol, unsigned 16-bit big endian |
| 7–38 | Sender's raw Ed25519 public key |
| 39–70 | Expected recipient's F2a fingerprint as 32 raw bytes |
| 71–102 | Sender nonce, nonzero and different from the other nonce |

Only exact lengths are accepted. The Linux dependency `curve25519-dalek 5.1.0` checks the peer
point with `decompress_nist_full` before signing. [`ring`](https://docs.rs/ring/0.17.14/ring/signature/index.html)
signs and verifies Ed25519 over `cyanrex.federation.node-proof.v1\0ed25519\0` followed by the
signer's entire challenge then the recipient's. Each `\0` denotes one zero byte. The comparison code
is the lowercase hex SHA-256 of `cyanrex.federation.node-comparison.v1\0` and the two challenges in
ascending byte order. Its order is symmetric while signatures are directional.

## F2c dedicated TLS proof

Use `services::federation_identity::proof::tls` when the proof must match a specific connection.
Each side takes ownership of a fresh `rustls::Connection`. The host must validate the endpoint
and certificate policy, finish the handshake and reserve this connection for one proof. Hand off at
a TLS record boundary with handshake output drained. Keep any subsequent ciphertext outside rustls
and pass it to `receive`, including any partial first record read ahead with the handshake.
The library cannot reconstruct earlier use of a caller-supplied connection.

1. Negotiate a full TLS 1.3 handshake with ALPN `cyanrex-node-proof/2`. Restarting from a ticket,
   using the platform HTTP protocol or leaving application data queued fails the entry checks.
2. Call `TlsProof::begin` with the connection, key directory, local public identity, selected peer
   fingerprint and negotiated version. Send its ciphertext. Supply received ciphertext to `receive`
   in order. Partial and coalesced TLS records work. With `Progress::More`, send any output and
   continue reading even if our side has already sent its TLS close notification.
3. Send all returned records **even on `Progress::Complete`**. A valid challenge prompts one signed
   reply and a TLS `close_notify`. Completion requires the peer's valid reply and `close_notify`.
   The returned `TlsPeerProof` describes this round only. Delivery of our last bytes can still fail.
4. Close the underlying transport on completion, error or cancellation. Never retry on the connection
   or fall back to F2b. Empty input signals premature EOF. Each side accepts and sends at most 8 KiB
   of ciphertext in each direction after handoff. Each direction carries exactly 103 challenge bytes
   and 64 signature bytes as application data. Fragments share the original 30-second proof window.
   The host must time out silent peers and bound the handshake and transport I/O separately.

The challenge format byte is `02`. [RFC 9266 §2](https://www.rfc-editor.org/rfc/rfc9266.html#section-2)
defines the 32-byte `tls-exporter` binding. The library obtains it directly from the connection using
`EXPORTER-Channel-Binding` and an empty context. The signature covers
`cyanrex.federation.node-proof.v2\0ed25519\0`, the signer's single ASCII role byte (`C` or `S`),
the binding, then the signer's and recipient's complete challenges. The comparison code is the
lowercase SHA-256 hex digest of `cyanrex.federation.node-comparison.v2\0`, the binding and both
challenges in client-then-server order. The binding is never sent as an application field.
This proof protocol is experimental. Only the exporter binding follows RFC 9266.

## F2d mutual approval

After sending the final F2c output and closing the proof connection, each host can present the
verified peer fingerprint, protocol and full 64-character comparison code. Use a separate trusted
channel to compare both ends. The host must collect an explicit local decision. Copying fields from
the proof directly into `approve` cannot establish that a person checked them.

1. To decline, call `TlsPeerProof::decline`. This consumes the proof without opening a key or
   sending a message. To cancel, drop the local state. Silence leaves the peer's decision unknown.
2. To approve, call `TlsPeerProof::approve` with the key directory, selected peer fingerprint,
   protocol and independently compared code. All three values must match exactly before signing.
   A successful call returns `PendingApproval` and one 64-byte Ed25519 signature. An offline
   `PeerKeyProof` cannot enter this step.
3. Exchange the two signatures separately. The library supplies no delivery service. Each side calls
   `PendingApproval::verify` once, checks the peer signature and rechecks its own stored identity.
   Only success returns `MutualApproval`. This records what that side observed for one round.

The 120-second local deadline starts at the final successful F2c verification clock sample.
Time spent displaying the prompt, signing and waiting for the peer counts towards that same limit.
Clock errors, rollback and reaching the deadline discard results. A wrong confirmation or failed
verification consumes the attempt. Begin a fresh proof if another attempt is needed. Cancelling
after sending a signature cannot retract it, and a local timeout says nothing about remote receipt.

The signed message concatenates `cyanrex.federation.pairing-approval.v1\0ed25519\0`, the protocol
as two big-endian bytes, the signer's and recipient's raw 32-byte keys in that order, and the
64 lowercase ASCII hex characters of the F2c comparison code. The verifier reconstructs these fields
locally. The signature does not encode a wall-clock timestamp or carry a separate identity claim.

## F2e local pairing records

Each node decides whether to save a pairing. If A rotates its key and only A saves the change,
B still has the old record. Both operators must check the old and new fingerprints and the new
comparison code over an independent trusted channel. The library cannot establish that the same
person controls both keys. If in doubt, revoke the old fingerprint locally first.

| Operation | Linux Rust API in `services::federation_identity::pairing` |
| --- | --- |
| Enable | Call `Pairings::initialize(directory, expected_local)` for an existing identity with its selected local fingerprint. Use `Pairings::read` thereafter. A failed read never creates an empty registry. |
| Save | Each side calls `book.pair(directory, approval)` with its own single-use `MutualApproval` within the original 120-second window. Success returns a new snapshot with an `Active` record. |
| Check | `Pairings::verify_peer(directory, proof)` consumes a new `TlsPeerProof` less than 30 seconds after local verification. It checks both current keys, the exact protocol and `Active` state. Success describes this check only. |
| A rotates locally | `book.rotate_local_key(directory)` generates a new key in the same directory. Active peers become `NeedsApproval` until A completes a fresh proof and mutual approval with each and calls `pair` again. |
| B accepts A's new key | `book.rotate_peer_key(directory, old_pin, approval)` requires an explicit old fingerprint and mutual approval with a previously unused new key. The protocol cannot decrease. The same update marks the old key `Rotated` and links `successor()` to the replacement. |
| Revoke offline | `book.revoke(directory, pin)` changes `Active` or `NeedsApproval` to `Revoked` without contacting the peer. `Rotated` and `Revoked` are terminal. Neither held nor fresh approvals can reinstate those pins. |

Inspect the snapshot with `peers()`, `find()` and `retired_local_keys()`. Each change compares the
whole snapshot under the exclusive directory lock, including the random registry ID and revision.
On `Stale`, read the changes and decide again. Each directory supports up to 256 peer fingerprints
including history and 32 local rotations. Revocation remains available at capacity. History is never
evicted. Discovery does not consult the registry. No change notifies other nodes, ends remote
sessions or alters workspace permissions.

### Storage and interruption

- The current key signs `node-pairings-v1.bin` (`0400`). It contains the registry ID, revision,
  local public key history, peer public keys, protocols, states and successor links. It excludes
  private keys, addresses, comparison codes and operator data.
- `node-pairings-v1.head` (`0600`) receives one 32-byte SHA-256 digest per revision. Readers check
  its length and last digest to detect a snapshot restored in isolation. This provides neither a
  complete audit trail nor protection from a whole-directory rollback.
- Operations use directory-relative descriptors and nonblocking locks. Writers exclusively reserve
  `node-pairings-v1.pending`, sync new files and the digest, publish the snapshot with
  [renameat2](https://man7.org/linux/man-pages/man2/rename.2.html),
  [sync the directory](https://man7.org/linux/man-pages/man2/fsync.2.html) and read back the result.
  Multiple files have no joint crash atomicity. Pending state, missing companion files, an invalid
  signature or an inconsistent current key block registry and key use. On `UnconfirmedWrite`,
  retain the directory intact. Do not retry, delete files manually or revert to an older copy.
- Rotation creates `node-identity-v1-N.pk8` (`0400`) exclusively. Previous private files remain on
  disk. This implementation selects only the latest generation. Older software, copies or processes
  with the same UID or root access could still use old keys. Avoid mixing versions or restoring
  individual files. Each peer must independently retire the old fingerprint.

## F2f pair two nodes

`cyanrex-pair` runs one operation at a time. Rehearse with two directories on one Linux machine or pair two machines on the same private subnet. **Verify both fingerprints and the protocol version over an independent trusted channel first.** Discovery supplies unverified hints. Pairing records node identities and grants no workspace access.

### Prepare each end

Build from the repository root. Keep the argument order in these Bash examples. Substitute your actual UID, GID, supplementary groups and absolute path. Use a separate owner-only `0700` directory for each node. Run `identity-init` once if you have no identity, then inspect it.

```bash
cargo build --locked --manifest-path engine/Cargo.toml --bin cyanrex-node --bin cyanrex-pair --bin cyanrex-discovery
bin=engine/target/debug
id_args=(--uid 1000 --gid 1000 --groups 27,1000 --directory /home/alex/node-a)
"$bin/cyanrex-node" identity-show "${id_args[@]}"
```

Set `LOCAL_PIN` to your `node_fingerprint` and `PEER_PIN` to the verified peer fingerprint. Each has 64 lowercase hex digits. Only run `init` for a new pairing registry. For an existing registry run `show` alone. The `registry` row includes the local fingerprint, `revision` and peers.

```bash
pair="$bin/cyanrex-pair"
local_args=("${id_args[@]}" --local-node "$LOCAL_PIN")
"$pair" init "${local_args[@]}"
"$pair" show "${local_args[@]}"
```

The accepting end A needs a TLS server certificate chain `CERT` and matching private key `KEY` separate from the node signing key. The IP SAN must cover the listening address. The connecting end B checks the server certificate and its validity against the issuer it trusts via `CA`. Set each variable to an absolute path to a local PEM file. Each file must be owned by the operator, have one hard link, use mode `0400` or `0600` and fit in 16 KiB. Use a parent directory owned by that user with mode `0700` and no symlinks along the path.

### Choose one connection mode

Start A and wait for `ready` before connecting B. Run only the corresponding line in each terminal. Protocol 3 and port 4433 are examples. Loopback uses only `127.0.0.1` and needs no announcement. For `accept-local` you can also specify port 0 and give B the port from `ready`.

```bash
# A
"$pair" accept-local "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 --cert "$CERT" --key "$KEY"
# B
"$pair" connect-local "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 --ca "$CA"
```

For LAN pairing, separately announce A during the accept window using [`watch-lan`](federation-discovery.md#f1t-live-candidate-list) or the desktop panel. Here A announces instance `node-one`, its current fingerprint, `192.168.1.10:4433`, a protocol range including 3 and empty `required_capabilities`. Wait for the announcement to become active before connecting B. Substitute the actual interfaces and addresses on each machine.

```bash
# A
"$pair" accept-lan "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 \
  --interface enp3s0 --address 192.168.1.10 --peer-address 192.168.1.11 --cert "$CERT" --key "$KEY"
# B
"$pair" connect-lan "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 \
  --interface enp3s0 --address 192.168.1.11 --peer-address 192.168.1.10 --instance node-one --ca "$CA"
```

B browses again for two seconds and checks for a unique, live match before and after connecting. Both ends bind to the selected interface and check addresses. Failure to bind stops the operation. A waits up to 60 seconds for one connection and stops on a wrong source. B allows five seconds to connect. The TLS 1.3 handshake and mutual node proof share a 30-second limit. The connection closes before operator review. There is no automatic retry or alternative endpoint.

### Review and save independently

1. Check both fingerprints and protocol in each `review`. Compare the entire 64-digit `comparison_code` over the independent trusted channel. Enter `decline` if uncertain. To proceed, enter `approve OTHER_CODE` with the full code supplied by the other operator.
2. Exchange the `signature` from each `approval` over that channel. Each operator enters `peer OTHER_SIGNATURE` with the other end's 128 lowercase hex digits. Submit one line per prompt. A disclosed signature cannot be recalled. Review, signing and storage share the original 120-second limit.
3. `saved` confirms only the local write. `remote_saved` is `null`. Check `show` on both ends. If output stops, inspect `identity-show` and `show` before proceeding. For `UnconfirmedWrite`, preserve the directory as described above and avoid automatic retries.

**If only one side saved**, first verify that the other side has no record. Start a fresh proof on both sides. The operator with an `active` record appends `--confirm-existing REVISION` to the command, enters `confirm-existing OTHER_CODE` and exchanges signatures as usual. That end reports `confirmed_existing` without changing its record or revision. The missing side saves normally. Stale revisions, revoked records and mismatched protocols are rejected.

### Rotate or revoke

Read the current local revision with `show` first. Confirm each operation separately or enter `decline` to cancel.

| Action | Command and confirmation |
| --- | --- |
| Rotate locally | `"$pair" rotate-local "${local_args[@]}" --revision "$REVISION"` then `rotate LOCAL_PIN`. Update `LOCAL_PIN`, `local_args` and the announced fingerprint. Previously active peers become `needs_approval`. |
| Accept a peer's replacement key | Verify the new fingerprint together and start a new pairing round. The operator accepting that key updates `PEER_PIN`, appends `--replace OLD_PEER_PIN` to the accept or connect command, enters `replace OLD_PEER_PIN OTHER_CODE` and exchanges signatures. The old fingerprint becomes `rotated`. This option excludes `--confirm-existing`. |
| Revoke offline | `"$pair" revoke "${local_args[@]}" --revision "$REVISION" --peer-node "$PEER_PIN"` then `revoke PEER_PIN`. The local record becomes permanently `revoked`. The peer receives no notification. |

## F2g desktop pairing and key management

**Version 0.8.1**

On each Linux machine, [build and open the GTK panel](federation-discovery.md#f1u-linux-desktop-panel).
The panel starts `cyanrex-lan-worker` for discovery and uses `cyanrex-node` and `cyanrex-pair` for explicit
identity and pairing actions. For a loopback rehearsal, use the [F2f commands](#f2f-pair-two-nodes).

### Prepare both nodes

1. Open **Pairing & keys** and enter the absolute path to your own `0700` directory. Load the existing
   identity or confirm creation once in an empty directory. Verify the local fingerprint.
2. Inspect the pairing registry. Initialize it only for a node that has never had one. A read failure
   calls for inspection of the directory. Never replace files to bypass a failed read.
3. Return to discovery. Use each node's private IPv4 address on the same subnet and agree on a protocol.
   The [0.8.2 desktop form](federation-discovery.md#f1u-linux-desktop-panel) fills in the loaded
   public fingerprint and both timestamps when you review. Check the fingerprint before starting.
   With custom JSON, enter the current fingerprint yourself and leave `required_capabilities` empty.
   Keep TLS paths and all approval material out of both announcements.

### Restore a local identity on startup

Each node saves pairings in its own identity directory. The panel starts with a blank
directory by default. In **Pairing & keys**, enter
the original directory, choose **Load identity**, check the local fingerprint and choose **Read registry**.
Loading only the identity leaves the list at **Registry not loaded**.

- Choose **Remember directory** to open the pairing page at startup. The panel checks the local public
  fingerprint before reading the latest registry. It uses the identity only after both reads succeed.
  Startup never restores approvals, starts discovery or connects to a peer.
- An unavailable directory, failed read or changed fingerprint stops recovery. Check the original directory.
  Do not initialize the registry again. After an intentional key rotation, load the identity manually,
  compare the old and new fingerprints, read the registry and choose **Forget directory** before saving again.
- **Forget directory** clears the startup preference. It keeps the loaded identity, keys and pairing records.
  Forget the previous directory before remembering a different one.

The panel remembers one directory per user. It stores only the path and local public fingerprint in
`$XDG_CONFIG_HOME/cyanrex-lab/lan-identity-v1.json`, normally under `~/.config`. The application
directory uses mode `0700` and the file uses `0600`. Protect your local account. Anyone who can
write this preference as your user can change the selection.

### Recognize nearby fingerprints

The nearby list shows the local revision used for comparison. It matches the entire advertised fingerprint against that snapshot,
even if the name or address changes. Reusing a name or address with another key carries no history.
**Identity unverified** appears on every row and stays visible during manual review and signature exchange.
A match does not prove who sent the announcement, whether the peer saved a pairing or whether
either node can access a workspace.

| Local comparison | What to do |
|---|---|
| Registry not loaded | Load the identity and read its registry. Read again after saving or after changes outside the panel. |
| Local identity mismatch | Check the identity used for this run. Stop and correct the local announcement before pairing. |
| No local match | Verify the fingerprint independently. Choose replacement explicitly if the peer changed its key. |
| Paired fingerprint | Inspect the record. Only confirm again if the other operator needs to complete a one-sided save. |
| Local key changed · reapproval required | Both operators must approve a new round. |
| Old fingerprint replaced or Revoked locally | The old record is read-only for pairing. No replacement is selected automatically. |
| Incompatible protocol | Compare the advertised and saved versions. An active record requires the same protocol. Reapproval cannot lower it. |
| Announcement expired | Wait for a current announcement. Expiry leaves the saved pairing intact. |
| Conflicting fingerprint claims | Multiple announcements claim the same fingerprint, or different fingerprints share both a name and an endpoint. Neither row can be selected. |
| Conflicting name or endpoint | Different fingerprints share a name or an endpoint. Wait until the conflict clears. |
| Cannot match this announcement | Check the local identity, clock and route. Self claims and announcements without a single direct route cannot be selected. |

If an announcement expires or conflicts with another while the pairing form is open, the panel replaces
the form with a read-only explanation. A later announcement cannot restore the old confirmation.
Select the row again and check the fingerprint independently.

Reading or revoking a local record updates existing rows without restarting discovery. Changing
directories clears the comparison. The panel never fills the independent fingerprint field from a match.

### Pair from the live list

1. On each machine, choose **Pair** or **Review** next to the other node. The candidate remains unverified and must
   still be current when you start. Check the addresses and protocol. Enter the full peer fingerprint
   obtained independently from the other operator over a trusted channel.
2. A accepts and supplies absolute PEM paths for the server certificate chain and matching TLS key.
   B connects and supplies the path to its trusted CA. Follow the [F2f certificate requirements](#prepare-each-end).
   Start A first. Wait for A to report readiness before starting B. B checks discovery again before connecting.
3. After the dedicated proof connection closes, compare the fingerprints, protocol and full 64-digit
   comparison code on both screens via the trusted channel. Enter the code supplied by the other operator
   to approve. If anything differs, decline. Both operators must approve independently.
4. Exchange the approval signatures manually on that channel. Enter the other operator’s 128 lowercase
   hex digits to finish. Approval and saving must fit in the original 120 seconds. Inspect the local
   record on each node. Neither receipt proves the other side saved. Pairing grants no workspace access.

**Stopping discovery does not cancel a pairing already started.** Cancel that operation separately.
A sent signature cannot be recalled. If the result is unclear, inspect both local registries before
proceeding. If only one node saved, start a fresh proof. The node with the active record confirms it
again (`--confirm-existing`) without rewriting it. The missing side saves normally.

### Manage keys locally

- **Rotate** only after stopping discovery. Confirm with the full current local fingerprint. Review
  the new fingerprint in the form or update your custom JSON before announcing again.
  Each active peer now requires new approval. When accepting the
  other node’s new key, explicitly identify its old fingerprint for replacement (`--replace`) and
  verify its new fingerprint independently. Both sides repeat proof and approval.
- **Revoke** a peer offline by confirming its full fingerprint. Revocation is permanent in this local
  registry. Neither rotation nor revocation updates another node automatically.

## Verification and next boundary

Default Cargo coverage includes public-vector/format/fault-injection units, `federation_identity_tdd`,
`federation_identity_cli_args_tdd` and real local subprocess `federation_identity_cli_tdd`. They use only
owned disposable synthetic state: create/reopen, no-overwrite/concurrent init, unsafe paths/files,
six interrupted stages, deterministic initializer interleaving, path/inode and same-inode rewrites,
bounded non-echoing arguments and broken output pipes.
Subprocess success fixtures require an ordinary non-root process environment; do not weaken ownership
checks for a sandbox that remaps filesystem owners.

`federation_node_proof_tdd` exchanges frames in memory between disposable identities and uses an
independent encoder with a [public test vector](https://www.rfc-editor.org/rfc/rfc8032.html#section-7.1).
F2c tests use real TLS handshakes in memory and an independent peer. A signature over identical
challenges with a different connection's binding fails. F0/F1 still produce only `UnverifiedPeerCandidate`.
F2d tests cover independent encoding, refusal, mismatched confirmations, reflected or replayed
signatures, expiry and changes to local storage. No proof authenticates an operator, advertised
address or capability. F2e tests reopen records in a fresh process, exercise concurrent changes,
replacement, offline revocation and interrupted writes. Independent protocol review, host integration,
delivery and separate `WorkspaceGrant` decisions remain open. F2f's `federation_pair_cli_tdd` uses two
real processes, disposable identities and loopback TCP to exercise independent saves, one-sided
recovery, rotation and revocation. LAN selection and subnet checks use synthetic inputs. These tests
use no application database and do not qualify a two-machine LAN deployment.
