# Current architecture and change boundaries

The 0.7.1 and 0.7.2 time rows are historical. Runner signing and job clocks followed in 0.7.3. The last Chrono test dependency was removed in 0.7.8. See [TM01 and the current entry points](current-capability-network.md) for the v0.8.5 review.

**Source 0.6.8 includes F1j–o, reviewed 2026-11-13:** [federated nodes](federation-discovery.md) add explicit diagnostics, original-bound review, pure announcement/query analysis and response-byte preparation:
untrusted announcements → compatibility/policy selection → `UnverifiedPeerCandidate`, not identity proof, pairing or workspace authority. Teaching roles stay domain-local; Source and loopback boundaries stay unchanged.

The **0.6.2** [bound Session adapter](platform-session-connection.md), included **2026-10-16**, connects
`platform_host/session_connection.rs` to the shared private Session transaction helpers and an
explicit HTTP backend. Retained storage and fresh Source checks share each command transaction;
that query/logout capability has no pool fallback or issuer. Source **0.6.3** includes separate [bound login](platform-login-connection.md), [login HTTP](platform-login-http.md) and [shared Session router](platform-session-router.md) capabilities for limited issuance and Cookie projection; the explicit [loopback host](platform-loopback-host.md) adds the [private Task index](platform-task-index-connection.md), [read-only reopening](platform-task-content-connection.md), [empty manual Draft creation](platform-task-create-connection.md) and [expected-revision manifest replacement](platform-task-replace-connection.md), with optional [native TLS](platform-loopback-tls-host.md) and [service notifications](platform-host-notifications.md), not status writes, LAN deployment or browser raw-text/SDK saving.

Separate [format 3 diagnostics](platform-marker-expectation.md) bind complete catalog/five-marker declarations before row reads; the [expected-storage opener](platform-storage-open.md), included in **0.6.3**, returns retained bindings only after declared checks and close, without starting a host or migrating storage. Earlier implementation-stage labels retain their original scope and evidence.

Included in source **0.5.9**, API **0.3.0**, reviewed **2026-10-13**. This organization followed the 0.5.8 tag; inclusion changes no storage schema or mounting.

Cyanrex has one teaching application, a local payload editor and an explicitly composed backend. Source **0.6.4** includes [retained text publication and HTTP](platform-text-artifact-connection.md), explicitly enabled by plain/TLS CLI hosts; old workspace constructors remain seven-route/six-lane without publication, new composition is eight-route/seven-lane. Code and a Run are optional.
The default-off Session/Task shell also supports dual-flag fixed-slot body saving included in 0.6.6;
scoped plain/prefix/isolated-TLS checks are not normal-app/SDK, late-ACK/BFCache or LAN acceptance.
Module groups describe ownership; the live Engine still combines control with privileged Linux execution.

