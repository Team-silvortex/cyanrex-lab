# Exact-version reviewer delegation ledger

[简体中文](../zh-CN/review-delegation-store.md)

The **R1a/R1b/R1c** ledger in 0.7.4, under [proposal #6](https://github.com/Team-silvortex/cyanrex-lab/issues/6),
persists [R0 intents](review-delegation-intent.md) through a separately composed
`ReviewDelegationStore`. This is **trusted metadata, not authenticated sharing authority**.
The old private Review commands, teaching login and private host routes remain unchanged.
Code, a domain definition and a Run are not required; an empty-target Task intent is valid.

## Explicit construction and installation

`new(pool, scope, installation_id, namespace, max_delegations)` only freezes configuration.
The host explicitly selects one private namespace, a non-nil random-v4 installation UUID and
a quota of 1–256 records. Only `install_empty_namespace` creates the three dedicated tables;
it rejects occupied or partial namespaces and never repairs/adopts an existing installation.
The migration is not added to normal application startup or a live database installer.

The marker pins the Workspace, installation, quota, namespace OID and all relation OIDs.
Raw search_path must select only that namespace, including no hidden nonexistent extras or
temporary schema. Reads/writes reject changed identities, relation shapes and shadow tables.
Reopening requires the same explicit configuration; recreating similarly named tables is not recovery.

## Metadata operations

- `issue(id, intent)` records one new `ReviewDelegationId` at revision 1/`Issued`.
  Attribution is the exact owner account claimed by the intent, not an authenticated actor.
  Any repeated ID conflicts, even if the complete intent matches; there is no success replay.
- `get(id, owner)` returns owner-filtered metadata or absence. The exact principal and account
  incarnation filter is applied before decoding the selected payload. It is not a recipient read
  or proof that the supplied owner is currently authenticated.
- `revoke(id, owner, expected_revision)` allows only `1/Issued → 2/Revoked` for the exact
  recorded owner. Missing/foreign selectors return absence; stale/repeated transitions conflict.
  The entire intent remains immutable, including Task revision, ordered Artifact pins, policy,
  both account incarnations and validity. No reviewer account or content is required to remain
  available for revocation.

`StoredReviewDelegation` exposes only the confirmed metadata and owned UTC issue/revoke times.
Whole database Unix seconds are guarded before integer conversion. The store neither enforces
monotonic clock ordering nor fabricates a clamped time: revision/history establish lifecycle order.
It neither enforces the intent's current validity nor consults Sessions, accounts, memberships,
Task/Artifact business rows, bytes or policy implementations. Even expired intents are metadata, and expired/revoked records
retain quota. `Issued` is not `authorized`, and no public record is a reusable capability.

## Atomic history and confirmation

Every mutation updates the head and appends its immutable change in the same transaction.
Complete selected history, canonical bounded intent bytes, exact scalar pins and a fingerprint
are verified, along with the expected whole-ledger delta, including orphan/excess history.
Writers take the same fixed fence directly, not a read lock followed by an upgrade. Quota checks
use fresh reads after writer waits and do not override a read-only transaction policy.
Borrowed writers/final verification require `READ COMMITTED` and reject snapshot isolation without
changing it; waiting on a fence cannot refresh an already captured repeatable-read snapshot.
Deferred work is flushed, original schema/record/ledger pins are rechecked and synchronous commit
is restored before requesting COMMIT. Only a confirmed COMMIT returns success metadata.

A trigger fault, replacement relation, suppressed write or unconfirmed commit is not success.
Timeout, cancellation or lost acknowledgement does not prove rollback or authorize retry,
adoption, deletion or repair. The change table is atomic history, **not a delivery outbox or
durable business-event delivery service**. Borrowed pending mutations retain their original pins;
the eventual composing caller owns authority, deferred flush, final checks and commit.

## R1b: explicit SQL metadata origins

`new_with_sql_origins(..., origins)` selects a separate fresh schema 2 ledger. Its immutable marker
stores the complete canonical `ReviewDelegationSqlOrigins` declaration; schema 1 and schema 2 handles
reject each other's formats. There is no upgrade or first-read adoption of old intent records.

The trusted host supplies `ReviewSqlDatabaseOrigin` (PostgreSQL system identifier, database OID and
owner OID), `ReviewTaskSqlOrigin` (schema 2 or 3, namespace identity and all three relation identities),
and optionally `ReviewArtifactSqlOrigin` (schema 1, namespace identity and all four relation identities).
Each relation includes its owner. These pure constructors neither connect nor discover missing values.
An absent Artifact origin permits only empty-target intents; a declared Artifact origin is checked even
when the intent has no targets. The bound format retains the same metadata-only issue/get/revoke API.

Installation and issue verify the frozen declaration on the operation's original transaction before
writes and after deferred work. Fixed qualified relations are locked without executing a business-row
query; all declared identities are checked before reading schema markers. Marker scope/version/shape
and ordinary-table checks accompany the physical pins. The ledger search_path is preserved. Reading
the PostgreSQL system identifier requires its existing explicit permission; failure has no weaker
fallback or automatic grant. Every ledger operation checks the original database and declaration bytes.
Get/revoke do not require the original Task/Artifact namespaces to remain available, so content loss
cannot prevent recording revocation.

This binds SQL metadata origins only. It does not prove that a Task exists, its owner/revision matches,
its business schema is healthy, or Artifact bytes/root are available. Resource marker checks are
before/after observations, not row-locked authorization through COMMIT; future commands must retain
their own resource/authority guards. PostgreSQL physical coordinates are not a cryptographic identity
and can survive a deliberate physical cluster clone; the trusted endpoint and operator boundary remain.
Neither format authenticates the supplied participants or records current-Session issuance provenance.

## R1c: current-Session owner metadata management

`DurableAuthSource::review_delegation_metadata_workspace` freezes an explicit schema-2 configuration
without connecting, installing, issuing or adopting anything. It accepts no owner or manager field.
`get_session_review_delegation_metadata` and `revoke_session_review_delegation_metadata` derive the
exact owner Principal and account incarnation from the current Session and audited active Human
workspace membership. A teacher/manager role does not grant another owner's metadata access.

Both commands use the original Source-owned `READ COMMITTED` transaction. Reads hold a three-table
SHARE fence and retain the original schema and selected history (including absence) through final
verification. Revocation acquires its writer fence directly, flushes deferred work and verifies the
original pins and exact whole-ledger delta. Final Source/Session/membership checks and confirmed
COMMIT precede metadata disclosure, including missing/foreign results. Configured read-only policy
is never upgraded; timeout or a lost acknowledgement is not proof of rollback or permission to retry.

These commands authenticate only the current inspection/revocation, **not historical issuance**.
Expired intents remain inspectable metadata. Reviewer retirement or missing Task/Artifact resources
does not prevent an active owner from revoking a record; an inactive owner still cannot operate.
The host remains responsible for trusted Source pool routing: R1b does not bind an independent auth
Source installation or prevent a deliberate physical cluster clone. No authenticated issuance,
content read, reviewer permission, HTTP/SDK/UI mounting or acceptance is added.

## Not yet a Session grant

The separate [R1d owner preflight](review-delegation-intent.md) checks the proposed Task and
owned content using the configured SQL origins and retained root. It never opens this ledger.
Passing preflight cannot authenticate a stored claim or override a revocation.

TaskRef and ArtifactRef do not identify a database namespace or installation. A copied Task ID
and Workspace can exist in another separately installed resource store. This ledger's own
installation pin alone does not establish Task/Artifact origin. R1b separately fixes and verifies SQL
origins; a Session issue/shared-use adapter must still bind the original authenticated Source and
Artifact root, and check the selected Task and exact owned bytes in that same guarded transaction.

Future commands must retain the original Source transaction, current owner Session, both active
human accounts/incarnations and memberships, trusted Task/Artifact origins, exact Task revision,
all original content and current revocation checks through final confirmation. Revocation must
remain possible after reviewer retirement or content loss. Existing stored claims must not be
silently adopted as authenticated grants. No HTTP/SDK/UI/host or shared Review/acceptance edge is mounted.

## Focused verification

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_store_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-review-delegation-store.sh
node --test scripts/tests/reviewDelegationStore.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_sql_origin_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-review-delegation-sql-origin.sh
node --test scripts/tests/reviewDelegationSqlOrigin.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_metadata_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-metadata.sh
node --test scripts/tests/sessionReviewDelegationMetadata.test.mjs
```

The runners require an explicit disposable database and name every opt-in SQL case exactly.
R1b's synthetic administrator must create roles and an isolated database for the function-permission
denial case; it never revokes PUBLIC permissions in the supplied base database.
Default Cargo tests compile but ignore real SQL cases; inventory/CI wiring is not a passing
remote run. These ledger checks are not current-Session sharing, two-person Review, Task acceptance,
browser, artifact publication or LAN/deployment acceptance.
