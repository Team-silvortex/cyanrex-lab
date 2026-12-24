# Exact-version reviewer delegation intent

[简体中文](../zh-CN/review-delegation-intent.md)

The **R0** contract in 0.7.4, under [proposal #6](https://github.com/Team-silvortex/cyanrex-lab/issues/6),
is a pure intent contract, **not an issued grant or cross-user workflow**. The existing
[private Review commands](session-review-commands.md) remain owner-private and unchanged.
The intended workflow is two independent people sharing a precise work version, recording an
independently attributed Review and explicitly accepting that version. Code, teaching roles and
a Run are not prerequisites; a manual Task may have no payload or domain definition.

## Contract

`TaskReviewDelegationIntent` in `engine/src/models/collaboration/review_delegation.rs` records:

- Version 1 and an exact Workspace-qualified Task reference/revision.
- Distinct owner/reviewer principals and account incarnations (`ReviewParticipantRef`), not
  file-download grants or credentials. Same-principal/different-account and same-account/different-principal claims fail.
- Zero to 32 ordered exact Artifact revision/digest pins. Zero permits payload-free work;
  repeated Artifact IDs fail even with different revisions. Equal bytes under distinct IDs do not merge ownership.
- An exact namespaced policy/version, not an installed policy or acceptance verdict.
- Mandatory `not_before`/`expires_at` UTC Unix seconds: half-open, at most seven days, bounded
  to year 9999. `contains(now)` compares supplied data only, not a clock.

Principals must name the Task's Authority and every Artifact its Workspace. These are structural
checks, not proof of human identity, active accounts, membership, ownership or available bytes.
The bounded `from_json` entry accepts at most 32 KiB and named objects at every record layer.
Missing/null/duplicate/unknown fields, unsupported versions, positional arrays, floating refs,
invalid IDs/digests/revisions and oversized lists fail with a fixed sanitized error.
Generic serde callers own their total input-byte and error-reporting limits.

`describes_task_snapshot` compares only the supplied reference, revision, owner principal and
complete ordered inputs. It does not authenticate account incarnations, enforce Task status,
read bytes, check revocation or produce a reusable permission. A match plus an in-window intent
cannot authorize a read or Review.

## R1d owner preflight

On Unix, a trusted host can call `DurableAuthSource::review_delegation_preflight_workspace`
with the Workspace, explicit R1b SQL origins, a retained Artifact workspace, the exact review
policy version and an optional Task definition catalogue. With a catalogue, the complete Task
definition must match. Manual mode requires a Task without a definition.

`preflight_session_review_delegation` checks the proposed intent under the owner's current
Session in one Source transaction. It checks both human accounts, their exact principal bindings
and active memberships. The reviewer can be offline. No teaching role, code or Run is required.

- The current owned Task must match the revision and every input in the original order.
  Even a title change that advances the revision requires a new intent.
- Schema 2 supports binary attachments. Only an empty manual schema-2 Task may omit both
  the Artifact origin and workspace. Schema 3 also checks the text manifest and text encoding.
- The command checks the configured root even for an empty payload. It locks artifacts in a
  stable order and verifies the owner's exact revisions and actual bytes. A newer head can
  coexist with an intact pinned revision. It cannot replace that revision.
- Before success, the command rechecks the Task, SQL origins, reviewer, configured root and
  owner authority. A final database clock sample covers both Session and intent expiry.

Success returns only `Ok(())` after commit. There is no ledger lookup, grant, body, reusable
receipt or change to the work. This observation cannot establish whether a delegation is active
or revoked. Issuance must repeat the checks inside its own transaction and bind the original
Source and root across commands.

## Runtime boundaries

The separate [R1a/R1b/R1c ledger](review-delegation-store.md) stores trusted metadata,
history and optional SQL origins. Owners can inspect and revoke those records. [R1e](review-delegation-store.md)
uses a separate Session-only ledger for authenticated issuance. R0 remains pure. [R2a](review-delegation-store.md)
checks the named reviewer's current Session and the original delegation on each shared read.
[R2b](review-delegation-store.md) requires the owner to invite an independent opinion explicitly.
Only the named reviewer can submit one response. The owner can inspect the current opinion.
[R3](review-delegation-store.md) separately records an explicit owner decision for an approved version.
In 0.7.5, [R4a](review-http.md) provides a standalone HTTP interface for one configured pair.
R4b1 checks eligibility on retained host storage without creating a delegation.

R0 performs no IO, clock sampling, identity allocation, Session checks, persistence, grant issue/
revoke, shared read, Review write or Task acceptance. It adds no SQL schema, HTTP/SDK/UI/host
connection, listener, federation or deployment permission.
Owner acceptance retains the original source transaction, fresh actor Session, both active
human accounts/incarnations and memberships, exact Task owner/revision, all Artifact ownership/
bytes and current grant/revocation checks through final confirmation. Shared reading, independently
attributed Review and owner acceptance are separate. Old private `Approved` opinions, copied grants
or matching metadata must not manufacture authority or an earlier receipt; unknown delivery is not rollback or retry permission.
In the [current network](current-capability-network.md), R0 alone grants nothing. WK07 requires explicit issuance.
WK09 and WK10 cover the human opinion and owner decision. Generic rule-based acceptance WK08 remains open.

## Focused checks

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_intent_tdd
node --test scripts/tests/reviewDelegationIntent.test.mjs
```

These select pure contract/structure regressions, not real Sessions, PostgreSQL grants, cross-user
byte access, shared Review, acceptance, browser or LAN deployment verification.

For R1d, run `cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_preflight_tdd`
and `node --test scripts/tests/sessionReviewDelegationPreflight.test.mjs`. The [testing guide](testing-guide.md)
lists the separate disposable PostgreSQL checks.
