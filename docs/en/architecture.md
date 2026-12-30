# System Architecture

Source **0.6.6** includes explicit loopback/TLS hosting, limited Sessions, private Task commands,
retained/Task-bound text publication and a default-off shell for metadata and fixed-slot text saves.
Body saving requires both `--task-text-publication` and `--session-ui`; normal-app/SDK saving, LAN
hosting and migration remain absent. Scoped plain/prefix/isolated-TLS checks are not late-ACK/BFCache
or deployed acceptance. Earlier implementation-stage labels retain their original scope.

Included in 0.6.4, [retained text publication](platform-text-artifact-connection.md) adds a separate pool-free
create connector and POST adapter with original storage and deferred exact-head checks, explicitly
selected by both loopback CLI hosts without teaching AppState or browser/SDK saving.

0.6.5 adds a [Task-bound connector and strict HTTP adapter](platform-text-artifact-connection.md#unreleased-task-bound-publication-capability):
the current Session must own the complete manual-Draft baseline before any new file work.
Only the new workspace constructor or default-off `--task-text-publication` selects nine routes/eight
response lanes; default CLI remains eight/seven and old constructors seven/six. All eight capacities
are checked before one original storage Arc split. The two text connectors each retain four actual workers;
global network admission remains 16. Publication creates an Artifact, not a Task update; the 0.6.6 dual-flag page separately confirms its manifest PUT.

The [native HTTPS loopback mode](platform-loopback-tls-host.md) reuses that host's
startup, original storage and HTTP driver with explicit private TLS identity and handshake admission.
Client trust, Cookie-safe domain planning and deployed LAN/browser access remain separate.

Optional [service notifications](platform-host-notifications.md) add a trusted, explicit Unix-datagram
lifecycle channel after process checks, without installing supervision or changing Session authority.

Introduced after 0.6.2, the independent [Linux loopback Session host](platform-loopback-host.md)
now composes process/private-input gates, one original storage binding, three Session routes and
the [owner-private Task metadata index](platform-task-index-connection.md), [read-only content reopening](platform-task-content-connection.md)
and [empty manual Draft creation](platform-task-create-connection.md). Separate [Draft manifest replacement](platform-task-replace-connection.md)
updates titles or existing exact owned text references; code and Run remain optional. Retained text
publication makes the default CLI composition eight routes/seven independent response lanes over one
original storage Arc; old constructors stay seven-route/six-lane without publication. All seven capacities
are validated before splitting; global admission remains 16 connections and text actual-worker slots remain four.
It does not mount pooled Artifact reads, status writes, normal teaching AppState, LAN access or a proxy backend; fixed-slot body saving needs both explicit flags.

Start with the concise [current architecture map](architecture-map.md):
[runtime wiring](architecture-map.md#runtime-wiring), ownership and
[change boundaries](architecture-map.md#change-boundaries). This page retains the expanded
implementation decisions and dated follow-ups; they are not one combined deployment plan.

Source release **0.5.8** (**2026-10-13**) includes these follow-ups. Dated `Unreleased` labels retain
their original implementation stage, source versions and verification scope. Source inclusion does not
mount preparation APIs, connect browser saving, switch live authentication, migrate storage or validate
a running deployment.

The [ordered download](large-file-download-client.md), [manifest HTTP](large-file-manifest-http.md)
and [exact manifest client](large-file-manifest-client.md), selected saving, observation/cancellation
and paired distribution router are now included in 0.5.8; dated 0.5.7 evidence stays separate.

Cyanrex Lab is evolving from an eBPF teaching application into a self-hosted collaboration platform
for people, future AI participants and computing resources. Tasks and their content are the organizing
model; eBPF teaching is the first implemented domain, not a mandatory shape for every future task.
The deployment scope remains trusted workstations and protected LANs, not public multi-tenant hosting.

This document is the maintainer's source of truth for current composition, ownership and trust
boundaries. The platform direction is not a claim that the migration is complete: the live teaching
application, explicitly composed backend preparation, and local task-payload editor are separate paths.
AI participants, general task execution and multi-person platform review are not implemented.
For the target design see [next architecture](../zh-CN/next-architecture.md); for navigation across
implemented and missing links see the [platform network](platform-network.md), [project status](project-status.md)
and [testing guide](testing-guide.md).

### What is connected today

| Layer | Implemented behavior | Boundary still open |
|---|---|---|
| Live teaching application | Browser authentication, eBPF editing/check/run, learning records and teacher feedback, events, deployment operations | Still uses the existing AuthService, AppState and teaching stores; no generic Task HTTP workflow |
| Shared domain contract | Frozen definition metadata independent of provider-bound typed assessment; the teaching facade uses the built-in eBPF teaching pack | No dynamic provider loading, general scheduler or automatic typed-evidence adapter |
| Explicit backend preparation | Durable identity/Session commands and private Task, Artifact and Review operations, with database regression coverage | Not constructed by AppState, not exposed through public routes, not an existing-data migration |
| Local task-payload editor | A Task draft owns optional text items and 14 local language profiles; JSON import/export | No server Task/Artifact save, durable browser recovery, LSP process or execution |
| Target platform | Human/AI/compute collaboration, domain-independent workflows and isolated execution | Design direction only where no implemented boundary is stated |

Source release 0.5.0 includes C2-K through C2-N content preparation and local navigation/filename fixes.
The Session input, Review, catalogue and Draft replacement slices and local payload editor were included
in 0.4.9; C2-A through C2-F were first included in 0.4.8. Source inclusion is not deployment.
The detailed decision records retain their own dates and verification evidence; they are not a
statement that every described path is live.
Prepared authentication included in 0.5.1 now requires fresh source schema 2 and commits OTP consumption
with login/rotation. Schema 1 is rejected unchanged; this does not migrate or replace live AuthService.

### AI Agent host integration in 0.5.3

The [AI integration layer](ai-agent-integration.md) adds teacher-managed connection metadata in Settings
and an explicit SDK tool bridge over reviewed existing operations. Provider transport and secrets stay
with the host; write tools require per-call trusted approval and still use the current Engine session.
This is not the signed Runner protocol, autonomous participants or general Task orchestration.

### Cross-platform clients and plugins

Cyanrex targets cross-platform collaboration. Check compatibility and authorization where each operation runs.

| Operation | Location | Constraint |
|---|---|---|
| Edit a local draft, browse the catalog, convert existing lessons or reports | Browser | Portable text operations need no Linux host |
| [Third-party mappings](task-draft-publication.md#plugin-os-compatibility) | Browser | Check manifest and current environment, then require a separate grant. Unknown systems disable restricted plugins |
| [Model processing](ai-agent-integration.md#use-your-own-model-for-text) | Independent Node.js host | Operator selects provider, model and key reference. Review the result again in the browser |
| Linux kernel functionality | Managed runtime | The actual host and its existing policies govern access. Client OS hints grant nothing |

Different workflows can reuse the eBPF template type, input limit and event labels. The teaching pack owns
specific lesson templates, lab identities and assessment rules. Native packages and real-device acceptance
are tracked separately from this division of responsibilities.

## 1. System Context

The following topology is the running teaching application, not the target platform deployment.

```mermaid
flowchart LR
    U["Student / Teacher (teaching + deployment)"] -->|HTTP + WebSocket| F["Next.js frontend"]
    F -->|Cookie-authenticated API| E["Rust / Axum Engine"]
    E -->|users, sessions, scripts, events| P[(PostgreSQL)]
    E -->|clang and bpftool| T["Linux toolchain"]
    E -->|Aya or bpftool| K["Linux kernel / eBPF"]
    K -->|ring buffer or trace log| E
    E -->|selected headers and fallback scripts| D["Instance data directory"]
```

The browser is a control interface; it never performs privileged kernel work itself. Control and
execution are not isolated services: the same Engine process owns authentication, authorization,
compilation, loading, attachment, event delivery and persistence. PostgreSQL stores durable application
data. The Linux toolchain and kernel form a privileged execution boundary, not a multi-student
security sandbox. Rust module separation and new permission models do not remove this process risk.

### Three paths during the transition

| Path | Current sequence | Not implied by this path |
|---|---|---|
| Teaching runtime | `/ebpf` → existing HTTP guards and AppState → Runner/loader → learning records and EventBus | A generic Task, Artifact, Review or durable Run is not created automatically |
| Backend preparation | Trusted explicit composition → DurableAuthSource and identity registry → private stores and atomic outboxes | No public API, startup installation, live auth replacement or event delivery service |
| Local payload editing | `/tasks/new` or `/editor` → TaskDraftWorkspace → selected text editor → local JSON export | Local IDs/revisions are not server references; no publish, replacement or execution request is sent |

Only the teaching rule path currently crosses into the shared TaskCatalog. The future browser save
adapter must bridge local content to Session-authorized Artifact publication and then Task input
replacement; the execution adapter must separately bridge a durable Task to a Run. Neither connection
can be inferred from the fact that their individual types or backend methods exist.

The 2026-10-08 Unreleased [catalogue follow-up](task-domain-boundary.md) separates the non-generic
`TaskDefinitionCatalog` from provider-bound `TaskCatalog<P>`. Frozen `Arc` metadata can configure
`TaskDraft::from_definitions` and `SessionCatalogTaskWorkspace::from_definitions` without an evaluator;
old constructors delegate compatibly. This changes neither exact-definition admission nor Session
transactions, and it does not grant typed evidence, assessment, execution or acceptance.

The **2026-10-11 multi-package follow-up, source 0.5.4, Unreleased** adds explicit
`TaskDefinitionCatalog::compose`: 1–256 trusted metadata handles become at most 256 flattened
definitions, with the same global bound for nested composition. Exact package/task versions and
disjoint same-package registrations coexist in input order; any duplicate complete reference fails,
even with identical metadata. The resulting frozen handle feeds the existing Task draft, schema 2
Session catalogue and schema 3 store/Session-content `from_definitions` paths. Typed evaluators stay
single-package and separate; no discovery, authority, schema or public/browser connection is added.

The separate **2026-10-11 assessment-binding follow-up, source 0.5.4, Unreleased** permits a definition
to carry both automatic-assessment pins or neither. Both JSON fields remain mandatory, with explicit
double null for absence; missing or half-bound fields fail closed. Bound and unbound definitions can
share the same frozen catalogue and existing schema 2/3 work paths. Unbound catalogue work still
stores `Some(TaskDefinition)`, not a manual Task. Full-definition equality rejects binding drift in
both directions, while typed-provider construction/dispatch and `TaskAssessment` still require both
pins. Internal Rust callers adapt to paired `Option` fields; existing bound JSON keeps its encoding,
but old binaries cannot read new double-null records. No schema number, migration, authorization,
HTTP/editor connection or Review/execution workflow changes.

[C2-K content metadata](task-content-manifest.md), included in 0.5.0, describes title, display labels and exact
Artifact pins independently from the local draft. Its pure verifier checks supplied snapshots only;
it is not persistence, current-Session authorization or the missing browser adapter.

[C2-L content storage](task-content-store.md), also included in 0.5.0, persists Task/manifest/outbox in a separate
schema 3 namespace. Its trusted handle does not expose the old schema 2 write paths; neither format
adopts the other. [C2-M](session-task-content.md) separately composes it with current-Session and
Artifact-text verification in one transaction; the live/browser connection remains absent.

The **2026-10-08 catalogue-content follow-up, source 0.5.4, Unreleased** adds explicit metadata-only
constructors to that store and a separate `SessionCatalogTaskContentWorkspace`. Exact definitions
and text manifests can now coexist without an evaluator: creation admits configured metadata, while
reads/edits/transitions reject full-definition drift. The same content executor checks old/new bytes,
current ownership and final authorization. Manual and catalogue handles reject each other's records;
schema 3 is unchanged. The HTTP and C2-P–W publication paths still use manual handles, with no implicit
promotion, rule execution or browser connection.

The independent **2026-10-11 Unreleased [metadata index](task-content-index.md)**, on source 0.5.5,
adds read-only `TaskContentIndexStore` and `SessionTaskContentIndexWorkspace` paths over schema 3.
Explicit `from_definitions` indexes manual and complete configured catalogue records without changing
the existing write/get mode policies. Bounded heads and lookahead retain strict record validation;
the Session path derives the owner and rechecks current authority before commit. No Artifact namespace,
file read, installation, HTTP/SDK/UI, write, migration or recovery path is added.

A separate **2026-10-11 Unreleased [index HTTP follow-up](task-content-index-http.md)** on source
0.5.5 adds an independently constructed `TaskContentIndexHttpState` and exact GET-only
`/platform/v1/task-index` projection over that existing Session command. Strict raw queries select
only position and size; trusted workspace configuration still selects scope and admission mode.
It reuses private headers and response-body-lifetime slots, without changing old collection/query
behavior, adding SQL or mounting the application, browser, OpenAPI or SDK.

[C2-N](task-content-http.md) adds a separately constructed HTTP router over the manual commands, with a
dedicated Session cookie, fixed trusted Origin and bounded request admission. It is not mounted in
`build_router` or advertised by the live OpenAPI/SDK. Login issuance, deployment composition, content
publication and browser saving remain separate; no legacy Session becomes platform authority.

The 2026-10-08 Unreleased C2-N follow-up adds a shared request/response budget to that explicit state:
four slots by default, trusted configuration from 1 to 16, shared by clones and separately built routers
using them. It rejects excess work before body/SQL processing and holds admitted slots through the
returned response body's completion or drop, not only handler return. This is not a process-wide
memory/worker limit; cancellation releases admission without proving rollback or stopping dispatched
blocking I/O. The adapter stays unmounted, and C2-M retains its existing authorization and deadline.

The separate [C2-X text Artifact router](text-artifact-http.md), included in source release 0.5.5, adapts existing Session
Artifact create/exact-read commands. Its 2 MiB wire limit and 256 KiB decoded-text limit do not change
C2-N's 64 KiB limit. A trusted caller may use the returned exact reference in a separate Task request;
neither router calls or automatically merges with the other, and their state budgets are additive.
This is an independent preparation-layer HTTP sequence, not an atomic draft save, browser connection,
Session issuer, journaled workflow or `AppState` integration.

The separate **2026-10-11 Unreleased [C2-Y catalogue-content router](catalog-task-content-http.md)**,
on source 0.5.4 outside the published tag, takes a typed `SessionCatalogTaskContentWorkspace` through
`CatalogTaskContentHttpState`. Its `/platform/v1/catalog-tasks` prefix adds an exact definition
reference to creation, not a client definition body or mode switch. Reads/edits/status preserve the
full configured metadata and existing old/new text/current-Session transaction checks; no provider
or assessment runs. The manual state and JSON stay unchanged. Both adapters share security,
64 KiB/two-second admission, response projection and response-body slot lifetime, while separately
constructed state-family budgets add. C2-Y remains unmounted and independent of C2-P–W, with no
Session issuer, automatic merge, migration, OpenAPI/SDK or browser-save connection.

The 0.5.3 [C2-O draft importer](task-draft-publication.md) adds pure whole-draft validation,
bounded publication values and binding of supplied exact `ArtifactContent` into the C2-K manifest.
Blank titles are rejected, checked local IDs/revisions are discarded, and extension language hints
remain inert. No publication, Session command, HTTP request or browser save is dispatched; matching
supplied bytes do not establish provenance, confirmed publication or current authority.

0.5.3 [C2-P](session-task-draft-publication.md) explicitly composes that plan with existing
Session-authorized Artifact publication and C2-M create-only Task commands. A caller-owned in-memory
attempt fixes IDs, source, workspace and Session fingerprint; each advance dispatches at most one
write. It records an unconfirmed step before waiting and retains confirmed progress if a later step
fails or is dropped. There is no whole-draft transaction, retry, cleanup, durable recovery, HTTP or
browser connection. Each underlying command retains its own authorization and commit boundary.

The independent **2026-10-11 Unreleased [C2-Z catalogue stepper](session-catalog-task-draft-publication.md)**,
on source 0.5.4 outside the published tag, prepares a separate opaque attempt from a typed catalogue
content workspace, exact definition reference and the unchanged C2-O plan. Preparation performs no I/O:
it checks token shape/source authority, freezes the full admitted definition, then allocates random
targets and digests. Each advance publishes one Artifact or finally creates one catalogue Draft;
confirmation requires the complete frozen `Some` definition, not only its reference. Confirmed
Artifact prefixes survive an uncertain step in caller-owned memory. Only two pure receipt/manifest
checks are shared with C2-P; its `None` matcher and C2-Q–W types/wire remain unchanged. The new attempt
cannot enter observation/checkpoint/journal/recovery paths, and adds no provider, HTTP, issuer,
OpenAPI/SDK/browser save, whole-draft transaction, retry, migration or deployment connection.

The independent **2026-10-11 Unreleased [C2-AA catalogue observation](session-catalog-task-draft-observation.md)**,
on the same source version outside the published tag, adds an immutable read branch to the surviving
C2-Z attempt. One existing Artifact or catalogue Task reader checks current Session authority and
compares the exact unknown target, full frozen `Some` definition and ordered bytes. Same-pin metadata
corruption remains a typed read error; valid later data can differ. A body-free result neither confirms
the earlier write nor changes the attempt, enables retry or connects old manual/journal/recovery types.

0.5.3 [C2-Q](session-task-draft-observation.md) observes only a C2-P attempt's unconfirmed target
through one existing current-Session Artifact or Task-content read. It returns a body-free comparison,
not a new confirmation, state transition or permission to retry. Task reads validate current referenced
bytes; an absent Task does not trigger an Artifact-namespace check. Separate observations have separate
read times, so invisibility does not prove rollback or whole-workspace health.

0.5.3 [C2-R](session-task-draft-checkpoint.md) adds a separate bounded metadata checkpoint codec.
C2-P can export its allocated targets and reported progress without text or authentication material;
parsing returns caller-supplied data, not an attempt, current authority or historical commit evidence.
The codec itself has no save, durable intent journal, read-on-import, resumption or retry connection to C2-Q.

0.5.3 [C2-S](session-task-draft-inspection.md) separately accepts a parsed checkpoint, explicit
trusted workspace and current Session for one existing Artifact or Task-content read. It compares
current metadata, not original bytes or caller provenance, and needs no surviving attempt. Parsing
still performs no read; C2-Q retains its original-attempt/fingerprint requirement. No result is adopted
as confirmation, recovery or retry permission, and no journal or storage-incarnation proof is added.

0.5.4 [C2-T](session-task-draft-intent.md) separately registers immutable intent metadata from
a real Ready/zero-confirmed attempt. A current-Session transaction binds the exact owner and account
generation in a fresh-only schema 1 journal with a configured installation UUID. Reading requires
the same owner and account generation but may use a new Session; it returns no restored attempt.
Source/registry/journal pins do not prove the original Task/Artifact storage incarnation, and neither
operation queries those targets. Existing C2-P writes do not require this record; the explicit C2-U
wrapper below separately supplies write-ahead steps and bound-identity gates.

0.5.4 [C2-U](session-task-draft-dispatch.md) consumes a pristine attempt into a caller-owned
journaled wrapper using an explicitly installed schema 2 journal; schema 1 is not upgraded. Each
advance first confirms an Unknown step in transaction A, then transaction B reauthorizes the exact
owner/account and nonce, updates the uncommitted marker before business validation, and creates one
Artifact or Task. Final read-only intent/prefix/pin checks and fresh authorization precede the shared
resource/marker COMMIT. Uncertainty stops the wrapper; dropping it does not create a restart or retry
path. The existing unjournaled C2-P API and all public/browser boundaries remain separate.

0.5.4 [C2-V](session-task-draft-journal-inspection.md) separately reads the schema-2 intent and
complete step prefix through a current Session with the same exact owner/account generation. The
source-owned transaction rechecks routing labels, pinned relations and fresh authority before returning
recorded committed counts and an optional Unknown target. It reads no resource or file, exposes no
nonce and does not mutate the Ready/zero-progress checkpoint. Missing or fully recorded results grant
no rollback proof, restored wrapper, retry, cleanup or public/browser connection.

0.5.4 [C2-W](session-task-draft-journal-observation.md) separately captures the same schema-2
journal through shared private mechanics, then reads one recorded target in that source-owned
transaction. The borrowed Artifact/C2-M reader checks actual content; final verification compares the
whole original intent, steps/nonces and first journal pins before fresh authorization and COMMIT.
It returns recorded status plus body-free metadata agreement, not a receipt or recovered authority.
C2-V remains journal-only; no business DML, new schema, retry or public/browser connection is added.

### Teacher authority and personal use

The teacher is the instance's teaching and deployment authority: classroom review, module/header
management, compiler settings, Runner Agent operations, and the management terminal use the same
teacher session. There is no separate administrator role to switch into. In personal use, the seeded
deployment account is already the teacher and can also perform the labs; no registration or classroom
mode switch is required. Authentication and consequential-action confirmations still apply.

The default username `admin` and `CYANREX_ADMIN_*` credential settings remain for existing deployments;
login/session responses now identify that account as `teacher`. Both configured teacher names and the
legacy administrator allowlist confer the same full authority. Public registration cannot claim those
reserved names or choose a role. The seeded deployment teacher cannot delete itself through the account
API. See the [teacher guide](teacher-guide.md) for provisioning, upgrade review and remaining limits.

Authority belongs to this Engine's server configuration, never a browser flag or a remote Agent's claim.
A personal teacher on a student-owned instance is not thereby a teacher on another classroom instance.
Teacher-owned control and trusted assessment remain the [LAN target](classroom-isolation.md); the
separate unprivileged control service and managed VM lifecycle are not implemented by this role change.

### Connection entry points (0.3.7)

Teacher deployment uses native `cyanrex-release ssh plan/apply` from the teacher workstation to a
pre-installed Linux offline package. Student entry uses a teacher-published `/join` link and the minimal
Engine `/.well-known/cyanrex-classroom` descriptor. Discovery is not authentication: teacher-issued
student-name-bound invitations, confirmed HTTPS origins, independent join protocol/capability checks,
and normal password/TOTP login are separate steps. `ClassroomService` owns optional configuration and
bounded ephemeral invitation digests; `AuthService` remains the account/session authority.

SSH credentials stay with the OS client, never in the Engine/browser. No new Runner or privileged
execution mode is created. Automatic multicast discovery, package upload, independent control service
and VM lifecycle remain pending. See [Classroom Connection](classroom-connection.md) for deployment,
version compatibility, enrollment failure semantics and limitations.

## 2. Repository Boundaries

| Path | Responsibility | Source of truth |
|---|---|---|
| `frontend/` | Next.js pages, UI state, editor integration, localization | Browser application |
| `engine/` | Axum API, application services, persistence, eBPF runtime | Server behavior |
| `docs/` | Bilingual platform, architecture, teaching and operations documentation | Maintained documentation source |
| `frontend/public/course/` | Build-time copy of `docs/` | Generated by `npm run sync:course` |
| `docker/` | Docker and distribution topology | Container deployment |
| `scripts/` | Launch, package, audit, quality, and benchmark automation | Operator workflows |
| `modules/` | Versioned module manifests, catalog entries, and protocol boundary | Module catalog contract |
| `sdk-js/` | Typed browser and Node.js client for the Engine HTTP API | Optional integration surface |

Direct child directories containing a valid v1 `module.json` are discovered when the Engine starts.
`ModuleManager` rejects malformed, oversized, duplicate, or directory-mismatched manifests and keeps
their start/stop control state in memory. Discovery never loads a library, launches a process, or
executes module-directory files.

The platform-specific source boundaries are more precise than the top-level directory names:

| Source area | Responsibility and dependency boundary |
|---|---|
| `engine/src/models/collaboration/` | Domain-neutral identity, exact references, Task/Artifact/Review contracts and business-event envelope; decoding is not authorization |
| `engine/src/services/task_catalog/definitions.rs` | Frozen definition registration, bounded explicit multi-package composition and exact lookup; no provider, discovery or permissions |
| `engine/src/services/task_catalog.rs` | Existing single-package metadata with typed assessment dispatch; no discovery, scheduling or permissions |
| `engine/src/domain_packs/ebpf_teaching/` | Lab definitions, source evidence and eBPF assessment rules; teaching assumptions stay here |
| `engine/src/services/learning_catalog.rs` | Compatibility facade from live teaching operations to the shared catalogue |
| `engine/src/services/collaboration_identity_store/` | Explicit identity binding, workspace membership, deployment policy and audit storage |
| `engine/src/services/auth_service/durable_source/` | Separate durable account/session source and transaction-owned command authorization |
| `engine/src/services/{task_store,artifact_store,review_store}/` | Explicit private work storage; direct APIs require a trusted caller, Session adapters provide authorization |
| `engine/src/services/prepared_resource_sql.rs` | Private shared namespace, transaction setup and ordinary-table checks for those stores; not a repository or authorization service |
| `engine/src/services/task_draft_import/` | Strict raw-draft parsing, publication values and supplied-content binding; no I/O, authority or save orchestration |
| `engine/src/services/auth_service/durable_source/draft_publication/` | Create-only steps, observation, checkpoint codec, inspection, intent registration/read and an opt-in journaled wrapper; resource/marker coupling stays inside source-owned Artifact/C2-M transactions |
| `engine/src/services/auth_service/durable_source/catalog_draft_publication/` | Separate opaque catalogue create steps and exact-target read-only observation; frozen complete definitions and existing Session commands, without manual checkpoint/journal conversion or retry |
| `engine/src/services/draft_intent_journal/` | Immutable intents plus separately installed schema 2 step markers; bound-identity publication is an explicit wrapper, not recovery or a gate on the old API |
| `frontend/src/features/tasks/` | Local draft ownership, payload revisions and import/export; not a durable Task store |
| `frontend/src/features/editor/` | Controlled text models and local language services; no task policy or execution authority |
| `frontend/src/transport/privateRequest.ts` | Shared credentialed fetch policy and browser waiting limits; feature modules retain response decoding and business confirmation |

The declarative `modules/` catalogue, a built-in TaskProvider, and a Runner Agent are three different
extension boundaries. Discovering a module does not install a provider; registering either does not
authorize code execution or create an AI participant.

## 3. Frontend Architecture

The frontend separates page composition, feature behavior and shared infrastructure:

```text
pages/                    Route-level screens and orchestration
src/components/           Shared visual and navigation components
src/features/learning/    Course sources, document parsing, chapters and learning history
src/features/personal/    Language selection and offline entry for local drafts and files
src/features/files/       Collections, local saves, original links and snapshot handoff
src/features/ebpf/        eBPF editor feature state and workflows
src/features/tasks/       Local task drafts and their optional text payloads
src/features/editor/      Controlled text-content editing and local language services
src/features/runner/      Runner Agent inventory and teacher deployment operations
src/features/settings/    Verified settings forms, requests, metrics polling and panels
src/transport/            Shared private request policy and browser cancellation/deadlines
src/config/               Runtime endpoints and product-level settings
src/i18n/                 Locale catalogs and language context
src/utils/                Pure analyzers, security helpers, and page-state helpers
```

Important rules:

- Route pages compose features and issue user-triggered requests; kernel logic stays in the Engine.
- `src/config/runtime.ts` is the only place that defines the default Engine URL and HTTP-to-WebSocket
  conversion. New pages must use it instead of reading `NEXT_PUBLIC_ENGINE_URL` directly.
- The frontend Content Security Policy derives its validated HTTP(S) `connect-src` origin from the
  same `NEXT_PUBLIC_ENGINE_URL`, so non-default self-hosted Engine addresses remain reachable.
- Authentication uses an HTTP-only session cookie. Browser requests that need a session use
  `credentials: "include"`.
- `SidebarLayout` checks the session for each path and query, selects visible links and owns sign-out
  state. It mounts page content once the check passes. `WorkspaceSidebar` presents those links and
  handles the menu and keyboard focus. The Engine retains final authority. Chapter links within a
  page preserve unsaved drafts and pending sign-out requests.
- `pages/learn/[...slug].tsx` validates the path and supplies any editor link. A new document or
  interface language starts a fresh article in `CourseReader`. The loader in `courseDocument.ts` selects
  the first source with body blocks and supplies its actual language. A late response cannot replace another article.
  `markdownReader.ts` produces the outline and body blocks in one pass. `MarkdownDocument` handles
  rendering, focus and scrolling wide tables. Reading styles live in `styles/reader.css`.
- `src/i18n/localeRegistry.ts` lists the six language codes and names in display order and defines the
  dictionary types. Feature dictionaries use those types directly so each can be checked independently.
  `translations.ts` assembles the workspace catalog. Local entries share `PersonalLanguage` and retain their own messages
  and bookmark rules. Changing the local language leaves workspace preferences alone.
- `shelfState.ts` updates the collection, selected row and edit status together. `useFileCollection.ts` manages
  dialogs and file operations. `useCollectionStore.ts` supplies the last confirmed draft. Comparisons include
  fingerprints and ignore temporary file handles. `FileLibrary.tsx` retires native file inputs when the user
  switches entries, opens a dialog or starts a file operation. Only loading a new list resets title undo history.
- `pages/ebpf.tsx` exposes the [teaching workspace](../../frontend/src/features/ebpf/EbpfWorkspace.tsx).
  Editor controls and C completion live alongside it. The task editor imports only the pack’s local text converter.
- `/tasks/new` owns a task draft and optional payload items; `/editor` is a compatibility entry to
  the same container. The controlled editor has 14 local language profiles and does not depend on
  task type or the eBPF controller. The sidebar login gate remains; language tools confer no execution
  authority, and server Task/Artifact saving is not connected.
- Portable payload language hints are validated in the task layer, independently of those 14 profiles.
  Unknown valid hints remain unchanged in drafts/exports; the editor resolves only its capabilities to
  plain text and shows a no-tools notice. This resolution is not a draft edit or an undo reset.
- `useConfirmedAction` owns target-bound UI confirmations, keyboard focus and duplicate-click guards.
  Navigation discards pending confirmations and late local file imports, but cannot undo a dispatched
  Engine mutation. Lab navigation preserves drafts; loading a template is a separate reviewed action.
- Settings metrics and Agent operations stay in their feature modules; `pages/settings.tsx` only
  coordinates event/compiler settings and composes the teacher deployment panels.
- `docs/` is authoritative. `frontend/public/course/` is synchronized for builds whose Docker
  context cannot access the repository-level documentation directory.

The [task payload editor](editor.md), included in 0.4.9, keeps all accepted content in its parent task draft.
Selecting an item or changing its effective editor profile replaces the displayed model, retaining
content but not undo history. A plain-text capability resolution alone does not replace it.
Expected item revisions, task generations and target-bound confirmations reject obsolete
callbacks. Reconciliation does not produce another edit. Text items are bounded to 256 KiB each,
with up to 32 items and an 8 MiB strict JSON import/export limit. Local draft IDs are not server
Task/Artifact identities. Backend preparation supports immutable publication and authorized reference
replacement, but the editor is not connected. Downloads do not prove a disk write, and there is no autosave or reliable navigation
recovery. Bundled workers use local assets without external schemas, packages or LSP transport.
Custom providers check model identity/language and release registrations on disposal. JS/TS defaults
and workers remain shared: forced module detection is not a security sandbox or multi-workspace isolation.

`src/transport/privateRequest.ts` owns the shared request lifecycle: session credentials, no caching,
redirect refusal, parent cancellation, deadlines and listener cleanup. Runner administration and
performance metrics call this neutral transport directly rather than borrowing `settingsRequest`.
Feature modules still own DTO validation, exact acknowledgements and response policy: strict JSON is
optional, Event exports keep their blob/format decoder, and Runtime errors retain their typed payload.
The shared wait races the complete fetch/decode operation against cancellation or deadline, so a fetch
or response-body read that ignores abort cannot keep its caller waiting. Late results cannot turn that
completed wait into success; this does not stop server work, guarantee rollback or retry a request.
Existing limits remain: Settings, Metrics and Runner reads use 10 seconds, Settings/Runner writes use
20 seconds; Event requests use 20 seconds, unread/read-acknowledgement requests use 10; Runtime
mutations use 330 seconds and attachment reads use 20. These are browser waits, not server deadlines.

`useSettingsForm` owns settings read generations, reviewed drafts and ordered event/compiler writes.
`settingsRequest` validates exact response shapes and acknowledgements and delegates private credentialed
requests and header/body waiting to the shared transport (10 seconds per read, 20 per write). Cached drafts never establish
server state. Navigation aborts browser waiting and invalidates late responses, not admitted Engine work.
An unconfirmed or partial save locks editing until explicit reload; compiler-unavailable reads permit
clearly labeled event-only saves. Reload never retries a write, and discarding an edited draft requires
confirmation. The two writes remain non-transactional. Metrics/Agent transport is separate from the form.
See [bug hunt 13](functional-network-bug-hunt-13.md).

Performance metrics reads now reuse the bounded private request transport and validate both operation
snapshots before hotspot rendering. Each mounted Engine/navigation generation owns one active read;
the next automatic read waits ten seconds after completion, while headers/body have a ten-second deadline.
Background failures are visible: the last successful sample is retained as stale, without current-health
labels/colors. Metrics feedback stays in its own panel and is not cleared by a settings save; metrics
refresh does not wait for unrelated settings reads. Language changes translate feedback without refetching.
Counters and their displayed sums must be nonnegative safe integers; fractional latency is allowed within
the finite safe-number range. Independently sampled Engine counters are not treated as an atomic snapshot.
This is frontend isolation, not Runner transport hardening; see [bug hunt 14](functional-network-bug-hunt-14.md).

Runner administration now validates both inventory responses before publishing the pair (not a server
transaction). Each Engine/navigation generation owns reads, actions and completion-delayed polling.
Private requests reuse the 10-second read / 20-second write deadlines, including response bodies.
Failed reads retain a labeled, read-only inventory. Both probe and cancellation need explicit confirmation;
dispatch rechecks current inventory, reviewed identity/state and Agent expiry using Engine-relative time.
Refreshes block dispatch and polling pauses during writes. Only matching job DTOs acknowledge actions;
an acknowledged write stays confirmed even if read-back fails. An uncertain write requires an explicit
verified refresh before another action; background reads cannot unlock it. Navigation/unmount abort browser
waiting, not server work. Existing teacher authorization, Agent signatures and queue semantics are unchanged.
See [bug hunt 15](functional-network-bug-hunt-15.md).

Inline compiler diagnostics keep a bounded, eight-second cache within one editor mount, keyed by the
exact Engine URL, target, source and header context. Editors do not share pending requests or cancellation
ownership. Input changes hide stale markers during debounce; cancelled continuations cannot publish UI
or cache results. `compilerCheck.ts` owns transport and complete-request deadlines (20 seconds local,
35 seconds remote including submission). Terminal cancellation/expiry means unavailable, not compiler
issues. Remote cleanup is best effort, never rollback or automatic local fallback. This is browser
lifecycle isolation, not detection of an HttpOnly session changed elsewhere or server authorization.
See [the third chain-guided bug hunt](functional-network-bug-hunt-03.md) for reproduction and limits.

eBPF semantic language providers belong to their owning editor and current C model; disposal unregisters all
six providers. `semanticCompletion.ts` holds an independent five-second/18-entry exact cache and a
ten-second complete-request deadline. Model versions, cursor requests, language changes and header refreshes invalidate
obsolete continuations; failures keep static snippets, without running code or switching to an Agent.
Language changes also clear the cache; switching away from C and back cannot revive a pending result.
`useSelectedHeaders` owns latest-wins ten-second metadata reads and an explicit refresh revision, including
unchanged filenames. Failure preserves a clearly labelled last-successful list, not an empty selection.
`useHeaderInjectionCheck` uses the existing local-only 20-second transport, blocks duplicate dispatch,
and discards results after code/context changes or unmount. Both checks and completion still obtain
session ownership and selected headers from Engine; browser metadata is not an atomic compile snapshot.
Authenticated students may read selected metadata, while only teachers change header selection/downloads.
See [bug hunt 04](functional-network-bug-hunt-04.md); marker updates now target the owned editor model.

`useRuntimeActions` owns a synchronous run/detach admission guard, navigation cancellation and result
epochs bound to the draft, lab and runtime settings. Editing invalidates output, not already dispatched
kernel work. `runtimeRequest.ts` validates responses and bounds browser waiting including body reads
to 330 seconds for mutations; this is not a server transaction deadline or rollback guarantee. Normal
compiler/validation reports remain reports; transport uncertainty keeps the confirmation's failure view.
`useAttachmentInventory` independently reconciles owner-scoped inventory with latest-wins 20-second
reads. Failed reads retain a visibly stale list; only a valid empty response means no listed attachments.
Run completion does not await these supplementary reads. Detach needs explicit `clean: true`, and verified
removal retires the result's pin/debug session. See [bug hunt 05](functional-network-bug-hunt-05.md).

Breakpoint observations are keyed by Engine, debug session and the run report's normalized instrumented
line set. Changes hide old hits/gap status in the first render, before effects reset the subscription.
Only matching kernel breakpoint events on declared positive integer lines are displayed. Editor glyphs,
keyboard handlers and cleanup belong to a captured editor/model, not whichever editor a shared ref later
points at. Invalid hit lines cannot be clamped by Monaco into a misleading highlight. F9/gutter changes
prepare the next explicit run; clearing requested breakpoints does not uninstall existing probes.
Shared event recovery uses private non-redirecting snapshot reads and marks malformed live frames as
possible gaps without reconnecting just for those frames. The trace parser rejects zero and numeric
prefixes such as `47abc`. These are integrity/display checks, not event-source authentication or new
kernel isolation. See [bug hunt 06](functional-network-bug-hunt-06.md).

Event history now belongs to a filter/navigation/revision scope through `useEventHistory`: mismatched
rows are hidden before effects run, invalid date/filter input never widens the query, and a one-second
display tick ages relative windows without network traffic. `useEventActions` bounds export/deletion
waiting to 20 seconds including body consumption, rejects redirects and discards obsolete callbacks.
Deletion keeps the reviewed absolute cutoff and needs exact `ok: true` plus a nonnegative integer count.
`useEventReadAcknowledgement` serializes and debounces the existing all-owner acknowledgement, cancelling
old filter work and requiring manual retry after failure. `useUnreadEvents` polls four seconds after
completion, with a ten-second deadline and explicit unavailable state. Confirmed acknowledgements/deletion
invalidate older badge reads. None of this changes Engine authentication, event wire format, persistence,
or the lack of event IDs; see [bug hunt 07](functional-network-bug-hunt-07.md).

## 4. Engine Architecture

The Engine is organized as a small layered application:

```text
main.rs           Process startup and TCP listener
lib.rs            Public module surface and compatibility re-exports
application.rs    HTTP router, CORS, and access-tier composition
state.rs          Dependency construction and shared AppState
metrics.rs        In-process compiler/check metrics
config.rs         Environment-backed process and instance configuration
routes/           HTTP/WebSocket transport handlers and guards
models/           Request/response and domain data structures
services/         Live services plus explicitly composed platform preparation
domain_packs/     Built-in task definitions and domain-specific evidence/rules
migrations/       PostgreSQL schema templates
```

Dependency direction is:

```mermaid
flowchart LR
    M["main"] --> A["application"]
    A --> R["routes"]
    A --> S["AppState"]
    R --> S
    R --> DTO["models"]
    S --> SV["services"]
    SV --> DTO
    SV --> DB["PostgreSQL / filesystem / Linux tools"]
```

`AppState` is the composition root shared by Axum handlers. It wires service instances together but
does not contain route declarations or infrastructure algorithms. Route handlers translate HTTP
input and output; reusable behavior belongs in services. Its current fields do not include
DurableAuthSource, CollaborationIdentityStore, TaskStore, ArtifactStore or ReviewStore. Importable Rust
services and successful integration fixtures are not evidence that startup or HTTP routes use them.

### Route access tiers

The host in `application.rs` merges the [teaching routes](../../engine/src/application/ebpf_teaching.rs)
into the matching access tiers before applying session, role and CSRF middleware. The separate
platform host does not mount these routes. The server enforces the following policies.

| Tier | Typical endpoints | Enforcement |
|---|---|---|
| Public | `/health`, `/auth/login`, `/auth/me` | No session required |
| Public state change | `/auth/logout` | CSRF origin check |
| Authenticated | `/ebpf/*`, `/events*`, `/scripts*`, `/learning/labs` | Session plus CSRF for state changes |
| Teacher (legacy `staff` tier) | module/header reads, `/learning/teacher/overview` | Teacher role guard |
| Teacher deployment (legacy `admin` tier) | module changes, compiler settings, command dispatch, Runner management | Same teacher role guard |

When adding an endpoint, place it in exactly one tier. UI visibility is never a substitute for the
corresponding Engine guard.

`staff`/`admin` remain stable API/SDK access-category identifiers, not two different levels of teacher
authority. OpenAPI's `x-cyanrex-roles` lists `admin` (legacy compatibility) and `teacher` for both.

### Service ownership

| Service | Owns |
|---|---|
| `AuthService` | Users, password hashes, TOTP, login throttling, session lifecycle, role mapping |
| `EbpfLoader` | clang checks/completion, caches, loading, attachment tracking, Aya sessions |
| `EventBus` | Per-user history and live queues, shared lazy event JSON, unread counters, retention, async persistence; legacy global subscription API |
| `ScriptStore` | Per-user script CRUD and database/file fallback |
| `LearningStore` | Lab attempts, shared local snapshots, bounded recent selection, single-pass progress aggregation, database/file fallback |
| `CHeaderModule` | Trusted header catalog, checksum validation, selection metadata |
| `EnvironmentChecker` | Runtime/kernel/toolchain readiness report |
| `ModuleManager` | Versioned manifest discovery, catalog validation, and in-memory lifecycle state |
| `CommandDispatcher` | Translation of administrative commands to services |

Large service implementations may use private submodules or `include!` fragments, but callers must
continue to depend on the public service type rather than internal files.

The private `prepared_resource_sql` helper removes repeated mechanics from Task, Artifact and Review
storage. It starts direct-store transactions with the existing read-only repeatable-read setting where
requested and transaction-local 5-second statement / 2-second lock timeouts. It also checks a dedicated
namespace and validates the selected relations as persistent ordinary tables without RLS, partitioning,
inheritance or resolution shadows. Each store retains its exact table locks and queries, expected table
inventory, schema version, workspace scope, error mapping and commit ownership; schema-2 Tasks and
schema-3 Task content remain distinct. The helper neither changes `search_path` nor adopts or commits a
Session command's transaction. Original namespace pins, owner resolution and final Session/record checks
remain in the existing command boundaries. This internal sharing does not compose prepared stores into
`AppState`, mount HTTP routes or change the live authentication path.

The independent [large-file core](large-file-core.md), following
[proposal #2](https://github.com/Team-silvortex/cyanrex-lab/issues/2), adds a shared immutable manifest
and synchronous bounded stream checks. It accepts caller-owned IO, not filesystem paths, and grants
no publication or read authority. Optional preopened Unix descriptor observations detect metadata
changes, not path/root identity or durable storage. The separate Unix [private staging API](large-file-staging.md)
owns descriptor-relative exclusive chunks and an independent job-lifetime worker budget. It confirms
local chunk sync/readback, not whole-file publication or historical upload progress. The standalone
[upload ledger](large-file-upload-intent.md) reserves immutable trusted metadata and logical quotas.
A separate [upload-bound adapter](large-file-upload-staging.md) confirms local original-object staging,
not durable progress or current Session authority. A separate [chunk journal](large-file-chunk-journal.md)
records Unknown before dispatch and exact confirmation afterwards; it neither restores attempts
nor proves current bytes from metadata. Separate [whole-upload verification](large-file-whole-verification.md)
reads current bound chunks in order, checks the whole digest and rechecks original source/file snapshots;
its metadata observation does not confirm publication, recover receipts or consult journal status.
Separate [publication metadata](large-file-publication.md) requires the exact complete confirmed
journal and fresh real bytes, inserts one immutable record, then rechecks the original source,
journal, publication and same file observation. A stored row is not current file health or a grant;
post-acknowledgement failure may retain the row while the original caller remains Unknown.
Separate [Session private metadata](large-file-session-metadata.md) derives owner/account from the
current audited Human binding, reserves own intent and reads own upload/Published metadata in one
READ COMMITTED source transaction. Borrowed store helpers retain original pins and selected-row locks;
the shared private-work guard now verifies its initial source/registry relation pin at finalization.
It does not call the publisher or read files. Separate [pure file-grant contracts](large-file-access-contract.md)
match exact workspace/account or version/publisher/recipient snapshots, with explicit active/revoked
state and bounded validity. They neither authenticate supplied grants nor connect to those commands;
publisher and recipient revocation are independent. Physical disk allocation, durable audited file
permissions and an unprivileged central data plane remain separate;
desktop pairing follows central distribution. This module is not composed into `AppState` or routes.

The separate [Unreleased publisher-grant ledger](large-file-publisher-grants.md), outside the 0.5.6
tag, pins a fresh namespace, immutable trusted issuer/subject and bounded revision history. Its own
Session metadata reader derives the current account, fences grant writes through final source
authorization and returns only after commit. It does not authenticate grant management or consume
permission for publication; an explicit future `ManageFileGrants` boundary remains separate from
teacher status, workspace role labels and deployment management. Recipient grants and bytes are not wired.

The later [Session management adapter](large-file-grant-management.md) supplies that separate
host-configured `ManageFileGrants` boundary, not a new Registry policy. It binds one exact manager
and account generation, derives issue/revoke actors from current audited membership and rechecks
issuance targets through original source pins. Borrowed mutations, deferred flush, full ledger checks
and final fresh Session authorization share one source transaction. Old config clones remain effective
until drained/destroyed; durable online manager revocation remains absent from that management adapter.

Separate [Session file publication](large-file-session-publication.md) consumes a current publisher grant
for an opaque trusted attempt. Initial exact audited actor/grant admission releases all SQL before real
bytes; original source/Registry/grant pins survive the gap. A fresh source transaction reacquires original
grant/upload/journal fences and shares the insert with deferred/full-ledger/final actor and fresh expiry
checks. Only its commit acknowledgement enters the existing original post-acknowledgement checks.
The old trusted publisher remains separate; recipients, transport, recovery and live mounting are absent.

The later [recipient ledger](large-file-recipient-grants.md) independently records exact file versions
and issuer/publisher/recipient account generations. Its borrowed own-recipient reader holds original
pins and a three-table history fence through final source authorization and commit. Revoking publisher
permission does not cascade; authenticated recipient management and download admission remain separate.

The October 12 [publisher-owned sharing](large-file-sharing.md) adapter adds the management consumer:
current exact publisher permission plus an own trusted Published version and active recipient are
rechecked with the new recipient write in one source transaction. Original publishers can stop old
shares without current publishing permission, under the original write fence. It does no byte IO,
global-manager delegation, download admission or live mounting.

The separate [recipient download-manifest observation](large-file-download-manifest.md) connects an
own current recipient grant to an exact Published version selected under the recorded publisher/account.
SQL file/version predicates filter foreign publication bodies before decoding; original records and
fresh recipient/Session validity share one source commit. The returned manifest is private metadata,
not cached byte authority; no file work, publisher permission/lifecycle check or transport is added.

The separate [verified chunk reader](large-file-chunk-read.md) first confirms current exact recipient
eligibility and original Published/root bindings, then releases all SQL locks for private file work.
After exact bounded length/EOF/chunk-digest and original file/root checks, it reenters the same original
Session/source/Registry and metadata observations in a fresh transaction before disclosure. Worker
and response budgets cover actual work and returned bytes; no transport or fresh whole digest is added.

The independent [binary chunk HTTP adapter](large-file-chunk-http.md) connects a strict exact-version
GET to that one source command. Dedicated cookie/marker/origin and empty-body admission precede SQL.
Successful `Bytes::from_owner` retains both HTTP and source response permits through data clones/slices;
a ten-second first-poll window prevents late frame disclosure without a background timer. It performs
no later IO or authorization, and is not mounted into the normal app or connected to client saving.

The separate [HTTP chunk receiver](large-file-chunk-receiver.md) validates a supplied response's
exact head, bounded frames, real EOF and chunk digest before reusing exclusive `ChunkStaging`.
Its private reader transfers buffer/control ownership into the actual queued/running save job,
including waiter cancellation. Opaque success metadata acknowledges only that local call; no active
network request, remote receipt, whole-file assembly/resumption or runtime mounting is added.

The explicit [single-chunk client](large-file-chunk-client.md) now composes fixed trusted HTTPS or
literal-loopback HTTP, per-call native Session cookie, bounded header waiting and the same receiver.
Retry/redirect/proxy/decode are disabled; a private extra request permit enters the real save job.
Default certificate/SAN checks remain enabled, with optional bounded trusted-host public CA roots.
The `fetch_and_stage` entry does not mount a listener, issue Sessions, fetch manifests or assemble/resume.

The separate [private assembler](large-file-chunk-assembly.md) reads only existing legacy `v1` chunks
and creates an exclusive `f1` file in the same original private root. Preverification, checked copy,
original-inode readback and final original input/root checks include the actual whole digest. Its
single job shares staging admission through cancellation; move-only metadata grants no recovery,
network scheduling, user-selected destination, publication or runtime mounting. Source `u1` stays separate.

## 5. Main Data Flows

Included in 0.5.8, the [ordered download call](large-file-download-client.md) waits for each
actual chunk ACK before requesting the next, then assembles using the same original root. A separate
clone-shared 4-slot flow gate (1–16) travels into actual save/assembly jobs; cancellation never continues
the loop. Other gates remain independent. First failure preserves files, not progress or final remote
authority; this supplied-manifest call does not fetch metadata. UI saving, resume and normal startup
remain absent.

The separate Unreleased [manifest HTTP adapter](large-file-manifest-http.md) accepts six exact raw
selectors, derives scope from trusted original configuration and calls the existing current-recipient
metadata command once. Bounded direct JSON and error bodies retain an independent clone-shared gate
until body completion/drop. It reads no files and mounts nothing.

The new [exact manifest client](large-file-manifest-client.md) uses that fixed endpoint through the
original private transport and a separate metadata gate. Strict framed EOF/JSON/full-version checks
precede its optional ordered download core. Whole-flow admission comes before GET and is not acquired
twice; even empty granted files require GET. Matching metadata is not later byte authority or resume.

The new [explicit private save](large-file-save.md) borrows the original assembly acknowledgement,
whose hidden read-only output/root descriptors and full manifest binding retain the exact object.
The host separately selects an existing private parent and new basename. One original staging worker
owns exclusive checked copy/sync/original-inode readback through cancellation; no UI dialog, overwrite,
adoption, remote authorization, resume or runtime mounting is added.

The new [authorized delivery call](large-file-delivery-client.md) joins these stages in one explicit operation.
One original whole-flow lease remains owned by actual chunk/assembly/save work after cancellation;
first failure stops with no retry/adoption, and UI saving, resume and normal mounting remain separate.

The separate [owned user-directory target](large-file-user-save.md) explicitly accepts 0700/0750/0755
without relaxing private staging. Original directory UID/GID/mode checks and checked saving remain;
file picking, writable shared folders, resume and live mounting are separate.

The optional [live delivery observer](large-file-delivery-progress.md) exposes one latest per-call phase
and actual chunk-ACK prefix without callback/back-pressure queues. Full staging is not saved output;
closure is not job termination or a receipt, and UI/durable progress/resume remain separate.

The optional [cooperative cancellation handle](large-file-delivery-cancellation.md) stops one call's
waiting when its request is selected. Handle drop is not cancellation; already-dispatched jobs keep
resources and may finish, and a request is not an instantaneous dispatch fence or cleanup authority.

Explicit [whole-delivery HTTPS verification](large-file-delivery-https.md) exercises the existing
chain with disposable native TLS peers. Transport identity is not current file authorization;
loopback acceptance does not establish deployed LAN, UI or unprivileged-service isolation.

An explicit [distribution router composition](large-file-distribution-router.md) now derives both
endpoints from one supplied Source and frozen chunk workspace. HTTP budgets remain independent;
this cached configuration consistency is not a Session issuer, live mounting or privilege isolation.

Unreleased after the 0.5.8 tag, [real Source over HTTPS](large-file-source-https.md) adds one
combined native authorization/file/router/TLS/saving test chain, including pre-dispatch revocation
and actual response-body cancellation. It changes no production listener, policy or dated score.

### Platform work and authorization

The explicit preparation layer separates work from content, judgment and execution:

| Object | Meaning | Must not be mistaken for |
|---|---|---|
| TaskDefinition | Exact package/task version and explicit automatic-assessment binding: both evidence-schema/policy pins or neither | A scheduler, installed plugin or permission |
| TaskSnapshot | Owned work item, optional frozen definition, exact input references, status and expected revision | Source code, a kernel job or an accepted result |
| ArtifactRevision | Immutable bytes plus owner, type, lineage, exact revision ID and digest | A floating latest file, proof of safe execution or permission based on equal hashes |
| ReviewRecord | Revision-bound human/rule judgment, target/evidence pins and immutable amendment history | Automatic Task acceptance, cross-user access or verified evidence merely because it decodes |
| Run | Future durable execution identity, distinct from work status | An implemented general execution store; current Runner leases/jobs remain teaching runtime state |
| EventEnvelope and outbox | Business-state event contract and atomic store-side records | EventBus telemetry, a delivery service or exactly-once execution |

The supported Task states are Draft, Ready, InProgress, Blocked, InReview and Cancelled. There is no
Accepted/Done state. Cancelling a Task does not cancel a Runner lease, detach a program or clean files.
A rule's Passed result and a human's Approved review also do not advance a Task automatically.

Current Session adapters resolve the live account incarnation, identity binding, active workspace
membership and audited policy inside one source-owned database transaction. They derive the owner
from that verified context, not from a client Principal or role name. Their private work APIs do not
allow a teacher or workspace manager to access another owner's Tasks/Artifacts/Reviews by default.
Instance deployment authority is separate from workspace membership. Namespace identity, current
Session validity and affected records are checked again before commit; a timeout does not establish
rollback or permission to retry blindly. See [Session commands](collaboration-session-commands.md).

Task input commands verify exact owned Artifact references before and after the Task/outbox write.
Task locks precede Artifact locks, with a consistent order across references. The manual input adapter
requires 1–32 inputs; the catalogue adapter permits 0–32, including valid Artifact namespace metadata
for zero inputs. Catalogue admission compares the complete frozen definition, but neither converts
bytes into typed evidence nor invokes the provider's assessment policy.

Changing content is a two-step operation: publish a new immutable Artifact revision, then replace a
Draft Task's references using its expected revision. Replacement checks the old and new references,
including removed inputs, and preserves the Task identity, definition and earlier content/reviews.
Stale revisions, unchanged input lists and non-Draft changes fail explicitly. Publication and
replacement are separate transactions: failure of the second does not undo the first, authorize file
deletion or imply that a retry is safe. The browser does not call this sequence yet.

The stores are PostgreSQL-only and fail closed; they do not inherit the live teaching services'
memory/file fallback. Their schema installation is explicit and limited to empty namespaces.
The generic definition/input Task store uses schema **2**; the separate title/text-manifest store uses
schema **3**, including its explicit manual and catalogue modes. Core contract schema remains **1**;
older or incompatible storage formats are rejected, not upgraded. Do not apply a fresh-install template
to a live namespace or relabel old metadata to bypass the check. The prepared auth source/identity lifecycle, local
`cyanrex-provision` tool and read-only reconciler also do not migrate or replace live authentication.

### Resuming a learning submission

Learning Center links to the editor using only a lab ID and attempt ID. The editor reads
`GET /learning/attempt?attempt_id=...`, which binds the lookup to the authenticated session owner,
including for staff. The response contains one original submission and current teacher feedback with
`Cache-Control: no-store`; missing/other-owner records share `404`, invalid IDs use `400`, and storage
errors use `500`. The active PostgreSQL lookup binds both owner and ID and does not silently fall back on
a failed query. Local loading uses the existing snapshot path; no record, feedback or schema format changes.

The editor previews the record without replacing the current draft. Explicit confirmation restores source
and lab/template context and clears old output/breakpoints, but does not run, attach or detach code. A later
manual run records a new attempt through the existing execution path. Target-keyed UI state, cancellation
and lab/attempt matching reject stale responses; lab templates are never loaded automatically on navigation.
The [student guide](student-guide.md) describes keep/retry behavior and unavailable-template limitations.

### Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant R as Auth route
    participant A as AuthService
    participant P as PostgreSQL
    B->>R: password + TOTP
    R->>A: authenticate
    A->>P: load user / persist session digest
    A-->>R: session token and role
    R-->>B: HTTP-only cookie
    B->>R: later request with cookie
    R->>A: validate session and role
```

Raw session tokens are sent only to the browser cookie. Durable session records store a SHA-256
digest. Passwords use Argon2, with legacy verification retained only for migration compatibility.

### eBPF execution

```mermaid
flowchart LR
    C["Editor source"] --> V["POST /ebpf/check"]
    C --> X["POST /ebpf/complete"]
    C --> R["POST /ebpf/run"]
    V --> CL["clang diagnostics"]
    X --> CL
    R --> RM["RunnerManager lease"]
    RM --> CL
    CL --> L["bpftool or Aya backend"]
    L --> K["Verifier + kernel hook"]
    K --> O["ringbuf event_pipe or trace log"]
    O --> EB["EventBus"]
    EB --> WS["WebSocket subscribers"]
    EB --> P[(PostgreSQL)]
```

Compilation-only checks never load code. Run requests compile and load only after authentication
and validation. The `bpftool` backend provides the broad compatibility path; Aya currently covers
the supported tracepoint path.

`RunnerManager` gives every run a unique lease, enforces global and per-user capacity, and releases
the lease on success, failure, timeout, or task cancellation. `GET /runner/status` shows a user the
current capacity; the teacher-only `GET /runner/overview` also lists active lease owners and deadlines.
The local runner reports `isolation=shared_kernel` deliberately: its quotas are resource controls,
not a security boundary. Workspaces and bpffs pins are separated by instance plus a hashed user
namespace, and transient compile files are removed when a run scope ends.

Run requests submit a `RunnerExecutionRequest` through `RunnerDriver`; the manager checks that the
request owner matches its lease owner before dispatch. Attachment inventory and detach also use the
selected driver, including cleanup before an Aya debug retry. The driver owns detach verification in
its execution environment; inventory/detach have bounded deadlines and do not require a live execution
capacity lease. Unavailable backends never produce a successful empty local inventory or local detach.
`LocalProcessRunnerDriver` retains the existing `EbpfLoader` path and shared-kernel behavior.

Compiler checks and semantic completion also use the selected driver, carrying the session owner,
source, selected-header metadata, and cursor position. Each Runner manager permits two checks and three
completions independently of execution leases. Their complete driver calls are capped at 15 and 8 seconds
respectively, or the configured Runner timeout if shorter. Capacity exhaustion returns `429`; unsupported
or unavailable drivers return `503`, and timeouts return `408`, without a local fallback. Diagnostic
responses retain their existing HTTP/JSON contract; unknown cache status is not counted as a miss.
Cancellation releases both the permit and in-flight metrics. The local adapter scopes cache entries to
the owner and uses private, drop-cleaned compiler source workspaces.

The boundary is still incomplete: attach verification, event streaming, environment discovery, and
compiler settings retain local paths. Selected-header metadata still contains local paths; remote
drivers will need validated header bundles rather than treating those paths as guest-accessible files.
Future isolated drivers must cover that entire lifecycle and
provide truthful descriptors. Unknown `CYANREX_RUNNER_MODE` values fail Engine startup; there is no
implicit fallback to privileged local execution. See the [Linux desktop/LAN target](classroom-isolation.md)
for the environment ownership and VM recovery requirements; VM execution is not enabled yet.

Runner mode is configured with `CYANREX_RUNNER_MODE` (currently `local_process`). Limits use
`CYANREX_RUNNER_MAX_CONCURRENT` (default `2`),
`CYANREX_RUNNER_MAX_PER_USER` (default `1`), and `CYANREX_RUNNER_TIMEOUT_SECS` (default `45`, allowed
range `5`–`300`). Changing the mode label alone must never imply stronger isolation.

### Runner Agent control plane v1

An optional in-memory Agent registry connects remote VM or container compiler nodes without making
remote execution implicit. `POST /runner/agent/register` records protocol version, truthful isolation type,
capacity, capabilities, and labels. `POST /runner/agent/heartbeat` updates health and free capacity;
after the configured TTL a node is reported as `offline`, then removed after the retention window.
`GET /runner/agents` exposes the inventory to teachers only and reports whether the control
plane is enabled. The Settings page combines it with `GET /runner/jobs` into a 10-second polling
operations panel; it does not render source or job output. Registry state is intentionally
ephemeral and is rebuilt after an Engine restart. Registration bodies are capped at 64 KiB and the
registry holds at most 256 nodes.

The endpoints are disabled unless `CYANREX_RUNNER_AGENT_TOKEN` contains at least 32 characters.
Agents send it as a Bearer token only when registering. Registration returns a distinct 256-bit
credential once and re-registering rotates it. TTL defaults to 30 seconds, retention to 300 seconds,
and signed-request freshness to 60 seconds through `CYANREX_RUNNER_AGENT_TTL_SECS`,
`CYANREX_RUNNER_AGENT_RETENTION_SECS`, and
`CYANREX_RUNNER_AGENT_SIGNATURE_WINDOW_SECS`.

Registration example:

```bash
curl -sS -X POST http://127.0.0.1:8080/runner/agent/register \
  -H "Authorization: Bearer $CYANREX_RUNNER_AGENT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "agent_id":"lab-vm-01",
    "protocol_version":1,
    "agent_version":"0.3.7",
    "isolation":"virtual_machine",
    "max_concurrent":2,
    "capabilities":["bpftool","btf","ringbuf"],
    "labels":{"room":"a","arch":"x86_64"}
  }'
```

The registration response includes `credential` and `signature_scheme=hmac-sha256-v1`; it is sent
with `Cache-Control: no-store`. All later Agent requests carry these headers:

- `X-Cyanrex-Agent-Id`
- `X-Cyanrex-Agent-Timestamp` — current Unix seconds
- `X-Cyanrex-Agent-Nonce` — a fresh 16–64 character identifier
- `X-Cyanrex-Agent-Signature` — lowercase hexadecimal HMAC-SHA256

The HMAC key is the issued credential string. Its canonical UTF-8 input is:

```text
CYANREX-RUNNER-V1\n
POST\n
/runner/agent/heartbeat\n
lab-vm-01\n
<unix-seconds>\n
<nonce>\n
<lowercase-hex-sha256-of-exact-body>
```

The same signature format protects `POST /runner/agent/heartbeat`,
`POST /runner/agent/jobs/claim`, `POST /runner/agent/jobs/sync`, and
`POST /runner/agent/jobs/result`. The body bytes used for hashing must exactly match the transmitted
body. A signature outside the freshness window, a changed body, or a reused nonce returns `401`.

Teachers can submit a bounded probe with `POST /runner/jobs/probe`, an explicit compile-only
job with `POST /runner/jobs/compile-check`, request cancellation, and inspect `GET /runner/jobs`.
A healthy Agent claims work according to capacity and capability, receives a 256-bit lease and
deadline, checks cancellation, then posts a bounded result. The in-memory queue holds at most 512
jobs and retains terminal records for 15 minutes. Compile source is delivered only in the signed
claim response and is represented only by byte count in inventory.

Authenticated editor users can discover a sanitized eligible subset through
`GET /ebpf/check/backends`. An explicitly selected Agent uses the asynchronous
`POST /ebpf/check/remote`, status GET, and cancellation endpoints. The queue binds these jobs to the
session username, hides them from other users, and permits two active remote checks per user. Local
checking is the default; an unavailable selected Agent produces an error instead of silently falling
back. `/ebpf/run` stays local.

User-owned checks have a 35-second unclaimed queue window, reaped on the next queue interaction;
expiration drops source and releases per-user active quota without changing claimed execution deadlines.
Staff-managed unowned jobs retain their queue/cancel policy. Agent claim admission counts outstanding
leases once against reported active-plus-free capacity, preserving reserved capacity. A pre-execution
sync that reports a lost lease prevents execution/result submission; the Agent keeps polling. Its response
decoder enforces the 640 KiB body cap incrementally, including responses without a length header.
Neither these limits nor lease checks add remote loading or continuous execution-time cancellation.

The standalone `cyanrex-runner-agent` binary implements this protocol for Linux, WSL2, and
unprivileged containers. It uses a Rustls HTTPS client, disables redirects and environment proxies,
keeps the issued credential in memory, and automatically re-registers after Engine state loss. The
probe reads `/proc/sys/kernel/osrelease`. Optional compile mode invokes only Clang with fixed
arguments and resource limits; it never uses a shell, loads eBPF, or returns an object. Both client
and server reject compile capability on `shared_kernel`. See the [Runner Agent Guide](runner-agent.md).

Packaging includes the same Agent binary and an opt-in `runner-agent` Compose profile. A dedicated
manager prepares its private bootstrap Secret and starts the hardened, unprivileged compiler
container. A companion smoke test authenticates as the configured deployment teacher, discovers the
sanitized backend, submits a user-owned compile job, polls it, and verifies the normalized result.

An Agent must register again after Engine restart or after its record is removed. Registration with
the same ID replaces the old record. The endpoints return `401` for bad credentials, `503` when the
control plane is disabled, `400` for invalid metadata/capacity, `404` for an unknown heartbeat, and
`413` for an oversized body.

Source breakpoints add line-preserving `bpf_printk` probes before compilation. The API returns a
per-run debug session identifier plus instrumented and rejected source lines. Matching trace-log
records become `ebpf.debug_breakpoint_hit` events; markers from other debug sessions are discarded.
If the instrumented source fails compilation, the loader retries the untouched source so debugging
cannot turn an otherwise compilable lab into a hard failure. These probes observe execution but do
not pause the kernel program. For tracepoint debugging, if bpftool can load but cannot attach the
program, the run removes the inactive pin and retries through Aya.

### Persistence and fallback

PostgreSQL is the preferred durable store for users, sessions, events, event settings, scripts, and learning attempts.
If enabled with `CYANREX_DB_FALLBACK`, individual services can degrade independently:

- account/session reads, registration and login can fall back to process memory;
- events fall back to bounded per-user memory;
- scripts fall back to per-instance JSON files under `CYANREX_DATA_DIR`;
- learning run writes retain a per-instance JSON fallback under `CYANREX_DATA_DIR`; read failures follow the explicit policy below;
- downloaded C headers and their selection metadata remain filesystem-backed.

Fallback keeps a lab usable during a database outage, but memory-backed users, sessions, and events
do not survive an Engine restart. Production-like classroom runs should monitor PostgreSQL health.

Configured durable authentication does not acknowledge memory-only logout, password changes or account
deletion. Unconfirmed storage writes return `503` and retain the cookie; account/session deletion is
transactional. These operations remain blocked after a read failure latches auth DB fallback until
storage is restored and Engine restarted. Explicit memory-only instances retain volatile behavior.
See the [security guide](security.md#sessions-and-database-outages) for retry and revocation limits.

A login admitted against active SQL inserts its session and rechecks the verified credential snapshot
within one transaction before cache/cookie publication. It cannot silently change to a memory-only
write if SQL fails or the account is deleted/recreated during login. Prior fallback remains volatile.

Local scripts keep their JSON array format. Cloned stores share writer admission across cold load,
private same-directory temporary file creation, flush/atomic rename and cache publication. Cancelled
admitted requests finish this sequence; queued cancellation changes nothing. Only missing files
initialize empty; corrupt, unreadable or foreign-owner snapshots are not overwritten or cached as empty.
New Unix files/directories use 0600/0700. This is not fsync durability or cross-process locking.

Event deletion retains nonmatches in place without replacing SQL rows from the bounded cache.
History/unread updates share one lock order; surviving read flags are preserved. HTTP deletion rejects
invalid values, unknown keys and invalid time ranges before mutation; SQL and memory share one frozen
cutoff. No filters explicitly means delete all for the session owner.

Event publications and mutations now share per-owner admission. A mutation waits for a barrier in the
existing 2,048-slot persistence queue before SQL work; later publications for that owner wait until cache
publication. Other owners retain independent admission. Settings plus retention trim, and replacement,
use SQL transactions; batch/replacement inserts bind native JSON. Equal timestamps keep publication
order and SQL pages break ties by row ID. The private replacement API rejects foreign-owner records.
Memory settings/history/unread changes acquire all locks before editing; late cold settings reads cannot
overwrite a newer cached policy. Deletion/settings/replacement invalidate cached DropNew capacity.

Queued mutation cancellation changes nothing; an admitted SQL mutation finishes its sequence even if
the caller leaves. Barriers and selected schema/settings/mutation storage stages have ten-second waiting
limits, not one whole-request deadline or proof that SQL was rolled back. Full/closed queues, failed
barriers and storage deadlines latch the existing volatile fallback until restart, with a warning instead
of spawning bypass writers. HTTP reads use the explicit failure policy below; legacy infallible service
snapshot/unread helpers retain best-effort fallback for existing callers and benchmarks.
This is single-Engine ordering, not cross-process locking, crash recovery, durable replay, or a new durable
HTTP acknowledgement in those legacy helpers. HTTP mutations now follow the confirmation policy below.
See [bug hunt 08](functional-network-bug-hunt-08.md).

Cold DropNew admission reads the owner's SQL count before publication, then tracks durable plus locally
accepted pending rows separately from the writer's expiring SQL count cache. Deletion/settings/replacement
invalidate both counters after their barrier; cancelled admission cannot reserve a slot. A count failure
uses the existing latched volatile fallback. The writer drops its own producer handle so the last external
producer's drop permits healthy queued work to drain and the task to exit while the runtime lives. This is
not process-shutdown draining, a write deadline, crash recovery or coordination with external SQL writers.
See [bug hunt 09](functional-network-bug-hunt-09.md).

HTTP history, JSON/CSV export and unread reads distinguish explicit memory-only mode from configured
storage. Schema/query/row-decoding failure or ten seconds of read waiting returns generic no-store `503`,
without latching persistence off or substituting memory. Previously latched storage fallback and invalid
configured URLs also return `503`; restoring SQL alone cannot reconcile volatile events. History SELECT
plans are not retained across reads so repaired column types can be queried again. Other SQL statement
caches and publication fallback are unchanged by this read policy. Invalid query fields,
formats and checked time ranges return no-store `400`; successful response formats and session ownership
are unchanged. Reads still do not flush pending publications. See [bug hunt 10](functional-network-bug-hunt-10.md).

HTTP mark-read/deletion now use fallible confirmation, separate from legacy best-effort Rust helpers.
Configured storage must confirm SQL before success; failed barriers, invalid configuration, previous
fallback and unconfirmed writes return generic no-store `503`. Definite query/schema errors preserve
memory and remain retryable. A ten-second cooperative service wait includes owner admission; admitted
SQL work continues holding that admission through cache publication even after the caller leaves.
Expiry/cancellation is not rollback: verify state before an explicit retry. Existing barrier/storage
deadlines can still latch fallback, requiring storage repair and restart without automatic reconciliation.
Explicit memory-only mutation stays volatile, with all deletion cache locks acquired before editing.
Success shapes, owner/CSRF enforcement and delete-all scope remain; deletion extraction/validation errors
are now no-store JSON `400`. No process-crash, cross-Engine or exactly-once guarantee is added.
See [bug hunt 11](functional-network-bug-hunt-11.md).

HTTP retention settings now share these fallible read/confirmation boundaries. GET queries configured
storage fresh without writing the runtime policy cache; absent rows use the valid 500/DropOldest default,
but invalid stored limits/policies, decode failures and unavailable storage return private `503`. Reads
remain retryable and bounded to ten seconds. POST confirms policy plus trim in one transaction, then
publishes all local settings/history/unread/capacity state under owner admission. Its ten-second caller
deadline or cancellation is not rollback; admitted work may finish later. Definite SQL failures preserve
memory. Existing 50..50000 request clamping, success schemas, ownership and CSRF remain; JSON/type/body-limit
errors retain their HTTP statuses but use generic no-store JSON. Legacy runtime policy caching/fallback
and external-writer coherence are unchanged. See [bug hunt 12](functional-network-bug-hunt-12.md).

Local learning records use shared immutable snapshots: reads avoid cloning all source, appends share
unchanged records, and feedback replaces only the edited record. First-load I/O, UTF-8 validation and
decoding run on a blocking worker holding the same admission lock as commits; cancellation after dispatch
does not discard successful initialization. Only a missing file is initialized as empty; other errors
remain retryable. Loading still holds the full input string and all decoded records. Recent selection is bounded before
copying response payloads; progress aggregates in one pass. A blocking worker streams the complete JSON
file through a 64 KiB buffer, flushes, renames and publishes memory while retaining writer admission even
after request cancellation. This is not fsync, crash recovery or cross-process coordination. There is no new
SQL projection, HTTP pagination contract or retention policy.

History, progress and teacher reads now propagate local load or selected-PostgreSQL schema/query failures
as generic `500` responses, not empty/zero projections; successful reads and storage failures are no-store.
A selected SQL read does not silently switch to stale local state or disable its pool. The existing
run-record write fallback remains. Local commits exclusively create random same-directory temporary files,
with 0600/0700 for new Unix files/directories, and attempt temporary cleanup after failures. Existing parent
permissions are not changed; data paths still require trusted ownership. See [Learning Record Storage](learning-storage.md).

### Event stream recovery

`/ws/events` retains raw per-owner Event JSON frames. Its handshake uses session authentication and
the Origin/Referer policy even though it is a GET. The route subscribes before finishing the upgrade,
selects a bounded queue by the session owner, closes with `1013` on that owner's lag, and bounds socket sends.
Connections for one owner share immutable events and lazy JSON; the last subscription removes the queue.
Other owners cannot evict that queue's events, but aggregate memory grows with active owners and payloads;
shared process resources are not isolated. The legacy global service subscription API remains available.
Both browser consumers share a bounded
reconnect/snapshot controller; data gaps stay visible after recovery. This is a recent-history view,
not a durable or exactly-once replay protocol. See [Event Stream Recovery](event-stream.md) for deadlines,
client migration, snapshot races, and the limits of recovery from asynchronous persistence.

## 6. Deployment Topology

| Mode | Frontend | Engine | Database | Kernel observed |
|---|---|---|---|---|
| Docker | Container | Privileged container | Container | Linux host or Docker VM |
| WSL2 | Native Node process | Native privileged process | Docker | WSL2 kernel |
| Native Linux | Native Node process | Native privileged process | Docker | Native Linux kernel |

`start.sh` is the supported entry point for all modes. `CYANREX_INSTANCE_ID` namespaces local data,
Compose resources, locks, and default volume names. Multiple instances must also use distinct
frontend, Engine, and PostgreSQL host ports.

The Engine container uses elevated kernel capabilities, host PID visibility, bpffs, tracefs, and
kernel module mounts. Treat it as a privileged teaching sandbox:

- bind services to loopback by default;
- use an SSH tunnel or TLS reverse proxy for remote access;
- explicitly configure CORS origins for LAN access;
- never accept code from untrusted or anonymous users;
- do not place unrelated workloads in the same privileged runtime.

### Multi-student LAN target

Linux desktops with hardware virtualization are the planning baseline; a dedicated classroom server
is optional. The target separates an unprivileged teaching control service from exclusive student VMs,
which may run on student desktops or managed virtualization hosts. A VM is retained for the experiment,
then rebuilt before another user receives it. This is a planned topology, not an isolation guarantee of
the current local Engine. Details and implementation gaps are in [Classroom Isolation](classroom-isolation.md).

## 7. Extension Rules

Use these ownership rules when adding functionality:

1. Add wire/domain structures to `engine/src/models/`.
2. Put reusable behavior and external-system access in `engine/src/services/`.
3. Keep route handlers limited to extraction, authorization context, validation, and response mapping.
4. Register the endpoint in the correct access-tier function in `application.rs`.
5. Add route regression tests in `engine/tests/routes_tdd/` before changing behavior.
6. Put frontend feature orchestration under `src/features/<feature>/` when a page grows beyond simple
   presentation.
7. Add user-visible text to the English catalog first, then provide the supported translations.
8. Update both architecture and operator documentation when a trust boundary or deployment topology
   changes.
9. Regenerate the OpenAPI document and update its component schemas when a route or wire model
   changes.
10. Keep task-type assumptions, evidence parsing and rules in `domain_packs/`; prove shared changes
    with a non-teaching fixture. An editor language or file extension must not choose a task policy
    or execution permission implicitly.
11. Compose private platform operations through current Session authorization, not a trusted-store
    API supplied with browser ownership. Preserve namespace pins, lock ordering, post-write checks
    and the final authorization check on the same transaction.
12. Keep Task changes, Artifact publication, Review and execution separate. An explicit adapter and
    failure contract are required before connecting them; do not add dual writers or silently adopt
    legacy data, orphaned content or unknown schema versions.

Maintained source files must stay within 600 lines and documentation files within 2000 lines. Split
by responsibility before reaching the limit. The CI gate verifies file length, Rust formatting and
tests, frontend builds, permission regressions, the security audit, and a real installation smoke
test performed from a newly built and extracted offline distribution archive.

### Collaboration UI

Groups use an independent work identity. Reviews use a workspace session. Locate the owner of
the state before editing a panel. Group files live in `engine/src/bin/cyanrex-platform/session_ui/groups/`.
Review and conversation files live in `engine/src/platform_http/review/ui/`.

| Change | Start here | Behavior to preserve |
|---|---|---|
| Group navigation, messages, membership or custody | `view.js` composes `lobby.js`, `discussion.js`, `members.js` and `archive.js` with shared `controls.js` | `app.js` owns the unlocked client and receipts. Each panel receives the operations it needs. The entry point supplies the text format to `handoff.js`. |
| Drafts, refresh and lock | `drafts.js` reconciles the sender, audience and receipts. `updates.js` manages refresh and idle deadlines. | Refresh and re-entry use the same rules. A draft cannot cross a membership change or lock. |
| Mailboxes, threads and review decisions | `receipt.js` connects `receipt-mailboxes.js`, `receipt-thread-view.js` and `receipt-decision-view.js` with `receipt-dom.js` | Keep transitions in `receipt-flow.js`. A language change or redraw cannot submit, accept or revoke. |
| Quote comparison and keyboard position | `receipt-comparison.js` reads the open discussion and owns the selected pair and return path. `receipt-thread-view.js` manages keyboard focus across updates. | Keep the unsent draft in the text area. Retire callbacks when a control changes meaning. Respect readers who have scrolled away. |
| Review requests and replies | `receipt-api.js` owns transport. `receipt-work.js`, `receipt-activity.js` and `receipt-thread.js` check work, listings and message history. | Pin the selection and reply check before dispatch. Preserve single requests, size limits, cancellation and redacted errors. |
| Snapshots and originals | `receipt-files.js` manages confirmation. `file-card.js` renders previews and shares the same rules for buttons and their handlers. `file-jobs.js` owns transfer lifetime. | Keep one operation per panel. Late progress cannot overwrite a new selection. Stopping readback after a save leaves verification incomplete. |

Local files and the conversation exchange an exported `.cyanrex` snapshot. The conversation receives only the
item the owner selects and confirms. Switching cards or reopening the panel retires pending file choices.
Even on returning to the same card, an old choice cannot open a preview or enable an original check.

Run `node scripts/check-collaboration-ui.mjs` from the repository root. Choose `groups`, `reviews`
or `files` to narrow the scope. The default checks all three with Node alone. Add `--list` to preview
the selected paths. No database or Rust build is needed for the default checks.

```bash
node scripts/check-collaboration-ui.mjs groups
node scripts/check-collaboration-ui.mjs reviews --browser
node scripts/check-collaboration-ui.mjs files --browser --list
```

`--browser` adds local checks with `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH`.
Reviews and files use synthetic replies. Groups use Bash and Cargo to build the loopback host.
For cross-page authorization changes, follow the [testing guide](testing-guide.md) with a disposable
database and independent sessions. For offline draft delivery also run
`bash scripts/test-platform-browser-groups.sh --with-draft`.

Register new group scripts in `engine/src/bin/cyanrex-platform/groups/assets.rs`.
For reviews, choose the base, message center or file inventory in `engine/src/platform_http/review/ui.rs`
and update the browser fixture in `scripts/tests/reviewPageAssets.mjs`. The base page can load optional
entry points dynamically only when their features are enabled.

To split a source file without adding a page request, use `identity.js` or `session.js` for groups.
For reviews, use `receipt-contracts.js`, `receipt-views.js` or `file-panel.js`.
List independent sources in the same order in the re-exports and the Rust asset registry.
Rust concatenates them at compile time. Keep top-level bindings and import names distinct.
There is no generation step.

Fast checks cover source order, combined syntax and static dependencies. Browser tests also count
actual script requests. The cold startup limits are 13 for groups and six for receipts. File support
can add up to seven. The message center loads only on its own page.

## 8. Intentional Limitations

- The platform direction remains trusted self-hosted/LAN collaboration; the deployed runtime is still
  a teaching application, not public multi-tenant hosting.
- AI participation, generic durable Run scheduling, cross-user platform review, Task acceptance and
  outbox delivery are not implemented. Contract names and private integration tests do not provide them.
- Browser payload saving and live authentication/storage cutover remain disconnected. Existing data,
  writer fencing, lifecycle recovery and a verified migration/rollback plan are prerequisites to cutover.
- The Engine is one process; in-memory attachment, module, and fallback state is not shared between
  replicas.
- PostgreSQL is shared infrastructure, but horizontal Engine scaling requires explicit ownership and
  coordination for eBPF attachments before it is safe.
- `sdk-js` retains a stable hand-designed namespaced surface and adds generated operationId calls for
  all non-Agent operations. Public wire models, operation inputs/responses, and runtime access/transport
  metadata are generated from OpenAPI; CI rejects route, access, coverage, and generated-code drift.
  A frozen pre-1.0 baseline also rejects breaking input/output changes, and package-consumer smoke
  coverage verifies artifact shape. A 77-member additive namespace baseline and documented deprecation
  window protect the hand-designed facade; registry publication and long-term support ownership remain pending.
- `modules/` is a versioned, dynamically discovered catalog, not an executable plugin runtime;
  start/stop is single-process control state and unknown names are rejected.

These are architectural constraints, not hidden guarantees. A change that removes one should include
the coordination model, security review, migration path, and regression coverage.

## 9. Decision and implementation guides

Use these records for the detailed contracts and historical test evidence behind the current model.
They complement this architecture; an accepted preparation slice is not a deployed feature.

| Topic | Detailed records |
|---|---|
| Baseline and identity | [Foundation and legacy mapping](collaboration-foundation.md), [identity registry](collaboration-identity-store.md), [membership and deployment policy](collaboration-access-store.md) |
| Audited authority | [Policy audit](collaboration-policy-audit.md), [identity binding and retirement](collaboration-identity-lifecycle.md) |
| Session lifecycle | [Durable auth source](collaboration-auth-source.md), [Session commands](collaboration-session-commands.md), [account deletion](collaboration-account-deletion.md), [password rotation](collaboration-password-change.md) |
| Explicit provisioning | [Empty-namespace bootstrap](collaboration-bootstrap.md), [local provisioning tool](collaboration-provisioning.md), [read-only reconciliation](collaboration-reconciliation.md) |
| Domain independence | [Task catalogue and eBPF adapter](task-domain-boundary.md) |
| Work storage | [Task store](task-instance-store.md), [immutable Artifact revisions](artifact-revision-store.md), [Review history](review-record-store.md) |
| Private Session operations | [Manual Tasks](session-task-commands.md), [Artifacts](session-artifact-commands.md), [Task inputs](session-task-inputs.md), [human Reviews](session-review-commands.md) |
| Definition and content revisions | [Catalogue-backed Tasks](session-catalog-tasks.md), [Draft input replacement](session-task-revisions.md) |
| Explicit content HTTP composition | [Manual adapter](task-content-http.md), [catalogue adapter](catalog-task-content-http.md), [text publication](text-artifact-http.md) |
| Explicit create-only draft publication | [Manual attempt](session-task-draft-publication.md), [catalogue attempt](session-catalog-task-draft-publication.md) |
| User-facing content editing | [Local task payload editor](editor.md) |
