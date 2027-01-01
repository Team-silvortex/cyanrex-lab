# scripts

[简体中文](README.zh-CN.md)

Development, validation, operation and distribution tools for Cyanrex. They cover both the existing
teaching runtime and explicit collaboration preparation; a test runner or provisioning tool does not
activate the general platform in an existing deployment.

| Need | Start here |
|---|---|
| Check groups, reviews or file panels | `node scripts/check-collaboration-ui.mjs` · [Modules and options](../docs/en/architecture.md#collaboration-ui) |
| Preview a synthetic request or test OpenAI, a local model and the editor | `node scripts/check-text-model.mjs --openai` · [Opt-in live check](../docs/en/testing-guide.md#text-model-checks) |
| Choose tests by module and boundary | [Current testing guide](../docs/en/testing-guide.md) |
| Understand which services are live or preparatory | [Platform map](../docs/en/platform-network.md) |
| Initialize or inspect a fresh collaboration authority | [Native provisioning guide](../docs/en/collaboration-provisioning.md) |
| Deploy an existing package through SSH | [Classroom connection](../docs/en/classroom-connection.md) |
| Distinguish current results from old snapshots | [Project status](../docs/en/project-status.md), [development history](../docs/en/development-history.md) |

Database fault runners require disposable synthetic data; privileged smoke tests require an explicitly
disposable host. Do not repurpose runtime data, `.run/` configuration, backups or rollback images as test
fixtures or build-cache cleanup targets. The script catalogue below retains individual prerequisites.

- `check-instance-conflicts.sh`: preflight checker for multi-instance launches:
  - verifies requested engine/frontend/Postgres ports are free
  - detects whether a compose project with the same instance ID is already running
  - supports `--allow-existing-running` for re-attach flows
  - supports concurrent launch safety by preflighting duplicate ports and project IDs
- `start-lock.sh`: shared runtime helper loaded by `start.sh` for same-instance
  write-operation mutual exclusion (start/stop); status and log reads do not hold it.
- `runtime-config.sh`: shared source-launcher/diagnostic target selection. CLI beats nonempty inherited
  environment, then literal `.env` selectors, then defaults; canonical project identity is selected
  before locking. Compose receives the explicit absolute env-file path. Other startup `.env` settings
  retain trusted shell semantics, with a final target-drift check.
- `test-platform-login-connection.sh`: exact disposable PostgreSQL selections for retained internal
  login, restricted issuer permissions, OTP/stock/faults and real password-work gaps. Requires an
  explicit `CYANREX_TEST_DATABASE_URL`; it never initializes, migrates or targets an application database implicitly.
- `test-platform-login-http.sh`: seven exact disposable PostgreSQL selections for the independent,
  unmounted login router, real restricted-role Cookie issuance, response admission and cancelled
  delivery. Requires explicit `CYANREX_TEST_DATABASE_URL`; no host startup or application database fallback.
- `test-platform-storage-open.sh`: seven exact disposable PostgreSQL selections for complete trusted
  declarations to retained bindings, readonly permissions, original identity drift and real marker
  waits/cancellation. Requires explicit `CYANREX_TEST_DATABASE_URL`; it starts no host or installer.
- `test-platform-session-router.sh`: seven exact disposable PostgreSQL cases for login/query/logout
  over one original binding, independent clone-shared admission lanes, original drift and cancelled
  delivery. Requires explicit `CYANREX_TEST_DATABASE_URL`; it mounts no application or listener.
- `test-platform-task-index-connection.sh`: eight exact disposable PostgreSQL cases for retained
  owner-private metadata, restricted privileges, drift, observed expiry waits, HTTP admission and
  an actual capless loopback child. Requires explicit `CYANREX_TEST_DATABASE_URL`; no deployed service.
- `test-platform-task-content-connection.sh`: eight exact disposable PostgreSQL cases for owner-private
  empty/text Task reopening, original descriptors, exact revisions, corruption, expiry and read-only
  HTTP/actual host admission. Requires explicit `CYANREX_TEST_DATABASE_URL`; no writes or browser saving.
- `test-platform-task-create-connection.sh`: eight exact disposable PostgreSQL cases for owner-private
  empty manual Draft creation, original bindings, narrow write permissions, final Session checks,
  conflicts/unknown outcomes and HTTP/actual host admission. Requires explicit `CYANREX_TEST_DATABASE_URL`;
  see [the create boundary](../docs/en/platform-task-create-connection.md). No payload publication or browser saving.
- `test-platform-task-create-browser.sh`: fourteen explicit mocked Chrome cases for the optional
  Session page's title-only empty Task creation, one-shot confirmation, strict 201, retained local
  comparison pins, terminal uncertainty, lifecycle/denial isolation and five-language touch layout.
- `test-platform-browser-task-create.sh`: one exact disposable SQL/plain-host browser selector for
  natural Cookie login, Cancel/no writes, owner-private empty creation/outbox, unchanged Artifacts,
  explicit fresh reopening and revoked-Session refusal. Requires the explicit test database and
  browser tools; does not establish TLS, normal-app/SDK, payload attachment or deployment acceptance.
- `test-platform-task-first-body-browser.sh`: twelve explicit mocked Chrome cases for adding exactly
  one optional text to an explicitly read empty Draft; dual flags, Cancel/no writes, separate strict
  Artifact/Task confirmations, terminal partial outcomes, quarantine and five-language touch layout.
- `test-platform-browser-task-first-body.sh`: three plain loopback SQL/browser checks cover first-text
  publication, a revoked PUT leaving the Artifact and empty Task intact, and a lost delivery response.
  Actual SQL queues distinguish confirmed Artifact from pending Task; no extra grants or TLS/LAN acceptance.
- `test-platform-browser-collaboration.sh` checks the [opt-in review host](../docs/en/platform-loopback-host.md#optional-invitations-and-reviews)
  on disposable PostgreSQL. It tests startup refusal, HTTPS role checks and three separate Chrome sessions through
  delivery, invitation, discussion, acceptance, restart, revision change and revocation.
- `test-platform-task-append-body-browser.sh`: explicit mocked Chrome cases for one new final text on
  an opened nonempty Draft, unchanged/read-only prefix, exact one-POST/one-PUT review, limits and no replay.
- `test-platform-browser-task-append-body.sh`: two exact disposable plain SQL/browser selectors for
  append success and Session-revoked PUT, preserving old pins/bytes/files and independently confirmed outcomes.
- `test-platform-task-replace-connection.sh`: ten exact disposable PostgreSQL cases for manual Draft
  manifest replacement, expected revisions, original bindings, exact old/new owned text, current authority,
  deferred faults and HTTP/actual host admission. Requires explicit `CYANREX_TEST_DATABASE_URL`;
  see [the replacement boundary](../docs/en/platform-task-replace-connection.md). No Artifact publication or browser saving.
- `test-platform-loopback-host.sh`: eight exact disposable PostgreSQL selections for actual capless
  CLI startup, HTTP Session operations, original drift, permissions and observed signal drain. Requires
  explicit `CYANREX_TEST_DATABASE_URL`; creates only owned test children, not a deployed LAN/TLS service.
- `test-platform-loopback-tls-host.sh`: eight exact disposable PostgreSQL/actual loopback host
  selections. Requires explicit `CYANREX_TEST_DATABASE_URL` and OpenSSL only for synthetic test identity
  generation; verifies Secure Cookie flow, peer refusal, original bindings, signal drain and optional
  plain/TLS service notifications, not installed supervision or LAN/browser deployment.
- Run `node scripts/inspect-test-builds.mjs` to count distinct test binaries under
  `engine/target/debug/deps`. Hard links count once. The check is read-only and skips linked directories.
  See [local build disk usage](../CONTRIBUTING.md#local-build-disk-usage) for cleanup instructions.
- The [Rust CI job](../.github/workflows/ci.yml) uses a [job-only dev profile](../.github/rust-ci.toml)
  shared by the tests and browser builds. It keeps source lines in backtraces and optimizes only
  `argon2`, `sha2` and `sqlx-postgres`. Work factors, test data, checks and deadlines stay fixed.
  After the default tests, `index-rust-ci-tests.mjs` uses one locked Cargo build report to identify
  the current test programs. It records the exact path Cargo reported under `debug/deps/` or
  `debug/build/cyanrex-engine/<hash>/out/`. For the latter, the directory hash must match
  the executable suffix. The SQL scripts use `lib/ignored-tests.sh` to run each original
  inventory check and exact case separately in the package directory. A missing indexed target
  fails the job. Local runs and both browser phases still use Cargo.
  Keep the same build inputs throughout the job and never reuse
  `CYANREX_CI_TEST_INDEX` between jobs or set it in a development shell.
- `quality-gate.sh`: single-command quality gate for submit/CI checks.
  - every mode also checks file length, version/OpenAPI drift, and repository tooling
  - default: run backend + frontend + JavaScript SDK checks
  - `--backend-only`: run common preflight + backend checks
  - `--frontend-only`: run common preflight + frontend checks
  - `--sdk-only`: run common preflight + JavaScript SDK build, tests, and audit
  - `--format-only`: run common preflight + Rust format check
  - `--permissions-only`: run common preflight + permission regression checks
  - `--security`: add the security audit to the default backend/frontend/SDK checks
  - `--security-only`: run common preflight + security audit check
  - `--no-npm-install`: skip `npm ci` during frontend and SDK checks
  - `--compact` keeps every check and minimizes Rust test output. Use the regular gate for debugging.
- `test-prepared-resource-sql.sh`: runs two exact shared-resource SQL helper cases against an explicit
  disposable `CYANREX_TEST_DATABASE_URL`. Checks ordinary-table predicate/decoding order and
  transaction-local isolation/timeouts with single-connection rollback/drop recovery. It does not
  install schemas, connect prepared stores to the live app or replace the per-store/Session suites.
- `test-task-storage.sh`: explicitly runs all fifteen task-instance PostgreSQL cases, requiring
  `CYANREX_TEST_DATABASE_URL` for a disposable database. Each exact test name must exist before it runs.
  CI uses the same script; tests create their own schemas and inject faults. Never point it at a
  deployed database. `tests/postgresCi.test.mjs` checks that the explicit list includes every case.
- `test-session-task-content.sh`: runs thirty-three exact schema-3 current-Session content PostgreSQL
  cases: explicit manual/catalogue modes, composed bound/unbound metadata, full-definition admission, ordered text, private ownership,
  metadata edits/removal, old/new post-write byte checks, namespace pins, lifecycle expiry/revocation,
  commit/cancellation and competing edits. Requires only
  an explicit disposable database; does not expose public commands or connect the browser editor.
- `test-session-task-draft-publication.sh`: explicitly selects the create-only draft stepper's
  PostgreSQL cases against a disposable `CYANREX_TEST_DATABASE_URL`. Checks confirmed partial
  publications, stopped uncertain steps, cancellation, current authority and final stored-byte
  verification. Progress is caller-owned memory, not a durable receipt or browser-save API.
  `tests/sessionTaskDraftPublication.test.mjs` guards the complete selection and internal-only wiring.
- `test-session-catalog-draft-publication.sh`: selects eight exact independent catalogue publication
  SQL cases (behavior two, faults three, lifecycle one, waits two) against an explicit disposable
  `CYANREX_TEST_DATABASE_URL` and private files. Covers composed package/version/binding metadata,
  one-write steps, current authority, effective fault counters, full definition/manifest confirmation,
  conflicts without adoption, observed cancellation/expiry waits and retained uncertain targets.
  Seven Task/Artifact-table plus file snapshots distinguish unchanged rejections from the failed
  second Artifact publication's exact orphan blob; typed errors are not rollback proof or blanket
  auth-table preservation. The four default preparation and eight internal receipt/cancellation
  cases are separate inventory, not execution evidence. No manual checkpoint/journal conversion,
  retry, restore, provider assessment, public HTTP/SDK/browser or live deployment is enabled. This
  publication runner does not convert catalogue attempts into manual observation/recovery types;
  independent C2-AA catalogue observation is selected separately.
- `test-session-catalog-draft-observation.sh`: selects eight exact independent catalogue observation
  SQL cases (behavior three, faults two, lifecycle one, concurrency two) against an explicit disposable
  `CYANREX_TEST_DATABASE_URL`. Covers original-Session/state admission, full frozen definitions and
  ordered bytes, valid changes versus typed same-pin/manual/binding corruption, scoped invisibility,
  current authority, observed cancellation/expiry waits and separately explicit pending creators.
  Preservation snapshots use selected source/Artifact/Task table MD5s, file SHA-256/length/mode and
  root identity/mode, not raw-row equality or every deployment schema. Effective fault counters and
  independently measured rollback/orphan counts do not make `NotVisible` a rollback proof. Four
  public default and six internal comparison/admission cases are separate inventory, not SQL
  execution evidence. Reports never adopt progress, enable retry, convert manual/recovery types or
  connect HTTP/browser saving, providers, issuer, migrations or deployment.
- `test-session-task-draft-observation.sh`: runs twelve exact current unconfirmed-target observation
  cases against an explicit disposable database. Checks matching or changed records, owner-filtered
  visibility, original-Session authorization, pending writers, expiry, cancellation and damaged bytes.
  Observation is business-read-only and never confirms, retries or resumes the stopped publication.
  `tests/sessionTaskDraftObservation.test.mjs` guards the readers, internal-only wiring and CI list.
- `test-session-task-draft-inspection.sh`: selects twelve exact parsed-checkpoint inspection cases
  against an explicit disposable database. A current Session and trusted workspace authorize one
  read; reported metadata neither restores an attempt nor proves the original writer or commit.
  Checks metadata/text profiles, owner isolation, typed faults, expiry, pending writers and cancellation.
  `tests/sessionTaskDraftInspection.test.mjs` guards this separate internal reader and the full CI list.
- `test-session-task-draft-intent.sh`: selects twelve exact immutable intent registration and
  current-Session read cases against an explicit disposable database. Checks original-attempt admission,
  private ownership, journal installation identity, conflicts, corruption, expiry and cancellation.
  Registration neither publishes resources nor gates, resumes or retries the existing draft stepper;
  `tests/sessionTaskDraftIntent.test.mjs` guards that boundary and the exact CI selection.
- `test-session-task-draft-dispatch.sh`: selects fourteen exact two-phase journaled dispatch cases
  against an explicit disposable database. Covers fresh schema-2 admission, write-before-dispatch,
  current ownership/Session checks in both transactions, atomic markers and resource SQL, full-prefix
  and table pins, faults and cancellation. No recovery/retry or public/browser API is enabled.
  `tests/sessionTaskDraftDispatch.test.mjs` guards the sealed boundary and complete CI selection.
- `test-session-task-draft-journal-inspection.sh`: selects ten exact schema-2 journal inspection cases
  against an explicit disposable database. Checks current owner/account visibility, complete recorded
  prefixes including the final Task, schema/pin corruption, expiry and cancellation. It does not read
  resources/files, restore a wrapper or grant retry. `tests/sessionTaskDraftJournalInspection.test.mjs`
  guards this internal-only reader and exact CI selection; inventory is not a passing-run claim.
- `test-session-task-draft-journal-observation.sh`: selects twelve exact recorded-step resource
  observation cases against an explicit disposable database. Checks ordinal/visibility distinctions,
  borrowed same-transaction Artifact/Task reads, full original journal/nonces/first pins, current
  authorization, faults and cancellation. Body-free output still reads files, but never returns a
  receipt or retry/recovery permit. `tests/sessionTaskDraftJournalObservation.test.mjs` guards the
  private composition and exact CI inventory; selection alone is not passing-run evidence.
- `test-durable-session-boundary.sh`: runs seventeen exact source-only Session PostgreSQL cases.
  Covers namespace/table identity, filtered or incompatible storage, post-write metadata/redirect
  faults, two-transaction login pins and logout/expiry ordering. Requires an explicit disposable
  database, not a registry or live deployment. `tests/durableSessionBoundaryCi.test.mjs` guards exact
  selection and CI wiring. Three 2026-10-07 cases add invalid/boundary Session expiry, login-writeback
  and password-change guard coverage; the selection count is not a new passing-run claim or public issuer.
- `test-durable-reconciliation.sh`: selects seventeen exact read-only lifecycle PostgreSQL cases,
  checking each name before execution. The original twelve cases are joined by two Session-expiry
  and three registry-timestamp cases from 2026-10-07, covering invalid/finite times, precise error stages
  and rejected Session commands. Source expiry remains an SQL-only boolean, without raw timestamp
  disclosure. Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`; this is not a repair,
  deployed-data acceptance or blanket timestamp-safety check. Results remain dated in project status.
- `test-registry-timestamps.sh`: selects sixteen exact SQL cases across identity storage, identity audit,
  policy audit and reconciliation. Covers nullable-retirement validity, mandatory audit times, finite
  boundaries, old history/replay and append readback. Accepts no arguments and requires an explicit
  disposable `CYANREX_TEST_DATABASE_URL`. These cases also belong to their full suites and must not be
  counted twice; the runner neither repairs data nor claims all timestamps are safe.
- `test-durable-session-cleanup.sh`: runs exact library PostgreSQL regressions for explicit expired
  Session maintenance, bounded batches and selected-row/source confirmation. Requires an explicit
  disposable `CYANREX_TEST_DATABASE_URL`; fault fixtures must never target a deployed source. This is
  not an operational cleanup command, automatic schedule or proof of globally bounded Session storage.
  Dated execution results belong in project status.
- `test-durable-password-profile.sh`: runs six exact prepared-password PostgreSQL cases: invalid
  stored profiles, unchanged existing Sessions, failed rotation, explicit writer compatibility and
  post-write trigger rollback. Requires an explicit disposable database; no live auth switch or
  automatic credential migration. `tests/durablePasswordProfileCi.test.mjs` guards CI selection.
- `test-durable-login-password.sh`: runs exact library PostgreSQL regressions for missing-account
  prepared-login password work and its database/worker boundary. Requires an explicit disposable
  `CYANREX_TEST_DATABASE_URL`; synthetic fixtures must not use live credentials or a deployed source.
  This checks the shared verification path, not constant-time login, comprehensive enumeration
  resistance or public Session issuance. Dated execution results belong in project status.
- `test-durable-otp-freshness.sh`: runs seven exact PostgreSQL cases in the library test binary with
  private per-source test clocks: login/rotation writer and trigger waits, rollback, snapshot release
  while the password executor is held, unchanged-clock success and freshness versus composed consumption. Requires an explicit
  disposable database; changes no machine clock or live authentication. Source and CI guards
  live in `tests/durableOtpFreshness*.test.mjs`.
- `test-durable-otp-consumption.sh`: eleven exact library PostgreSQL cases for schema-2 atomic OTP
  consumption: independent sources, reopen/logout, rotation competition, exact account incarnations,
  version/shape rejection, write faults, deferred failure, cancellation and real counter collisions.
  Uses private test clocks and synthetic accounts; no public clock override or legacy-auth switch.
- `test-durable-otp-schema.sh`: four exact PostgreSQL cases for genuine schema-1 refusal, incompatible
  schema-2 counter shapes, fresh registration/bootstrap watermarks and injected initialization faults.
  Requires a disposable database with fixture DDL privileges; it does not migrate existing data.
  Both runners have exact-selection guards in `tests/durableOtp*Ci.test.mjs`.
- `test-platform-task-content-http.sh`: runs thirteen exact standalone HTTP-to-C2-M PostgreSQL cases.
  Covers private snapshots, transport admission without writes, current authorization after lock waits,
  exact text, transaction faults, concurrent edits and shared admission through response-body completion.
  Requires an explicit disposable database and
  private temporary files. The router is not mounted in the live app; these tests open no HTTP listener
  and do not establish browser, TLS/proxy, public content publication or deployment acceptance.
- `test-platform-text-artifact-http.sh`: ten exact standalone text-Artifact HTTP PostgreSQL cases.
  Covers current-Session publication, exact historical reads, text projection, private errors, body and
  slot limits, and a caller's independent publication-reference-to-Task fixture sequence. Requires an
  explicit disposable `CYANREX_TEST_DATABASE_URL` and private temporary files. No listener, automatic
  router merge, whole-draft transaction, browser, journal workflow or deployment acceptance is implied.
- `test-platform-catalog-task-content-http.sh`: eight exact independent catalogue Task-content HTTP
  PostgreSQL cases against an explicit disposable `CYANREX_TEST_DATABASE_URL` and private files.
  Covers trusted exact-reference composition, full metadata and bound/unbound identity across four
  commands, manual/owner privacy, old/new bytes, current Session/lifecycle, observed waits, write/commit
  faults and shared response-body/cancellation capacity. Rejection snapshots cover seven Task/Artifact
  resource tables plus all private-directory file names/bytes, not every auth/identity/audit table.
  The 28 default cases and three `tests/catalogTaskContentHttp.test.mjs` guards are separate inventory,
  not execution evidence. No live mount, listener, catalogue discovery, client-selected mode, provider
  assessment, automatic router merge, journal P–W integration or browser saving is enabled.
- `test-task-content-storage.sh`: runs twenty-one exact schema-3 content-storage PostgreSQL cases,
  including metadata-only edits, schema-2 rejection, complete outbox snapshots and injected faults.
  Requires a disposable database; this trusted-store suite does not prove Session or browser saving.
  CI and `tests/postgresCi.test.mjs` verify the full exact selection before execution.
- `test-artifact-storage.sh`: runs all seventeen immutable-content PostgreSQL cases, including private
  file faults and Task revision pins. Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`;
  private file fixtures use the temporary directory. CI runs the storage scripts and validates exact
  case selection. No deployed database or runtime content directory is suitable for these tests.
- `test-review-storage.sh`: runs all seventeen Review PostgreSQL cases, including immutable comment
  history, human/rule separation, rollback/corruption and a non-teaching Artifact/Task/Review fixture.
  Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`; CI verifies and executes each exact case.
  Reviewer attribution in these fixtures is trusted input, not a Session authorization test.
- `test-review-delegation-store.sh` / `test-review-delegation-sql-origin.sh`: exact disposable PostgreSQL
  reviewer-ledger and frozen physical SQL-origin cases: immutable history, owner-account filters,
  drift, quota/concurrency and rollback. No ambient database, Session issuance, shared bytes or acceptance.
- `test-session-review-delegation-metadata.sh`: exact disposable PostgreSQL current-Session
  owner-only reviewer-ledger metadata reads and revocation, using one original Source transaction.
  Covers exact owner/account privacy, current authority, retained SQL pins, deferred faults and fencing;
  resource or reviewer loss does not prevent revocation. Requires explicit `CYANREX_TEST_DATABASE_URL`.
  Trusted schema-2 records are not authenticated issuance or shared-read authority; no bytes, route,
  installer, migration, public mount, delivery or Task acceptance is enabled by this internal adapter.
- `test-session-review-delegation-preflight.sh` requires a disposable `CYANREX_TEST_DATABASE_URL`
  and uses private temporary Artifact files. The cases check both participants, the policy and time
  window, the exact Task revision and the ordered Artifact references and bytes. They cover manual
  and catalogue Tasks on storage schemas 2 and 3, including an expired review window after a Task
  lock wait and an expired owner Session after an Artifact lock wait. A successful check grants
  no access and writes no delegation.
- `test-session-review-delegation-issue.sh` requires a disposable `CYANREX_TEST_DATABASE_URL`
  and private temporary Artifact files. It checks the owner's current Session when issuing an
  exact-version delegation into a fresh schema-3 ledger. Cases cover the Review and acceptance tables,
  copied records, replacement of the Source or Artifact root, competing requests for one ID, expiry
  while waiting, rollback after deferred changes and revocation after reviewer or resource loss.
  A standard delegation permits reading the specified work only.
- `test-session-review-delegation-read.sh` requires a disposable `CYANREX_TEST_DATABASE_URL`
  and private temporary Artifact files. It checks that the designated reviewer can open only the
  delegated Task revision and its pinned contents in the original order, including Tasks without
  attachments. Cases cover unrelated accounts, retirement, changed or missing content and concurrent
  revocation. Lock waits cross the delegation expiry on a Task and the reviewer Session expiry on an
  Artifact. The read command creates no Review or Task acceptance.
- `test-session-delegated-review.sh` requires a disposable `CYANREX_TEST_DATABASE_URL` and private
  temporary Artifact files. It checks that the owner must explicitly invite the reviewer to submit
  one opinion on the exact Task revision. The owner can read that opinion while the delegation and
  work remain valid. Cases cover competing submissions, altered content, revocation, expiry after
  writing and rollback after deferred changes. Approval does not automatically accept the Task.
- `test-session-task-acceptance.sh` requires a disposable `CYANREX_TEST_DATABASE_URL` and private
  temporary Artifact files. The owner can accept a Task revision only after an invited reviewer
  approves it under the specified policy. Each ledger allows one acceptance per revision and
  leaves the Task status unchanged. Cases cover competing invitations, revocation, expiry during
  a write, rollback and preservation of earlier decisions when the Task changes.
- `test-session-review-http.sh` requires a disposable `CYANREX_TEST_DATABASE_URL`. It sends
  requests through a standalone router with independent owner and reviewer Sessions. Cases cover
  read-only shares, ordered Artifact bytes, invitations, opinions, explicit acceptance of an exact
  revision, revocation and rejection of unauthorized requests. The tests open no listener and do
  not exercise a browser or the platform host.
- `test-platform-review-preflight.sh` requires an explicit disposable `CYANREX_TEST_DATABASE_URL`
  with permission to create temporary roles and databases. Seven cases exercise the opt-in platform
  router with a low-privilege connection. They check the original storage, identity and read access
  for the review schema and its five tables, both participants, the Task revision and pinned content.
  They also verify that a changed ledger binding or an expired review window stops a preflight
  waiting for a Task row lock. A successful preflight grants no access and writes no delegation.
  Four additional cases exercise the combined router, including two-person review with an
  attachment, read-only sharing, rejection after preflight, binding mismatches and shared
  request capacity. Session commands use a separate source from the read-only preflight.
  The Gewyvern case publishes one synthetic release summary under the owner's Session and
  checks that only the invited reviewer may respond. It never launches the external tool.
  The replica case checks authorized history before and after revocation. On Linux it also
  uses two disposable paired identities and fresh TLS connections over in-memory streams.
  No ports are opened and no operator identity directory is read.
- `test-session-task-storage.sh`: runs all seventeen Session-authorized private manual Task cases,
  including ownership, retirement/recreation, logout/expiry ordering, transaction faults and namespace
  restoration. Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`; CI verifies and executes
  every exact case. These are synthetic internal authorization fixtures, not deployed workflow tests.
- `test-session-artifact-storage.sh`: runs all eighteen Session-authorized private Artifact cases,
  including exact-content access, revision locks, account lifecycle and file/database failure boundaries.
  Requires an explicit disposable `CYANREX_TEST_DATABASE_URL` and private temporary files; CI verifies
  the complete list and executes every exact case. Retained files in these fixtures are not live data.
- `test-session-task-inputs.sh`: runs all twenty Session-authorized Task/Artifact input cases,
  including pinned content, private ownership, multi-namespace checks, post-write verification and
  concurrent logout/expiry/revocation. Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`;
  CI checks and executes every exact case. File corruption and database fault fixtures are synthetic.
- `test-session-review-storage.sh`: runs all eighteen Session-authorized private human Review cases,
  including exact targets/evidence, policy/source restrictions, namespace pins, post-write checks,
  lifecycle revocation, expiry/logout ordering and cancellation. Requires an explicit disposable
  `CYANREX_TEST_DATABASE_URL`; the runner checks every exact name before execution. These fixtures
  do not establish cross-user review authority, policy execution, historical Session authorship or
  Task acceptance. Executed results are recorded separately in project status.
- `test-session-catalog-tasks.sh`: runs all twenty Session-authorized catalogue Task cases, including
  exact bound/unbound definition snapshots, provider-free single/composed metadata construction, provider independence, zero-input
  metadata checks, private inputs,
  namespace/write faults and Session ordering. Requires an explicit disposable `CYANREX_TEST_DATABASE_URL`;
  the runner checks each exact name before execution. Synthetic fixtures verify metadata admission,
  not provider assessment, typed evidence validation or Task acceptance. Executed results remain in
  project status.
- `tests/taskCatalogComposition.test.mjs`: guards explicit metadata-only composition, bounded
  input/flattened counts before copying, exact-reference overlap rejection and unchanged typed,
  manual and public construction boundaries. Source checks are not execution of the pure Rust or Session composition SQL cases,
  package authentication, provider assessment or public/browser acceptance.
- `tests/taskAssessmentBinding.test.mjs`: guards nullable definition fields versus mandatory
  assessment-result pins and manual identity, exact Session SQL inventories, and the absence of
  assessment dispatch or public/manual-publication promotion in metadata-only paths.
  Source guards do not run those Rust/SQL cases or establish old-binary reading of new double-null
  records, a migration, public commands, automatic Review issuance or Task acceptance.
- `tests/catalogTaskContentHttp.test.mjs`: three structural guards for trusted typed catalogue
  state, strict streaming reference objects, shared security/admission/Session command wiring,
  unchanged manual/publication/API/SDK/browser boundaries and the exact 28-default/eight-SQL inventory.
  They do not execute those Rust/SQL cases, assess definitions or prove a mounted/deployed workflow.
- `tests/sessionCatalogDraftPublication.test.mjs`: six structural guards for the independent opaque
  typed catalogue attempt, definition freeze before allocation, token domain, one existing Session
  write per advance, complete `Some` confirmation, two shared pure helpers and unchanged manual/recovery
  wiring. They check the four-default/eight-internal/eight-exact-SQL inventory and runner/CI selection,
  not Rust/SQL execution, provider assessment or a deployed publication workflow.
- `tests/sessionCatalogDraftObservation.test.mjs`: six structural guards for the immutable catalogue
  observer, original-token/state admission, delegation to existing current-Session readers, exact
  full-definition/ordered-text comparison, body-free DTO and unchanged manual/journal/public wiring.
  They check the four-default/six-internal/eight-exact-SQL inventory and runner/CI selection, not
  database/file execution, historical commit or rollback, adopted confirmation or recovery authority.
- `test-session-task-revisions.sh`: runs all seventeen Session-authorized Draft input replacement
  cases. Covers exact old/new content, ordered 32+32 references, schema 2/1 compatibility, catalogue
  policy, private ownership, stale saves, trigger/commit faults, expiry and cancellation. Requires an
  explicit disposable `CYANREX_TEST_DATABASE_URL`; checks each exact test exists before execution.
  Artifact publication is separate; these synthetic tests never target deployed data.
- `check-npm-audit.mjs <package-directory>`: shared local/CI production-dependency audit with the
  existing moderate severity threshold. Retries only transient connection errors, rate limits/server
  failures, and npm's retired Quick fallback, at most three attempts with 1s/2s backoff and a 60s limit
  per attempt. Vulnerability reports are never retried; authentication, certificate, lockfile, invalid
  report, and persistent network errors still fail the gate. Does not install or fix dependencies.
- `tests/npmAudit.test.mjs`: audit scope, timeout, retry, and fail-closed regressions, included in every
  quality-gate mode. A loopback mock also exercises the real npm CLI without contacting external registries.
- `check-security-audit.sh`: audit Rust dependencies against a tracked exception registry.
  - reads `scripts/security-audit-exceptions.json`
  - reports explicit exceptions and fails on unapproved advisories
- `check-version-sync.sh`: keeps the Engine, frontend, SDK, lockfiles, and release-facing docs on
  the same semantic version, including the generated OpenAPI document and current `CHANGELOG.md`
  release heading. `engine/Cargo.toml` is the canonical source.
- `release-preflight.mjs`: validates a clean committed candidate before tagging, or verifies an existing
  annotated version tag against every synchronized version field, dated changelog entry, and release doc.
- `tests/releasePreflight.test.mjs`: argument, drift-reporting, clean-tree, lightweight/annotated Tag,
  and immutable historical-tree release regressions.
- `release-metadata.mjs`: writes machine-readable offline-package provenance with Git source state,
  image references/content IDs/build mode, and streamed image-archive SHA-256; `--verify` checks an
  extracted package, while `--expect-*` flags bind a Tag candidate to its version, revision, source state,
  and image mode.
- `tests/releaseMetadata.test.mjs`: metadata validation, Git-state detection, path privacy, tamper, and
  checksum-binding regressions.
- `generate-openapi.mjs`: generates `engine/openapi/openapi.json` from the registered Axum routes,
  access rules, and maintained component schemas; use `--check` to reject stale output.
- `openapi-contract.mjs`: checks exact Engine/OpenAPI route and access-tier parity, expected Engine/SDK
  coverage, operation metadata, version sync, and schema references.
- `check-functional-network.mjs`: read-only validation of the dated
  [functional-network inventory](../docs/en/functional-network.md). Checks unique API ownership,
  module/workflow connections, all current pages, catalog IDs and referenced source fingerprints.
  Run explicitly after reviewing a source snapshot; drift means the inventory needs review, not
  that runtime acceptance passed or failed. It never refreshes hashes or changes a service.
- `tests/functionalNetwork.test.mjs`: positive/negative inventory and drift-checker regressions,
  included in the common tooling tests. These do not dynamically execute product workflows.
- `check-current-capability-network.mjs`: read-only schema-2 current source projection, exact historical-cell coverage and confined file references; edge authority/failure/next gates remain separate from endpoint scores. [Interpretation](../docs/en/current-capability-network.md). The common test glob runs its unit and inventory guards; it does not execute referenced module tests. `--markdown en|zh-CN` prints coordinates. `--chains en|zh-CN` shows each path, explicit steps and its first missing connection.
- `check-capability-tensor.mjs`: read-only validation of the dated reviewed
  [architecture/capability/implementation/maturity inventory](../docs/en/capability-maturity.md).
  Checks sparse coordinates, four independent scores, evidence/path references and ordered edges;
  it does not run referenced tests or certify deployment. The exported `renderTensorRows` produces
  the bilingual score tables. `tests/capabilityTensor*.test.mjs` validate constraints, the repository
  inventory and both reading views as part of the common test glob. Historical functional-network
  fingerprints and evidence dates remain untouched.
- `tests/openapiContract.test.mjs`: parser and drift-reporting regressions for the contract checks.
- `generate-sdk-types.mjs`: converts OpenAPI component schemas into the committed
  `sdk-js/src/generated/openapi.ts` type map; use `--check` to reject stale SDK models.
- `tests/sdkTypeGenerator.test.mjs`: JSON Schema-to-TypeScript rendering regressions.
- `generate-sdk-operations.mjs`: generates the 65 browser-facing SDK operation inputs, responses,
  access/transport metadata, and operationId registry while excluding the signed Runner Agent protocol.
- `tests/sdkOperationGenerator.test.mjs`: operation transport, parameter, response, and Agent-boundary
  generation regressions.
- `generate-agent-tools.mjs`: generates 28 explicitly reviewed JSON tool definitions from OpenAPI,
  expanding local schemas and refusing path/method/access drift; `--check` rejects stale output.
  It never grants model authority or automatically exports every SDK operation.
- `tests/agentToolGenerator.test.mjs` and `tests/aiAgentSettingsContract.test.mjs`: catalogue isolation,
  schema/reference guards and teacher-only nonsecret configuration contract regressions.
- `sdk-surface-compatibility.mjs`: checks the frozen additive-only `CyanrexClient` namespace/method
  baseline and rejects removed or renamed public member paths; `--write-baseline` is review-only.
- `tests/sdkSurfaceCompatibility.test.mjs`: nested surface extraction, removal, additive growth, and
  deterministic baseline regressions.
- `api-compatibility.mjs`: compares the current Engine contract with the frozen SDK baseline and
  rejects removed operations, access changes, narrowed inputs, or weakened successful responses.
  - `--write-baseline` intentionally replaces the baseline after an approved compatibility reset
  - normal quality checks never rewrite the baseline
- `tests/apiCompatibility.test.mjs`: breaking/additive request, response, access, enum, and nullability
  compatibility regressions.
- `clean-macos-metadata.mjs`: removes `.DS_Store` and AppleDouble `._*` sidecars that can be
  mistaken for source files by Next.js after copying the repository through a macOS filesystem.
  The repository-wide CLI wraps `frontend/scripts/clean-macos-metadata.mjs`; frontend build/dev hooks
  use that context-local implementation so Docker builds do not require parent-directory scripts.
- `tests/dockerBuildInputs.test.mjs` checks the Engine build inputs and verifies that Cargo builds
  exactly the binaries copied into the runtime image. It also exercises the frontend prebuild hook
  with only the frontend context. Both builders discard intermediate cache files in the build layer.
- `frontend/scripts/sync-course-docs.mjs` updates the committed course copy from `docs/`. It stages
  changed files, removes obsolete entries and preserves unchanged files. Every quality gate uses
  `--check` to flag missing, changed and unexpected files without writing.
- `debug-system.sh`: collect environment/runtime diagnostics for local troubleshooting.
  - prints toolchain versions, kernel capability status, compose backend status, and port checks
  - intended for `./start.sh diagnose`
  - optional `.env` keys are read literally, never sourced; missing keys and failed checks do not abort the report
  - the validated loopback health GET ignores curl user/proxy settings and has connect/total limits of 3/10 seconds, not a whole-report deadline
- `tests/debugSystem.test.mjs` and `tests/startOperations.test.mjs`: isolated launcher/diagnostic regressions
  with synthetic configuration and fake deployment tools, plus a real hanging loopback HTTP peer;
  verify bounded probing, selector precedence, exact lock/volume identity, no read-only shell evaluation,
  target-drift rejection, log arguments, read/write lock separation and no credential xtrace.
- `runner-agent.sh`: prepare and manage the optional unprivileged Compose compiler Agent.
  - `start`, `stop`, `status`, `logs`, and secret-only `prepare` actions
  - creates a missing bootstrap token without printing it and mounts a mode-0600 Docker Secret
- `runner-agent-smoke.sh`: load runtime configuration and prefer the native Rust acceptance client for
  TOTP authentication, Agent discovery, a real compile check, result validation, and failure cleanup.
  Its shell/Python implementation remains as a compatibility fallback when the CLI is unavailable.
- `test-runner-agent-tools.sh`: verify secret generation, mode 0600, stable reuse, non-disclosure,
  safe Agent IDs, and shell syntax without starting Docker.
- `live-kernel-smoke.sh`: on a disposable privileged Linux stack, prefer the native Rust client to
  authenticate, require an empty attachment set, run the built-in Aya `sched_switch` ring-buffer
  template, require a uniquely bound kernel event, detach its exact pin, and reject residue. The
  shell/Python implementation remains a compatibility fallback. `CYANREX_KERNEL_SMOKE_REPORT`
  optionally writes atomic evidence bound to packaged release metadata and the runtime environment.
- `../engine/src/bin/cyanrex-release/`: native Rust release CLI. It handles complete Tag candidates,
  live-kernel evidence, verified extraction, extracted-package/image verification, and health,
  live-kernel, and Runner Agent acceptance. Evidence accepts legacy v1 reports while new reports use
  the self-contained v2 event binding.
- `live-kernel-evidence.py`: source-checkout compatibility implementation retained for parity regression
  coverage; new offline packages ship only the native release CLI.
- `release-tool-image.sh`: safely exports `cyanrex-release` from the built Engine image into an offline
  package and cleans up its temporary container.
- `test-live-kernel-smoke.sh`: mock successful, stale-event, and missing-event paths, validate generated
  and legacy evidence, exercise native-wrapper selection, reject tampering/metadata mismatches/duplicate
  keys, and require cleanup without loading a program into the local kernel.
- `release-candidate.py`: compatibility implementation of four-file Tag artifact verification retained
  for older environments and parity regression coverage.
- `release-package.py`: compatibility implementation for verifying and safely extracting an
  archive/checksum pair while older environments migrate to `cyanrex-release package extract`.
- `test-release-candidate.sh`: build a minimal valid candidate and reject checksum tampering, evidence
  substitution, modified package members, traversal, symbolic links, ambiguous archives, and output
  replacement while exercising both candidate and package-only extraction paths.

- `bench-event-stream.mjs <new-output-directory>`: serial release-mode loopback WebSocket pressure
  checks: paced 32-subscriber delivery, explicit lag closure under burst, and deadline cleanup of a
  real non-reading TCP client. Uses the private ignored test harness; excludes history, database,
  auth and browsers. Captures source hashes and three runs per case; refuses existing output paths.
- `bench-event-history-reads.mjs <new-output-directory>`: serial, database-free filtered-read matrix.
  Builds the release library test executable and invokes only its explicitly ignored manual benchmark;
  does not open a new public service API. Runs latest-200, sparse filtering, no-match, full-export,
  and synthetic mixed read/write cases, recording source hashes, per-run measurements, and three-run
  medians/ranges. Real frontend pages do not poll history at the mixed scenario's 10 ms interval.
  Requires Cargo's offline dependency cache, Node, and Linux GNU `time`; refuses existing output paths.
- `bench-mainline.mjs <new-output-directory> [repeats=3]`: serial release-mode, database-free service
  benchmark matrix. Runs the `mainline_bench` Rust example with prefilled event histories, subscriber
  filtering/JSON, snapshot readers, compiler cache/burst scenarios, and isolated local learning data.
  Writes per-run measurements, process resource counters, medians/ranges, and environment/source metadata.
  Records Engine source hashes and worktree status so uncommitted implementations remain distinguishable.
  Never overwrites an existing output directory. Requires Linux GNU `time`, Cargo, Node, and Clang.
  This is not an HTTP, PostgreSQL, kernel/eBPF, or remote-Agent end-to-end benchmark.
  Verify measurement helpers with `cargo test --manifest-path engine/Cargo.toml --release --locked --example mainline_bench`.
- `check-event-bus-performance.mjs <new-output-directory>`: the scheduled performance gate. Builds the
  reviewed baseline source and current Engine in release mode, injecting the **same current benchmark
  harness** into both. Uses one host/toolchain/runtime configuration and alternates baseline/current
  order across five paired rounds. Each run prefills every owner's history to capacity, then warms up
  before measuring 2,000,000 events per round (ten times the legacy event count); no database or
  subscribers are involved. This is not end-to-end or durable-write latency.
  - Each source builds in its own newly created empty Cargo target/build directory; cached benchmark
    artifacts are rejected. Only these owned temporary build directories are removed afterward;
    existing Cargo caches, frozen binaries and measurement reports remain intact.
  - `perf-baseline/event-bus-release-profile.json` pins the reviewed source ref, workload, runtime workers,
    repeat count and unchanged throughput/p50/p95/p99 limits. Updating the baseline is an explicit review,
    not automatic acceptance of a failing run. The old single-line JSON baseline remains historical.
  - Writes raw samples, per-run-percentile medians/ranges, source/harness/binary hashes, dirty-source status
    and compiler/host metadata to `result.json`; it does not pool percentiles into a synthetic request distribution.
    Inspect recorded durations and ranges: a faster implementation can still finish a run in under a second.
  - Rejects partial/failed runs, mismatched measurement contracts, legacy baseline JSON and existing output
    directories. No retries, database fallback or implicit network fetch of a missing baseline ref.
  - Supports `CYANREX_BENCH_BASELINE_REF`, `EVENTS`, `USERS`, `CONCURRENCY`, `PAYLOAD_SIZE`, `MAX_RECORDS`,
    `WORKERS`, `REPEATS` (each numeric key has the `CYANREX_BENCH_` prefix) and the four threshold variables below.
    `CYANREX_BENCH_OFFLINE=1` additionally requires Cargo's existing offline dependency cache.
  - Example: `CYANREX_BENCH_OFFLINE=1 node scripts/check-event-bus-performance.mjs .run/perf/event-bus-reviewed-01`.
    Use a new output directory for each run; do not compare release results directly with the legacy debug JSON.
- `bench-event-bus.sh`: run the legacy local event-bus throughput benchmark (debug build, empty initial
  history, no subscribers). Its publication metrics do not establish durable database throughput;
  `--verify` can observe the in-memory fallback, so it is not proof of successful persistence.
  - configurable through environment variables:
    - `CYANREX_BENCH_EVENTS`
    - `CYANREX_BENCH_USERS`
    - `CYANREX_BENCH_CONCURRENCY`
    - `CYANREX_BENCH_PAYLOAD_SIZE`
    - `CYANREX_BENCH_MAX_RECORDS`
    - `CYANREX_BENCH_POLICY=drop_oldest|drop_new`
    - `CYANREX_BENCH_BROADCAST_BUFFER`
    - `CYANREX_BENCH_VERIFY` (`1` enables)
    - `CYANREX_BENCH_VERIFY_TIMEOUT`
    - `CYANREX_BENCH_DATABASE_URL`
    - `CYANREX_BENCH_JSON` (`1` to include JSON output)
    - `CYANREX_BENCH_JSON_FILE` (append the JSON result line to a file)
    - `CYANREX_BENCH_LABEL` (optional benchmark label)
  - JSON result includes:
    - `throughput`
    - `avg_publish_latency_ms`
    - `p50_publish_latency_ms`
    - `p95_publish_latency_ms`
    - `p99_publish_latency_ms`
    - `max_publish_latency_ms`

- `bench-event-bus-compare.sh`: compare two named benchmark scenarios (`A` and `B`) and print a delta summary.
  - configure each scenario via `CYANREX_BENCH_<KEY>_A` and `CYANREX_BENCH_<KEY>_B`
    (with common `CYANREX_BENCH_<KEY>` fallbacks)
  - supported keys: `EVENTS`, `USERS`, `CONCURRENCY`, `PAYLOAD_SIZE`,
    `MAX_RECORDS`, `POLICY`, `BROADCAST_BUFFER`, `VERIFY_TIMEOUT`, `DATABASE_URL`
  - output default: `scripts/bench-event-bus-compare-<timestamp>.jsonl`
- `perf-regression-check.sh`: legacy single-run/debug comparison, no longer the scheduled CI gate.
  Run a benchmark in JSON mode, append result to JSONL history,
  and optionally compare against a baseline JSON with threshold checks.
  - outputs throughput/p50/p95/p99 latency deltas
  - supports fail-fast thresholds through environment variables:
    - `CYANREX_BENCH_MIN_THROUGHPUT_DELTA_PCT` (default `-5`, minimum throughput delta)
    - `CYANREX_BENCH_MAX_P50_INCREASE_PCT` (default `15`)
    - `CYANREX_BENCH_MAX_P95_INCREASE_PCT` (default `20`)
    - `CYANREX_BENCH_MAX_P99_INCREASE_PCT` (default `30`)
    - `CYANREX_BENCH_BASELINE_JSON` (optional path, single-line JSON baseline)
- `perf-baseline-capture.sh`: generate/update a single-line baseline JSON in one command.
  - default output: `scripts/perf-baseline/event-bus-baseline.json`
  - command:
    - `./scripts/perf-baseline-capture.sh`
  - run this after the system reaches steady-state baseline conditions and commit the output file.
- `perf-baseline/perf-thresholds.env`: baseline path and threshold presets for local regression runs.

Legacy JSON workflow (not the paired release gate):

```bash
# 1) generate baseline
./scripts/perf-baseline-capture.sh

# 2) run regression (with defaults)
set -a; source scripts/perf-baseline/perf-thresholds.env; set +a
./scripts/perf-regression-check.sh

# 3) run with custom thresholds
CYANREX_BENCH_MIN_THROUGHPUT_DELTA_PCT=-10 \
CYANREX_BENCH_MAX_P99_INCREASE_PCT=40 \
./scripts/perf-regression-check.sh
```

In CI, workflow `Performance Regression` can also consume a baseline by passing `baseline_json`.
- `package-distribution.sh`: build and package distributable artifacts for air-gapped deployment.
  - builds or pulls and exports PostgreSQL, Engine, and frontend Docker images
  - generates `deploy.sh`, `run.sh`, `stop.sh`, and a disposable `install-smoke.sh`
  - embeds `templates/deploy.sh`; normal startup validates and runs bounded typed-JSON health polling
    with the bundled `cyanrex-release smoke wait-health`, without a host curl/wget fallback
  - emits checksum-bound `release-metadata.json` without build-host absolute paths
  - outputs `dist/cyanrex-lab-<version>-<timestamp>.tar.gz` by default
- `distribution-install-smoke.sh`: packaged as `install-smoke.sh`; validates a freshly extracted
  release, including checksums, packaged image content IDs, service health, frontend CSP, login, and
  remote Agent compilation. Package/metadata validation, image inspection, and health JSON checks use
  Rust, so the packaged path does not require host Python. Cleanup preserves pre-existing runtime
  configuration and tokens; inherited host image overrides cannot replace candidate images. Set
  `CYANREX_SMOKE_RUN_LIVE_KERNEL=1` only on a disposable privileged Linux host to add live kernel
  attach/event/detach acceptance.
- `test-distribution-tools.sh`: static regression checks for packaging helpers and Compose runtime
  environment forwarding, plus non-publishing Tag candidate workflow invariants; included in every
  quality-gate mode.

Run it explicitly for a quick classroom readiness check:

```bash
./scripts/check-instance-conflicts.sh \
  --instance-id room-a \
  --engine-port 18080 \
  --frontend-port 13000 \
  --postgres-port 15433
```

Run quality checks before commit/PR:

```bash
./scripts/quality-gate.sh --format-only   # lightweight format + file-length check
./scripts/quality-gate.sh --backend-only   # backend + file-length check
./scripts/quality-gate.sh --frontend-only --no-npm-install   # frontend + file-length check
./scripts/quality-gate.sh --sdk-only --no-npm-install  # SDK build/tests + file-length check
./scripts/quality-gate.sh --security-only  # security audit only
./scripts/quality-gate.sh --permissions-only  # permission regression checks only
./scripts/quality-gate.sh --security       # adds security audit to full checks
./scripts/quality-gate.sh                  # full checks
```

Run security audit directly:

```bash
./scripts/check-security-audit.sh
```

Build a distribution package:

```bash
./scripts/package-distribution.sh --version 0.3.5
./scripts/package-distribution.sh --version 0.3.5 --compose-template docker/docker-compose.yml   # custom compose if needed
```

If you already have local images (for example CI or private registry preloads), package without rebuilding:

```bash
./scripts/package-distribution.sh --skip-build --engine-image myrepo/cyanrex-engine:0.3.5 --frontend-image myrepo/cyanrex-frontend:0.3.5
```

Packaging also honors `ENGINE_RUST_IMAGE`, `ENGINE_DEBIAN_IMAGE`, `ENGINE_APT_MIRROR`,
`ENGINE_CARGO_REGISTRY_INDEX`, `FRONTEND_NODE_IMAGE`, and `FRONTEND_NPM_REGISTRY`, matching the
source Compose build controls for restricted or mirrored networks.

Distributed package entry points:

```bash
./deploy.sh up     # start services
./deploy.sh status # check status
./deploy.sh logs   # tail logs
./deploy.sh down   # stop services
./runner-agent.sh start  # optional unprivileged compiler Agent
./runner-agent-smoke.sh  # authenticated remote compile smoke; native CLI is preferred
./live-kernel-smoke.sh   # privileged live attach/event/detach acceptance
./cyanrex-release smoke live-kernel --report /safe/output/report.json
./cyanrex-release smoke runner-agent --agent-id <id>
./cyanrex-release smoke health --engine-url http://127.0.0.1:8080
./cyanrex-release evidence verify /path/to/report.json --release-metadata ./release-metadata.json
./install-smoke.sh       # destructive disposable-host installation acceptance
# `run.sh` and `stop.sh` remain compatibility shortcuts.
```

The Runner Agent and live-kernel scripts prefer `cyanrex-release`; their shell/Python implementations
remain migration fallbacks for older or manually assembled environments. Installation smoke requires
the native CLI. Use `./cyanrex-release package verify .` before creating any runtime files to verify a
freshly extracted package, and `./cyanrex-release package verify-loaded-images .` after loading its
images to check their content IDs against the checksum-bound metadata.

For an installed package with runtime files, `./cyanrex-release package verify-controls .` checks the
matching CLI version, checksum-bound metadata and three deployment controls only. It never reads or
executes `.env`, reads image contents or invokes Docker/SSH. It is not full-package, configuration,
service-health or signature verification; file checks are not atomic. See the
[routine operations guide](../docker/README-DEPLOY.md#routine-checks-on-an-installed-package).

Verify a complete downloaded Tag candidate before extraction (use a directory containing only the
archive, its checksum, the live-kernel report, and its checksum):

```bash
release_revision="$(git rev-list -n 1 v0.3.5)"
cargo run --quiet --manifest-path engine/Cargo.toml --locked --bin cyanrex-release -- \
  candidate verify /path/to/downloaded-candidate \
  --expect-version 0.3.5 --expect-revision "$release_revision" --expect-tag v0.3.5 \
  --extract-to /path/to/new-output-directory
```

Safely extract a two-file package that has no live-kernel evidence:

```bash
cargo run --quiet --manifest-path engine/Cargo.toml --locked --bin cyanrex-release -- \
  package extract /path/to/archive-and-checksum \
  --output /path/to/new-output-directory
```
