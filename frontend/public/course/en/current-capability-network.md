# Current capability network and tensor context

[简体中文](../zh-CN/current-capability-network.md)

Reviewed **2026-12-07** against source **0.7.2**, base commit
`407ce4c4ed176b3f2dc4531bde5951b9b80bd0bc`, with a **working-tree overlay**.
At review time, the overlay included the then-uncommitted Runner job DTO/queue/executor and signature-clock follow-ups.
Version 0.7.3 includes this snapshot without changing its review date, source context, coordinates or scores.
The recorded working-tree context describes that review, not the current commit state; source inclusion
does not turn it into a fresh test run, published-artifact verification, remote CI result or deployment acceptance.

The [schema 2 inventory](../current-capability-network.json) is the machine-readable current map.
This guide explains its interpretation; it is not a second business-state store.
The [architecture map](architecture-map.md) owns source responsibilities and the
[platform network](platform-network.md) retains detailed component connections and historical stages.

## Relationship to the Space tensor-system paradigm

The [Space TS paradigm](https://chatgpt.com/space/page_f50918e58ea8819183fbebdc4a4d3bb1)
proposes the §20 project-local authority boundary used for this recalibration:
Cyanrex owns facts about its implementation, permissions, persistence and acceptance evidence.
The cross-project tensor system (TS) describes relationships and dependencies between projects;
it does not replace Cyanrex's authority checks or create another Task, identity or receipt store.

This is a **project-local projection**, not an amendment to the team-wide paradigm or product model.
TS dependency labels **E04**, **E05** and **E11** remain pending relationships here.
Their appearance does not establish a shared protocol, authorization delegation, supported adapter,
runtime connection or cross-product acceptance. Exact counterpart contracts require separate review.

The [Cyanrex design evolution](https://chatgpt.com/space/page_df9d171ac64c819198eda0399c8929ed)
supplies project design context, not proof that a proposed dependency or permission is implemented.

The long-term [next architecture](next-architecture.md) remains a proposal with dated comparisons.
Its historical implementation statements are not the current inventory and are not rewritten as passes.

## Six questions for each coordinate

The original architecture × function × implementation view remains useful, but needs context:

| Question | What must be recorded |
|---|---|
| Architecture | Which responsibility owns the capability, rather than its directory alone? |
| Function | Which bounded user or operator action does it support? |
| Implementation | Which current source entry and evidence establish that particular claim? |
| Plane | Teaching app, local editor, private host, explicit library, operator tool or unconnected target? |
| Actor | Human, teacher/student, operator, AI host, Runner worker or untrusted/paired peer? |
| Authority and persistence | Who authorizes this action; which facts survive and who owns their commit? |

These are sparse coordinates, not a requirement to manufacture every possible combination.
One implementation can occupy several contexts without transferring permissions between them.
An unimplemented boundary remains explicit; an absent observation is not a negative test result.

### Maturity is a vector, not an average

Keep **D / C / V / O** independent: implementation depth, connection, verification and operation.
A well-defined contract may be unconnected; a connected tool may lack deployed operational evidence.
The inventory's bounded scales and evidence records must be read together, not added into a percentage.

- **D** distinguishes design only, explicit contracts, functional implementation, and guarded implementation with regression source; it is not runtime authorization.
- **C** distinguishes a missing edge, explicit composition, and an existing product/tool connection.
- **V** describes the evidence actually reviewed; source or a test definition is not an executed pass.
- **O** is `null` where operational maturity has not been reassessed. Unknown is not zero or failure.

The current source-only projection uses D 0–3, C no higher than 2 and V no higher than 1; all O values remain `null`.
Evidence tags `D / I / R / A / X / F` belong to `evidence.kind`; in particular that `D` is not
the implementation-depth score `scores.D`. Neither tag names nor referenced history raise a score automatically.

This recalibration reviews source and structure. Its V entries do not claim newly executed module,
browser, SQL, TLS, kernel or deployment checks. Historical runs retain their dates and exact scopes.
Do not average child scores, infer an end-to-end pass from component passes, or count ignored tests as passes.

## Three distinct application paths

| Path | Actual connection | Boundary |
|---|---|---|
| Teaching application | Existing browser → AuthService/route guards → teaching, telemetry and execution | Legacy attempts/scripts are not automatically generic Tasks, Artifacts or Runs |
| Local Task editor | `/tasks/new` and `/editor` → Task-local controller → optional text → JSON download | Page memory; no server save or generic Task authority |
| Explicit private platform host | Linux loopback plain/TLS CLI → retained storage → dedicated Sessions/Task/text routes | Explicit configuration; not normal-app/SDK cutover, LAN hosting or migration |

The [normal AppState](../../engine/src/state.rs) and [normal router](../../engine/src/application.rs)
still compose the teaching Engine, including privileged Linux work. Exporting a generic store does not
mount it there. Teacher authority remains domain-local, including single-user deployment management.

The [private host](../../engine/src/bin/cyanrex-platform/serve_loopback/mod.rs) instead checks an
explicit low-privilege process and original provisioned storage before opening its loopback listener.
The [workspace router](../../engine/src/platform_http/workspace_router/mod.rs) composes Session,
private Task and selected text capabilities; task-bound publication is a separate opt-in.
TLS adds transport checks and Secure Cookies, not cross-owner sharing or a LAN deployment proof.

## Payload-neutral work facts

[TaskSnapshot](../../engine/src/models/collaboration/work.rs) has an optional definition and exact
Artifact inputs. Work need not contain code, use a domain evaluator or execute a Run.
[Frozen definitions](../../engine/src/services/task_catalog/definitions.rs) describe admitted metadata,
not package installation or permission to execute. The eBPF teaching pack remains a supported example,
not the platform's organizing center and not something removed by this recalibration.

[Artifacts](../../engine/src/services/artifact_store/mod.rs) retain immutable revisions and digests.
[Review records](../../engine/src/models/collaboration/review.rs) pin targets/evidence and distinguish
human opinions from rule results. A successful check does not accept a Task.
Task cancellation does not cancel a Runner job or authorize cleanup of external resources.

Current private resource commands derive the owner from the current Session inside the original
[transaction guard](../../engine/src/services/auth_service/durable_source/private_work/authority.rs).
Trusted direct stores accept trusted attribution; they are not public permission APIs.
The 2026-12-07 snapshot predates the [0.7.5 review router](review-http.md) for cross-user review and acceptance.

## The private browser save path is real, but narrow

The explicit Session shell can list/reopen owned Tasks, create an empty title-only manual Draft,
and separately replace a manifest against its expected revision. With both default-off UI/publication
flags, it can save fixed text slots or append one text after an explicit read.
One-reference removal is a separately reviewed PUT and leaves Artifact files intact.

The [save controller](../../engine/src/bin/cyanrex-platform/session_ui/task-edit.js) uses strict
Artifact POST/201 and Task PUT/200 receipts. Confirmed Artifact prefixes can survive a later failure;
the sequence is not a whole-draft transaction. Conflict, denial or uncertainty closes the attempt.
It supplies no blind retry, automatic adoption, compensating deletion or dropped-attempt recovery.

The [local Next controller](../../frontend/src/features/tasks/useTaskDraftController.ts) is a different
path: reviewed imports and controlled editing end in local JSON export. Its IDs are not server refs.
Existing scoped plain/prefix/isolated-TLS evidence does not establish late-ACK/BFCache handling,
Cookie-safe deployment, the normal Next/SDK save bridge or deployed-LAN acceptance.

## Three different meanings of Agent

| Capability | Current implementation | Not implied |
|---|---|---|
| Local semantic GUI Agent | [Lese draft adapter](../../frontend/src/features/tasks/draftAgent.ts): same-origin integrity-pinned WASM, registered title/add-text controls and revocable draft grant | Autonomous AI identity, server Task save or a complete platform semantic protocol |
| Host-owned AI tool bridge | [SDK bridge](../../sdk-js/src/agents/bridge.ts): explicitly selected tools, bounded batches and per-mutation approval | Model/provider transport, secret custody, durable delegation or autonomous participant |
| Signed compute worker | [Runner executor](../../engine/src/services/runner_agent_executor.rs): authenticated probe and compile-check jobs | AI planning, generic durable Run, remote kernel loading or sandbox proof |

Lese is therefore not wholly unimplemented: the local draft integration is present and narrowly scoped.
Changing the local draft or replacing/revoking its grant fences old effects; an already applied local
edit can remain. This is not rollback or a cross-client collaboration receipt.
The [editor guide](editor.md#use-lese-on-the-current-draft) documents that existing workflow.

## Connected and missing paths

Solid arrows show the private host path in the 2026-12-07 snapshot. Dotted arrows show gaps at that date.
This is a source topology sketch, not an execution trace or acceptance report.

```mermaid
flowchart LR
  UI[Opt-in Session shell] --> S[Current Session and original storage]
  S --> T[Owned manual Task]
  S --> A[Private text Artifact revision]
  A --> P[Separate expected-revision Task replacement]
  T --> P
  P -.-> G[Explicit sharing and reviewer grant]
  G -.-> R[Revision-bound participant Review]
  R -.-> AC[Explicit Task acceptance]
```

Private [human Review commands](../../engine/src/services/auth_service/durable_source/review_commands.rs)
apply only to the owner's content. Cross-user review requires its own explicit grant.
In 0.7.5 the standalone router connects **Task → explicit sharing/reviewer grant → revision Review → acceptance**
for two configured participants, including work without a Run or teaching roles.
The host can check eligibility separately or opt into the [combined router](review-http.md)
for sharing and review in the browser. The default host leaves these routes disabled.

## File delivery, federation and recovery stay separate

The [file distribution router](../../engine/src/platform_http/file_distribution/mod.rs) explicitly joins
current-recipient manifest/chunk commands. Controlled delivery can verify, assemble and save to a
host-selected destination; this does not mount file UI/SDK or attach a file to a Task.
Durable resume, desktop exchange and physical disk policy need their own contracts and evidence.

[Federation discovery](federation-discovery.md) produces unverified candidates and compatibility
observations; [local node identity](federation-node-identity.md) creates/reads local key material.
Remote proof → explicit pairing → scoped workspace grant → direct/traversal/relay transport remains
unconnected. A discovered endpoint, fingerprint or encrypted channel is not content authorization.
Self-hosted encrypted relay fallback is a target, not a current operational transport claim.

Outboxes, publication intents, journals and read-only observations are separate implemented helpers.
They do not establish generic durable business-event delivery, cursor replay, process-restart recovery,
multi-node agreement or a durable Run scheduler. Unknown delivery remains unknown; matching current
metadata does not recreate an earlier commit receipt. Recovery needs an explicit reviewed command.

## Current overlay and evidence discipline

**Version 0.7.4** adds [R0 exact-version review intents](review-delegation-intent.md).
The [R1a/R1b/R1c ledger](review-delegation-store.md) records intent history with optional SQL origin checks.
Owners can inspect and revoke their own records. [R1d preflight](review-delegation-intent.md) checks
participants, the current Task, the configured root and pinned bytes. The 0.7.5 R1e command adds owner issuance to an isolated ledger.
The [R2a reviewer read](review-delegation-store.md) opens only the delegated version in the engine. With an explicit [R2b invitation](review-delegation-store.md), the reviewer can submit one opinion for the owner to inspect. [R3](review-delegation-store.md) records the owner's explicit decision against the exact revision and current approval. [R4a](review-http.md) connects the commands to a standalone HTTP router for one configured pair. R4b1 adds an optional owner preflight on retained storage.
The 0.7.6 R4b2 router connects the two and adds an owner page for sharing, invitations and revocation.

In **0.7.7 (2026-12-12)**, R4b3 adds a [receipt page](review-http.md) where reviewers can submit an opinion and owners can accept an approved revision.
R4b4 and R4b5 let the reviewer find current shares in the inbox and the owner track each invitation through acceptance in the outbox. Opening a row checks the caller's Session and exact revision again.
R4b6 retains the fixed pair and lets hosts opt into a roster of up to eight reviewers. Only the owner can load available choices, share and track by recipient. Reviewers see their own inbox.
In 0.8.3, owners can revoke an individual share from the [outbox](review-http.md#owner-outbox). The [activity page](review-http.md#collaboration-activity) shows a timeline for each share on request. Only the owner sees acceptance and revocation records. Optional [threads](review-http.md#conversation-threads) preserve read status separately for each participant.
Hosts that enable [two-way text](review-http.md#two-way-text-messages) also provide [Conversations](review-http.md#conversations-and-message-history) for active received and sent shares.
The current list page or conversation updates while visible and still supports manual refresh. History loads 20 messages at a time, up to 100 per share. Server push and default host integration remain open.

On the combined router, `with_thread_messages` also enables the [Message center](review-http.md#message-center)
at `/platform/reviews/messages`. The sharing and receipt pages link to it. Opening it loads no
personal data. Choose Received or Sent and, for sent shares in roster mode, select one reviewer.
The unread filter counts each unread conversation on the current page once. A manual
search reads summaries on up to three more pages, stopping at the first page with
unread activity. The result covers only the pages checked. Share permissions stay the same.

The native Linux library separately supports [read-only sync between paired devices](review-http.md#read-only-message-sync-between-paired-devices).
A participant's second device can pull both sides of one conversation. The source checks the local
Session and share on every page. There is no browser integration or cross-authority account grant.
The in-memory TLS fixture does not cover a physical network. Snapshot scores stay unchanged.

In 0.7.8, a separate [event outbox](review-delegation-store.md#delegation-events) lets owners pull committed issue and revoke events. The snapshot scores stay unchanged.

At the time of the snapshot, the [job model](../../engine/src/models/runner_job.rs),
[queue](../../engine/src/services/runner_job_queue.rs) and executor changes were uncommitted. They use owned UTC values
without adding scheduling or changing existing expiry, retention and process budgets.
The separate [signature verifier](../../engine/src/services/runner_agent_authenticator.rs) and
[client](../../engine/src/services/runner_agent_client.rs) preserve raw timestamp/HMAC text and nonce
policy while replacing native floor-second samples. This is not a new protocol or public clock input.
The 0.7.8 [timestamp tests](testing-guide.md#timestamp-compatibility) retain legacy results without depending on Chrono or its SQLx codec.

Evidence belongs to one coordinate, command and source scope. A source path demonstrates an entry,
not production mounting; a test definition demonstrates intended coverage, not a passing run.
Default gates, opt-in external-boundary fixtures, release artifacts and deployed operations remain
distinct. See the [testing guide](testing-guide.md) and [project status](project-status.md).

## Current coordinate reading view

`?` is unevaluated, not zero. Rows are capability families rather than every endpoint or failure case;
authority, persistence, evidence and next falsifiable gates live in the linked JSON. Mapped legacy IDs
preserve responsibility continuity, not old scores or equivalence of implementations.

<!-- current-network:start -->
| Coordinate | Capability | Plane | State | D/C/V/O |
|---|---|---|---|---|
| UI01 | Localized application shell and safe interaction | teaching-app | implemented | 2/2/1/? |
| UI02 | Local Task draft and Lese semantic guide | local-draft | implemented | 2/2/1/? |
| UI03 | Bounded payload import and local export | local-draft | implemented | 2/2/1/? |
| UI04 | Controlled payload editor and local language assistance | local-draft | implemented | 2/2/1/? |
| UI05 | External LSP and project workspace target | external-proposal | planned | 1/0/0/? |
| TA01 | Teaching authentication and instance authority | teaching-app | implemented | 2/2/1/? |
| TA02 | Classroom discovery and invitation join | teaching-app | implemented | 2/2/1/? |
| TA03 | eBPF teaching template, attempts and saved scripts | teaching-app | implemented | 2/2/1/? |
| ID01 | Neutral collaboration identities and resource contracts | internal-preparation | prepared | 2/1/1/? |
| ID02 | Identity, membership, policy and lifecycle audit | internal-preparation | prepared | 2/1/1/? |
| ID03 | Durable Session, account and current-authority commands | internal-preparation | prepared | 2/1/1/? |
| ID04 | Explicit provisioning and read-only reconciliation | operator-tool | implemented | 2/2/1/? |
| WK01 | Revision-fenced Task content and owner commands | internal-preparation | prepared | 2/1/1/? |
| WK02 | Immutable Artifacts and exact owned text publication | internal-preparation | prepared | 2/1/1/? |
| WK03 | Private human Review history and exact targets | internal-preparation | prepared | 2/1/1/? |
| WK04 | Draft planning, checkpoints and journaled publication | internal-preparation | prepared | 2/1/1/? |
| WK05 | Low-privilege retained platform host and native TLS | private-host | implemented | 2/2/1/? |
| WK06 | Private Task routes and opt-in Session UI saves | private-host | implemented | 2/2/1/? |
| WK07 | Cross-user sharing and delegated Review target | external-proposal | planned | 1/0/0/? |
| WK08 | Evidence-bound rule Review and generic Task acceptance | external-proposal | planned | 1/0/0/? |
| DM01 | Neutral domain definitions and typed teaching adapter | internal-preparation | prepared | 2/1/1/? |
| DM02 | Executable domain plugins and ecosystem adapters target | external-proposal | planned | 1/0/0/? |
| RN01 | Local compiler and privileged eBPF execution | teaching-app | implemented | 2/2/1/? |
| RN02 | Local capacity leases and process budgets | teaching-app | implemented | 2/2/1/? |
| RN03 | Signed compute-worker probe and compile protocol | operator-tool | implemented | 2/2/1/? |
| RN04 | Durable generic Runs and managed isolation target | external-proposal | planned | 1/0/0/? |
| FL01 | Large-file staging, upload intent and chunk journal | internal-preparation | prepared | 2/1/1/? |
| FL02 | Published files and independent sharing grants | internal-preparation | prepared | 2/1/1/? |
| FL03 | Authorized manifest and chunk HTTP distribution | internal-preparation | prepared | 2/1/1/? |
| FL04 | Controlled file client, assembly and selected save | internal-preparation | prepared | 2/1/1/? |
| FD01 | Untrusted discovery, compatibility and explicit diagnostics | operator-tool | implemented | 2/2/1/? |
| FD02 | Explicit local federation node identity | operator-tool | implemented | 2/2/1/? |
| FD03 | Remote key-possession proof target | external-proposal | planned | 1/0/0/? |
| FD04 | Explicit node pairing and revocation target | external-proposal | planned | 1/0/0/? |
| FD05 | Scoped federated workspace grant target | external-proposal | planned | 1/0/0/? |
| FD06 | Encrypted direct, traversal and self-hosted relay target | external-proposal | planned | 1/0/0/? |
| AI01 | Teacher-reviewed AI connection profiles | teaching-app | implemented | 2/2/1/? |
| AI02 | Explicit SDK AI tool-format and call bridge | internal-preparation | prepared | 2/1/1/? |
| AI03 | Autonomous semantic delegation target | external-proposal | planned | 1/0/0/? |
| OP01 | Startup, diagnostics and SSH package operations | operator-tool | implemented | 2/2/1/? |
| OP02 | Owner telemetry and bounded event recovery | teaching-app | implemented | 2/2/1/? |
| OP03 | Public API, SDK and declared module compatibility | teaching-app | implemented | 2/2/1/? |
| TM01 | Owned UTC compatibility and remaining dependency split | shared | implemented | 2/2/1/? |
| EV01 | Transactional resource outbox and delivery target | internal-preparation | prepared | 2/1/1/? |
<!-- current-network:end -->

## Maintaining the current projection

Run the inventory's read-only structural summary and its focused regression:

```bash
node scripts/check-current-capability-network.mjs
node --test scripts/tests/currentCapabilityNetwork.test.mjs
node frontend/scripts/sync-course-docs.mjs --check
```

Update the schema 2 inventory and both language sources when changing a connection or its authority,
persistence or validation boundary. Generate course mirrors from `docs/`; never author them separately.
Do not quietly promote a planned TS dependency into an implementation or a local fixture into deployment.

The [0.3.8 functional network](functional-network.md) and its [JSON](../functional-network.json), and
the [dated capability tensor](capability-maturity.md) with its
[0.5.4 inventory](../platform-capability-tensor.json), remain historical snapshots.
Their original counts, coordinates, scores, hashes and dated evidence are not refreshed by this map.
