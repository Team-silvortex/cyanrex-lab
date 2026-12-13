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
adoption, deletion or repair. In schemas 1 and 2 the change table is atomic history,
**not a delivery outbox**. Borrowed pending mutations retain their original pins;
the eventual composing caller owns authority, deferred flush, final checks and commit.

## Delegation events

**0.7.8, Unix, schema 3.** An owner can pull committed issuance and revocation events through
`DurableAuthSource::read_session_review_delegation_outbox(token, workspace, acknowledged)`.
Use this engine API to process transitions. The [owner page](review-http.md#owner-outbox) lists
current invitations for a person and omits past transitions.

The original transaction appends an immutable change and verifies the event derived from that
row before commit. Rollback removes both the change and the event. A later pull checks the
original installation, current owner Session and account, participant configuration and history
again before returning a batch. Each event carries a stable 32-byte ID, delegation ID, revision,
state and recorded time. It conveys no content, credentials or permission to read the Task.
Existing schema 3 rows are readable without a migration. Opening a ledger sends nothing.

1. Start with an empty list to include historical events. Process up to eight events from
   `events()`, ordered by delegation ID then revision. Revocation leaves issuance visible.
   Events for different grants have no global commit order.
2. Save each ID durably **after** handling its event. Pass all saved IDs for that installation,
   owner and participant configuration on the next pull. If `has_more()` is true, continue
   with the updated set. An empty batch describes that observation only.
3. Account for repeated delivery after a crash or a lost response. A consumer can use the
   exact event ID as an idempotency key. A single highest ID can miss a later grant.

The caller owns acknowledgement storage. The reader rejects duplicate or unknown IDs, a
revocation acknowledged before issuance, or more than twice the configured delegation quota
(at most 512 IDs). Reconcile changes to the roster explicitly. The engine does not mark events
delivered, run a background publisher or recover the outcome of an uncertain write.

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

## R1e owner issuance (0.7.5)

An owner can now issue an exact-version delegation using the Rust engine on Unix. The reviewer
does not need an open Session during issuance. Reading requires a separate reviewer Session.
The separate [R1d preflight](review-delegation-intent.md) remains optional and grants no permission.

### Set up a dedicated ledger

1. Compose `review_delegation_preflight_workspace` with the expected Workspace, SQL origins,
   retained Artifact handle, versioned policy and optional definition catalog. Only a manual
   schema-2 Task without inputs may use a Task-only installation.
2. Call `review_delegation_issue_workspace` with a fresh random-v4 installation UUID, the
   dedicated namespace, quota and preflight workspace. The host selects the trusted Source.
   The command checks the actual configuration without reading or creating the ledger.
3. Retain `workspace.binding()` with the private installation settings. Call
   `install_session_review_delegation_ledger` once in an empty namespace. It installs schema 3.
   For ordinary reopening, reconstruct the same configuration and omit installation.

TaskRef and ArtifactRef alone cannot distinguish installations. Schema 3 keeps the SQL origins
and two SHA-256 digests. The first binds the Source namespace and fourteen Source and Registry
tables by name, OID and owner. The second binds the policy, ordered catalog metadata and the
optional retained root's path bytes, device, inode, owner, group and mode. A changed binding
cannot reopen the original ledger, even for an empty Task. A host must trust its configuration,
database endpoint, administrators and filesystem. These identifiers cannot exclude deliberate
cloning or identity reuse.

Legacy formats stay separate. The direct store commands cannot open schema 3. Head and history
copies have a 33-byte prefix binding their canonical R0 bytes to the installation, configuration,
delegation ID and original issue time. The JSON budget stays at 32 KiB. This detects copied
legacy claims and accidental mixing. It provides no cryptographic signature or delivery receipt.

### Issue, inspect and revoke

`issue_session_review_delegation(token, &workspace, id, intent)` runs in one Source-owned
`READ COMMITTED` transaction. It derives the owner from the current Session, locks the ledger
for writing and checks both active human accounts and memberships. It validates the exact owned
Task, ordered references, manifest when present and original bytes. Teacher or manager roles
cannot substitute for the owner. The database issue time must fall in the half-open intent window.

After both writes and deferred work, the command verifies the exact ledger delta and repeats
the work checks, including a comparison with the entire earlier snapshot and manifest.
A final database time sample covers both expiries. Only confirmed commit returns the record.
The command never edits the Task or creates a Review. Duplicate IDs conflict. After an unknown
commit outcome, an inspection can show current state but cannot recover a receipt. Do not replay.

Use `workspace.metadata()` with the existing Session owner inspection and revocation commands.
If content or reviewer access has been lost, call `review_delegation_metadata_workspace`
with the original declarations and apply `.with_session_binding(saved_binding)`. This path
checks the original database, Source and owner without opening Task storage or an Artifact root.
It remains available for expired delegations.

## R2a reviewer read (0.7.5)

Call `read_session_review_delegation(token, &workspace, id, expected_revision)` with the
reviewer's current Session and the host's original issuance workspace. The revision here is
the **delegation revision** (1 while issued). The ledger supplies the Task revision and ordered
Artifact references. The caller cannot select a different owner, Task or attachment.

For example, an owner shares a meeting agenda and later edits its attachment. The reviewer
can still see the pinned attachment as long as the Task revision stays the same. Saving a new
Task revision, even with only a title change, requires a new delegation. The owner may log out.
Both accounts must still be the same active human members of this Workspace.

- `Ok(Some(work))` returns the exact Task snapshot, optional content manifest and verified
  bodies in `task().input_refs` order. `inputs()` may be empty. It includes neither parent
  revisions nor account incarnations, Session information or delegation history.
- `Ok(None)` covers a missing or foreign delegation, an unexpected revision, revocation,
  expiry, an unavailable owner or a stale Task. No private Task or owner-metadata API gains
  reviewer access. Managers and teachers have no override.
- A failed Session check, inconsistent selected history, changed storage or configuration,
  missing or damaged bytes, timeout or unconfirmed commit returns an error without partial data.

The command filters by the exact reviewer and account in SQL before decoding metadata. In one
Source transaction it holds a shared ledger lock while checking the Task, original root and
content. If revocation holds the lock first, the reader sees the committed revocation. If the
reader holds it first, revocation waits for that read. The ledger observation, owner, original
installation, reviewer and both time windows are checked again before returning the committed
snapshot. Revocation blocks future reads and cannot recall bytes already delivered.

## R2b independent human review (0.7.5)

The owner chooses between sharing and requesting an opinion. Both commands use the same
installation, owner Session and exact work checks.

1. `issue_session_review_delegation(token, &workspace, id, intent)` grants read access only.
   `issue_session_review_invitation(token, &workspace, id, intent)` also invites one response.
   A new invitation needs a fresh ID. An existing share cannot be upgraded in place.
2. The named reviewer uses their own Session to call
   `submit_session_delegated_review(token, &workspace, id, expected_revision, edit)`.
   `HumanReviewEdit::new` accepts `Approved`, `ChangesRequested` or `Commented` with at most
   8,192 UTF-8 bytes of text. Only approval may omit the comment. The engine derives the
   reviewer, policy and targets from the authenticated delegation. It assigns a fresh Review ID,
   revision 1 and the database time. A manual Task with no attachments is a valid target.
3. The original owner uses `read_session_delegated_review(token, &workspace, id, expected_revision)`.
   Both commands take the **delegation revision**. `SessionDelegatedReview` keeps the delegation
   ID, exact Task reference and Task revision together with the human Review. No extra evidence
   or amendment is allowed. Approval leaves the Task and its history unchanged.

For example, an invited colleague can ask for changes to a meeting agenda. Even if the owner
signs out, the colleague can submit while both memberships and the delegation remain valid.
Saving a new agenda revision requires another invitation. Earlier opinions stay in storage.

In 0.7.5, schema 3 installs a fourth table, `collaboration_delegated_reviews`, in the
same empty namespace. Its physical identity is pinned. Older layouts are never adopted.
Each invitation binds the complete Task snapshot and optional manifest at issuance. The reviewer
read, opinion and acceptance commands recompute that digest, even when the revision and attachment
references still match. One row holds an open invitation or a single opinion. The digest detects
accidental substitutions. Database administrators remain trusted.

Each submission locks the ledger before the work, checks the original participants and content,
then flushes deferred changes and verifies the expected ledger delta, including other opinions.
It rechecks the work, both participants and expiration before confirming the commit. Only one
concurrent submission can succeed. A duplicate returns `AlreadySubmitted` without the old receipt.
Missing or read-only grants, unrelated actors, stale work, expiry and revocation yield `Ok(None)`
for otherwise valid callers. An unanswered invitation also yields `Ok(None)` on inspection.
A failed Session, inconsistent storage, failed post-write check or uncertain commit returns an
error. Never retry automatically. The owner can inspect only a current, valid opinion.

## R3 owner acceptance (0.7.5)

Only the original owner can accept a specific Task revision. A reviewer can approve it and
sign out. An approval alone leaves the decision open. Both people must still be active members
of the same Workspace when the owner acts.

1. Inspect the invited opinion with `read_session_delegated_review`. Display the exact work
   version, reviewer, policy and opinion before asking the owner to decide.
2. `SessionDelegatedReview::acceptance_request()` returns the selectors for a human approval.
   Comments and change requests yield no request. The request pins the delegation ID and
   revision, Task reference and revision, versioned policy and exact `ReviewRef`.
3. After explicit confirmation, call `accept_session_task_revision(token, &workspace, &request)`.
   The original owner can inspect the current decision with
   `read_session_task_acceptance(token, &workspace, &request)`.

A successful result contains the selected references, owner, reviewer and database time.
It excludes comments, private account incarnations and attachment bytes. Every command rechecks
the current Session, both participants, original invitation, work, verified bytes and approval.
Private opinions, cancelled Tasks, mismatched selectors, expired or revoked delegations and stale
versions do not qualify. A storage inconsistency or failed Session check returns an error.

The fifth table in the fresh schema 3 layout, `collaboration_task_acceptances`, stores one
decision per Task revision in that ledger. Its digest binds the original issuance, full Task
snapshot, optional manifest, approval and decision time. A write checks the entire ledger
after deferred changes and rechecks the exact work, approval and time windows before commit.
The decision leaves Task status, history, attachments and opinions unchanged.

For example, if two colleagues approve the same agenda version, the owner chooses which opinion
to rely on. Concurrent decisions have one winner. Another attempt returns `AlreadyAccepted`
without replaying a receipt. Inspection through the other invitation returns `Ok(None)`.
Saving a new version requires a new invitation, approval and decision. Withdrawal or expiry of
the original delegation hides the decision from the current lookup and preserves its historical
row. It does not reopen that same version for another decision. Never automatically retry an
unknown commit outcome.

## R4 HTTP, reviewer inbox and owner outbox

[R4a](review-http.md) exposes the commands to one configured pair. R4b1 checks eligibility
before sharing. R4b2 (0.7.6) combines both with the owner page. In 0.7.7 (2026-12-12),
R4b3 lets reviewers submit an opinion and owners accept an approved revision using the same receipt.

**R4b4 and R4b5, 0.7.7.** Only the explicitly combined router offers
`POST /platform/v1/reviews/inbox` for reviewers and `POST /platform/v1/reviews/outbox`
for owners. Each route fixes the caller's role. Both read the same ledger without
storing a second copy. Before paging, SQL filters by both participants' principal and account
IDs and keeps only unrevoked revision 1 grants within their validity windows. It orders
candidates by `issued_at DESC, delegation_id ASC`. Each request checks up to four
candidates and reads only the next ID to determine whether another page exists.

The Session command verifies the pinned work and rechecks the ledger. A final database
clock sample covers the Session and all validity windows. Stale Tasks are omitted without
pulling in later candidates, so even an empty page can have a `next_offset`. An integrity
error fails the whole request. A summary or manually supplied receipt grants no continuing
access. Opening a Task or reading an opinion checks authorization again.

Reviewers see whether an opinion was submitted. Owners see the verdict. For an approval,
the outbox uses the same acceptance check as the decision lookup, including the
delegation, exact opinion and verified Task snapshot. An acceptance based on a different
opinion never marks this entry as accepted. Default hosts and the SDK are unchanged.

### R4b6 reviewer roster (0.7.7)

The [combined HTTP router](review-http.md#choosing-a-reviewer-from-a-roster) can bind
one owner to 1–8 named reviewers. The host supplies each public principal and exact
account instance. Display labels stay in the host configuration. The ledger keeps the
same schema and quota across all pairs. Each preflight, share or invitation selects
one reviewer. Reading the roster grants no access and reserves no ledger capacity.

For `POST /platform/v1/reviews/reviewers`, one transaction authenticates the owner,
verifies the ledger binding and checks each configured account against the current
Workspace. It verifies the binding again and finishes the Session checks before commit.
The owner receives only available reviewers' public IDs and labels, in configuration
order. Reviewers cannot see the roster, another person's inbox or another person's opinion.

Each owner outbox page selects one reviewer before SQL paging. The inbox derives
the pair from the reviewer's Session. Removing someone from the configuration
blocks access through that router, including owner operations on their old receipts.
This does not revoke or delete a grant. To close future access, revoke the grant
while the pair is still configured. Reusing a principal with a new account instance
does not transfer the old grant.

If two reviewers approve the same revision, the owner chooses one specific approval.
Only that invitation appears as `accepted`. The other remains `approved` and cannot
supply a second decision. Revoking one invitation leaves the other grant independent.

### Conversation lists and message history

The combined router with [two-way text](review-http.md#two-way-text-messages) reads
personal markers, text and receipts from the existing 0026 and 0027 tables.
[Conversations and history](review-http.md#conversations-and-message-history) require
no further migration. Each read checks the Session, both participants and access to
the share. The `conversations` list includes only active shares, ordered by
`COALESCE(MAX(sent_at), issued_at) DESC, delegation_id ASC`. It omits text bodies.
Activity keeps its review-based ordering.

Each `message-page` response includes at most 20 message bodies. The store still checks
sequences, senders and message bindings across the whole conversation of up to 100
messages. A broken binding outside the page also fails the request. The read position
and first unread incoming sequence cover the whole conversation and remain private
to the caller. Fetching older or newer messages writes no receipt.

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
cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_issue_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-issue.sh
node --test scripts/tests/sessionReviewDelegationIssue.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --lib review_delegation_store
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-read.sh
node --test scripts/tests/sessionReviewDelegationRead.test.mjs
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-delegated-review.sh
node --test scripts/tests/sessionDelegatedReview.test.mjs
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-task-acceptance.sh
node --test scripts/tests/sessionTaskAcceptance.test.mjs
```

The runners require an explicit disposable database and name every opt-in SQL case exactly.
R1b's synthetic administrator must create roles and an isolated database for the function-permission
denial case; it never revokes PUBLIC permissions in the supplied base database.
Default Cargo tests compile but ignore real SQL cases; inventory/CI wiring is not a passing
remote run. These checks cover engine storage and commands. Browser, artifact publication
and LAN deployment require separate verification.

For HTTP, `bash scripts/test-platform-review-preflight.sh` selects 32 SQL cases,
including three each for rosters, [activity](review-http.md#collaboration-activity), [threads](review-http.md#conversation-threads) and [messages](review-http.md#two-way-text-messages).
Two more cases in that suite cover conversation order, roster isolation, message paging and off-page bindings.
One checks the message source and, on Linux, incremental reads between two paired devices over in-memory TLS.
`bash scripts/test-session-review-http.sh` selects
eight standalone cases. See the [testing guide](testing-guide.md) for prerequisites
and the separate Chrome fixtures.