Read this map for responsibilities, [detailed architecture](architecture.md) for decisions, [current capability network](current-capability-network.md) for the source projection, [platform network](platform-network.md) for detailed edges and [capability maturity](capability-maturity.md) for dated scores. [Project status](project-status.md) and [testing guide](testing-guide.md) retain
their own progress and evidence scopes. There is no aggregate score. For groups, reviews and file transfers, see the [collaboration UI guide](architecture.md#collaboration-ui).

## Runtime wiring

The [local text-file importer](local-text-file-import.md) in 0.5.9 prepares reviewed batches in the UI. The Task contract stays independent of the editor and no server is involved.

The Engine starts at `engine/src/main.rs`. `engine/src/state.rs` constructs AppState and `engine/src/application.rs` builds routes.
Public, private and teacher guards remain in `engine/src/routes/`. Exporting a preparation module does not add it to this sequence.

| Path | Current connection | Separate boundary |
|---|---|---|
| [Local draft](editor.md#local-draft) (0.8.6) | Sign-in or dashboard → `/personal/draft.html` → [local coordinator](../../frontend/src/features/tasks/localDraft/coordinator.ts) → encrypted IndexedDB revisions | The worker supplies only the public editor. The passphrase unlocks the personal copy. Workspace sessions, [product entitlement and work identity](next-architecture.md#product-entitlement-and-work-identity) play no part in saving |
| Teaching application | Browser → existing AuthService/route guards → teaching, events, deployment and Runner services | No generic Task or Artifact is created by a lab run |
| Explicit collaboration backend | Trusted host → retained current-Session commands → private resource stores | No teaching AppState; loopback Session/Task/text capabilities are explicitly composed |
| Local payload editor | `/tasks/new`, compatible `/editor` → TaskDraftWorkspace with useTaskDraftController → controlled text editor → local JSON | Local IDs and language hints confer no server reference or execution authority |
| Explicit file delivery | Current exact file grant → Source manifest/chunk checks → supplied router → controlled client → selected saving | Real Source/HTTPS tests exist; normal-app/UI/SDK mounting is still absent |

Teacher authority manages the live teaching deployment, including single-user use. It does not grant generic access to another person's private Tasks, Artifacts, Reviews or recipient-granted bytes.
Live AuthService and the `DurableAuthSource`/retained helpers in `engine/src/services/auth_service/durable_source/` are distinct composition
paths, not two interchangeable login implementations.

## Ownership and dependency direction

| Responsibility | Source entry | Dependency rule |
|---|---|---|
| 0.7.2 native time | `engine/src/models/classroom.rs`, `engine/src/services/classroom.rs`, `engine/src/services/auth_service/durable_source/` | Owned invitation expiry retains TTL/per-entry checks/JSON/single use; prepared OTP retains floor-second windows/counter/binding/three-stage samples and separate DB Session/Instant clocks; no schema/discovery/public clock/authority expansion |
| 0.7.2 Runner time | `engine/src/models/runner.rs`, `engine/src/services/runner_manager.rs`, `engine/src/models/runner_agent.rs`, `engine/src/services/runner_agent_registry.rs` | Local display retains one native sample/full span/JSON/order while execution stays `Instant`-bounded; Agent serde/flatten times retain five native clock sites/full TTL and retention spans/strict offline and signed-age pruning; job/executor/signing clocks remain separate, with no schema/public clock/authority expansion |
| Shared contracts | `engine/src/models/collaboration/` | Exact identity/reference/Task/Artifact/Review/file values; decoding validates structure, not authority |
| Time compatibility | `engine/src/timestamp.rs` | Source 0.7.1 includes staged UTC values/grammars/spans/native clock for release tooling, UserScript, ArtifactRevision, ReviewRecord, TaskSnapshot/index/expected DTOs, EnvironmentReport and TeacherLearningOverview generation; prepared EventEnvelope uses values only, no now/default/service wiring; script/policy-audit/identity-audit/retirement and read-only reconciliation observation/cutoff use checked SQL time, resource TEXT JSON retains nanoseconds/raw leaps; Learning feedback/attempt/progress/activity keep guarded/fallible selected reads with owned native/SQL time; live telemetry Event/bounds/clocks keep JSON/CSV profiles, FIFO/SQL precision and checked decode errors without a prepared-event adapter; live teaching AuthService expiry/lockout/OTP preserves seven native samples and 12-hour Sessions, rejecting bad SQL expiry with token-only cache eviction; prepared Session/issuance/cleanup uses owned values with the original guarded fresh DB clock and InvalidRecord/private HTTP 503 policy; Rust APIs change, successful wire strings stay compatible; complete Chrono removal, prepared native OTP clocks, Classroom and Runner remain separate |
| Prepared discovery | `engine/src/services/federation_discovery/`, `engine/src/services/federation_mdns/`, `engine/src/bin/cyanrex-discovery/` | Pure claims/cache/wire; explicit Linux browser/CLI, unicast, probing, bounded retries and retained review have separate lifetimes; no Session, storage, key proof, publication permit or resource command |
| Definitions and pure content planning | `engine/src/services/task_catalog/definitions.rs`, `engine/src/services/task_content.rs`, `engine/src/services/task_draft_import/` | TaskDefinitionCatalog is frozen metadata; no evaluator, database, discovery or execution is required |
| Typed domain evaluation | `engine/src/services/task_catalog.rs`, `engine/src/domain_packs/ebpf_teaching/` | TaskCatalog<P> owns provider-bound evidence and assessment; the teaching pack stays outside neutral contracts |
| Current-Session commands | `engine/src/services/auth_service/durable_source/`, `engine/src/services/collaboration_identity_store/` | Derive exact current actor, audited membership and original pins; resource checks and final authority stay in the source-owned transaction |
| Resource persistence | `engine/src/services/task_store/`, `engine/src/services/artifact_store/`, `engine/src/services/review_store/`, `engine/src/services/review_delegation_store/` | Direct stores trust supplied owners. Session adapters borrow transactions for [owner metadata management](review-delegation-store.md) and separate [Task and content preflight](review-delegation-intent.md). The [standalone review router](review-http.md) connects issuance, shared reads, opinions and acceptance for one configured pair. `platform_host/review_connection.rs` binds the configured participants and preflight to the same installation. |
| HTTP projection | `engine/src/platform_http/`, `engine/src/platform_http/review/ui/` | The adapter validates requests and projects explicit commands without installing a schema or opening a listener. Only the separate login adapter delivers confirmed Session Cookies. The optional review router serves sharing, receipts, mailboxes and [activity](review-http.md#collaboration-activity). Hosts can enable personal read markers with migration 0026 and [two-way text](review-http.md#two-way-text-messages) with 0027 and the corresponding configuration. Hosts can keep a fixed pair or name up to eight reviewers. Only the owner can request the currently available choices. Each share has one recipient. Both lists filter by the two pinned accounts and recheck the Session and exact revision on open. |
| Local host interaction | `frontend/src/features/tasks/useTaskDraftController.ts`, `frontend/src/features/editor/`, `sdk-js/src/agents/` | Task-local controller owns payload/lifecycle; view renders/picks files; editor owns display/tools; SDK retains current Engine authority and host approval |

Neutral contracts and frozen definitions do not depend on teaching. Domain evidence is not ordinary Task payload: code, notes and configuration may all
be content without requiring assessment or a Run. Review records, rule outcomes and Task status
changes are distinct operations, not automatic transitions.

`prepared_resource_sql` shares private SQL setup and table checks, not policy decisions.
`legacy_workspace` is an offline permission preview, not live authentication or migration.
The broad durable_source directory owns account/Session source, transaction authorization and resource commands. Co-location does not authorize moving command transactions into a generic permission precheck.

## Platform preparation ownership

The **0.6.2** internal refactor, included **2026-10-16**, keeps the same public APIs and input formats:

- `engine/src/platform_origin.rs` owns the pure canonical Origin policy. Host configuration and
  HTTP configuration depend on it and map errors independently; pure host configuration does not
  depend on an HTTP adapter. The accepted Origin set is unchanged.
- `bin/cyanrex-platform/config/` owns strict input decoding and pure declaration construction.
  One private `Presence<T>` distinguishes omitted records from supplied records; explicit null,
  duplicate keys and positional arrays still fail. `storage_identity.rs` alone selects the valid
  version/declaration combinations into `StorageExpectation::{Current,Catalog,Markers}`. Two
  independently optional expectations, including the impossible both-present state, are removed.
- The CLI owns process/private-file/root gates, one runtime and exhaustive mode dispatch, then
  root/process rechecks after runtime teardown even on failure. `platform_host/storage_check.rs`
  owns the single attempt, total database deadline and explicit close after either inspection
  result; individual inspectors retain their SQL and snapshot ownership.

Formats 1/2 still inspect catalog and current markers in their two original read-only repeatable-read
transactions. Format 3 retains one declared-marker transaction checking all five original identities
before row reads. These diagnostics do not share a transaction wrapper with Session commands:
retained Session connections, command transactions, uncertain outcomes and close budgets differ.
No new running host, storage adoption, retry or public configuration mode is introduced.

## HTTP configuration and admission

Private `engine/src/platform_http/config.rs` now owns pure HTTP configuration rules: canonical
Origin first, then each capacity in **1–16**. Task, catalogue, index, text Artifact, Session,
manifest and chunk states delegate validation without sharing admission. File distribution
checks both capacities before its cached workspace, retaining the same error priority.

Each of the seven state families owns its Origin and `Arc<Semaphore>`; clones share slots and new states are independent. Defaults remain **4**, or **4/4** for
distribution. The helper creates no semaphore, reads no storage and sets no deadline. Bodies,
byte owners, Source workspaces and Session transactions retain their release/authorization
boundaries; no global HTTP budget, public configuration API or runtime mounting is added.

## Service navigation

`engine/src/services/mod.rs` preserves visibility/gates. F0/F1a stay pure; Linux browse/unicast/probe/retry/retained-review calls stay explicit, never at host startup.

| Index group | Main responsibility |
|---|---|
| Live instance services | Existing login, classroom/configuration and host management |
| Teaching and local execution | Teaching compatibility, learning/scripts, compilation and kernel runtime |
| Signed Runner Agent services | Authenticated compute protocol, inventory, execution and jobs; not AI identity |
| Event telemetry | Live EventBus and its private persistence/filter/policy helpers |
| Prepared identity and SQL support | Explicit registry, offline legacy preview and private storage mechanics |
| [Self-managed groups](work-groups.md) | `engine/src/models/collaboration/group.rs` defines requests. `engine/src/services/work_groups` checks membership and receipts. The opt-in `engine/src/bin/cyanrex-platform/groups` owns the locked directory and serves the loopback UI. The offline tool shares its credential module. |
| Prepared federation | Pure codec, cache and wire handling with opt-in Linux LAN discovery, bounded probes and retained review. In 0.8.0 the separate [node identity](federation-node-identity.md) library supports offline and TLS-bound proofs (F2b/F2c). F2d accepts mutual approval only after F2c. F2e stores local pairings and handles key rotation and revocation. F2f adds `cyanrex-pair` for a single pairing over loopback or a selected private LAN. The 0.8.1 F2g view in `desktop/lan/` runs `cyanrex-node` and `cyanrex-pair` on request. Discovery alone cannot start a pairing. Pairing grants no workspace access. |
| Prepared Task and content | Pure catalogue/content planning plus explicit Task/Artifact/Review/journal stores and standalone reviewer-delegation metadata ledger |
| Prepared file distribution | Stream/descriptor verification, upload/publication/grant ledgers, receiver and client |

`frontend/src/transport/privateRequest.ts` owns browser credentialed waiting and cancellation.
Feature modules retain response decoding and exact acknowledgements; transport is not a server
transaction. `sdk-js/src/generated/` follows the live OpenAPI surface, not every Rust export.
`sdk-js/src/agents/bridge.ts` adapts selected existing tools; provider transport, secrets and per-write
approval stay with the host. AI Agents and signed Runner Agents are different capabilities.

## File authority and resource ownership

File delivery has distinct boundaries rather than one general transfer permission:

1. Upload intent, private staged bytes, journal confirmation and Published metadata are separate
   states. A matching file or an Unknown result cannot be adopted as a successful receipt.
2. Publisher permission allows current publishing/sharing; an independent exact recipient grant
   controls manifest/chunk access. Teacher status or publisher revocation does not replace it.
3. Source metadata observation is not a reusable byte permit. Each chunk independently rechecks
   current authority around bounded private verification; no SQL lock spans the file work.
4. HTTP adapters project the Source result. `engine/src/platform_http/errors.rs` owns one private
   metadata-error mapping reused by manifest and chunk projection, retaining private 404 and
   dispatched/unconfirmed outcomes. Chunk-specific input/capacity errors remain separate.
5. Client transport, framed receiver, staging, assembly and selected saving retain their own proofs.
   `engine/src/services/file_chunk_client/` keeps its compatible name but already contains the whole
   controlled delivery chain; it is not limited to the single-chunk entry.

| Budget | Actual owner and release boundary |
|---|---|
| Metadata HTTP | Actual response body completion/drop, not just handler return |
| Binary HTTP and Source bytes | When projected over HTTP, the last original owner-retaining Bytes reference, including clones/slices |
| Client request/buffer/flow | Matching transport or actual work; already-dispatched file jobs retain their flow lease after waiter cancellation |
| Staging worker | Actual queued/running job, not observer lifetime |

Direct Source returns retain their own byte lease in SessionFileChunkRead. Metadata waiting with
no dispatched file job can release its flow lease on cancellation. These budgets are not interchangeable
or global memory/disk quotas. Combining them can cause early
release or self-blocking at capacity one. Cancelled stops the selected wait/continuation, not already
dispatched OS work. Progress closure and partial percentages do not prove a saved file or rollback.
See [real Source HTTPS](large-file-source-https.md) for combined execution evidence.

## Change boundaries

Small cleanup may share pure helpers, clarify ownership and remove exact projection duplication.
It must preserve state-family budgets, full-version matching, error priority, source transaction pins,
uncertain outcomes and old API names. The 2026-10-13 cleanup shared only file metadata error mapping.
Later work shared strict record presence and pure Origin policy while keeping runtime lifetimes separate.

Private `engine/src/platform_http/file_selectors.rs` now shares strict 512-byte raw query/decimal
mechanics; adapters retain six/seven fields, typed IDs/digests, trusted scope, geometry and distinct responses.
Further candidates are manual/catalogue target allocation and typed legacy teaching-evidence conversion;
their admission, fingerprints, assessment and transaction boundaries must remain separate.

The explicit low-privilege loopback host already composes limited Session issuance and declared storage.
Broader public/UI/SDK/LAN or federation composition needs a separately reviewed proposal and fresh
authorization/transport acceptance; existing exports or loopback tests cannot substitute. Recovery,
automatic retry/cleanup, desktop peer transfer and generic scheduling remain separate changes.

## Documentation ownership and build inputs

This map tracks current responsibilities. Detailed architecture records earlier decisions, the platform network links features and the tensor dates scores.
Release reports and execution logs preserve historical evidence. [Task/domain separation](task-domain-boundary.md), [AI host adapters](ai-agent-integration.md), [security](security.md) and [file distribution](large-file-distribution.md) define boundaries.

- The seven review SQL runners own case order and prerequisites. `scripts/lib/review-sql.sh` checks the full ignored list before running exact cases in order.
- Sync `docs/` to `frontend/public/course/` for frontend-only builds. Install rebuilds Monaco and verifies `frontend/scripts/monaco-assets.sha256` before publishing.
- Docker alone selects Next.js standalone output. The runner receives the server and traced dependencies, static chunks and `public/`.

## Validation on 2026 10 13

- Before organization, the five new structural guards had one pass and four failures for the
  missing grouping/navigation and incomplete adapter index. No production bug Red is claimed.
  The final focused architecture/adjacent suite passed **27** checks.
- All **25 platform HTTP unit tests** passed, including three new projection tests. Each metadata
  adapter checks **51** explicitly expected error variants; chunk-specific input/capacity/unavailable
  checks remain independent. Status, exact sanitized JSON and unconfirmed outcome are preserved.
- Fresh native regression passed **9 unique cases**: three existing Source, three combined real
  Source/HTTPS, and three existing controlled mock-TLS cases. These groups are not double-counted.
- Full backend/common gate passed **1,100 Rust tests**, **861 explicitly ignored**, **98 result
  groups** and **361 common checks**, with zero failures and zero Rust warnings.
- Hash checks preserved **479 unrelated engine source files**, **1,168 protected files**,
  **106 historical status blocks**, **58 old execution tails** and published release reports.
  Version/API, OpenAPI, dependencies, tensor scores and all pre-existing Source/HTTPS edits stayed intact.
- The owned socket-only temporary PostgreSQL was stopped and its exact data/socket directories
  removed (**40,228 KiB**); logs remain at `/tmp/cyanrex-architecture-WRV3tmc3`.

These are cleanup/regression results, not new frontend/SDK builds, deployed-LAN/kernel acceptance,
security audit, production mounting or release publication.

## Validation on 2026 10 16

- The five new architecture guards first failed for absent structure, then passed; this is not a
  production-bug Red. Three public-constructor Origin tests and the three-format/15-child CLI matrix
  passed before and after the refactor. New pure tests also cover strict presence and typed modes.
- The full backend/common gate passed **1,202 Rust tests**, **918 explicitly ignored**, **117 result
  groups** and **431 common checks**, with zero failures and zero Rust warnings.
- Fresh isolated PostgreSQL regression passed **41 unique cases** across nine adjacent runners.
  The separately rerun CLI matrix is not counted twice. All fixture databases/roles were reclaimed;
  the socket-only server was stopped and its owned data/socket directories removed (about **55 MiB**).
  Logs remain at `/tmp/cyanrex-host-architecture-mS4w8RRE`.
- Hash checks preserved **2,812 protected files**, including earlier pending work, CI, dependencies,
  version/API baselines and historical reports. Bilingual source/course documentation is synchronized.

This validates the internal preparation refactor, not a frontend/SDK rebuild, new host composition,
deployed-LAN acceptance, release or push.
