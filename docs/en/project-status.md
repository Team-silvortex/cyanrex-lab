# Project status

Reviewed **2027-01-01**. Source baseline is **0.9.3**. The API compatibility baseline remains **0.3.0**. Fixed-slot Session-page saving requires both default-off publication/UI flags.

Cyanrex is a local-first **collaboration platform** that can be self-hosted. A Task can contain notes, configuration or code. Users can edit text without running it or requesting assessment. The existing eBPF teaching workflow remains supported.

- **Draft assembly and revision in 0.9.3.** [Assemble documents with Lese](editor.md#assemble-documents-with-lese) in the order you choose or make an index of names. Keep all originals. [Review a Lese edit](editor.md#revise-body-text-with-lese), take over, hand back or restore the previous body. [Model output](editor.md#process-one-item-with-a-model) appends by default. [OpenAI checks](ai-agent-integration.md#verification-and-references) covered appending and revising a Chinese reminder and a date proposal. A local model sometimes omitted the reminder text. An isolated PostgreSQL 16 check confirmed that commenting on revision two of the minutes created no acceptance.
- **Local library and review notes in 0.9.3.** The library and editor use Lese 0.5.3. [Organize a list](local-files.md#organize-the-list-with-lese) by type, display name or size, preview the order and restore it if needed. [Text review](editor.md#review-text-with-lese) locates to-dos and exact phrases in file previews or the editor. [Review notes](editor.md#take-review-notes) gather selected passages and a personal comment. Download the checked preview and confirm import in another draft. All three run on the page without a model.
- **Editing and reading in 0.9.2.** Canceling an input conversion keeps the selected text in [local drafts](editor.md) and file details. Check the name and note beside each selection when [exporting files](local-files.md). The reader keeps the selected language when following chapter links.
- **Comparing proposals in 0.9.2, verified locally.** When a third proposal appears or “copy” becomes “submission”, search [loaded messages](review-http.md#conversations-and-message-history) for two originals. Check the formal activity beside them and keep a separate reference outside the date preview. Posted messages survived reopening. The search, selections and unsent reply stayed private. First-time readers’ understanding of proposals, conditions and decisions is still untested.
- **Review in 0.9.1.** [Return to a discussion](review-http.md#conversations-and-message-history) from the formal activity on one share, find the first unread reply, compare two originals and return to an unsent draft. The date prototype can find two different dates for the same item in loaded messages. Follow a matching phrase to check a condition such as editorial sign-off and return to the same choice. Change the copy deadline while keeping the handwritten budget, layout and room dates intact. Adding or updating dates requires explicit action and never sends, marks read or submits a review. Interpreting free conversation, revising the original document and resuming after leaving remain [design goals](next-architecture.md).
- **Groups in 0.8.8.** [Create a work identity offline](work-groups.md) and use a separate host on one trusted Linux computer. Members can discuss work, deliver a saved revision and hand archives to a named successor. The host can read the group ledger.
- **Files in 0.8.8.** [A file-enabled review host](conversation-files.md) connects snapshots, private uploads, separate grants and confirmed downloads for an explicitly configured conversation pair. Local loopback tests cover upload and opt-in download resumption after restart.
- **Local library in 0.8.7.** [Local files](local-files.md) on the website supports one encrypted collection, offline restart, conflict detection and interrupted saves. Both editions support selective `.cyanrex` export and local file verification. Group delivery and remote retrieval remain separate work.
- **Delivery in 0.8.7.** [Deliver one local text](editor.md#deliver-one-local-text) appends one text to your own private draft on a self-hosted workspace. A check file lets you verify the original revision after losing a reply.
- **Review in 0.8.7.** On a [host using `--review-config`](platform-loopback-host.md#optional-invitations-and-reviews), a saved version can be [shared, discussed, reviewed and explicitly accepted](review-http.md#invite-someone-from-a-saved-version). An owner can revoke one invitation independently. The default workspace stays private.
- **Local editing in 0.8.6.** Sign-in and dashboard pages open a [local draft](editor.md#local-draft). Once prepared, its bookmark opens offline and the owner decides how to handle unconfirmed revisions. The [local coordinator](next-architecture.md#local-coordinator) manages only the personal copy and makes no cloud uploads.
- **Workspace in 0.8.5.** Open drafts or [preview a Lese plan](editor.md#use-lese-on-the-current-draft) directly. Grant access and start the action separately. Taking over preserves completed edits. Filters and operation details open on demand.
- **Messages in 0.8.4.** Open the [message center](review-http.md#message-center) or opt into [read-only sync for paired devices](review-http.md#read-only-message-sync-between-paired-devices) in the Linux library. Local drafts use [Lese 0.5.1](editor.md#use-lese-on-the-current-draft).
- **Activity in 0.8.3.** Track [share activity](review-http.md#collaboration-activity), revoke a share in the outbox and use optional [two-way messages](review-http.md#conversations-and-message-history) with personal unread markers, paged history and foreground updates.
- **Devices in 0.8.2.** Compare [nearby fingerprints](federation-node-identity.md#recognize-nearby-fingerprints) with local pairing records and reopen a remembered identity directory. Discovery still requires confirmation. On [Android](editor.md#android-phones-and-tablets), switch between touch input and Monaco and restore a downloaded draft.
- **Design goals.** [Group self-hosting](next-architecture.md#groups-run-their-own-collaboration-services) should work even if nobody has a Silvortex account. Individuals can opt into a [Cloud Twin](next-architecture.md#cloud-twins-and-replaceable-hosting-services), run their own hosting service or change providers. Cross-organization identities, delegated delivery and Cloud Twins still need separate acceptance tests.

The December 29 [sixth review of the schema 2 network](current-capability-network.md) checks each step against v0.9.0 and the local working tree. Version 0.9.1 includes the locally tested [group lookup and reading position controls](work-groups.md#find-earlier-minutes-in-discussion). The library, owner delivery, review, confirmed downloads and independent groups have local paths. Version 0.9.0 adds [cross-group sharing and receipt checks](work-groups.md#cross-group-sharing) to each group page. Two loopback hosts and a separate pair of isolated Linux guests exercised two-way sharing, local work during disconnection and receipt checks. An Android 14 phone also exercised the group page in Chrome with both hosts running on one Linux computer. A private LAN check with two physical Linux hosts, helper recovery and Cloud Twins remain open. The [0.7.2 snapshot](../capability-network-2026-12-07.json) retains its original [verification scope](testing-guide.md).

The mainline has an explicit low-privilege private Task host; the normal browser still edits local drafts.
The [federated direction](federation-discovery.md) includes F0/F1a–F1o in 0.6.8 and F1p/F1q in 0.7.8. Version 0.7.9 adds three opt-in Linux commands. Use `announce-lan` to announce, `presence-lan` for a final list of peers or `watch-lan` for live updates. The [F1u Linux desktop panel](federation-discovery.md#f1u-linux-desktop-panel) stays open between timed runs. Each run requires confirmation. Candidates remain unverified.
[Node identity](federation-node-identity.md) includes F2a local keys since 0.7.0. Source 0.8.0 includes F2b–F2f. F2b/F2c verify possession offline or on one dedicated TLS 1.3 connection. F2d lets both operators approve the same F2c round. F2e lets each side save its pairing, rotate keys and revoke peers offline. The F2f Linux command `cyanrex-pair` supports loopback rehearsal and one pairing on a selected private LAN. Operators exchange approval signatures manually. In 0.8.1, [F2g](federation-node-identity.md#f2g-desktop-pairing-and-key-management) adds LAN pairing and local key management to the desktop panel. Federated collaboration, traversal/relay transport, generic execution and deployed-LAN acceptance remain open.

## Current operating boundaries

Three application paths coexist. They are not interchangeable authentication or storage modes.

| Path | What works in source | Boundary |
|---|---|---|
| Teaching application | Existing browser authentication, classrooms, five labs, feedback, execution and teacher deployment management | Uses the existing AuthService and teaching storage; old attempts are not generic Tasks or Runs |
| Local Task editor | Optional text payload, controlled editors, reviewed import and local JSON export | Page-memory drafts; no generic server save, autosave or browser persistence |
| Explicit platform host | Linux plain/native-TLS loopback, limited Sessions/private Tasks, metadata saves and dual-flag fixed-slot body saving | Original provisioned storage; scoped plain SQL/browser check, no normal-app/SDK cutover or LAN listener |

Additional Rust stores, HTTP adapters, draft-publication helpers and file-delivery components require explicit composition; their existence does not mount them in the normal application. See the
[architecture map](architecture-map.md) for responsibilities and [platform network](platform-network.md) for missing edges.

### Teaching and deployment

Existing teaching remains teacher-authoritative. In single-user use, the user is also the teacher and manages deployment. Password/TOTP, Cookie Sessions, CSRF, student restrictions and invitation
onboarding belong to that existing instance authority.

Linux, WSL2 and Docker launch paths remain supported. SSH tooling manages explicitly selected, preinstalled packages; it is not automatic bare-host installation. Launcher targeting, health
observations, package-control checks and page-local deployment diagnostics are implemented.

The local Engine still combines control with privileged Linux execution. Shared-kernel limits do
not isolate students, and registration of a remote compiler worker does not grant remote eBPF loading.
Use the [security guide](security.md), [runtime reference](runtime-reference.md) and [testing guide](testing-guide.md) for current operating and validation requirements.
The [historical acceptance record](acceptance.md) preserves the 2026-09-09 checkpoint only.

### Local Task payload editing

`/tasks/new` and `/editor` share a local draft of 0–32 items. Each holds a file name, a language hint and up to 256 KiB of text. The eBPF workbench stays separate.
Confirmed imports check revisions and generations and append all files together. JSON size limits apply. Download a copy before leaving. Export does not save to a server.
**0.8.4.** [Plugin eligibility](task-draft-publication.md#plugin-os-compatibility) depends on the client.
The [text host](ai-agent-integration.md#use-your-own-model-for-text) accepts a dedicated key or an unkeyed local model. Appending a result requires review.

The 14 installed profiles preserve other valid language hints as plain text on import and export.
JS/TS and configured JSON/HTML/CSS providers offer browser-local assistance. There is no project filesystem
or external LSP transport for rust-analyzer, Pyright, clangd or other servers.

The 0.8.1 main web app and [Linux desktop panel](localization.md#linux-desktop-panel) support English, Simplified Chinese, Traditional Chinese (`zh-Hant`), Spanish, Japanese and Korean.
Course texts are available in English and Simplified Chinese. For missing Traditional Chinese texts the app tries Simplified Chinese first, then English, and identifies the displayed language.
See [Task editing](editor.md) and [local file import](local-text-file-import.md).

## Private platform host

Source 0.6.6 retains `cyanrex-platform serve-loopback` and `serve-loopback-tls`, verifying low-privilege identity, private format 3 input, the original catalog/five markers/Artifact root, without teaching AppState.

The 0.6.4 unbound text route remains enabled in both CLI modes; 0.6.5 adds one default-off Task-bound
route. Both use the same original retained storage binding:

| Method and path | Implemented command |
|---|---|
| POST `/platform/v1/session/login` | Bounded existing-account password/TOTP login and confirmed dedicated Cookie projection |
| GET `/platform/v1/session` | Fresh current-Session status |
| POST `/platform/v1/session/logout` | Exact-token logout; clear Cookie after confirmed success |
| GET `/platform/v1/task-index` | Bounded current-owner Task metadata page |
| GET `/platform/v1/tasks/{task_id}` | Reopen an owned Task, including empty or verified ordered text content |
| POST `/platform/v1/tasks` | Create an empty manual Draft using a strict version/Task-ID/title request |
| PUT `/platform/v1/tasks/{task_id}/content` | Replace a manual Draft manifest with an expected revision and existing exact owned text references |
| POST `/platform/v1/text-artifacts` | Create a private fixed-profile text Artifact; return only confirmed metadata |
| POST `/platform/v1/tasks/{task_id}/text-artifacts` | Explicit opt-in: publish against a complete owned manual-Draft baseline; do not update or attach to the Task |

The private index is metadata, not proof that every content file remains readable. Reopening checks
the exact referenced content rather than trusting the index. Creation requires neither payload nor
code. Replacement can change a title, labels, order or references; it publishes no new Artifact bytes.
Task status, catalogue creation, assessment and execution are not mounted by these commands.

Default CLI construction stays eight-route/seven-lane; old constructors stay seven-route/six-lane
without publication. Only `with_task_text_publication_capacities` or `--task-text-publication` opts into
nine routes/eight response-lifetime lanes. All eight capacities are checked before one original storage
Arc split. Strict HTTP pins the full Task/manifest; current ownership is rechecked before any new file work.
Each text connector has four actual workers (eight together); global admission is still 16 connections,
not 32 guaranteed requests. Pooled write/read and file-distribution routers remain separate.

Native TLS adds private certificate/key checks, exact IP SAN matching, bounded handshake work and
Secure Cookies. Optional service notifications report verified Ready and pre-drain Stopping.
Neither mode supplies DNS/LAN hosting, an installed service, automatic restart, a proxy backend or
a complete browser Task workflow. Plain loopback availability alone is not a Cookie-safe deployment plan.

Introduced in 0.6.4, `--session-ui` remains off by default. The 0.8.1 panel offers six languages using thirteen fixed assets.
Dedicated Sessions support explicit 20-entry private pages and inert text/empty-payload reopening. Strict scope/revision/pins/hash checks use 128 KiB index/50 MiB content wire, 16,384 frames and 32 × 256 KiB decoded limits. A manual draft's title or display label can change without changing pins, order, bytes or count.
One 64 KiB PUT requires a strict HTTP 200 metadata ACK (128 KiB/4,096 frames). Save and leave dialogs default to Cancel.
Ten seconds bounds waiting, not parsing/server work. Denial/context changes/pagehide clear private DOM
and quarantine local work without cross-Session restore/replay; explicit discard is required to continue.
Both publication/UI flags enable the 0.6.6 fixed-slot body editor: ordered publication uses the original
full baseline; strict 201 confirms original-title Artifacts, then original-revision PUT/strict 200 confirms
title/labels/new refs. Metadata-only changes use one PUT/no POST. CRLF, unchanged prefixes/suffixes and
32 × 256 KiB/8 MiB limits remain exact. Closed plans preserve prefixes without retry/adoption/deletion/restoration.
Plain save, 503/401-prefix and isolated Session/body TLS checks passed; host-account legacy NSS refuses.

**0.6.9:** [empty Task creation](platform-task-create-connection.md) is title-only; strict 201 is metadata, not a fresh read.
After an explicit GET, the dual-flag page can [add one text](platform-text-artifact-connection.md), retaining nonempty old pins: one POST 201, then one PUT 200.
Unknown attempts do not retry; local discard retains known workspace/owner comparisons, not rollback. Code/Run are not required.
Normal Next.js/SDK creation, broader payload management, Run, recovery and deployed-LAN acceptance remain separate.

**0.7.0 source:** [one-reference removal](platform-task-replace-connection.md#unreleased-remove-one-text-reference) is a separate reviewed PUT; it keeps Artifacts and requires an explicit GET before editing again.
For setup and exact contracts, see the [platform references](reference-index.md), [loopback guide](platform-loopback-host.md),
[TLS guide](platform-loopback-tls-host.md) and [replacement guide](platform-task-replace-connection.md).

## Collaboration foundations

### Identity and current authority

The separately composed backend has stable identities, audited membership/deployment policy,
durable Sessions, account lifecycle commands, explicit provisioning and read-only reconciliation.
Prepared authentication includes bounded password work, fixed Argon2 profiles and atomic per-account
OTP consumption.

Untrusted resource commands derive the owner from the current Session. Account incarnation,
audited active membership, original source/storage bindings and final fresh Session expiry remain
inside the command transaction. Trusted direct stores accept supplied owners but do not authenticate
them; they are not public permission APIs.

The explicit host does not replace teaching login or migrate existing users. New Workspace
ownership does not grant access to other owners' content or other instances' deployment controls.

### Tasks and domain definitions

Manual Tasks need no domain definition. Catalogue Tasks retain the complete exact frozen definition;
definitions and payload are separate choices. Provider-free metadata catalogues can combine bounded
domain/package versions and explicitly have both assessment bindings or neither.

Typed evaluation still requires its exact evidence-schema and policy pins. A definition lookup,
valid payload or successful Run does not approve a Task. Generic assignment, dependencies,
automatic rules and default host integration remain open. On the optional [receipt page](review-http.md), the owner can explicitly accept an approved revision.

### Artifacts and Review

Artifact storage supports private immutable revisions, digest-bound references and transactional
metadata/events. Generic pooled publication/read APIs remain separate from the retained host;
its independently selected text commands use the original storage binding instead.

[Retained text publication](platform-text-artifact-connection.md) began in 0.6.4; 0.6.5 adds a Task-bound
connector/strict POST and explicit host opt-in. Both use fixed text profiles and deferred exact-head
checks; publication itself does not update a Task. The dual-flag page separately confirms its PUT. Existing grants and
three Artifact INSERTs suffice; the Task-bound opt-in adds no grant or old-payload byte verification.

Task content storage atomically updates Task/manifest/outbox metadata. Existing text replacement
validates the complete old/new reference union, including removed content, around deferred writes.
It preserves immutable Artifact files and prior Review history.

Private Review keeps revisioned human opinions on exact Artifact targets and evidence.
Separate [delegated Review commands](review-delegation-store.md) support two people and explicit owner acceptance. Automatic assessment and AI review remain separate.
The fixed-slot page now has real 503/401-after-prefix evidence with exact retained files/SQL and no Task update.
Real lost/late-ACK/BFCache and Cookie-safe deployment remain separate; isolated TLS checks are not deployment acceptance.

### Draft publication and recovery

Internal import/planning, create-only publication steps, checkpoints, immutable intents, journaled
dispatch and read-only observation are implemented as distinct capabilities. Manual and catalogue
paths preserve their own definition, identity and outcome rules.

The [browser-side content-save attempt](task-draft-publication.md#unreleased-browser-side-existing-draft-save-attempt), extended in 0.6.6,
now has explicit `prepareTaskBoundContentSave`: freeze the complete original baseline, hash locally,
confirm original-title Artifacts, then separately replace with the edited title. The legacy planner stays compatible.
The page reuses four generated TS-to-JS mirrors and a strict raw-receipt bridge, not a handwritten planner.
Node 24.21 generation/runtime and 22.22 emitted ESM were checked; official SHA-256-verified 22.23.3 passed
six generator tests/`--check` with identical output. The plain save/conflict/revocation selector also passed
with Node 24.21/22.23.3, Chrome 156.0.8078.73, Playwright 1.57.0 and PG 16.15; no TLS/recovery acceptance follows.

These helpers do not create a whole-draft transaction. Confirmed prefixes can survive a failed later
step; metadata agreement is not a historical receipt. Reading an intent or checkpoint does not
reconstruct a dropped attempt, authorize retry or permit deletion based on absence.

### Large-file distribution

The file chain includes strict manifests, private exclusive staging, logical upload quotas, local
receipts, chunk journals, whole-byte verification and Published metadata. Current publisher and
independent exact-recipient grants gate authorized sharing and access.

Explicit manifest/chunk HTTP composition and controlled clients connect metadata, ordered chunks,
verified assembly and host-selected saving. Progress and cooperative cancellation are per-call
observations. Real Source/HTTPS fixtures exercise this chain with disposable native peers.

This remains separate from normal-app delivery and the loopback Task host. User-facing save dialogs,
SDK wiring, deployed-LAN distribution, durable resume/recovery, physical disk policy and desktop
peer transfer are not complete. Centralized distribution remains the first delivery target.
See [file distribution](large-file-distribution.md) and the [reference index](reference-index.md).

### Execution and integrations

The teaching runtime has local leases/quotas/timeouts and a signed Runner Agent protocol with
registration, jobs, probes and compile-only diagnostics. Runner Agents are compute workers, not AI
identities, general Task orchestration or remote kernel sandboxes.

The trusted host manages profiles, selected SDK adapters, secrets, approval and disclosure. [cyanrex-text](ai-agent-integration.md#use-your-own-model-for-text) submits one reviewed item to a chosen model.
In-conversation model access, autonomous delegation and an executable plugin runtime remain open.

Resource outboxes exist, but a generic durable business-event dispatcher, cursor replay,
multi-Engine coordination, durable Runs and reviewed partner integrations remain open.

## Security and compatibility rules

- Product version, API baseline and storage schemas evolve independently. The current version does
  not install a schema or certify a running deployment.
- Task schema 2 and content schema 3 require their own explicitly installed namespaces. Prepared
  authentication requires Source schema 2; existing incompatible formats are refused, not migrated.
- Retained operations verify original storage and current authority, without pool fallback or
  first-target adoption. Metadata matching does not prove physical or historical continuity.
- Mutation success requires confirmed COMMIT. Cancellation, timeout, disconnect or lost delivery
  can leave an unconfirmed outcome; none proves rollback or authorizes blind retry/compensation.
- Filesystem and SQL checks are not one atomic transaction, a hard process deadline or protection
  against the same Unix identity/root. Dispatched blocking work retains its real worker budget.
- Teacher authority in the teaching product is not universal private-content authority in the
  generic platform. TLS does not add sharing policy, tenant isolation or LAN acceptance.
- Existing teaching contracts and the public 0.3.0 API baseline remain compatible. Dedicated
  platform routes are not added to the generated public SDK/OpenAPI surface.
- Updating source dependencies does not patch already-running binaries, images or generated assets;
  operators must rebuild and redeploy the affected components.

These rules also constrain the next steps. Detailed threat boundaries belong in
[security](security.md); current implementation maturity is recorded in [capability maturity](capability-maturity.md),
without one whole-project completion percentage.

## Next Decision Points

The first three steps in the [proposed development order](development-order.md) cover offline restart, self-delivery and receipt recovery, then independent invitations, decisions and revocation with three sessions on one host. Version 0.8.8 adds local checks for [conversation files](conversation-files.md) and [self-managed groups](work-groups.md), including three-person discussion, exact version handover and restart. The group host can read the records. Physical devices, site data loss, switching devices, cross-node synchronization and joint recovery need separate checks.

**Reusable collaboration capabilities.** The 0.7.4 [R1a/R1b/R1c ledger](review-delegation-store.md) stores exact-version claims with optional SQL origins and Session owner metadata read/revoke. [R1d preflight](review-delegation-intent.md) checks an R0 intent against the participants, current Task, configured root and pinned bytes. The 0.7.5 R1e engine command lets owners issue a delegation in a separate ledger. The [R2a reviewer read](review-delegation-store.md) checks a separate Session before sharing the exact Task and pinned contents. With an explicit invitation, [R2b](review-delegation-store.md) records one independent human opinion for the owner to inspect. [R3](review-delegation-store.md) lets the original owner explicitly accept the exact revision on the basis of a current human approval. In 0.7.8, [fixed compatibility cases](testing-guide.md#timestamp-compatibility) replace the remaining Chrono test dependencies. The [delegation event outbox](review-delegation-store.md#delegation-events) adds explicit owner reads of committed issue and revoke events.
The optional [R4b2 router](review-http.md) in 0.7.6 handles sharing, invitations and revocation. In 0.7.7, R4b3–R4b6 add review and acceptance by receipt, an inbox and an outbox. The owner can choose one available reviewer at a time from up to eight configured by the host and track each recipient separately. With messaging enabled, verify replies, unread status and loss of access after revocation using two separate accounts.

- **Private saving.** Test late confirmation and uncertain delivery for private saves, including TLS, Cookie, Origin and client trust. Keep Artifact and Task outcomes separate. Preserve independent local Next drafts. Local IDs grant no permission.
- **Shared review.** Verify independent Sessions for an owner and two reviewers on a deployed host, including roster changes, mailbox isolation, private receipt handoff and uncertain delivery, without teaching roles or a Run.
- **Deployment.** Protected-LAN operation, distribution UI and desktop exchange each require explicit trust, credential, deployment and compatibility decisions. Loopback TLS covers the local machine only.

Automatic recovery and retry, storage migration, generic Run scheduling, AI delegation and executable plugins need separate design review.

## Verification and evidence

Verification is scoped by commit, command and boundary, not by the number of exported modules.

Read test coverage in three layers:

- Default gates cover their selected source, contracts, tooling and build checks; ignored cases are
  not passes.
- Explicit SQL/TLS runners exercise disposable external boundaries and only their enumerated cases.
- Browser fixtures with mocked Engine replies establish UI behavior, not actual server authorization
  or saved Task persistence. Real deployed acceptance needs its own path.

| Evidence entry | What it establishes |
|---|---|
| [0.6.3 release validation](../../reports/releases/0.6.3/README.md) | The dated `164d64a` source validation: full local default gate, 208 exact SQL cases and 35 mocked-backend browser cases; not later HEAD or deployed acceptance |
| [Testing guide](testing-guide.md) | Current default, opt-in SQL, browser, SDK, TLS and privileged selections, with their limits |
| [Security guide](security.md) | Current dependency floors and threat/permission boundaries; audits do not establish complete dependency safety |
| [Capability maturity](capability-maturity.md) | Dated architecture/function/implementation scores and missing edges; not an aggregate release gate |
| [Historical acceptance record](acceptance.md) | The 2026-09-09 checkpoint and its separate live kernel, network and distribution limits; not current acceptance |
| [Development history](development-history.md) and archives below | Original implementation evidence, including failures, ignored selections and then-current scope |

After the version commit, `ab2b292` updates the Rust TLS/certificate dependency floors without new
audit exceptions; `be94db9` updates Next.js to 15.5.28 and DOMPurify to 3.4.17, including the actual
Monaco embedded sanitizer. Their local regression evidence is separate from the published release.
For the sanitizer, the actual old 3.4.16 asset produced 20 failures in 33 cases; the regenerated
3.4.17 asset passed all 33, including the original ten. These opt-in component/browser fixtures
block external networking and do not establish Next.js exploitability or a deployed asset version.

The [earlier CI run](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/40689737062) and final gate passed only `f0b5048`.
Later 0.6.6 changes have local EOF/native-byte and isolated-TLS checks, not that remote coverage; the old unique CI cause is unknown.
Release artifacts/deployments need separate results; documentation is not another acceptance run.

### 2026-10-26 Unreleased Session-page validation

On the uncommitted working tree, locked default Cargo tests passed **1,451**, with **1,028 ignored**
and no warnings. The common/format gate passed **584** source/contract tests and its tooling checks.
The new route/CLI tests are included in that Cargo count, not additional passes.
Explicit real Chrome UI fixtures passed **12** with mock APIs; the real plain SQL/browser selector
passed separately, including the failed-logout/manual-check/explicit-confirmation path. Its OTP is
handed off only after the browser is ready, with no login retry. Existing plain/TLS host and text
publication regressions passed **22** exact SQL selectors. The adjacent pure content-save attempt
passed **36** units; this is not Task saving through the new page. Desktop/360px screenshots were
checked. At that 2026-10-26 checkpoint legacy NSS blocked TLS; [later isolated evidence](testing-guide.md#isolated-browser-tls-worker) is separate.
No CA/HOME/verification bypass was used, and CI wiring was not a remote pass. The owned PostgreSQL 18 fixture was stopped
and its 56 MiB generated data removed; logs/screenshots remain outside the repository. No version,
commit or push was made for this slice.

The same-day read-only Task follow-up passed 1,451 default Rust tests (1,029 ignored), 610 common
tests (including 20 pure read-contract units), 12 new and 12 original mocked-API browser cases,
the real plain Task and Session browser selectors, and 16 existing index/content SQL regressions.
The malformed-401/403-body active-state bug had a browser Red then Green; no old content survives denial.
Desktop/360px screenshots were checked; this is not Task saving or TLS-browser acceptance. The temporary database was stopped and its generated data removed.

## Development history

The [0.6.9 report](../../reports/releases/0.6.9/README.md) covers specific local checks only. The [changelog](../../CHANGELOG.md) details the 0.7.1–0.7.3 time migrations across teaching, authentication, Classroom and Runner. Versions 0.7.4–0.7.7 added [owner preflight](review-delegation-intent.md), [two-person review](review-http.md), invitations, revocation, receipts and mailboxes. Hosts may configure up to eight reviewers.

Archived status reports preserve the original versions, dates, hashes, failure counts and Unreleased labels. Later releases need their own verification.

| Archive | Original content |
|---|---|
| [Status snapshot](history/project-status-snapshot-0-6-3.md) | Former English lines 1–238: 0.6.3 inclusion note, older snapshots, capability tables and boundaries |
| [October 8–11 validation](history/project-status-validation-2026-10-08-11.md) | Former lines 239–1046: dated release and implementation records |
| [October 7 and earlier validation](history/project-status-validation-2026-10-07-and-earlier.md) | Former lines 1047–2000: earlier evidence and the then-current roadmap |

Use the [reference index](reference-index.md) for all topics and the [documentation index](README.md) for role-based guides. For current implementation details, follow the architecture and network guides.
