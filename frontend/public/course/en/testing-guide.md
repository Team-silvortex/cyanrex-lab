# Current project testing guide

The 0.7.4 [R1a reviewer ledger](review-delegation-store.md) adds explicit trusted-metadata storage,
not current-Session issue or shared use. `review_delegation_store_tdd` has inert default checks and
opt-in real SQL fault/concurrency cases. `bash scripts/test-review-delegation-store.sh` requires an
explicit disposable `CYANREX_TEST_DATABASE_URL` and selects every case exactly; the dedicated CI step
does not install a live service. Selected head/history, canonical bytes, original storage pins and
whole-ledger deltas remain distinct from authentication, Task/Artifact origin proof or event delivery.
The script inventory/default ignore marks are not evidence that those SQL cases have executed.

Opt-in R1b `review_delegation_sql_origin_tdd` adds two inert defaults and 17 exact SQL cases, selected
by `scripts/test-review-delegation-sql-origin.sh` with the same explicit disposable database rule.
They cover immutable schema-2 declarations, format isolation, physical origin/marker drift, rollback,
metadata-only privileges and resource-independent revocation. Five private origin-constructor units
are default tests. This is SQL metadata provenance, not business-schema health, Session/root/byte
authorization, shared reads or a remotely verified run.

R1c `session_review_delegation_metadata_tdd` adds current-Session owner metadata read/revoke,
with three inert defaults and 16 explicit SQL cases. `scripts/test-session-review-delegation-metadata.sh`
also selects three private borrowed-read SQL tests. Coverage includes exact principal/account privacy,
schema isolation, missing resources/retired reviewer, CAS, read-only policy, deferred Source/Registry/
ledger rollback and actual lock waits crossing Session expiry. This authenticates metadata management
only, not earlier issuance, content availability or shared access; it adds no live route.

The [R1d owner preflight](review-delegation-intent.md) has two default tests in
`session_review_delegation_preflight_tdd`. With an explicit disposable `CYANREX_TEST_DATABASE_URL`,
run `bash scripts/test-session-review-delegation-preflight.sh` for 13 PostgreSQL cases.
They cover exact participants, policy and catalogue matching, both Task formats, ordered inputs,
historical bytes, SQL origin and root replacement. Separate lock waits cross intent expiry on
the Task and owner Session expiry on the Artifact. No case issues a grant or gives a reviewer access.

[R1e owner issuance](review-delegation-store.md) adds a default closed-Source check in
`session_review_delegation_issue_tdd`. With the same disposable database setting, run
`bash scripts/test-session-review-delegation-issue.sh` for 14 PostgreSQL cases. They cover
legacy isolation, invitation and acceptance table identities and keys, Source, root or policy changes, same-ID contention, deferred rollback,
expiry while blocked and revocation after reviewer and content loss.

[R2a reviewer reads](review-delegation-store.md) use the same disposable database setting.
Run `bash scripts/test-session-review-delegation-read.sh` for 15 PostgreSQL cases. They cover
payload-free, catalog, text and binary Tasks, pinned order and history, stale work, missing
content, unrelated accounts, both lock orders during revocation and expiry during Task and
Artifact waits. These cases exercise internal engine commands without a browser or live account.

[R2b independent review](review-delegation-store.md) uses the same disposable database.
Run `bash scripts/test-session-delegated-review.sh` for 18 PostgreSQL cases. They cover read-only
sharing, explicit invitations, opinion attribution, owner inspection, Task changes, unavailable
content, competing submissions, revocation, expiry after writing and rollback of unexpected edits.
Approval must leave the Task and its history unchanged.

[R3 owner acceptance](review-delegation-store.md) uses the same disposable database.
Run `bash scripts/test-session-task-acceptance.sh` for 18 PostgreSQL cases. They cover manual
and content Tasks, exact opinion and policy selection, competing approvals, changes to the
manifest before and after acceptance, cancellation, membership, revocation and expiry during
a write. An earlier decision must survive later revisions without qualifying the new work.

[R4a two-person HTTP](review-http.md) uses `bash scripts/test-session-review-http.sh` with a
disposable database. Its eight in-process router cases include two role-free Sessions, an empty
Task, pinned content, shared-ledger pair isolation, explicit decisions and response loss.
Requests for changes and comments must round-trip unchanged without recording acceptance.
The comment case uses revision two of a meeting note and checks that the opinion names that
revision and that both text and opinion survive an attempted acceptance.
Run `bash scripts/test-platform-review-preflight.sh` on a disposable PostgreSQL instance
that allows role and database creation. Seven R4b1 cases check the retained host's owner
preflight, including role-free members, ledger permissions, pinned storage and expiry during
a Task lock wait. In 0.7.6, R4b2 adds four cases for the combined router. They cover
two-person review through acceptance and revocation, read-only sharing, rejection after
preflight, configuration mismatches and shared capacity.

In 0.7.7 (2026-12-12), R4b4 and R4b5 add six mailbox cases. They check page order, stale
revisions, account isolation, strict requests, expiry during a Task lock wait and
acceptance based on only one of multiple opinions on the same revision.

R4b6 (0.7.7) adds three roster cases for the combined router. They cover
the 1–8 reviewer limit and matching configurations, owner-only list visibility,
stale account instances, suspended or removed reviewers, and two independent
approvals of the same revision. Only the selected opinion may back the single
acceptance. Three [activity](review-http.md#collaboration-activity) cases cover visibility,
ordering, revocation, sparse pages and strict request fields. Three [thread](review-http.md#conversation-threads) cases
check durable read markers across a new connection, repeated confirmation, recipient isolation and table replacement.
Three [messaging](review-http.md#two-way-text-messages) cases check concurrent sends on separate connections, duplicate submissions, read progress during new replies, isolation and unavailable storage.
Two [conversation and history](review-http.md#conversations-and-message-history) cases check roster isolation, list ordering,
both cursor directions, unread positions and broken bindings outside the requested page.
Including device sync and report review, the runner selects **33 SQL cases**
(7 + 4 + 6 + 3 + 3 + 3 + 3 + 2 + 1 + 1) in addition to the **8 standalone HTTP cases** above.

`gewyvern::postgres_platform_review_gewyvern_report` publishes one [offline summary](review-http.md#review-a-gewyvern-report)
with the owner's Session, checks the exact text, rejects substitute reviewers and verifies revocation before acceptance.
Run `cargo test --manifest-path engine/Cargo.toml --locked --test gewyvern_review_tdd --test task_payload_adapter_tdd --test teaching_task_adapter_tdd`
without a database to check exact input format selection, byte limits, report minimization, all three
[sample drafts](task-draft-publication.md#built-in-payload-adapters) and a text round trip for every template.
Run `cargo test --manifest-path engine/Cargo.toml --locked --lib domain_packs::`
to check reordered entries, duplicates, wrong versions, incompatible outputs and the ordered template
fingerprint. [Browser tests](../../frontend/tests/ebpfTeachingPayload.browser.mjs)
in `test:task-payload-browser` export from the teaching page, reopen the result in Task draft, edit and
export again. [Boundary tests](../../scripts/tests/ebpfTeachingBoundary.test.mjs) check the dependency
direction. These cases use fixtures and mocked browser accounts, with no kernel execution.

Both routers use the same [27-operation baseline](../../engine/tests/fixtures/teaching-routes.json).
The [teaching host tests](../../engine/tests/routes_tdd/teacher_authority.inc.rs) check anonymous requests,
student restrictions and cross-origin writes. The [independent workspace tests](../../engine/src/platform_http/workspace_router/tests.rs)
require a 404 for every operation before reading the body. The [API contract tests](../../scripts/tests/openapiContract.test.mjs)
compare method, path and tier against every teaching route.

The frontend checks catalog translations, output files and [lesson conversion](../../frontend/tests/ebpfTeachingPayload.test.mjs)
against the same fixtures in `test:editor-languages`.
`test:task-payload-browser` covers narrow-screen catalog search, file selection, preview cancellation, changes during reads,
assistant grant reset, touch input, export and reopening with a simulated account.
For [third-party mappings](task-draft-publication.md#third-party-text-mappings), `test:editor-languages`
checks manifest and input limits, file fingerprints and permission resets in a full catalog.
The [browser cases](../../frontend/tests/taskPayloadImport.browser.mjs) cover disabled defaults,
preview-only access, duplicate names, revocation during a read or fingerprint calculation, confirmed
removal and replacement, and clearing permissions after a whole-draft replacement. They also check
mobile checksum feedback, unavailable Web Crypto, version conflicts, downgrades and renewed consent
after [an update](task-draft-publication.md#check-and-update-a-plugin).

`sync::postgres_platform_review_replica_source` checks a source with 21 messages from both
participants and denial after revocation. On Linux the [device sync](review-http.md#read-only-message-sync-between-paired-devices)
fixture stores each pairing in a separate temporary identity directory and uses a fresh TLS
connection over in-memory pipes per page. Expect 20 messages, a disconnect, one more message
and then an empty page, with zero read receipts. A wrong protocol, subscription, Session or
task revision and revocation of either the share or pairing must leave the cursor unchanged.
This does not test a physical network or a two-machine deployment.

Run `cargo test --manifest-path engine/Cargo.toml --locked --lib platform_http::review::page_tests`
to check the static pages. The [Message center](review-http.md#message-center) and its
assets should return 404 without text messaging. With messaging enabled, check the
page flags, identical HTML with and without a Session cookie, same-origin restrictions
and rejection of query parameters and POST requests to the page.

Run `node --test scripts/tests/reviewConfirmationPage.test.mjs scripts/tests/reviewReceipt*.test.mjs scripts/tests/reviewActivityFlow.test.mjs scripts/tests/reviewThread*.test.mjs scripts/tests/reviewLiveFlow.test.mjs`
for owner confirmation, the R4b3 receipt page, reviewer selection, both mailboxes,
activity, message paging, cancellation of an unread search and late replies during synchronization.
With `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH` configured, run
`node --test scripts/tests/reviewConfirmation.browser.mjs scripts/tests/reviewReceipt.browser.mjs scripts/tests/reviewActivity.browser.mjs scripts/tests/reviewThread.browser.mjs scripts/tests/reviewSync.browser.mjs scripts/tests/reviewCenter.browser.mjs scripts/tests/reviewThreadDates.browser.mjs`
for seven Chrome suites with simulated responses. For date comparison, check that only two loaded proposals for the same item offer a shortcut. A third schedule entry for that item retires the shortcut. Use a separate sentence about editorial approval to check that a keyboard user can visit the source and return with the same choices and unsent reply. A manual edit to one date must leave the rest available and the reply unsent. Check that changing the selection or
reloading the roster cancels an earlier confirmation and that returning to the
outbox preserves the selected reviewer. Check all four languages, local times and
switching between activity and a mailbox on a narrow touch screen.
Verify that hiding the page pauses updates and showing it resumes them. Loading older
messages should preserve reading position and incoming replies should preserve drafts.
A failed update should clear the conversation and stop automatic reads.

In the Message center, check that entering the page sends no requests for personal
data. Choose Received or Sent and, for a roster outbox, select one reviewer.
**Unread on this page** should count a conversation with both types of unread
activity once. Returning to the same page should preserve the filter. Changing
direction or reviewer, or clearing the page, should reset it.
**Find next unread** should request only list summaries, stop on the first page
with a match and check at most three subsequent pages per click. Check cancellation
and continuation after a search with no matches. The result must refer only to the
pages checked.

With the same browser settings and the isolated `CYANREX_TEST_DATABASE_URL`
above, run `bash scripts/test-platform-review-browser.sh`. One Rust test runs
five independent real Chrome scenarios with fresh PostgreSQL fixtures. The fixed
pair scenario expects 29 POSTs. The roster scenario selects the second of two
reviewers and expects 34 POSTs, including five owner-only list requests.
Both open an accepted opinion from activity and return to its timeline.
The third scenario closes the sharing page and revokes from a fresh roster outbox
in 32 POSTs. The fourth enables threads for one pair. Its 35 POSTs include opening a
thread, marking a message and reloading the activity page for each participant.
The fixture verifies two distinct readers in PostgreSQL. These four scenarios check both participants' views after revocation.
In the fifth, the reviewer opens a share from Activity and asks a question. The owner
follows **Message center** from the receipt page, opens the same share and replies.
The reply should appear automatically without disturbing the reviewer's draft.
Both acknowledge their incoming text. The reviewer reloads and the owner revokes.
The next automatic read should be denied, clearing the messages and draft.
The number of extra read-only polls varies with timing.
SQL checks two messages, two separate receipts, no system acknowledgement and no verdict.
Each scenario uses isolated owner and reviewer contexts. Its private pipe permits
up to 64 exchanges, including GETs, POSTs and the completion message. The adapter
passes requests to the combined Axum router and checks the workflow through
revocation and subsequent denied reads. The fixture supplies synthetic Sessions.
Verify host login, TLS and deployed LAN behavior separately.

### One workspace, three sign-ins

For the [opt-in collaboration host](platform-loopback-host.md#optional-invitations-and-reviews) on Linux, use the same three explicit test variables, OpenSSL and a non-root process with no effective, permitted, inheritable or ambient capabilities.
Run `node --test scripts/tests/platformTaskInvitation.browser.mjs` for the UI cases and `bash scripts/test-platform-browser-collaboration.sh` for five independent checks against disposable PostgreSQL.

- Invalid pins, member mappings or grants must prevent startup before binding.
- A client with only the usual public roots must reject the temporary TLS certificate. A client that explicitly trusts the test CA can sign in and read the roster. A changed command role must block the next read, even on a reused connection.
- Three real Chrome contexts sign in over plain loopback. Check the handoff, independent read-only and review invitations, revocation during confirmation, discussion, submission and acceptance. Restart the host, sign in again, then change the revision. A new invitation must start without the old decision or messages. Revoking after acceptance must block further reads and preserve both decisions in PostgreSQL.
- Before enabling [conversation files](conversation-files.md), reject invalid storage settings, excess privileges and mismatched ledgers.
- Verify that a snapshot carries no original grant. Cover upload resumption after a restart, cancellation before download, revocation during transfer, byte-for-byte output and denial to the third account.

Run `node --test scripts/tests/reviewFiles.browser.mjs` for four locales, narrow screens, session expiry and failed requests with a mock host. After building the local pages, run `node --test frontend/tests/localHandoff.browser.mjs` for offline export, import and relinking. Both require Chrome and Playwright.

For a standalone recovery check, run `npm --prefix frontend run build:personal` and then
`node --test --test-name-pattern='offline shelf with the host stopped' frontend/tests/localFiles.browser.mjs`.
The tests stop the temporary site and verify that the worker can both reload the open bookmark and
serve a new tab after the old one closes. HTTP requests during file operations fail the check. The
cases cover moved originals, canceled reads, refused downloads, same-name choices and late file pickers.
On retry, previously excluded files must stay out of the snapshot and the keyboard must reach the
affected file's relink action. The invalid field and its correction must fit on a short screen. Changing
another field must leave the error in place without taking keyboard focus.

To include the public sign-in link and standalone HTML, set `CYANREX_UI_BASE_URL` to the local production
frontend and run `node --test frontend/tests/localFiles.browser.mjs` without a name filter.
To run these library tests, `reviewCenter.browser.mjs`, `reviewSync.browser.mjs` or `reviewFiles.browser.mjs`
on additional engines, unset `CYANREX_CHROMIUM_PATH` and set
`CYANREX_TASK_TEST_BROWSER` to `firefox` or `webkit` with the matching Playwright browser installed.
Firefox keeps the narrow touch viewport without mobile emulation. The Playwright WebKit offline
switch can block Blob reads, local HTML and worker navigation. Use the stopped site, worker responses
and HTTP checks as evidence. Chromium and Firefox also use the offline switch. Input method checks
use Chromium's IME controls or synthetic composition events on other engines.

Direct-save checks simulate the picker. Chromium and Firefox
require origin-private files (OPFS) for post-write checks. WebKit builds without OPFS use a single
temporary host file and read it back through a file input. The test identifies the backend before
writing. This does not validate a native folder picker, device permissions or WebKit OPFS support.

The optional scale check `node --test scripts/tests/reviewFileScale.browser.mjs` needs Linux, Chrome, Playwright and sparse-file support. Set `TMPDIR` to a local test directory with ample space. The fixture generates 20 GiB plus 19 bytes with distinct content around 4 GiB, 16 GiB and the end. The sender UI reads 5,121 consecutive slices of at most 4 MiB. Compare its block fingerprint and whole digest with independent Node calculations. Workspace replies are synthetic. Cancellation at confirmation leaves network throughput untested.

With both the Rust and frontend dependencies installed, run `bash scripts/test-platform-browser-library.sh`. It first builds the library bookmarks and runs all five checks. In the last case, the workspace file picker receives the third edition downloaded by the offline editor. After both participants compare dates, reopen the editor offline and verify the private fourth edition and the third-edition file. The ordinary host suite uses the same synthetic bytes without opening the offline editor.

The last case also uses an export from the offline library. The recipient opens the downloaded snapshot in a separate offline profile, renames the collection, saves, restarts and links the downloaded original. The host, Chrome process and sign-in sessions all restart. For nine blocks, two retained pieces should leave just seven requests. Check rejection on changed output name, revoked permission and changed local contents. The picker returns a disposable origin-private directory. Chrome performs the writes, cancellation and restart checks. A separate zero-byte original distinguishes an authorized empty download from an empty destination left by interruption.

Set `CYANREX_TEST_GIB_HANDOFF=1` or `CYANREX_TEST_GIB_HANDOFF=4` on the same combined command to transfer 1 or 4 GiB plus 19 bytes in 257 or 1,025 blocks each way. In the larger sample the final block starts at offset 4,294,967,296. Set `TMPDIR` to a private disk directory meeting the [staging requirements](conversation-files.md#host-preparation), with at least 5 or 20 GiB free respectively. The test reports every 64 MiB during transfer and at each GiB boundary during local verification of the larger file. For local runs, only this opt-in collaboration test requests `profile.test.package.sha2.opt-level=3` to keep the block and whole-file checks within the usual phase deadline. The Rust CI job enables this dependency optimization separately for its regular tests. Assertions and timeouts stay the same. After saving, the test reopens the file and uses Web Crypto to compare each block against independent source digests. If interrupted, check the temporary directory after the test processes have exited. This extra check runs outside default CI.

The TLS case uses a private HTTP client. It does not install a certificate. These checks do not cover separate devices on a network.

The 0.7.4 [R0 delegation intent](review-delegation-intent.md) adds pure exact-version contracts;
its tests do not establish current authority, cross-user access or acceptance.

### Timestamp compatibility

Version 0.7.8 removes Chrono and the SQLx Chrono feature from tests and the
lockfile. The earlier migration changed Rust types to `UtcTimestamp` and `TimestampSpan`. This step
keeps those types, HTTP and SDK strings, schema versions and stored records unchanged.
References to live Chrono comparisons in earlier checkpoints describe how the fixtures were obtained.

- Check the whole graph with `cargo tree --manifest-path engine/Cargo.toml --locked --offline --edges all`.
  Run `node --test scripts/tests/timestampDependencyBoundary.test.mjs` and `bash scripts/check-security-audit.sh`.
- The [frozen inputs and results](../../engine/tests/fixtures/utc/) cover extended years, negative
  epochs, raw leap seconds, offsets, precision and arithmetic. Keep the original input order and
  acceptance masks. Regenerating expectations with the implementation under test defeats this check.
- On a disposable PostgreSQL instance, run `bash scripts/test-utc-timestamp-postgres.sh` and
  `bash scripts/test-durable-session-boundary.sh`. The latter seeds historical SQL values directly,
  compares binary writes, and brackets Session issuance with the database clock.
  Also run the registration audit, OTP, reconciliation, Task storage and browser suites below.

Source 0.7.2 includes the owned-time slices for Classroom invitations, prepared OTP, local Runner
leases and the Agent registry. Their `Unreleased` labels retain implementation-stage context, not
pending source inclusion. At that released checkpoint, job/executor/signature clocks and Chrono removal
remained separate work. Earlier SQL/HTTP/gate inventories and dated results keep their original scope;
they are not fresh 0.7.2 schema, TLS/LAN, container/kernel, CI, artifact or deployment acceptance.

Unreleased job-time migration covers DTO/queue/executor values; the separate signature slice is below.
Select `cargo test --manifest-path engine/Cargo.toml --locked --test runner_job_timestamp_tdd` for
the independent Chrono JSON/input oracle, and the single command `cargo test --manifest-path engine/Cargo.toml --locked --lib services::runner_`
for the original adjacent tests plus private queue/executor
timestamp tests. `runnerJobTimestampMigration.test.mjs` guards all original clock sites and comparisons.
Coverage distinguishes inclusive 35-second queue age, strict lease deadline, signed inclusive
900-second retention and truncated signed-millisecond compile admission, including raw leaps.
Synthetic compiler-marker fixtures assert early rejection without dispatch; they are not Clang,
network, SQL or kernel acceptance. The existing opt-in HTTP/Clang selector remains separate;
see [Runner scope](runner-agent.md#unreleased-remote-job-time). Inventory is not a passing-run claim.

The separate Unreleased signature slice adds private `runner_agent_authenticator::timestamp_tests`
and `runner_agent_client::timestamp_tests`, included in the same `--lib services::runner_` selection.
`runnerSignatureTimestampMigration.test.mjs` guards both original native samples, raw i64/canonical
HMAC text, freshness/nonce boundaries and credential/serialization/signing/HTTP ordering. Fixed
floor-second and literal HMAC oracles remain independent; actual verifier grammar/ledger tests do
not inject a production clock. A bounded synthetic loopback heartbeat captures the real request
without printing its body, headers or credential and recomputes its HMAC; preflight failures assert
no dispatch. This is not full registration, Clang, SQL, kernel or deployment acceptance. The
[compatibility tests](runner-agent.md#unreleased-signature-floor-second-clocks) use frozen reference values in 0.7.8.

Source **0.6.3** includes explicit loopback/TLS hosting, limited Session issuance and private
Task create/list/reopen/manifest replacement. Browser/SDK saving, LAN access
and migration remain absent; earlier implementation-stage labels retain their original scope.

Unreleased [retained text publication](platform-text-artifact-connection.md) adds the explicit
`bash scripts/test-platform-text-publication-host.sh` inventory of six real SQL/workspace/plain/TLS
selectors. It covers old seven-route/six-lane constructors and explicit eight-route/seven-lane CLI
composition, original bindings, current authority, independent response lanes, minimal added INSERTs,
private orphans and publish/attach/reopen. Inventory is not a passing result or browser/SDK acceptance.
The global 16-connection gate, four actual text workers and existing login/Task/read grants remain.

Unreleased [manual Draft manifest replacement](platform-task-replace-connection.md) adds ten HTTP units
and ten exact SQL/HTTP/actual-host selections in `bash scripts/test-platform-task-replace-connection.sh`.
Coverage includes expected revisions, empty/title-only and existing text references, strict PUT input,
original bindings and old/new bytes, current authority, deferred faults, and the sixth response lane.
These checks do not establish Artifact publication, status writes or browser/SDK integration.

Unreleased [empty Task creation](platform-task-create-connection.md) adds ten HTTP units and eight exact
SQL/HTTP/actual-host selections in `bash scripts/test-platform-task-create-connection.sh`. They cover
owner-private manual Draft creation, strict version/ID/title input, original bindings, restricted writes,
final Session checks, conflict/unknown outcomes and an independent fifth response lane. These tests do
not establish payload publication, browser saving, SDK/OpenAPI or automatic retries.

Unreleased [retained content reads](platform-task-content-connection.md) add eight read-only HTTP
units, original-root/worker units and eight exact SQL/actual-host selections in
`bash scripts/test-platform-task-content-connection.sh`. They verify empty and exact ordered text,
owner/account isolation, original descriptors, corruption, narrow permissions, observed expiry waits
and cancellation. Old Task/Artifact writes and index/host flows remain separate regression cohorts.

The Unreleased [retained Task index](platform-task-index-connection.md) adds four workspace-router
units and eight exact SQL/HTTP/actual-host cases in `bash scripts/test-platform-task-index-connection.sh`.
They cover zero-payload Tasks, two-owner isolation, original drift, observed waits/final expiry,
strict lookahead, restricted privileges and response lifetime; browser saving remains separate.

The optional [service notifications](platform-host-notifications.md) add actual Unix-datagram and
capless CLI defaults plus three exact SQL selections in the TLS-host runner below. Ready/Stopping,
startup refusal and failed delivery with observed drain do not prove installed service supervision.

The Unreleased [native HTTPS loopback host](platform-loopback-tls-host.md) adds default private-material
and real TLS transport/CLI tests plus five original SQL cases in the now eight-case
`bash scripts/test-platform-loopback-tls-host.sh` runner.
OpenSSL is required to generate disposable test identities, not to run the host. Client CA/IP checks,
SNI/ALPN, handshake admission and Secure Cookies do not establish browser or deployed-LAN acceptance.

The Unreleased [loopback host](platform-loopback-host.md) adds actual CLI rejection and private TCP
transport tests, plus eight exact SQL/child-process selections in `bash scripts/test-platform-loopback-host.sh`.
They cover original startup bindings, real HTTP login/query/logout, permissions and observed signal
drains. Synthetic TCP routers do not bypass production startup or establish browser/LAN/TLS acceptance.

The Unreleased [shared Session router](platform-session-router.md) adds default combined-transport
tests and seven exact SQL cases in `bash scripts/test-platform-session-router.sh`, covering one
genuine binding, independent lanes, original drift and cancelled confirmed delivery. The closed-Source
default fixture proves backend failure only; real query/logout success requires the SQL runner.

The Unreleased [expected-storage opener](platform-storage-open.md) adds default local-probe tests
and seven exact disposable PostgreSQL selections in `bash scripts/test-platform-storage-open.sh`.
They verify declared-to-retained binding, readonly permissions, identity drift and observed lock-wait
cancellation, not a mounted host or browser/LAN acceptance.

The separate Unreleased [login HTTP adapter](platform-login-http.md) adds private default transport
tests and seven exact restricted-role SQL cases in `bash scripts/test-platform-login-http.sh`.
They cover bounded admission, sensitive Cookie projection and confirmed-but-undelivered responses;
they do not prove browser receipt, lost COMMIT acknowledgement, TLS or a mounted host.

The Unreleased [retained login connector](platform-login-connection.md) adds an API/default target
and `bash scripts/test-platform-login-connection.sh`: twelve restricted-role SQL cases plus three
exact library cases observing real queued password work. The latter verify connection/lock release,
permit retention after cancellation, original-binding drift and initial-account absence. Use only a
disposable `CYANREX_TEST_DATABASE_URL`; these are internal issuance tests, not public login or LAN acceptance.

[Format 3 marker declarations](platform-marker-expectation.md) add three pure value tests, nine
strict input tests and five opt-in SQL selections in `bash scripts/test-platform-marker-expectation.sh`.
They verify declared identities/current-diagnostic compatibility, not deployed host or LAN security.

The **2026-10-16 Unreleased** [bound Session connection](platform-session-connection.md) adds
`platform_session_backend_tdd` transport regressions and the explicit
`bash scripts/test-platform-session-connection.sh` database/role/lock/trigger runner. Use only a
disposable `CYANREX_TEST_DATABASE_URL`; these tests neither mount a host nor issue public Sessions.

The Unreleased [local text-file import](local-text-file-import.md) has 12 pure tests, 6 browser
cases and 5 structural guards. Use `test:editor-languages` and `test:task-text-import-browser`;
controlled browser identity does not prove server saving or deployment.

Architecture ownership is indexed in the [current architecture map](architecture-map.md).
`scripts/tests/architectureMap.test.mjs` checks all 44 service declarations, visibility/Unix gates,
unmounted composition and bilingual navigation. These are structural guards; compiled file-error
matrices and explicit Source/HTTPS runners validate their respective behavior separately.

Source release **0.5.8** (**2026-10-13**) includes the dated follow-ups and their test selections.
`Unreleased` labels retain the original implementation stage; inventories and earlier 0.5.4 execution
records are not fresh 0.5.8 SQL runs or deployment acceptance. Actual release-gate results and omissions
belong in [project status](project-status.md).

The [ordered download](large-file-download-client.md), [manifest HTTP](large-file-manifest-http.md)
and [exact manifest client](large-file-manifest-client.md), selected saving, observation/cancellation
and paired distribution router are now included in 0.5.8; dated 0.5.7 evidence stays separate.

Reviewed against **0.5.4 on 2026-10-08**, including C2-T–W intent, dispatch and inspection boundaries,
the Next.js 15.5.27 floor, and earlier AI adapters, draft preparation, sanitizer hardening,
authentication guards and the standalone content HTTP adapter. This guide explains what to run for each module and boundary, what each layer
proves, and how to avoid using live data. It is a test plan and source inventory, not a new test run.
Use the [platform network](platform-network.md) to identify connected and unconnected product paths.
The [capability tensor](capability-maturity.md) links each implementation slice to test sources and
dated evidence. Its common-script checks validate structure, references and bilingual score-table
consistency; they do not execute the referenced product tests or establish deployment maturity.

The **2026-10-11 Unreleased multi-package follow-up**, still on source 0.5.4, extends metadata
composition tests and the two exact Session runners below. This is an inventory update; dated passing
results remain in project status, and the earlier review and evidence dates remain unchanged.

The separate **2026-10-11 Unreleased assessment-binding follow-up** adds paired nullable-definition
contract cases and one case to each of those runners. Both fields must be explicit, mixed bound/
unbound metadata keeps catalogue identity, and typed assessment remains bound-only. Current counts
below are inventory, not execution or old-binary compatibility evidence.

The separate **2026-10-11 Unreleased C2-Y follow-up** adds an explicitly configured catalogue
Task-content HTTP router. Its default, exact SQL and common-guard selections are listed separately
below; neither this inventory nor earlier manual-router results establish its execution or deployment.

The independent **2026-10-11 Unreleased C2-Z follow-up** adds a typed catalogue draft publication
attempt, separate from the manual C2-P–W workflow. Its preparation, controlled confirmations and
exact SQL selections below are source inventory, not inherited manual-publication acceptance.

The independent **2026-10-11 Unreleased C2-AA follow-up** adds read-only observation of one unknown
catalogue attempt target. Its current-read comparisons and typed failures are separate from C2-Z
publication and old manual C2-Q observation; neither earlier result set establishes this execution.

The independent **2026-10-11 Unreleased [task-content index](task-content-index.md)**, on source
0.5.5, adds `task_content_index_tdd` and `session_task_content_index_tdd`. The separate exact runner
`scripts/test-task-content-index.sh` selects **four trusted-store + eight Session SQL cases**, **12**
in total. This is source inventory, not execution or inherited release/content-reader acceptance.
Select pagination/cursor limits, manual/neutral catalogue admission, full record/lookahead validation,
private ownership, Artifact independence, current lifecycle and observed lock-wait cancellation/expiry.

The separate same-day **Unreleased [index HTTP adapter](task-content-index-http.md)** on source
0.5.5 adds `task_content_index_http_tdd` and **eight SQL source selections**, separate from the
12 service-index cases. Check strict raw queries, private projection, unchanged old routers, current
Session faults/waits and response-body capacity. This inventory does not establish execution,
public mounting, browser integration or cross-platform compilation. Its exact runner is
`scripts/test-task-content-index-http.sh`; source inventory/wiring guards are
`scripts/tests/taskContentIndexHttp.test.mjs`, not substitutes for database execution.

## Test layers

| Layer | Maintained entry | What a pass establishes | Not established |
|---|---|---|---|
| Common source and tooling checks | [`quality-gate.sh`](../../scripts/quality-gate.sh), [`scripts/tests`](../../scripts/tests) | File/version/course consistency, public API/SDK contract consistency, script regressions and synthetic tool fixtures | Deployed workflows, real SSH/Docker/kernel acceptance |
| Default Rust tests | `cargo test --manifest-path engine/Cargo.toml --locked` | Models, services, in-process routes, default integration fixtures and compile-time contracts | Explicitly ignored PostgreSQL, live Agent transport and performance cases |
| Explicit PostgreSQL tests | Named CI cases and storage runners below | Real SQL transactions, namespace/schema rules, locks, races, cancellation and injected failures in disposable data | Browser integration, deployed data migration or live authorization cutover |
| Frontend build and unit tests | Frontend quality gate and [`frontend/package.json`](../../frontend/package.json) | Production compilation, TypeScript, state/request/permission/editor regressions and fail-closed asset-generation checks | Real browser rendering or real Engine connectivity |
| Browser regressions | Explicit `test:*-browser` scripts | Real Next pages or local generated-asset fixtures, interaction, Monaco models/workers and fixture-defined request behavior | Real service authorization or end-to-end database/kernel flow when Engine responses are mocked |
| SDK and contract tests | `quality-gate.sh --sdk-only`, [`sdk-js/package.json`](../../sdk-js/package.json) | Generated models/operations, compatibility, runtime requests, type checks and packed consumer imports | APIs absent from the public contract, including prepared generic commands |
| Tool and release fixtures | `test-runner-agent-tools.sh`, `test-distribution-tools.sh`, `test-live-kernel-smoke.sh`, `test-release-candidate.sh` | Secret handling, target/metadata/archive validation, cleanup and error reporting under mocks | Actual installation, remote SSH changes, Agent deployment or kernel execution |
| Explicit live acceptance | `runner-agent-smoke.sh`, `live-kernel-smoke.sh`, `distribution-install-smoke.sh`, native `cyanrex-release` | Only the real environment, candidate and operations recorded by that run | Other kernels, machines, versions or isolation guarantees |
| Benchmarks | `bench-mainline.mjs`, `bench-event-stream.mjs`, `bench-event-history-reads.mjs` | The measured workload/profile/source snapshot | Correctness acceptance or an unmeasured whole-system throughput claim |

Every quality-gate mode runs the common preflight and tool fixtures first. Default mode then runs
backend, frontend and SDK checks. `--security` adds the Rust advisory audit; frontend/SDK checks also
run their production npm audits. `--format-only` is therefore not merely a formatter invocation.
The gate does **not** automatically run all ignored cases, browser suites or real privileged smoke tests.
The [CI workflow](../../.github/workflows/ci.yml) adds named PostgreSQL cases and real loopback Agent
compilation; consult its explicit lists rather than assuming `cargo test` covers them.

The Unreleased [Chrono migration proposal #5](https://github.com/Team-silvortex/cyanrex-lab/issues/5)
adds default targets `timestamp_compatibility_tdd` (old JSON and actual release readers),
`utc_timestamp_tdd` (the value boundary), `utc_timestamp_parse_tdd` (four grammars/serde, Unicode
mutations and fixed long-number vectors), and `utc_timestamp_arithmetic_tdd` (bounded spans and
legacy leap arithmetic). Run all four with `cargo test --manifest-path engine/Cargo.toml --locked --test timestamp_compatibility_tdd --test utc_timestamp_tdd --test utc_timestamp_parse_tdd --test utc_timestamp_arithmetic_tdd`.
Release readers consume the new parsers; the pure tests retain Chrono as an oracle until final removal.
`utc_timestamp_clock_tdd` adds checked SystemTime conversion, native-clock shape and fixed-millis
output. Native pre-epoch/range rejection is tested with private synthetic samples; no host clock is
changed and no monotonic/freshness claim is made. Nanosecond vectors are Unix-only, while full-range
SystemTime and deterministic conversion vectors require Linux64; pure formatting keeps all-year coverage.
`release_tool_tdd` also checks actual CLI fixed-millis output, formatter roundtrip and verifier acceptance.
`scripts/tests/timestampMigration.test.mjs` checks release, UserScript, Artifact, Review and Task clock/type wiring
and the absence of Chrono calls in those sources, not runtime authorization. Remaining models/auth
clocks stay separate.
The default `utc_timestamp_postgres_tdd` adds SQL type/encoded-byte contracts; library
`timestamp::postgres::tests` checks malformed bytes, finite bounds and the distinct old SQL text
grammar, including deterministic full-width and Unicode mutations. The explicit
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-utc-timestamp-postgres.sh` selects three ignored real
protocol cases: binary boundaries/NULL/arrays with hit-proven temporary-type shadowing, corruption rejection, and raw ISO text output with
non-UTC normalization and old BC/unsigned-extended-year rejection. CI runs this selector separately.
These isolate the codec; they do not by themselves validate a model/service cutover. The first
consumer is `UserScript`: its public Rust `created_at`/`updated_at` fields now use `UtcTimestamp`,
while successful HTTP JSON and SDK time strings remain compatible. Library
`script_store::timestamp_tests` covers cold legacy offset/Unicode/nonpadded/leap/extended-year JSON,
exact file-byte preservation, bad-field mutation/cache refusal followed by same-store repair, owner
isolation and new-save cold reload. No automatic JSON rewrite or data migration is performed.
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-script-timestamps.sh` selects disposable ScriptStore
SQL cases for old BC/offset/epoch boundaries, microsecond precision, leap folding and cold owner
isolation. Save returns native sampled nanoseconds; the cold SQL result uses the original signed
PG-epoch-relative microsecond quantization, not forced equality with the returned sample.
The listing API changes to Rust `Result<Vec<UserScript>, ScriptListError>`: selected-row decoding
failure must yield fixed HTTP 503 `{"error":"script storage unavailable"}`, without panic, partial
rows, local fallback or DB-disable latching. Existing schema/query-error fallback, invalid-username
empty results and local read-error behavior remain. These targeted checks do not establish generic
SQL safety, current-Session expiry cutover, deployed-data acceptance or Chrono removal.

`ArtifactRevision.created_at` is a separate Rust source-type cutover to `UtcTimestamp`; native create
and revise use its clock, while successful JSON strings retain their contract. Use checked
`parse_wire`/`from_unix_parts` constructors and `unix_seconds`/`subsec_nanoseconds` accessors rather
than passing Chrono values or flattening leap parts. The six pure `artifact_timestamp_tdd` cases cover
literal old JSON/AutoSi, offset equality, raw-leap inequality and strict field/type failures; they do
not test persisted-byte preservation or authority. Artifact revision/outbox snapshots are TEXT JSON:
unlike script TIMESTAMPTZ, they retain nanoseconds and raw leap claims without quantization/folding.
The `artifact_store_tdd` module `artifact_store/timestamps.rs` adds two ignored SQL cases: cold reads
with an independent pool preserve actual snapshot/outbox text and blob bytes/inodes; invalid or unequal
times reject reads/revisions without writes and allow same-store recovery after explicit fixture repair.
Existing 16 KiB/owner/digest/blob guards remain separate regression boundaries. Run
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-artifact-storage.sh` for the expanded direct-store
SQL selection and `bash scripts/test-session-artifact-storage.sh` with that same
explicit disposable URL for current-Session create/revise/exact-read boundaries. Retained host/HTTP
and Task-input/Review consumers have their existing separately selected runners; compiling fixtures
or running the default gate is not execution of those SQL paths. No schema, namespace/OID guard,
Task/Review timestamp or authentication clock is migrated by this slice, and no automatic snapshot
rewrite or deployed-data acceptance is implied. Existing authorization projection guards remain;
remaining Chrono consumers/authentication still await migration; source 0.7.0 includes this staged cutover.

`ReviewRecord.created_at` separately changes to `UtcTimestamp`; Review create/revise use its native
clock without moving the existing sampling points. This changes the Rust field type, not successful
JSON output: callers use checked `parse_wire`/`from_unix_parts` and `unix_seconds`/`subsec_nanoseconds`.
The seven `review_timestamp_tdd` cases cover pure model serde/values, including first-revision null
`supersedes`, not database or Session acceptance.
The `review_store_tdd` module `review_store/timestamps.rs` adds two ignored SQL cases for legacy
snapshot/outbox TEXT JSON and failed decoding/value mismatches without writes. The original full
nanoseconds and raw leap claims remain, with no TIMESTAMPTZ codec, microsecond quantization or read-time
rewrite. Exercise exact current/historical revisions, `supersedes`, fixed-subject checks, whole
record/outbox equality, the 64 KiB bound and namespace/reviewer/evidence boundaries through
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-review-storage.sh`; it extends the existing selector,
not the schema or CI job. A deliberately later timestamp on an older revision remains a valid history
control: revision/supersedes order is not created-time order. With the same explicit disposable URL,
`bash scripts/test-session-review-storage.sh`
checks the unchanged current-Session authorization and final commit boundary. A history read is not
current approval, verified evidence or Task acceptance; creation time adds no ordering/freshness rule.
That Review slice leaves Task and authentication time types separate; no data migration, dependency removal
or newly executed passing-run evidence is implied. Source 0.7.0 includes this staged cutover, not completed Chrono removal.

The subsequent Task slice changes both `TaskSnapshot` times, `TaskContentIndexEntry.updated_at`,
the private index response and map-only Task-bound publication expected DTO to `UtcTimestamp`.
Six native clock samples stay at their original create/transition/replacement points; Rust callers
use checked constructors/accessors and `TimestampSpan`, while successful JSON keeps AutoSi output.
Seven `task_timestamp_tdd` pure tests cover manual/catalogue literals, both fields, full nanoseconds,
extended years, raw leap equality, required/duplicate/type rejection and independent created/updated
values. Library HTTP tests exercise the original strict parser and index projection; they do not
establish a real listener or current authorization.
Task schema 2 and content schema 3 keep 32 KiB snapshot/outbox TEXT JSON and schema 3's separate
64 KiB manifest. There is no TIMESTAMPTZ quantization/folding, read-time rewrite or new chronology rule.
The three `task_store/timestamps.rs`, `task_content_store/timestamps.rs` and
`task_content_index/timestamps.rs` modules add two explicit SQL cases each: independent-pool old-text
reads, exact head/outbox equality and bad/unequal time rejection without writes; index lookahead is
validated rather than skipped. Use explicit `CYANREX_TEST_DATABASE_URL` with `test-task-storage.sh`,
`test-task-content-storage.sh` and `test-task-content-index.sh` under `scripts/`. Keep adjacent Session
Task/content/input, index HTTP and Task-bound expected-snapshot runners separately selected; default
Cargo compiles but does not execute their ignored SQL cases. `storageRunnerDocs.test.mjs` guards the
current bilingual resource inventory and total, not historical execution reports. Authentication and
other remaining services still use Chrono. No schema/data migration, dependency removal, new authority,
remote-CI or deployed acceptance is implied; source 0.7.0 includes this staged migration, not completed Chrono removal.

The separate `event_timestamp_tdd` target checks only prepared `EventEnvelope` values: Rust
`occurred_at: Option<UtcTimestamp>` and required `recorded_at: UtcTimestamp`. It covers old JSON
offset/extended-year inputs, UTC AutoSi/full nanoseconds/raw leaps, whole-value equality and strict
field/type/duplicate rejection. Omitted/null occurrence stays `None` and emits null; recording time
remains required and never samples/defaults to now. No occurrence-before-recording/freshness rule,
database/SQL runner, persisted rewrite, resource-outbox adapter, EventBus conversion, dispatcher or
online-service wiring is added. Existing `collaboration_contract_tdd` and the frozen Chrono oracle
in `timestamp_compatibility_tdd` remain unchanged. This pure slice establishes neither runtime
authorization nor passing SQL/deployment evidence. It is included in source 0.7.0 without removing Chrono.

The policy-audit-only slice changes `LegacyPolicyAuditEntry.recorded_at` and all six policy range
bindings to `UtcTimestamp`, not identity-audit, retirement or Session clocks. The new
`policy_audit_timestamp_tdd` checks synthetic public entry/receipt values and equality, not serde,
SQL roundtrips, validated ledger history or authorization. Nanoseconds/raw leaps in those constructed
values do not promise TIMESTAMPTZ storage precision. The existing
`collaboration_policy_audit_tdd` timestamp cases and `scripts/test-registry-timestamps.sh` cover
mandatory finite/max guards, BC/extended-year values, old history/replay and append rollback; keep
`durable_reconciliation_tdd` and Session-command cases explicitly selected too. Two new SQL cases
extend the policy timestamp module from three to five cases, the full policy CI selection from 19 to
21 and the focused registry runner from ten to twelve. They observe the actual database-default
transaction-time sample, finite-trigger microsecond readback and current-manager replay refusal,
and pin owned-bind PG-epoch-relative truncation/leap folding with independent-pool exact replay.
These are current source selections, not executed passing results; dated inventories below stay intact.
SQL recording time remains database `DEFAULT NOW()` and microseconds, not resource JSON nanoseconds/raw leaps.
Sequence/state history, fixed error classes and current authorization remain unchanged, with no
new chronology, fallback or stored-row conversion. Default compilation is not execution of ignored
SQL cases, fresh passing-run evidence or Chrono removal; source 0.7.0 includes this staged migration only.

The separate identity-audit slice migrates only `LegacyIdentityAuditEntry.recorded_at` and its six
range bindings. `identity_audit_timestamp_tdd` checks synthetic owned entry/receipt values, not SQL,
serde, valid ledger history or authorization. The existing `collaboration_identity_audit_tdd`, focused
registry timestamp selection, reconciliation and Session-command/deletion cases remain distinct SQL
boundaries. Two added SQL cases extend the identity timestamp module from two to four, the identity
CI selection from 18 to 20 and the focused registry runner at that stage from twelve to fourteen. They check
database-default sampling, finite-trigger microsecond readback, current-manager replay refusal and
owned-bind quantization/leap folding, without changing retirement in that recorded-time-only slice.
These are source selections, not passing results. Mandatory finite/max
guards and `InvalidRecord`/`IdentityHistoryMismatch` stay intact;
database `DEFAULT NOW()`/microseconds are not replaced by native nanoseconds/raw leaps. That slice
leaves retirement and before/after JSON separate, preserving incarnation/state/digest and current-manager/final
Session checks. No schema, stored-row conversion, clock-order rule or passing-run claim is introduced.

The later nullable-retirement slice changes `StoredLegacyIdentity.retired_at` in direct records and
identity-audit before/after JSONB to `Option<UtcTimestamp>`. `retirement_timestamp_tdd` freezes
missing/null→None→explicit null,
old offset/extended-year inputs, UTC AutoSi/full nanoseconds/raw leaps and whole-state equality
separately from SQL microseconds. Existing retirement corruption, audit history, reconciliation and
Session/deletion selectors remain required; default compilation alone does not run ignored SQL.
Check both unchanged CASE/`valid_retired_at` guards, the original one-time `statement_timestamp()`
sample, repeated-retirement old values and finite-trigger readback rejection rather than adoption.
No schema/data conversion, new clock-order rule, native clock, Session-time migration or fresh
passing-run evidence is implied.
Two SQL additions extend identity-store selection from 17 to 18, identity-audit from 20 to 21 and the
current registry runner from 14 to 16. The store timestamp case instruments only its own test schema
and calls the real database statement clock, checking one sample, unchanged repeat values and finite
trigger mismatch rollback. `collaboration_identity_audit/retired_timestamps.rs` distinguishes structurally
valid individual JSON snapshots retained by history-page decoding/replay from a current-head/current-SQL
mismatch, without arbitrary SQL quantization. Its fault fixture does not prove full reconciliation
continuity: existing before/after-chain checks still reject inconsistent history. These counts are source inventory,
not passing evidence; production adds no clock override or new sampling hook.

The read-only reconciliation slice changes `AuthorityReconciliation.observed_at`, the existing
schema-query clock result and source cutoff/maximum bindings to `UtcTimestamp`.
`reconciliation_timestamp_tdd` checks only constructed Serialize/Eq report values, including legacy
time spellings, AutoSi, nanoseconds/raw leaps and unchanged aggregate fields; it neither supplies a
report Deserialize/input contract nor proves database-clock precision or current authorization.
The original namespace-query `clock_timestamp()` sample, READ ONLY REPEATABLE READ and SQL-only
finite/max/expiry booleans remain. Keep `scripts/test-durable-reconciliation.sh` and CLI selection
explicitly separate for real snapshot, expiry, namespace/history/manager and no-write boundaries.
The runner still selects 17 SQL cases. Its existing finite-Session boundary case also brackets the
report with actual database clock reads, binds the returned owned observation as a fixed expiry
cutoff, checks SQL equality/adjacent-microsecond controls and retains digest/secret-free assertions.
Those SQL controls are not independent proof of the private reader's comparison: the source guard
pins its actual finite/MAX/cutoff query and binding order. There is no short-expiry or timed-lock race.
Live Session/OTP/shared authorization clocks and final checks are not migrated. No schema/data
rewrite, clock-order rule, fresh passing result or Chrono removal is implied. Source 0.7.0 includes this staged migration.

The separate environment slice changes only Rust `EnvironmentReport.generated_at` to `UtcTimestamp`
and its existing final native sample. `environment_timestamp_tdd` freezes constructed Serialize-only
values: five fields, UTC AutoSi/nanoseconds/raw leaps, runtime spellings and ordered check metadata;
it adds no report Deserialize/Eq contract or host-readiness claim. `environment_checker_timestamp_tdd`
isolates diagnostic command fixtures in a child process/private PATH and brackets the real checker
sample with SystemTime; the existing authenticated helper route test brackets/decodes HTTP time and
checks five keys, all eleven ordered checks and the overall result. The source guard in
`timestampMigration.test.mjs` separately pins one `UtcTimestamp::now()` after all original probes,
ordered checks and `overall_ok`, unchanged `inspect()` return type and direct JSON routing. Neither
fixture commands nor time brackets prove actual kernel/eBPF readiness or monotonic wall time.
There is no SQL path/runner, database clock, Session/OTP/authorization cutover or new passing claim.

The subsequent Unreleased slice changes only `TeacherLearningOverview.generated_at` and its one
final post-aggregation/student-sort native clock. `teacher_overview_timestamp_tdd` freezes constructed
four-key Serialize output, legacy time/AutoSi/nanosecond/raw-leap values and nested metadata; it adds
no report Deserialize/Eq or aggregation guarantee. Actual private `learning_store::queries` tests
bracket empty/one-pass aggregate samples after iterator exhaustion and retain unknown-lab totals,
activity order and username ties. The `module_boundaries::learning_reads` teacher-overview case
separately covers cold-file reads, current staff/student filtering, 401/403/200, private no-store,
four HTTP keys/native time and no file write or lab execution. The scoped source guard retains
load-before-aggregate errors, the final post-sort sample and role filtering before the HTTP response.
At that stage LabAttempt/progress/activity remained separate; their later slice is below. `generated_at`
has no SQL column/bind/decoder; this adds no SQL runner, storage-error API, chronology rule,
authorization-clock cutover or fresh passing evidence. The source version during that slice was 0.7.0.

The separate Unreleased Learning SQL decode repair does not migrate either persisted timestamp or
write clock. The current `learningDecode.test.mjs` pins shared explicit projections, finite/equivalent-owned-MAX guards
before binary decoding, MAX parameter slots 3/3/2/1, original owner predicates/real-column order/limit,
fallible collection/optional-row transpose and the separate owned attempt field/clock. SQL NULL or bad required
`created_at` fails; revision zero still means no feedback without requiring its nullable columns,
while nonzero feedback requires decodable reviewer/comment/time and a valid u32 revision. All five
public read paths propagate selected-row failure, never an empty/partial success, missing feedback,
local fallback or DB-disable latch. Existing Result signatures, fixed HTTP 500/no-store and staff/owner
checks remain. Run `CYANREX_TEST_DATABASE_URL=... CYANREX_DB_FALLBACK=true bash scripts/test-learning-sql-reads.sh`
for explicit disposable corruption, valid-boundary and owner/limit SQL cases; CI retains the older
feedback-write integration separately. These source selections are not fresh passing evidence.
Finite PostgreSQL lower dates already fit Chrono; this adds no new age/order policy, schema/data
rewrite, local-JSON conversion, write behavior or authorization-clock cutover.

The later feedback-only slice changes public Rust `LabTeacherFeedback.updated_at` to `UtcTimestamp`;
callers use checked `parse_wire`/`from_unix_parts` and `unix_seconds`/`subsec_nanoseconds` accessors.
Its one native save sample stays after input/comment and checked revision validation, before schema,
SQL or local locks. Only CAS bind $4 gains the owned codec; all seven binds, owner/revision predicates,
the four reads' equivalent MAX bindings and finite projections, revision-zero absence and fallible decode
rules stay. Local JSON keeps old grammar, offsets, nanoseconds/raw leaps and no cold-read rewrite;
SQL keeps signed PG-epoch-relative microsecond truncation/leap folding, so the save result retains
sampled nanoseconds while a cold SQL read reflects stored microseconds. `teacher_feedback_timestamp_tdd`
freezes the value/serde contract; `learning_store::snapshot_tests` adds cold-file/COW/CAS/failure cases.
Run `CYANREX_TEST_DATABASE_URL=... CYANREX_DB_FALLBACK=true bash scripts/test-learning-feedback-timestamps.sh`
for the three explicit legacy-value, native-save/CAS/cold-read and negative-epoch codec SQL selectors.
Keep the older feedback-write and five selected-read SQL cases. These are not new passing claims,
schema/data conversion, authorization or attempt/progress/activity-clock migration; that slice was implemented against source 0.7.0.

The subsequent Unreleased attempt slice migrates `LabAttempt.created_at`, both progress times and
student activity together, including their internal aggregation carriers, without a Chrono bridge.
`learning_attempt_timestamp_tdd` freezes complete Attempt serde and Progress/Student Serialize
corpora before cutover, then pins the actual owned fields. Local snapshot tests cover cold-file bytes,
missing feedback, raw leaps, save/reopen, whole-load failure/recovery and native sample persistence.
Query tests retain bounded stable selection, raw-leap ordering, first equal-time feedback, earliest
completion and unknown-lab activity. The run's sole sample, thirteen INSERT binds and four MAX
parameter slots remain in place; no derived projection samples time. The SQL read runner now selects
four store cases and both HTTP cases, including genuine old-codec seeds, negative PG-epoch rounding,
BC/MAX values and native-return versus cold-SQL precision. Keep the three feedback-time cases and
original feedback-write acceptance. Prepared authentication/OTP/Sessions, Classroom and Runner still require
separate migration; no new schema, Task mapping, SQL tie-break or authorization-clock cutover is added.

The next live-telemetry slice migrates `Event.timestamp`, public/internal query bounds and the original
native publication/cutoff samples together. `event_record_timestamp_tdd` freezes complete eight-key
serde, enum independence and raw times before pinning owned field types; `utc_timestamp_format_tdd`
pins CSV AutoSi `+00:00` and compact filename profiles independently of JSON `Z`. Actual route tests
retain CSV bytes and trimmed strict RFC3339 acceptance/rejection. In-memory read tests cover inclusive
raw-leap bounds, equal-time publication order and a frozen relative-cutoff clock window.
The three explicit `event_bus::tests::persistence::timestamps` PostgreSQL cases cover old typed seeds,
public writes/cold SQL microseconds, owner/filter/order boundaries, invalid stored values and same-bus
repair. CI adds these to the original event SQL loop; run only against a disposable test URL using the
event command in [Event Stream Recovery](event-stream.md). Existing HTTP/WS permission, storage-failure,
retention and queue tests remain. Source guards in `eventTimestampMigration.test.mjs` pin owned values,
strict input, separate output profiles and the original clock sites. This does not connect prepared
`EventEnvelope`, invent a replay identity or prove kernel execution/federation/deployed acceptance.

The following Unreleased live-auth slice changes `LoginResponse`/`SessionResponse` expiry and
`LoginOk`/`SessionRecord`/lockout carriers together, not `DurableSession` or prepared OTP/SQL clocks.
`auth_timestamp_tdd` first freezes complete five-/four-key Serialize-only JSON, explicit nulls,
roles/messages and raw time values, then pins actual owned fields. Private native tests bracket real
twelve-hour issuance and five-failure/five-minute lockout, check past/future memory Sessions and the
original native OTP window without sleeps, retries or clock injection. Source guards separately pin
all seven samples, SQL `<=`, memory/lockout `>` and unchanged dedicated prepared clocks.
Three explicit `auth_service::postgres_timestamp_tests` cases extend the original live-auth SQL loop:
old typed seeds, public UTC/nulls, signed PG-relative microseconds and native-return/cold-read precision;
bad stored time denies/evicts only that token, leaves rows unchanged and permits same-pool repair;
later query failure cannot resurrect it while unrelated legacy cached fallback remains intact.
Actual `/auth/me` still returns 200/false/nulls and protected routes their fixed 401, without new Cookie.
Run these opt-in selectors only with disposable `CYANREX_TEST_DATABASE_URL` and no `DATABASE_URL`.
This adds no prepared-source activation, schema conversion, distributed revocation or clock trust.

The subsequent Unreleased prepared Session slice covers `DurableSession`, private
`PreparedLoginWrite` expiry, database-clock results, cleanup's expiry/creation snapshots and cutoff,
and equivalent owned MAX values. `durable_session_timestamp_tdd` adds six pure supplied-value/type
cases without adding Session/login serde or proving authentication. Two `owned_timestamps` SQL cases
extend `scripts/test-durable-session-boundary.sh` from 17 to 19 exact selectors: genuine legacy typed
seeds, signed PG-relative microseconds/raw-leap folding, BC/MAX, cold independent reads, real issuance
bracketed by database `clock_timestamp()` plus twelve hours, unchanged rows and same-pool manual repair.
One actual HTTP case extends `scripts/test-platform-session-http.sh` from seven to eight selectors:
selected bad expiry remains `InvalidRecord` and Session-status GET maps to 503 `service_unavailable`/`unconfirmed`, with
no new or cleared Cookie; successful status keeps only `schema_version`/`authenticated`, not expiry.
This is not live `/auth/me` false/nulls or its guarded 401. The original boundary/HTTP cases remain.
Source guards retain fresh DB checks after guard waits, finite CASE/MAX slots $2 for Session reads
and $3 for both cleanup queries, the original 128-row cap, one cutoff, whole-batch decoding, exact
RETURNING comparison and reinsertion checks. Keep all nine original cleanup SQL selectors and the
adjacent OTP freshness/consumption/schema, password, stock and current-Session command suites.
That Session-only slice left prepared OTP inputs/native samples/callbacks, consumption policy and standard
`Instant` admission/deadline budgets independent. Use only disposable
`CYANREX_TEST_DATABASE_URL` with `DATABASE_URL` unset; these are test inventories, not new passing-run,
schema migration, deployment or complete Chrono-removal claims.

The separate Unreleased prepared-OTP migration keeps the original 27 pure verification/consumption
cases and adds private `otp::timestamp_tests`: an independent Chrono/HMAC oracle, raw negative/leap
parts, counter collisions, credential binding and direct owned-type checks. Source guards retain the
three sample positions, private test seam and separate DB/`Instant` clocks. Real boundary selection is
the unchanged freshness 7, consumption 11, schema 4, login-password 7 and Session-stock 8 exact cases
(37 total), on an explicitly disposable PostgreSQL only. Inventory does not establish a passing run,
activation, schema migration, monotonic wall time or complete dependency removal.

The Unreleased local Runner lease-time slice separately changes public `RunnerLeaseView` and private
`ActiveLease` `started_at`/`deadline` to owned UTC. `runner_lease_timestamp_tdd` retains an independent
Chrono oracle for literal JSON bytes and actual owned fields. Private `runner_manager::timestamp_tests`
select native sampling plus the exact configured span, raw-value ordering/ties, clone/drop ownership,
capacity refusal and the separation of displayed wall time from actual `Instant`/Tokio timeouts.
Keep the original local-manager tests and the `routes_tdd` `runner_` selection; its
`runner_active_lease_overview_keeps_wire_times_and_teacher_only_visibility` case uses in-process HTTP route
requests and an active lease to check wire times and teacher-only visibility, without kernel execution.
`scripts/tests/runnerLeaseTimestampMigration.test.mjs` guards the source boundary, not deployed behavior.
No public clock override or supplied-time acquisition API is introduced. Remote job queue, executor
and signature clocks are covered by independent follow-ups above; this adds no SQL runner, scheduling, VM
isolation, authority, deployment acceptance or complete Chrono-removal claim. See the
[Runner boundary](runner-agent.md#unreleased-local-runner-lease-time).

The separate Unreleased Agent registry-time slice covers the View's `registered_at`/`last_seen_at`/
`expires_at`, inventory `generated_at` and both private record values. `runner_agent_timestamp_tdd`
retains an independent legacy JSON/input-grammar comparison, actual owned fields, flattened
registration response and client decoding, including required/duplicate/unknown-field behavior and
original ordering. Private `runner_agent_registry::timestamp_tests` keeps five original native clock
sites, one sample per method, and two full standard-duration/span conversions, strict `now > expires_at`
offline classification with equality retaining the prior state, and pruning by
`now - last_seen_at <= retention`, including negative ages rather than a rewritten deadline.
`scripts/tests/runnerAgentTimestampMigration.test.mjs` guards source wiring. Keep the `routes_tdd`
`runner_` selection, including typed registration, signed-heartbeat and inventory checks in the original
`runner_agent_can_register_heartbeat_and_appear_in_admin_inventory`, plus adjacent signature/replay and
authorization tests. Environment defaults/bounds, the 256-node cap, locks and token/HMAC handling stay
unchanged. Job/executor/signing clocks belong to the independent follow-ups above. In-process route `oneshot`
requests do not establish actual TCP, SQL, kernel, scheduling, isolation or deployment acceptance,
or complete Chrono removal; see the
[Agent registry boundary](runner-agent.md#unreleased-agent-registry-time).

The separate opt-in Agent-client check requires a loopback TCP listener and Linux Clang with the BPF
target. Run with dedicated disposable temporary/data directories and no application database settings:

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test runner_agent_client_tdd \
  runner_agent_client_completes_signed_probe_and_compile_jobs_over_http -- --ignored --exact
```

This selection exercises actual HTTP registration/signed requests and compile-only work, without
loading a kernel program. It is not SQL, real container/VM isolation or deployment acceptance, and
listing the command does not record a passing run.

## Module and boundary selection

| Changed area | Primary tests | Adjacent boundary to include |
|---|---|---|
| Legacy authentication and roles | `routes_tdd`, `auth_service` unit/explicit SQL tests; `authSession`, `sidebarPermissions` frontend tests | Account lifecycle, CSRF, teacher authority, classroom enrollment cancellation, UI logout failure |
| Classroom discovery and invitations | `classroom_tdd`, `classroomConnection` tooling/unit/browser suites | Version/protocol/capability rejection, confirmed origin, one-time invitation → legacy account creation |
| Unreleased invitation time | `classroom_timestamp_tdd`, private `classroom::timestamp_tests`, `classroomTimestampMigration` | Frozen Chrono JSON oracle, owned typed carrier, raw leap/nanosecond order, exact 600-second native sampling bounds and expiry/clone/revoke behavior. Original cancellation SQL selector remains separate; no clock override or new SQL time path |
| Scripts and learning persistence | `module_boundaries_tdd`, `learning_store` tests | Owner isolation, corrupt/failed JSON writes, real script SQL, feedback revision races, historical resume without rerun |
| Modules, headers and terminal | `routes_tdd` module/command cases; header/dispatcher service tests; `terminalCommand` frontend tests | Teacher-only mutation, checksum-invalid downloads, selected metadata → compiler, no arbitrary shell dispatch |
| eBPF editor and execution | Compiler/loader/Runner tests; `compilerCheck`, `semanticCompletion`, runtime/breakpoint browser suites | Check versus run, compiler source freshness, cancellation/lease ownership, exact detach; live kernel acceptance remains separate |
| Runner Agent | Authenticator, registry, job queue/executor/client tests; `runner_agent_client_tdd`; inventory/admin browser tests | Signature/replay → lease/result, timeout/cancel, owner-bound remote check, no execution fallback |
| Unreleased local Runner lease time | `runner_lease_timestamp_tdd`, private `runner_manager::timestamp_tests`, `routes_tdd` `runner_` selection and `runnerLeaseTimestampMigration` guards; [scope](runner-agent.md#unreleased-local-runner-lease-time) | Owned display times and one native sample plus configured duration; execution stays `Instant`-bounded. Job/executor/signing clocks belong to separate follow-ups above; this slice adds no SQL, scheduling or isolation |
| Unreleased Agent registry time | `runner_agent_timestamp_tdd`, private `runner_agent_registry::timestamp_tests`, `runnerAgentTimestampMigration` guards and `routes_tdd` `runner_` selection; [scope](runner-agent.md#unreleased-agent-registry-time) | Original clock sites/full durations, strict TTL and signed-age retention, wire/flatten/client compatibility, capacity/locks and unchanged credential/permission boundaries; in-process routes are separate from the explicit HTTP/Clang check, SQL, kernel or deployment acceptance |
| AI Agent profiles and SDK helpers | `ai_agent_settings_tdd`, private-store cancellation units, `test:ai-agents`, explicit `test:ai-agents-browser`, SDK Agent runtime/type/package tests | Teacher/CSRF → revision-fenced private metadata → exact reviewed UI acknowledgement; explicit tool selection, per-call approval, hostile calls and no automatic retry. Synthetic formats are not real provider acceptance |
| Teaching pack and generic catalogue | `task_catalog_tdd`, `teaching_task_adapter_tdd`, `collaboration_contract_tdd` | Typed evidence and exact definition/policy identity; catalogue admission does not execute rules or accept Tasks |
| Metadata-only catalogue composition | `task_definition_catalog/composition.rs`, `taskCatalogComposition` common guards, Session catalogue/content composition SQL cases | Explicit packages/versions, order, full-reference overlap and nested 256-definition global limits; existing schema 2/3 commands retain private ownership and full-definition checks, without providers or rule execution |
| Explicit assessment-binding choice | `task_definition_catalog/assessment_binding.rs`, `taskAssessmentBinding` common guards, Session catalogue/content binding SQL cases | Required nullable JSON fields, paired absence, old bound encoding, mixed metadata, typed-provider refusal before dispatch and both binding-drift directions; no manual-mode promotion, automatic Review or old-binary downgrade guarantee |
| Events and settings | `module_boundaries_tdd`, EventBus tests, explicit event SQL cases; event/settings unit and browser suites | Publication ordering → durable history → resync, export/delete filter safety, confirmed settings and read failures |
| Generic identity and authority | `collaboration_*_tdd`, `legacy_workspace_projection_tdd` | Audited binding/member/grant revisions, absent-key races, last manager, role versus deployment authority |
| Registry timestamps | `test-registry-timestamps.sh` selects sixteen cases from four existing targets | Nullable retirement validity, mandatory identity/policy audit times, finite limits, old history/replay, database sampling/trigger readback, owned-bind quantization, reconciliation errors and Session-command rejection; no new age/order policy |
| Durable source and lifecycle | `durable_auth_source_tdd`, `durable_session_boundary_tdd`, `durable_collaboration_tdd`, deletion/password/bootstrap/reconciliation targets | Source-only namespace/table pins → account incarnation → exact current Session → identity/policy on one transaction, namespace replacement, post-write facts |
| Prepared password work | Default `auth_service::durable_source::password_work` unit tests and source-wiring guard | Dispatched/queued capacity, cancellation/timeout lifetime, panic recovery and real hashing; rerun source, password-change and bootstrap SQL for all entry points |
| Missing-account password work | `test-durable-login-password.sh`, fixed-PHC unit and source/CI guards | Real shared-gate admission into a held executor, released SQL resources, cancellation, concurrent same-name registration and rejection even when the synthetic password matches; not a timing benchmark or complete enumeration defense |
| Explicit expired Session cleanup | `test-durable-session-cleanup.sh`: nine exact library SQL cases, default closed-pool test and source/CI guards | 128-row batches, active-session preservation, independent writers, lock-fresh cutoff, bounded text/time decoding, orphan/corrupt candidates and hit-proven deletion/commit/cancellation faults; no automatic or live-data cleanup |
| Prepared password profile | `test-durable-password-profile.sh`, default `password_profile`/`password_work` units and source/CI guards | Six exact SQL cases for unsupported records, writer compatibility, existing Sessions and rollback; hostile numeric costs are pure-preflight tests, never expensive test computations |
| Prepared OTP freshness | `test-durable-otp-freshness.sh` selects seven `--lib` SQL cases; default `otp::tests` and source/CI guards | Private clocks advance after observed SQL waits or snapshot release with the password executor held, not a proven queue-dispatch instant; rollback, success and freshness versus composed consumption. No machine clock changes or public clock override |
| OTP consumption policy | Default `otp_consumption::tests` and `durableOtpConsumption` source guards | Pure counter selection, real collisions, credential binding, exact final counter and input/time limits; pure units alone do not prove persistence/atomicity. The policy is now used by prepared login/rotation |
| Atomic OTP consumption | `test-durable-otp-consumption.sh`: 11 exact library SQL cases | Independent sources, reopen/logout, login/rotation competition, account incarnations, version/shape rejection, suppression/tampering/deferred failure/cancellation and real collisions |
| OTP source format | `test-durable-otp-schema.sh`: four exact SQL cases | Genuine schema 1 rejected unchanged, malformed schema-2 column/default/constraints refused, fresh registration/bootstrap at -1 and hit-proven initialization faults; no migration test or claim |
| Operator provisioning | `provision_cli_tdd`, `provision_postgres_tdd` | Read-only plan, target-bound apply, private enrollment delivery, lost acknowledgement and cancellation; no live configuration adoption |
| Generic Task, Artifact and Review | Explicit storage runners below; their default Rust tests | Exact revisions/digests, Task/outbox atomicity, immutable file boundaries, private ownership, Review history, current Session checks |
| Local task payload and editor | `test:editor-languages`, `test:task-payload-browser`, `test:multi-language-editor-browser` | Optional payloads, import/export, stale edits, model disposal and forbidden network writes. The payload suite includes the Lese browser check below. |
| DOMPurify and generated Monaco assets | `frontendDependencySecurity` common guards, default `test:tooling`, explicit `test:dompurify-browser` | Locked copies and overrides → exact vendor replacement → new chunk references → the sanitizer actually used by Monaco; dependency audit and deployed behavior remain separate |
| Internal Task content metadata | Rust `task_content_contract_tdd`, `task_content_binding_tdd` | Strict object shape, scalar/item limits, exact ordered pins, supplied owner/bytes/digest consistency; pure default tests, not storage or Session authorization |
| Large-file manifest and streaming core | Default `file_transfer_tdd`, private Unix source-check units and `fileTransfer` common inventory guards; [boundary](large-file-core.md) | Strict bounded metadata, real chunk/whole digests, exact EOF, fixed IO buffers, partial-output/IO faults and preopened regular-file checks; not private staging, durable progress, quota, authenticated transfer, benchmark or desktop interoperability |
| Private Unix chunk staging | Default `file_chunk_staging_tdd` and private queued-worker units; [boundary](large-file-staging.md) | Exact manifest binding, exclusive private files, retained failures, observable root/entry drift and actual cancellation/queue lifetime; not an upload receipt, reserved quota, real fsync/disk-full fault acceptance, recovery, transport or benchmark |
| Trusted upload intent and logical quotas | Default `file_upload_intent_tdd` admission cases, explicit `scripts/test-file-upload-intent.sh`, `fileUploadIntent` source guards; [boundary](large-file-upload-intent.md) | Fresh-only schema, exact owner/account generation, cross-generation byte/count competition, bounded corrupt-ledger rejection and real trigger/cancellation controls; metadata only, not chunk receipts, physical allocation, current Session, resume or transfer |
| Upload-bound local staging | Default `file_upload_staging_tdd` admission cases, explicit `scripts/test-file-upload-staging.sh`, `fileUploadStaging` source guards; [boundary](large-file-upload-staging.md) | Real cross-chunk bytes, original source/record checks after lock waits, original inode receipts, shared admission/cancellation and retained failures; no durable chunk journal, Session authority, resume, network, real disk-full/fsync fault or benchmark acceptance |
| Write-ahead chunk journal | Default `file_upload_chunk_journal_tdd`, explicit `scripts/test-file-upload-chunk-journal.sh`, `fileUploadChunkJournal` source guards; [boundary](large-file-chunk-journal.md) | Committed Unknown before any file dispatch, exact journal coordinates, genuine SQL waits/cancellation, retained files and metadata-only inspection; not recovered execution, current integrity from status, whole-file finalization, Session authority or transport |
| Whole-upload current-byte verification | Default `file_upload_whole_tdd`, explicit `scripts/test-file-upload-whole.sh`, private worker units and `fileUploadWhole` common guards; [boundary](large-file-whole-verification.md) | Ordered bound chunk/whole digests, original source/file snapshot drift, read-only results and shared worker admission; not historical receipts, journal adoption, durable publication, recovery, Session authority or transport |
| Persistent file publication metadata | Default `file_upload_publication_tdd`, explicit `scripts/test-file-upload-publication.sh`, `fileUploadPublication` common guards; [boundary](large-file-publication.md) | Exact complete confirmed journal and real whole bytes, immutable upload/version uniqueness, bounded global capacity, original pin and post-acknowledgement failures; not recovered receipts, permanent physical sealing, current Session, grants or transport |
| Session private file metadata | Default `session_file_metadata_tdd`, explicit `scripts/test-session-file-metadata.sh`, `sessionFileMetadata` common guards; [boundary](large-file-session-metadata.md) | Derived owner/account in one source transaction, exact private upload/Published reads, fresh policy/expiry, quotas, real waits/faults and original source/target pins; not actual Session publication, byte health, grants, recovery or transport |
| Pure file publisher/recipient grants | Default `file_access_tdd` and `fileAccess` common composition/document guards; [boundary](large-file-access-contract.md) | Exact account/version selectors, independent revocation, half-open time intervals and strict bounded JSON; not issuer provenance, audited current grants, Session/SQL authorization, byte access or transfer |
| Unreleased persistent publisher-grant metadata | `file_publisher_grant_tdd`, `session_file_publisher_grant_tdd`, explicit `scripts/test-file-publisher-grants.sh` and `scripts/test-session-file-publisher-grants.sh`, `filePublisherGrant` composition guards; [boundary](large-file-publisher-grants.md) | Trusted issuer/actor attribution, bounded full-ledger writes, CAS revocation, own current-Session reads and history-write fencing; not authenticated grant managers, publication permission consumption, recipient grants, bytes or live mounting |
| Unreleased host-configured Session grant management | `session_file_grant_management_tdd`, explicit `scripts/test-session-file-grant-management.sh`, `fileGrantManagement` guards; [boundary](large-file-grant-management.md) | Exact configured manager/account, derived actors, target lifecycle, deferred/original-pin/fresh Session checks; not inherited roles, durable online config revocation, publisher consumption, recipients, bytes or live mounting |
| Unreleased Session-authorized file publication | `session_file_publication_tdd`, explicit `scripts/test-session-file-publication.sh`, `fileSessionPublication` guards; [boundary](large-file-session-publication.md) | Exact current actor/grant, real bytes, original pins across the gap, fenced insert/deferred/fresh expiry and original post-ACK checks; not recipients, transport, live mounting, recovery or a lost-ACK rollback guarantee |
| Unreleased exact-file recipient ledger and own reads | `file_recipient_grant_tdd`, `session_file_recipient_grant_tdd`, explicit `scripts/test-file-recipient-grants.sh` and `scripts/test-session-file-recipient-grants.sh`, `fileRecipientGrant` guards; [boundary](large-file-recipient-grants.md) | Independent exact file/account bindings, CAS/history/quota and source-owned current recipient reads; not recipient management, download permission, bytes or transport |
| Unreleased publisher-owned sharing | `session_file_sharing_tdd`, explicit `scripts/test-session-file-sharing.sh`, `fileSharing` guards; [boundary](large-file-sharing.md) | Own exact Published selection, active publisher permission/current recipient, deferred original pins/deltas/final fresh expiry and independent original-owner revocation; not global managers, downloads, byte IO or transport |
| Unreleased recipient download manifest | `session_file_download_tdd`, explicit `scripts/test-session-file-download.sh`, `fileDownloadManifest` guards; [boundary](large-file-download-manifest.md) | Own Active recipient grant, exact granted publisher/Published version, original records and final same-clock grant/Session validity; metadata only, not byte health, reusable permission or transport |
| Unreleased authorized chunk snapshots | `session_file_chunk_read_tdd`, explicit `scripts/test-session-file-chunk-read.sh`, private file-read units and `fileChunkRead` guards; [boundary](large-file-chunk-read.md) | Actual bounded single-chunk bytes, original root/records across a lock-free gap, final recipient/Session expiry and retained budgets; not whole-file rehash, HTTP/client delivery or recovery |
| Unreleased unmounted binary chunk HTTP | `file_chunk_read_http_tdd`, explicit `scripts/test-file-chunk-http.sh`, private query/body units and `fileChunkHttp` guards; [boundary](large-file-chunk-http.md) | Strict empty GET, original current recipient command, fixed binary frames, both budgets through Bytes owners and first-frame deadline; not mounted LAN delivery, client save/resumption or recovery |
| Unreleased supplied-response Unix receiver | `file_chunk_receiver_tdd`, explicit `scripts/test-file-chunk-receiver.sh`, private job-lifetime units and `fileChunkReceiver` guards; [boundary](large-file-chunk-receiver.md) | Exact singleton head, bounded private frames/real EOF/hash and idle/total time before exclusive staging; not active fetching, remote receipts, whole-file assembly/save, resume or live mounting |
| Unreleased explicit single-chunk HTTP client | `file_chunk_client_tdd`, explicit `scripts/test-file-chunk-client.sh`, private request/job units and `fileChunkClient` guards; [boundary](large-file-chunk-client.md) | Real loopback request/files, exact inputs, separate header/body deadlines and retained job admission; ignored current-Source SQL and OpenSSL CA/SAN controls, not normal-app mounting or whole-file/resume acceptance |
| Unreleased local whole-file assembly | `file_chunk_assembly_tdd`, private staging job/drift units and `fileChunkAssembly` guards; [boundary](large-file-chunk-assembly.md) | Real legacy inputs, exclusive actual whole-file output/EOF/hash/readback, conflicts and cancellation ownership; no user-selected save, network scheduler, resumed progress or deployment acceptance |
| 0.5.8 ordered private download | `file_download_client_tdd`, private flow/job units, explicit `scripts/test-file-download-client.sh` and `fileDownloadClient` guards; [boundary](large-file-download-client.md) | Actual ordered HTTP-to-whole bytes, first-failure preservation and queued/running cancellation ownership; separate current-Source SQL bridge, no UI save/resume or mounted deployment |
| 0.5.8 recipient manifest HTTP | `file_download_manifest_http_tdd`, private contract units, explicit `scripts/test-file-download-manifest-http.sh` and `fileManifestHttp` guards; [boundary](large-file-manifest-http.md) | Strict six selectors/current recipient and bounded private JSON/body admission; no client fetching, bytes, mounted delivery or resumption |
| 0.5.8 exact manifest client | `file_manifest_client_tdd`, private framed-Body/job units, explicit `scripts/test-file-manifest-client.sh` and `fileManifestClient` guards; [boundary](large-file-manifest-client.md) | Real metadata GET/strict full-version check and ordered private whole bytes, including empty GET and actual Source revocation boundaries; no UI save/resume or mounted deployment |
| 0.5.8 host-selected private file saving | `file_save_tdd`, private source/output drift and job units, `fileSave` guards and the extended explicit manifest-client SQL bridge; [boundary](large-file-save.md) | Original descriptor/full-manifest continuity, exclusive actual copy/readback, preserved uncertain output and real worker lifetime; no ordinary-directory/UI save, resume or live mounting |
| Unreleased authorized download and private saving | `file_delivery_tdd`, private whole-flow/job lifecycle units, `fileDelivery` guards and `test-file-delivery.sh`; [boundary](large-file-delivery-client.md) | One admission across actual metadata/chunks/assembly/save, independent output readback and first-failure/cancellation preservation; not UI, resume or live mounting |
| Unreleased explicit owned user-directory saving | `file_user_save_tdd`, private directory/job/phase units, `fileUserSave` guards and extended existing delivery SQL cases; [boundary](large-file-user-save.md) | Fixed original parent UID/GID/mode, unsafe path/mode refusal, actual selected copy and cancellation; private staging stays 0700, no shared-writable-folder or UI acceptance |
| Unreleased live delivery progress observation | `file_delivery_progress_tdd`, private actual job lifecycle tests, `fileDeliveryProgress` guards and extended existing delivery SQL; [boundary](large-file-delivery-progress.md) | One latest snapshot, real ACK prefix, errors/cancellation/slow readers and actual output; not durable receipt, recovery, resume, UI or deployment acceptance |
| Unreleased explicit cancellation of delivery waiting | `file_delivery_cancel_tdd`, private real-job/channel-selection units, `fileDeliveryCancel` guards and extended existing Source cases; [boundary](large-file-delivery-cancellation.md) | Request versus handle-drop, input/cancel/capacity priority, real Cancelled with retained jobs/output; not instantaneous kill, rollback, recovery or UI |
| Unreleased complete HTTPS delivery verification | Three explicit native `file_delivery_tls_tdd` cases, `test-file-delivery-tls.sh` and `fileDeliveryTls` inventory guards; [scope](large-file-delivery-https.md) | Actual disposable TLS, complete saved bytes, peer refusal before credentials and explicit wait cancellation; separate from SQL authority or deployed-LAN acceptance |
| Unreleased paired distribution router | `file_distribution_http_tdd`, `fileDistributionHttp` guards and six explicit Source cases, including three combined native HTTPS cases in `test-file-delivery.sh`; [boundary](large-file-distribution-router.md) | One cached configuration, two independent HTTP gates, real binary owners/metadata/revocation; not a Session issuer or isolated service |
| Unreleased actual Source plus HTTPS delivery | Three `source::source_https` cases in `file_delivery_tdd`, the same `test-file-delivery.sh` and `fileSourceHttps` guards; [scope](large-file-source-https.md) | Actual current grants, original Published bytes, one router, native HTTPS, selected saving, pre-dispatch revocation and response-body cancellation; no deployed LAN, issuer or isolation |
| Draft import and publication plan | Rust `task_draft_publication_tdd`, `taskDraftPublication` common guards, frontend `taskDraft` shared fixtures | Strict bounded JSON, blank-title rejection, local identity removal, exact supplied-content mapping and canonical-export compatibility; no publication, current-Session check or browser saving |
| Session draft publication steps | Rust `session_task_draft_publication_tdd`, `scripts/test-session-task-draft-publication.sh`, `sessionTaskDraftPublication` common guards | Fixed allocation and Session binding, one write per advance, empty/multi-item success, confirmed prefix versus unconfirmed step, cancellation, revoked authority and final real-byte checks; no durable recovery or browser saving |
| Independent catalogue draft publication | `session_catalog_draft_publication_tdd`, internal `catalog_draft_publication::tests`, `scripts/test-session-catalog-draft-publication.sh`, `sessionCatalogDraftPublication` guards | No-I/O exact-definition freeze, independent token domain, one existing Session write per advance, full `Some` confirmation, retained prefix/uncertain target and manual/journal type separation; C2-AA comparison is separate, with no restoration, retry or HTTP/browser saving |
| Catalogue unconfirmed-target observation | `session_catalog_draft_observation_tdd`, internal `catalog_draft_publication::observation_tests`, `scripts/test-session-catalog-draft-observation.sh`, `sessionCatalogDraftObservation` guards | One existing current-Session read, full frozen `Some` and ordered bytes, valid differences versus typed corruption, missing/foreign target scope, cancellation and unchanged attempt; no adopted confirmation, historical commit/rollback inference, recovery or retry |
| Unconfirmed draft target observation | Rust `session_task_draft_observation_tdd`, `scripts/test-session-task-draft-observation.sh` | Original Session/state admission, exact read-only comparisons, typed errors, unchanged attempt, current Task bytes versus historical prefix and missing-Task scope; no rollback proof or resumption |
| Draft metadata checkpoints | Default Rust `draft_publication::tests::checkpoint`, `session_task_draft_checkpoint_tdd`, `sessionTaskDraftCheckpoint` common guards | Strict bounded metadata codec, ordered allocations/lengths, state/count relations and round trips; imported progress is data, not authorization, provenance, persistence or a restored attempt |
| Explicit checkpoint target inspection | Default `draft_publication::tests::inspection`, `session_task_draft_inspection_tdd`, `scripts/test-session-task-draft-inspection.sh`, `sessionTaskDraftInspection` common guards | Explicit scope/current Session, one existing reader, exact metadata/text checks, typed faults, missing/empty Task boundaries and unchanged data; no original identity/body provenance, journal or restoration |
| Immutable Session draft intent | `session_task_draft_intent_tdd`, `scripts/test-session-task-draft-intent.sh`, `sessionTaskDraftIntent` common guards | Real Ready/zero-progress admission, canonical bounded metadata, duplicate conflicts, exact owner/account generation, current source/registry/journal pins and failure outcomes; no resource dispatch, restored attempt or write-ahead execution |
| Journaled Session draft dispatch | `session_task_draft_dispatch_tdd`, `scripts/test-session-task-draft-dispatch.sh`, `sessionTaskDraftDispatch` common guards | Explicit schema 2, consumed pristine attempt, acknowledged Unknown reservation, exact owner/account/nonce gates, resource/marker atomicity and complete prefix/pin checks; no restart/retry or public/browser acceptance |
| Session draft journal inspection | `session_task_draft_journal_inspection_tdd`, `scripts/test-session-task-draft-journal-inspection.sh`, `sessionTaskDraftJournalInspection` common guards | Schema 2 only, current exact owner/account, complete committed prefix plus optional Unknown, final Task count, pins/fresh authority and typed failures; no resource/file read or recovery |
| Journal step resource observation | `session_task_draft_journal_observation_tdd`, `scripts/test-session-task-draft-journal-observation.sh`, `sessionTaskDraftJournalObservation` common guards | Ordinal admission, same-transaction exact resource reads, original full journal/nonces/first pins after the read, final fresh authority and body-free result; no business writes, receipt or recovery |
| Separate content storage | Rust `task_content_store_tdd`, `scripts/test-task-content-storage.sh` | Schema 2/3 isolation, complete metadata/outbox atomicity, revision conflicts and storage faults; not a Session content or browser adapter |
| Session task content | Rust `session_task_content_tdd`, `scripts/test-session-task-content.sh` | Current authorization, old/new exact text, metadata-only edits, removal, namespace pins and post-write checks on one transaction; no public/browser acceptance |
| Private task-content metadata index | `task_content_index_tdd`, `session_task_content_index_tdd`, `scripts/test-task-content-index.sh` | Bounded UUID pages, position-only cursor, strict heads/lookahead, explicit neutral catalogue admission and current Session without Artifact access; no complete inventory, content availability, HTTP/SDK/UI or recovery acceptance |
| Independent metadata index HTTP | `task_content_index_http_tdd`, `scripts/test-task-content-index-http.sh`, `taskContentIndexHttp` guards; [contract](task-content-index-http.md) | Exact GET transport, strict raw cursor/limit, private seven-field projection, current Session delegation, corruption/empty-column refusal, Artifact independence and response-lifetime capacity; no public/browser/SDK connection or cross-platform/deployment acceptance |
| Independent catalogue Task-content HTTP | `catalog_task_content_http_tdd`, `scripts/test-platform-catalog-task-content-http.sh`, `catalogTaskContentHttp` common guards | Strict exact-reference objects → trusted full definition, bound/unbound catalogue identity, manual/owner separation, current Session/full metadata/text checks and shared transport/admission outcomes; no evaluator or public/browser mounting |
| UI navigation and safety | `test:ui-permissions`, layout/action/account/runtime/browser suites | Target-bound confirmations, duplicate actions, route changes, keyboard access, keeping unsaved drafts |
| API, SDK, packaging and deployment | Common contract tests, SDK gate, release/SSH Rust targets and tool fixture runners | Engine route → OpenAPI → generated SDK; archive provenance → exact reviewed SSH target; fixtures versus real installation |

Names such as `authSession` identify the matching files in `frontend/tests`; exact npm script names
are listed in `frontend/package.json`. Use `--list` before an exact Rust filter: a mistyped filter can
otherwise report success with zero tests. The explicit storage runners enforce this check themselves.

## Text model checks

Start in a test checkout with the locked dependencies installed. After a text host change, choose one
sample to check the protocol and reply. After a [result review](editor.md#process-one-item-with-a-model)
change, rebuild the frontend and include `--editor`. The default gate uses offline fixtures only.
These two commands build the SDK and preview the destination with `attempts` at zero.

```bash
npm --prefix sdk-js run build
node scripts/check-text-model.mjs reminder-zh responses --openai
```

### Official OpenAI API

`--openai` selects [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
at `https://api.openai.com/v1`. Choose `responses` (default) or `chat`.
Check the model and destination in the preview. Only `--openai --live` reads the single
`OPENAI_API_KEY` entry from a private `.env.local` at the repository root. The check ignores
an inherited key of the same name. Use a dedicated authorized key and keep the file out of Git.
On Linux and macOS, restrict access to the owner. Never enter a key on the command line or in the page.

Choose the check you need. Each `--live` command below **sends one potentially billable request**.
The input consists of a fixed synthetic sample and editing instructions. Only the standalone host
uses the key to authenticate with OpenAI. The script keeps the key out of profiles, request files and summaries.

```bash
node scripts/check-text-model.mjs reminder-zh responses --openai --live
npm --prefix frontend run build
node scripts/check-text-model.mjs deadline chat --openai --live --editor
node scripts/check-text-model.mjs reading-zh responses --openai --live --editor --revise
```

### Local text model checks

Omitting `--openai` pins the destination to `http://127.0.0.1:11434/v1` and leaves the project key
untouched. Run a live check only if your local service already provides `llama3.2:3b`.

```bash
node scripts/check-text-model.mjs
node scripts/check-text-model.mjs reminder-zh chat --live
npm --prefix frontend run build
node scripts/check-text-model.mjs deadline responses --live --editor
```

### Reading the results

Both modes reject arbitrary text, models, destinations and key arguments. The check never
installs a model, switches providers or retries automatically.

- `reminder` (default) and `reminder-zh` check the time, room code, number count and script in a one-line
  English or Chinese reminder. `deadline` checks the agreed date, proposal, pending signature and exact
  three-line format separately. `room` extracts only the code and deliberately omits the time.
- `reading-zh` checks the time, room, item to bring and single-line format. With `--editor`, Chrome with
  Wasm JSPI [assembles two notes](editor.md#assemble-documents-with-lese), then the test types the item to bring.
  The request must exactly match the fixed sample, excluding the draft title and unselected note.
  The omitted heading numbers trigger the number hint. Read `assembled: true` together with `status`
  and `review`. Without `--editor` the check uses just the fixed sample.
- `responses` (default), `chat` and `messages` select `/responses`, `/chat/completions` and `/messages`.
  Only the local check offers `messages`. Read the sample, protocol, `checks` and exit status together.
- `--editor` uses the [browser test tools](#plugin-eligibility-and-text-exchange). Supply absolute paths
  to the Playwright 1.62.1 module in `CYANREX_PLAYWRIGHT_MODULE` and to the Chrome executable
  in `CYANREX_CHROMIUM_PATH`. It serves
  the existing build on a temporary loopback port. The session and unread count use fixtures. The browser
  exports the request and the standalone host calls the model. The check compares the preview, cancels
  and verifies the unchanged draft. For matching samples it defaults to a single append, rejects reuse of
  the old reply, then imports and reads the result in a fresh browser context. `build` identifies the UI.
- Add `--revise` to `--live --editor` to check one reviewed Lese body revision. Use Chrome with Wasm JSPI.
  The check verifies that the option starts off, inspects the receipt, checks a single revision increment
  and unchanged siblings and title, rejects reuse, then reopens the export. `revise: true` names the mode.
  Check `status`, `checks` and `review` for the outcome. Each `--live` run can incur a new charge.
- `sample-mismatch` exits nonzero. The editor check cancels and verifies a return to the original
  instructions for editing. `attempts` counts host submission attempts without proving server execution.
  `hostMs` includes process and file overhead. `elapsedMs` also includes preview and any UI work. The script
  prints a summary and cleans up its temporary files. Literal checks cannot establish meaning. Record
  model variation separately from UI failures.

## Safe default workflow

Run from a checkout intended for testing. Remove inherited deployment configuration before starting:
in particular `DATABASE_URL`, `CYANREX_*`, PostgreSQL connection variables and dotenv preload settings.
Then set only the fixture-specific values required by the chosen suite. Merely unsetting
`CYANREX_TEST_DATABASE_URL` does not protect a process whose normal services inherited `DATABASE_URL`.
Never reuse the deployment data directory, private Artifact root, credentials or Agent token.

After preparing that isolated environment, select the smallest relevant gate and its boundary tests:

```bash
./scripts/quality-gate.sh --backend-only
./scripts/quality-gate.sh --frontend-only --no-npm-install
./scripts/quality-gate.sh --sdk-only --no-npm-install
```

`--no-npm-install` is appropriate only when dependencies already match their lockfiles. Normal frontend
builds synchronize course copies from `docs/`; do not edit `frontend/public/course` as the source.
For documentation-only changes, check lengths, version synchronization, course synchronization and
links; do not describe those checks as a fresh runtime regression run.

The frontend gate also runs `test:private-request` for the shared transport lifecycle. Feature tests
retain their response/acknowledgement policies; explicit component-browser fixtures check Settings,
Metrics, Runner, Events and Runtime state separately. A cancelled browser wait is not server rollback.

<a id="local-workspace"></a>

### Local coordinator and workspace services

Choose a command from the repository root using Bash. The first group checks [offline records and handoff copies](next-architecture.md#local-coordinator) with a Node build that supports TypeScript stripping. The second checks [workspace assembly](platform-loopback-host.md#workspace-service-assembly). The third runs the Rust configuration and router tests. All three work without PostgreSQL.

```bash
(cd frontend && node --experimental-strip-types --test \
  tests/{localDraft,localCollection,personalEntry,fileSnapshots,filePreviews,taskDraft}.test.mjs)

node --test scripts/tests/platform{HttpConfiguration,Loopback*Host,RetainedTextHttp,ReviewPreflight,SessionRouter}.test.mjs \
  scripts/tests/platform{Task*Connection,*TextPublicationHost,TextArtifactConnection}.test.mjs scripts/tests/sessionReviewHttp.test.mjs

cargo test --manifest-path engine/Cargo.toml --locked --lib -- \
  platform_http::workspace_router platform_http::session_router platform_http::config \
  services::auth_service::durable_source::task_workspace
```

For page exit, reopen or download changes, build the frontend and run `bash scripts/test-frontend-task-browser-ci.sh`. Check that a late read cannot start a download or clear the next operation’s busy state. For lane changes, run `bash scripts/test-platform-task-text-publication-host.sh` in the disposable environment below to exercise unequal limits, shared lanes and permit release. Run the full gate before submitting.

## Explicit database suites

Use a newly provisioned disposable PostgreSQL instance with a dedicated test database and private
temporary files. A private Unix socket or restricted loopback listener is suitable; never point these
suites at a deployed database. Fixtures deliberately create/drop schemas, replace records, introduce
triggers and corrupt synthetic content. Some need schema/object privileges unavailable to application
roles. Use the isolation procedure in [acceptance](acceptance.md) and the current CI fixture as examples,
not as permission to reuse old local database credentials or paths.

Set `CYANREX_TEST_DATABASE_URL` explicitly to that disposable database. Keep `DATABASE_URL` unset.
Some legacy SQL suites also require `CYANREX_DB_FALLBACK=true`; this is a fixture setting, not an
authorization to accept fallback as successful persistence. Provisioning SQL fixtures additionally use
`CYANREX_TEST_DATABASE_PASSWORD`. Follow each exact suite's fixture and CI environment.

| Runner | Cases in this source snapshot | Main boundary |
|---|---:|---|
| `scripts/test-task-storage.sh` | 17 | Trusted Task storage, lifecycle revisions and outbox |
| `scripts/test-task-content-storage.sh` | 23 | Separate schema 3 manual Task/manifest persistence, atomic edits, legacy rejection and fault/concurrency checks |
| `scripts/test-artifact-storage.sh` | 19 | Exact immutable content, private file faults and pinned inputs |
| `scripts/test-review-storage.sh` | 19 | Review history, human/rule separation and non-teaching integration |
| `scripts/test-session-task-storage.sh` | 17 | Current Session → private manual Task |
| `scripts/test-session-artifact-storage.sh` | 18 | Current Session → private publication and exact read |
| `scripts/test-session-task-inputs.sh` | 20 | Task → exact owned Artifact inputs and post-write verification |
| `scripts/test-session-review-storage.sh` | 18 | Session → private human Review with exact target/evidence |
| `scripts/test-session-catalog-tasks.sh` | 20 | Exact admitted bound/unbound definition metadata, provider-free single/composed catalogues and 0–32 inputs |
| `scripts/test-session-task-revisions.sh` | 17 | Draft replacement, old/new input union, schema 2 compatibility and competing saves |
| `scripts/test-session-task-content.sh` | 33 | Schema 3 manual/catalogue content, bound/unbound composed metadata, exact definitions/text, old/new rechecks, namespace substitution, lifecycle and concurrent faults |
| `scripts/test-platform-task-content-http.sh` | 13 | Standalone HTTP → C2-M, private ownership, Session expiry during lock waits, exact text, commit/outbox faults, competing edits and shared admission through response-body completion |

These twelve runners total **234 selected cases** (165 preceding resource cases, 23 content-store, 33 Session-content and 13 standalone HTTP cases),
not all PostgreSQL coverage in the repository.
The two catalogue additions cover metadata-only construction and exact admission without an evaluator;
this is current source inventory, not a revision of earlier execution counts.
The six catalogue-content additions cover explicit mode separation, full-definition consistency,
text/revision guards and current authorization around faults and waits, using the existing schema 3.
The multi-package follow-up adds one case each in `session_catalog_task/composition.rs` and
`session_task_content/catalog_composition.rs`. Select these through the maintained exact runners;
pure composition checks or source guards do not replace their database execution.
The separate assessment-binding follow-up adds `session_catalog_task/assessment_binding.rs` and
`session_task_content/catalog_assessment_binding.rs`. Check bound/unbound definitions through the
existing schema 2/3 paths, explicit null persistence, unchanged private content and rejection of
adding/removing bindings under an existing reference. The two cases are included in the inventory
above, not additional cases beyond their exact runners.

For the **2026-10-08 Unreleased C2-N admission follow-up**, check the shared capacity across cloned
states and separately constructed routers, refusal before body polling or SQL, and slot retention
through successful and error response bodies. Cover collection/cancellation, terminal-frame/end/drop
release and unchanged private error outcomes. Explicit SQL regressions should include a retained
successful content body and a waiting mutation, overflow without business effects, cancellation and
the original Session checks. The current HTTP inventory adds two exact SQL cases to the original eleven;
the inventory is not a completed-run claim. These are adapter boundaries, not a global worker quota or rollback proof;
the original 0.5.0 results are not execution evidence for this follow-up.

The separate **2026-10-08 Unreleased C2-X** target `text_artifact_http_tdd` and exact runner
`scripts/test-platform-text-artifact-http.sh` cover text publication and exact-revision projection,
with ten exact SQL cases separate from the twelve-runner inventory above. Its twelve default cases
and three new common guards are separate selections. Check the independent 2 MiB wire / 256 KiB decoded-text limits,
private errors and current authorization, historical revisions, response-body slot retention and
independent text/Task budgets. The generic reader may materialize 1 MiB before projection; C2-N's
64 KiB request limit stays unchanged. Taking a returned reference into a separate Task request is a
caller-controlled in-process fixture sequence, not an atomic batch, router merge or browser test.
Source guards and default transport tests do not replace explicit disposable-database execution;
actual dated results belong in [project status](project-status.md).

The separate **2026-10-11 Unreleased C2-Y** target `catalog_task_content_http_tdd` has **28 default
cases** and **eight exact SQL cases** selected by `scripts/test-platform-catalog-task-content-http.sh`,
outside the twelve-runner inventory above. The defaults comprise one missing-reference case,
three exact-reference cases, eight catalogue-body cases and reuse of six transport plus ten admission
cases against the actual catalogue router. Three `catalogTaskContentHttp` common guards check source
boundaries and the exact inventory; these are selections, not passing-run claims.

The SQL cases cover all four commands with composed package/version and assessment-binding metadata,
bidirectional manual/catalogue/owner privacy, complete-definition drift and unknown coordinates,
old/new bytes, current Session and account lifecycle, post-write/commit faults, observed lock waits,
and response-body/cancellation capacity. Rejection snapshots compare all rows in **seven Task/Artifact
resource tables** and all private-directory file names/bytes, not every auth/identity/audit table.
The router retains C2-N's 64 KiB / two-second body boundary and uses its own typed state family;
separately configured manual/catalogue/text budgets add rather than forming a global quota.
Unknown definition is generic `400 invalid_request / unconfirmed` after a Session command was called,
not an HTTP rollback guarantee. Neither source/default checks nor older manual SQL results replace
this adapter's disposable-database execution. It remains unmounted, without automatic router merge,
catalogue discovery, client mode selection, provider assessment, journal P–W integration or browser saving.
See [the C2-Y contract](catalog-task-content-http.md) and dated [project status](project-status.md).

0.5.3 C2-P adds a separate `scripts/test-session-task-draft-publication.sh` runner for explicit
12 create-only workflow cases, not included in the twelve-runner total. It selects exact cases from
`session_task_draft_publication_tdd` against disposable storage; default preparation/state tests do
not substitute for those SQL runs. Dated execution results remain in [project status](project-status.md).

The independent **2026-10-11 Unreleased C2-Z** target `session_catalog_draft_publication_tdd` selects
**four default preparation cases**; the internal `catalog_draft_publication/tests.rs` selects **eight
controlled receipt/cancellation cases**. Six `sessionCatalogDraftPublication` guards check the opaque
type, two shared pure helpers, source wiring and exact inventory. None of these selections is a new
passing-run claim or a substitute for database/file execution.

`scripts/test-session-catalog-draft-publication.sh` selects **eight distinct exact SQL cases**:
behavior two, faults three, lifecycle one and waits two, outside the twelve-runner total above.
They cover composed packages/versions and bound/unbound definitions, ordered/empty plans, original-Session
substitution, effective fault counters, complete definition/manifest confirmation, damaged confirmed
bytes, preallocated Artifact/Task conflicts without adoption and current logout/expiry/membership
at each step. Wait fixtures must establish the PostgreSQL blocker before testing cancellation or
database-clock Session expiry at both Artifact and final Task steps.

Snapshot comparisons cover all rows in seven Task/Artifact resource tables and private-directory
file names/bytes, not every auth/identity table. Distinguish unchanged rejection snapshots from the
failed second-Artifact fixture's exact new orphan blob: the earlier committed prefix remains, SQL
does not adopt the failed target, and the unknown blob is neither deleted nor retried. The frozen
definition and `Some` confirmation checks do not authenticate preparation, assess a provider or
make the old manual checkpoint/journal/observation APIs accept this attempt. See [the C2-Z contract](session-catalog-task-draft-publication.md);
actual results and omissions remain separately dated in [project status](project-status.md).

The independent **2026-10-11 Unreleased C2-AA** target `session_catalog_draft_observation_tdd` selects
**four default cases** for Ready/original-token admission, exact Artifact and empty-Task reader errors,
unpolled observations and unchanged progress. Internal `catalog_draft_publication/observation_tests.rs`
selects **six controlled comparison/admission cases**; supplied-value corruption checks there are not
real-reader acceptance. Six structural guards check current-reader delegation, shared body-free DTO,
no state adoption and exact inventory, not database/file execution.

`scripts/test-session-catalog-draft-observation.sh` selects **eight distinct exact SQL cases**:
behavior three, faults two, lifecycle one and concurrency two, outside the twelve-runner total above.
They distinguish valid registered-definition/status/content changes from effective same-pin metadata,
manual `None` and both-direction binding corruption; typed `InvalidRecord` must not become a report.
They cover composed versions, bound/unbound and ordered/empty content, current Session/membership,
damaged or missing bytes, absent/foreign targets and the missing-Task Artifact-namespace early return.
Wait cases must prove actual PostgreSQL blocking before cancellation or database-clock expiry.

Observation-preservation snapshots compare every table's sorted-row MD5 in the selected source,
Artifact and Task schemas, plus private file names, lengths, modes and SHA-256 and root device/inode/mode.
These are scoped summaries, not raw-row/byte equality or an audit of every deployment schema. Fault
fixtures prove injection counters/effective stored mutations before observing. An Artifact SQL rollback
can leave its exact immutable blob, and the resource counts are measured separately; `NotVisible`
never proves rollback. Pending-creator cases use a separately explicit command at an observed outbox
barrier, not a fabricated lost acknowledgement, and later visibility never confirms the attempt's
earlier write. See [the C2-AA contract](session-catalog-task-draft-observation.md) and separately dated
[project status](project-status.md) for actual results and omissions.

0.5.3 C2-Q has a separate `scripts/test-session-task-draft-observation.sh` exact runner and
`session_task_draft_observation_tdd` target. Its 12 read-only cases are separate from C2-P’s 12 creation
cases: observations must preserve attempt state and distinguish current visibility from past commit
confirmation. A missing Task does not require inspecting the Artifact namespace; read errors must not
be converted into absence. These cases are outside the twelve-runner total above.

0.5.3 C2-R checkpoint tests are default pure-contract/library checks, not another PostgreSQL runner.
They must reject malformed/oversized documents and inconsistent targets or progress while keeping
parsed data separate from live attempts. Round trips do not establish crash durability or permit
calling C2-Q after restart; storage and recovery require separate future tests.

0.5.3 C2-S uses `scripts/test-session-task-draft-inspection.sh` for the independent inspection
entry point. It supplies current Session authority rather than recreating C2-Q's original attempt.
Select its exact database cases separately from the C2-R codec and C2-Q observation suites; metadata
agreement must never be counted as historical confirmation, original-body comparison or safe retry.

0.5.4 C2-T uses `scripts/test-session-task-draft-intent.sh` to select registration/read cases
from `session_task_draft_intent_tdd` on an explicitly installed disposable journal. Keep its fresh
schema/installation-ID, exact account-generation, duplicate/conflict and transaction-fault checks
separate from C2-P writes. Source/registry/journal validation does not test original Task/Artifact
incarnations. A confirmed record is not a dispatched resource or proof of durable-before-dispatch;
database COMMIT settings do not substitute for host recovery or backup-replay tests. Dated execution
results belong in [project status](project-status.md), not the earlier runner totals above.

0.5.4 C2-U uses `scripts/test-session-task-draft-dispatch.sh` with
`session_task_draft_dispatch_tdd`. Check explicit schema 2 admission without upgrading schema 1,
confirmed A-before-B ordering, authorization changes, exact nonces/prefixes, marker triggers before
business validation and final read-only journal checks. Resource SQL and its marker must share B's
commit; an uncertain acknowledgement must not become rollback proof or retry permission. Existing
C2-T registration/read cases remain separate and do not establish this dispatch behavior.

0.5.4 C2-V uses `scripts/test-session-task-draft-journal-inspection.sh` with
`session_task_draft_journal_inspection_tdd` for ten selected SQL cases; two default tests and three
common guards are separate. Dated execution results are recorded in [project status](project-status.md). Check legal
prefixes, final Task counting even for an empty payload, exact owner/account visibility, schema/pin
faults, wait expiry and cancellation without resource or file access. Missing records do not prove
rollback, and recorded progress cannot restore a wrapper or permit retry. C2-T/U evidence stays separate.

0.5.4 C2-W selects twelve SQL cases through `scripts/test-session-task-draft-journal-observation.sh`
and `session_task_draft_journal_observation_tdd`, with two default cases and three common guards.
Dated execution is recorded in [project status](project-status.md). Check pure ordinal refusal, missing
intent versus unrecorded step versus invisible resource, old exact Artifact revisions, edited/current
Task contents, typed blob failures and the original complete journal/pin recheck after resource access.
Body-free output still reads files; waiting/cancellation must not grant receipts, mutation or retry.
External-writer blocking does not test mutation inside the read transaction; first-snapshot reuse is source-guarded.
C2-V remains resource-free, and its prior execution does not verify this separate read path.

Legacy auth/events/scripts/learning and generic identity/source/lifecycle/provisioning cases have
separate explicit lists in CI. The runner inventory is guarded by
[`postgresCi.test.mjs`](../../scripts/tests/postgresCi.test.mjs).

The separate `scripts/test-prepared-resource-sql.sh` runner selects two additional library cases for
the shared Task/Artifact/Review mechanics. It checks ordinary-table rejection and decode order, plus
read/write transaction settings and LOCAL timeout cleanup after rollback/drop on one pooled connection.
Its exact inventory and CI inclusion are checked by `architectureBoundaries.test.mjs`; these two cases
are not included in the twelve-runner total above and do not replace store or Session coverage.

As of the 2026-10-07 expiry-decoding follow-up, `scripts/test-durable-session-boundary.sh` selects
**17 source-only Session cases**, the original 14 plus three timestamp cases:
ambiguous/temporary namespaces, filtered or incompatible relations, post-write redirects/replacements,
metadata changes, login's two-transaction identity, logout/expiry lock ordering, and invalid/boundary
Session expiry through validation, login writeback and the password-change guard. It needs no
collaboration registry and is guarded by `durableSessionBoundaryCi.test.mjs`. It is separate from the
212 resource cases and the original 14 `durable_auth_source_tdd` SQL cases. These inventory counts are
not claims that every suite was rerun; see dated project status.

`scripts/test-durable-reconciliation.sh` now selects **17 cases**: the original twelve lifecycle checks,
two Session-expiry cases and three subsequent registry-timestamp cases from 2026-10-07. Session checks
retrieve only an SQL expiry boolean; registry cases cover precise error stages, finite audit times and
denied Session-authorized binding. The runner checks exact names before execution. These are inventory
counts, not new passing-run evidence; historical C1-K results are unchanged.

The 2026-10-07 registry follow-up adds **10 distinct SQL cases**: two identity-store, two identity-audit,
three policy-audit and three reconciliation cases. The corresponding full inventories are **17, 18, 19
and 17** cases. `scripts/test-registry-timestamps.sh` is a focused exact selector for those ten, not ten
additional cases beyond those suites; CI includes them through the maintained full-suite selections.
Range guards protect the three stored registry columns, not arbitrary timestamps or wall-clock ordering.

For example, with the disposable URL already set:

```bash
bash scripts/test-session-task-revisions.sh
```

Record each executed suite, not just an aggregate. Stop the exact temporary PostgreSQL instance and
remove only its validated fixture directory after the run. A failed or cancelled command does not
prove transaction rollback; inspect the test's assertions and retained evidence. Likewise, a failed
Artifact publication or Task replacement is not permission to delete retained content automatically.

## Browser and transport suites

For [work identities and groups](work-groups.md), set `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH` on Linux and run `bash scripts/test-platform-browser-groups.sh`. Add `--with-draft` for delivery from an offline draft. Temporary loopback hosts check independent memberships, delegations, trial reads, revocation, receipts and restart without an application database. The base suite includes `workGroupAccess.browser.mjs` for keyboard navigation, focus after cancellation, long previews, draft selection during incoming messages and large text on narrow screens in six languages.

### Plugin eligibility and text exchange

Run `npm --prefix frontend run test:editor-languages` and `npm --prefix sdk-js test` with locked dependencies.
After the production frontend build, `bash scripts/test-frontend-task-browser-ci.sh` includes
`taskPluginPlatform.browser.mjs` and `textJob.browser.mjs`. With the same Chrome and Playwright environment,
`npm --prefix frontend run test:ai-agents-browser` checks enabled-profile download and navigation cancellation.

For other engines, start the local production frontend and set `CYANREX_UI_BASE_URL` to its origin.
With the corresponding Playwright browsers installed, unset `CYANREX_CHROMIUM_PATH` and run
`CYANREX_TASK_TEST_BROWSER=webkit npm --prefix frontend run test:task-client-browser` and
`CYANREX_TASK_TEST_BROWSER=firefox npm --prefix frontend run test:task-client-browser`.
Both cover settings, the plugin catalog and text exchange, including touch input at 320 pixels wide.
Firefox omits the mobile viewport flag.
The first render of a replacement draft must be free of the previous request ID and result picker.

The catalog suite supplies synthetic desktop, mobile, ChromeOS and unknown platform hints, including
a change during confirmation. The draft suite checks one-file disclosure, malformed and mismatched results,
mid-read changes, page exit, source comparison, number hints, cancellation, returning to the instructions
after discarding a request and append-only confirmation. SDK tests use simulated transports.
None require provider keys or authorize billable requests. To exercise an actual service separately,
use the [text model check](#text-model-checks) or the
[manual example](ai-agent-integration.md#try-the-local-example) with synthetic text.
Record actual hardware and provider separately from emulation.

### Android touch and keyboard

Run `npm --prefix frontend run test:layout-browser` and `npm --prefix frontend run test:safety-browser`
against a production frontend preview using the browser fixture variables below. The touch tests cover
sign-in controls, task text composition, switching editors, file selection and cancellation. The separate
`platformTaskBody`, `reviewConfirmation` and `reviewReceipt` browser fixtures check task edits,
invitations and comments with synthetic replies. Check visibility before automation scrolls the page.

For a device check, use a disposable draft. Tap **Add text**, enter two lines, rotate with the keyboard
open, type again and rotate back. Check that the insertion point stays visible and the text remains
intact. An Android 15 WebView test left just 802 × 121 CSS pixels in landscape. Desktop viewport tests
simulate that space. Check the system keyboard, file picker and download destination separately on Android.

### Android file selection, downloads and recovery

Open `/tasks/new` in Chrome on an isolated test device with a synthetic account. Keep sample files in
**Documents** and record the initial contents of **Downloads**. Use the system picker and read the
completed downloads back from device storage.

1. Long-press to select two UTF-8 files, one with mixed CRLF, CR and LF endings. Cancel the append,
   check the draft is unchanged, then select the same files and confirm. Download one item and compare
   its bytes with the original. Set a title and download the whole draft.
2. Open that JSON in a fresh browser with no prior camera permission decision. **Replace from file**
   should open the picker directly. Choose a file with a Chinese filename, Korean text and emoji.
   Cancel, reselect and confirm. Download the item and check the filename and bytes.
3. Download the draft again. If prompted about a duplicate name, cancel and check that no file was
   added. Then save a separate copy. Verify the original is intact. Check the title, order and item IDs
   are preserved and only the replaced item's revision increased.
4. Restart Chrome. From a blank draft, open the new copy in **Downloads** and compare a fresh export
   byte for byte. If the picker allows a plain text file as a draft, confirm that opening it reports
   a format error. Export again to verify the current draft is intact.

On 2026-12-13, two Android 15 emulators with Chrome 124.0.6367.219 and the system picker passed these
checks. Single-item downloads matched the originals and the JSON matched across browser restart.
Physical devices, vendor file managers and cloud providers remain untested.

### Optional independent-host Session page

The native host's final `--session-ui` flag serves thirteen fixed assets at `/platform/`, including
the original eight, `body-contract.js` and four generated `task-save` mirrors; it is off by default.
UI alone reads text and confirms manual-Draft title/display-label saves with pins/order/bytes/count
unchanged. Both publication/UI flags enable the fixed-slot body flow described below. Creation,
Run writes, normal Next local-draft/SDK connection, new authentication API/grants and teaching fallback remain absent. These opt-in tests
need explicit absolute `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH` paths:

Default `scripts/tests/platformSessionRequest.test.mjs` exercises the mounted transport's canonical
route/body admission, fixed response budgets, native streams, denial/handoff hooks, abort/late replies
and resource cleanup. Together with the Task-bound profile and ten lifecycle cases, 32 native Node22
transport tests passed. A clone must reach guarded byte/frame-bounded EOF and fatal UTF-8 before the
original Response's native `arrayBuffer()` begins; native length/every byte must match. Failure cancels
both tee branches concurrently, with abort/late-result fences and no fallback/extra HTTP. Multiple
bounded copies/string storage coexist, not one buffer or a process-wide quota. Native tee sources
can remain internally locked after actual closure; checks now prove EOF/error/cancel-once and no
further pulls, both cancellation settlements and release of the owned guard. Pre-clone refusal still
requires an unlocked body. These local fetch substitutes prove neither authentication nor COMMIT.

`scripts/tests/platformRequestCdp.browser.mjs` adds eight real-Chrome tests using the mounted helper
and synthetic actual HTTP, not fulfilled responses. It reproduced the same-family `ERR_ABORTED`
failure and now requires exact helper bytes plus original-request CDP completion, with no extra GET
or ignored loading failure. All eight passed, as did the original 55 Chrome cases, real metadata and
three plain body/prefix cases. This fixes a locally reproduced lifecycle failure; it does not prove
the earlier remote failure's unique cause. The probe is mandatory in the existing CI bootstrap.

```bash
bash scripts/test-platform-session-ui-browser.sh
bash scripts/test-platform-task-reader-browser.sh
bash scripts/test-platform-task-metadata-browser.sh
bash scripts/test-platform-task-create-browser.sh
bash scripts/test-platform-task-body-browser.sh
bash scripts/test-platform-task-first-body-browser.sh
bash scripts/test-platform-task-append-body-browser.sh
bash scripts/test-platform-task-reference-removal-browser.sh
# Also requires the explicit disposable PostgreSQL URL, OpenSSL and certutil:
bash scripts/test-platform-browser-session.sh
# Read-only Task path uses the real plain host; it does not establish TLS-browser acceptance:
bash scripts/test-platform-browser-tasks.sh
bash scripts/test-platform-browser-task-metadata.sh
bash scripts/test-platform-browser-task-create.sh
bash scripts/test-platform-browser-task-body.sh
bash scripts/test-platform-browser-task-first-body.sh
bash scripts/test-platform-browser-task-append-body.sh
bash scripts/test-platform-browser-task-reference-removal.sh
```

The Session UI runner uses real Chrome and production assets/CSP with **mock Session APIs**. It checks
locked confirmation, bounded responses, unknown outcomes/no write replay, six languages and 360px
touch layout. Recovery events are synthetic persisted `pagehide/pageshow`, not actual BFCache
navigation acceptance; the empty-frame and late-response cases explicitly substitute fetch.

The empty-creation runner selects 14 mocked Chrome cases: Cancel-focused confirmation, exact one-shot
collection POST, strict empty-Draft receipts, preserved known workspace/owner across local discard,
terminal unknown outcomes, denial/lifecycle quarantine and all six locales at 360px. These are not
SQL permission or real BFCache evidence. Its separate real plain-host SQL/browser selector uses
natural password/TOTP/Cookies, Cancel/no writes, exact created owner/head/outbox with no Artifact
changes, explicit fresh GET before editing, and revoked-Session refusal. It does not establish TLS,
new payload slots, replay/recovery or deployment acceptance.
The first-text mock runner selects 12 Chrome cases independently from the original suites: only an
explicitly read empty manual Draft can add exactly one local text, behind both capability flags.
Cancel sends no writes; even empty text needs strict POST 201 then independent PUT 200. Cases retain
original title/baseline/pins, exact submitted bytes, unknown-prefix/no-replay and denial/lifecycle
quarantine, nonempty-slot compatibility and six-language 360px controls. Mock replies do not prove SQL.
Its separate `platform_browser_task_first_body_tdd` runner selects two exact plain SQL/browser cases:
successful first publication/replacement and Session revocation before PUT. Both use real SQL lock
queues to observe a confirmed Artifact with Task still empty revision 1 while the actual different
PUT backend waits on the Session row. Only releasing the valid Session permits PUT 200; revocation
returns 401 with the exact Artifact retained and Task/outbox unchanged. They reuse the old body role
without extra grants, natural Cookie login and independent file/row oracles; no TLS/LAN/BFCache acceptance.

The append mock runner separately exercises one final text on a nonempty read baseline: unchanged
prefix admission, read-only earlier items, 31→32/32 refusal, Cancel and only one new publication before
the independent replacement. `taskBoundTextAppend.test.mjs` joins the normal frontend content-save gate;
`platformTaskBodyAppendContract.test.mjs` joins common checks. These supplied-value contracts are not
authorization. The separate `platform_browser_task_append_body_tdd` runner selects success and
revoked-Session pending PUT cases, using original SQL queues, unchanged old Artifact rows/files/pins,
and exact independent new-Artifact/Task outcomes. It adds no grants or retry, and does not establish
TLS, actual BFCache, normal-app integration or deployed acceptance.

The separate reference-removal mock runner covers a clean explicitly read manual Draft, Cancel-focused
review, positional removal with duplicate display names, first/middle/last/only items, unchanged remaining
CRLF/pins, one PUT without POST/DELETE/automatic GET, strict receipts and the explicit fresh-read gate.
It also checks dirty/pending/terminal refusal, denial-header quarantine, controlled late replies,
synthetic page lifecycle and all six locales at 360px. These are mocked API observations, not SQL
authorization or actual BFCache. `platformTaskReferenceRemovalContract.test.mjs` adds independent narrow
supplied-value descriptor/receipt checks without widening the original metadata-only contract.
The real `platform_browser_task_reference_removal_tdd` runner selects two exact plain SQL/browser
cases: middle/only-reference success and Session revocation before PUT. It uses natural login and
Cookies, the unchanged metadata-only host grants and independent Task/outbox plus Artifact row/file
identity/bytes/hash oracles. It does not establish TLS, deployed LAN or lost COMMIT acknowledgement.

The Session SQL runner selects two exact ignored cases: actual plain and native-TLS browser login,
Cookie round trip, cancel/confirmed logout, independent Session/OTP/account checks and unchanged
Task/Artifact resources. The plain case also injects a real denied-delete logout, checks retained
Cookie/Session and requires a new explicit confirmation after a manual status read.

The Task-reader fixture inventories 12 real-Chrome cases with **mock APIs**: explicit 20-entry paging,
inert text/empty payload/unknown language, ordered pins and hashes, malformed/oversized replies,
revocation-shaped errors, Session changes, synthetic page lifecycle and late-epoch exclusion.
These UI oracles do not prove SQL authority. `platformTaskReaderContract.test.mjs` adds 20 pure Node
cases to the common suite: pre-parse duplicate/escaped-key, depth/token and safe-number checks,
exact scope/revision/manifest/content matching, UTF-8 bounds and local SHA-256. Reader limits are
128 KiB index/50 MiB content wire, 16,384 frames and 32 × 256 KiB decoded text; the ten-second wait
does not preempt synchronous parsing or server work. Task 401/403, a Session check, confirmed-logout
dispatch and pagehide must clear old data before any late response can be displayed.

The Task SQL/browser runner selects one exact ignored plain-host case, using real current authority,
private paging/reopening and revocation while checking no Task/Artifact writes. Fixture inventory
does not assert that a selector passed, or establish TLS-browser, LAN, editing or save acceptance.

The Unreleased metadata fixture inventories 12 mock-API browser cases: explicit Cancel-focused review,
one PUT, strict HTTP 200 acknowledgement, empty Draft/non-Draft boundaries, local validation,
dirty/unknown navigation guards, conflicts without replay, malformed/oversized/lost replies and
denial/pagehide quarantine without cross-Session restore. Previews/private DOM clear; a controlled
late ACK cannot revive the attempt. `platformTaskMetadataContract.test.mjs` inventories 20 pure Node
cases for metadata-only descriptors and strict three-key receipts, including safe revision+1,
same Task/owner/creation time, unchanged ordered pins and no rehash/provenance claim. Request/reply
bounds are 64 KiB/128 KiB, 4,096 reply frames and a ten-second browser wait, not a hard parser/server
deadline. Saved metadata retains the unchanged prior content copy; it does not prove a fresh read.

The Unreleased `scripts/tests/platformTaskBody.browser.mjs` runner inventories 13 real-Chrome cases
with **mock APIs**. Only actual text changes select sequential publication of every existing slot
against the same full original baseline, strict 201 original-title Artifact receipts, then one
original-revision PUT and strict 200 Task receipt. Metadata-only edits still issue one PUT/no POST;
disabled capability remains metadata-only. Cases cover Cancel-focused review, fixed order/CRLF,
separate confirmed prefixes, conflict/unknown without replay, 401/403-header quarantine, pagehide/late
replies, final-PUT timeout/late-200 refusal, six languages and 360px layout. These mock results do not
prove SQL authority or real partial-prefix/late-confirmation behavior.
Success combines confirmed metadata with frozen submitted bytes; it is not a fresh content reread.

The separate `test-platform-browser-task-body.sh` runner requires four exact ignored
`platform_browser_task_body_tdd` selectors; it does not replace a blocked TLS selection with plain:

- `behavior::postgres_platform_browser_task_body_plain_confirmed_replace_conflict_and_revocation`
- `behavior::postgres_platform_browser_task_body_tls_confirmed_replace_conflict_and_revocation`
- `partial::postgres_platform_browser_task_body_partial_prefix_second_lock_timeout_retains_confirmed_artifact`
- `partial::postgres_platform_browser_task_body_partial_prefix_second_session_revoked_retains_confirmed_artifact`

On **2026-11-13**, the plain selector passed independently with Node 24.21 and 22.23.3, Google Chrome
156.0.8078.73, Playwright 1.57.0 and disposable PG 16.15. It uses natural password/OTP login and Cookie
round trip, then two ordered POSTs with the same original full baseline/title and strict 201 receipts,
followed by independent original-revision PUT/strict 200. Separate SQL checks verify Artifact heads,
revisions/outboxes and private single-link `0400` file bytes/hashes, plus the Task head/revision/outbox.
Competing revision and revoked Session each reject the first POST, with no new Artifact/Task writes or
PUT. This is not real late-ACK/BFCache, TLS-body or deployed acceptance. The original plain
Session and metadata SQL/browser regressions also passed; these are scoped runs, not the full gate.

The additional partial-prefix selectors use natural login, the real native plain host and dedicated
owner row-lock connections, with exact database/role/application/PID/statement/blocker observations.
The first Artifact is confirmed before the second request waits; one selector holds its Task lock
until the unchanged product lock timeout returns 503, and the other revokes the exact issued Session
while its second request waits. Both cases passed. Checks
require the exact first head/revision/outbox and single-link `0400` file/hash, zero second rows/bytes,
unchanged Task/outbox, two POSTs/no PUT/retry and preserved terminal UI or private quarantine. No
DDL/trigger, manufactured response, changed timeout or backend kill coordinates these cases.
The 401 fixture initially blocked on Playwright's response-bound `allHeaders()` before asking the
parent to revoke; provisional request/body notification now precedes that wait, with all terminal
header checks still mandatory. This fixes the test coordination, not production authorization.
These cases do not establish browser timeout, lost ACK, real navigation/BFCache or automatic recovery.

The passive CDP observer pre-arms bounded `expectMany` queues once before an action, binding each
same-URL request to its independent request ID even while an earlier body read is pending. Completed
batch guards and `check()` reject overruns; any batch failure invalidates pending observations.
Each bound queue response now gets its own deadline from `requestWillBeSent`; next-send waiting starts
only after earlier confirmations and is separately bounded. The whole batch has a conservative
`(2 × count + 1) × timeoutMs` ceiling; completed guards retain no timers. Single `expect` keeps its old
arm-time budget. A virtual-clock Red reproduced two 75ms requests wrongly sharing 120ms; the original
140 plus 12 deadline cases (**152**) and six Chrome synthetic cases pass on Node 24.21/22.23.3.
This is a proven observer bug, not an established unique cause of the earlier remote failures.
No extra fetch, replay, fallback or second body read supplies missing evidence;
fixed safe errors never log request IDs, URLs, headers, private text or protocol error contents.

`platformTaskBodyContract.test.mjs` has 20 pure checks for fixed slots, 32 × 256 KiB and the full
8 MiB draft budget, pre-digest snapshots, newline preservation, strict raw receipts and planner guards.
Receipt strings must pass the existing 128 KiB lexical decoder before semantic confirmation: duplicate
or escaped keys, unsafe/noncanonical numbers, depth above 16 and excessive tokens fail before JSON.parse.
`platformTaskBodyRequest.test.mjs` separately covers the fixed Task-bound POST transport profile.
`scripts/generate-platform-task-save-assets.mjs` strips the four fixed TS sources with Node's built-in
support; its `--check` and six `platformTaskSaveAssets.test.mjs` cases reject mirror/import-graph drift.
Generation/check and runtime were verified on Node 24.21, emitted ESM runtime on 22.22. Official
SHA-256-verified Node 22.23.3 passed generator `--check` and all six tests with output identical to 24.21.
Regenerate after TS changes, then check without rewriting:

```bash
node scripts/generate-platform-task-save-assets.mjs
node scripts/generate-platform-task-save-assets.mjs --check
```

The metadata SQL/browser runner selects one exact ignored plain-host case for confirmed metadata,
competing revision conflict and revoked authority, comparing retained Artifact files and unchanged
payload pins/order/count. This is separate from mock UI, raw-text saving and TLS-browser acceptance;
inventory is not a passing result. No new database grants or HTTP APIs are introduced by the UI.

TLS browser acceptance requires Chrome 146+ and **no existing legacy `~/.pki/nssdb`**. Chromium would
prefer that database over the fixture's private XDG NSS directory. Refuse this environment; do not
delete or alter user trust, override HOME, or bypass certificate verification. In an eligible worker,
the fixture first requires rejection of its untrusted CA, then imports only that CA into its owned
temporary NSS database and relaunches with normal verification. This native account's legacy NSS
refusal still applies before body-fixture SQL setup; the isolated passing result below changes no host trust.
CI requires four mock and four SQL/browser runners plus six CDP and eight mounted-transport Chrome cases through
`scripts/test-platform-browser-ci.sh` with ephemeral pinned browser tooling. Wiring is not evidence
of a remote CI pass. Keep default Rust/source checks, mocked UI, real SQL/browser and real TLS results
separate in dated [project status](project-status.md). The earlier
[remote run](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/40689737062) and final gate passed
for `f0b5048` only; none of this later uncommitted work is covered by that run.

### Isolated browser TLS worker

When host-account legacy NSS blocks the unchanged selectors, the optional
`scripts/test-platform-browser-container.sh` uses a pre-existing local image from
`docker/platform-browser-tests.Dockerfile`, existing Node22/Chrome/Playwright tools and compiled tests.
It never builds/pulls an image or repairs host trust. The actual image account keeps its default
HOME, with no host HOME/NSS mount or system-library overlay. The container is network-off, read-only,
capless and no-new-privileges, with read-only source/tool mounts and bounded private tmpfs/SQL.
Default preflight checks the account, missing legacy NSS, runtime versions/ABI, exact selectors and
an actual browser launch; it does not run SQL or accept TLS. Supply absolute existing paths:

```bash
bash scripts/test-platform-browser-container.sh \
  --image cyanrex-platform-browser-tests:local \
  --node-dir /absolute/node-v22.23.3-linux-x64 \
  --chrome-dir /absolute/google-chrome \
  --playwright-dir /absolute/node_modules/playwright \
  --session-test /absolute/repo/engine/target/debug/deps/platform_browser_session_tdd-HASH \
  --body-test /absolute/repo/engine/target/debug/deps/platform_browser_task_body_tdd-HASH
```

Only explicitly adding `--run-tls` initializes disposable container PostgreSQL and runs both original
TLS selectors. They must reject an untrusted CA before accepting only their private test CA, with
normal certificate verification and Secure Cookie checks. Cleanup requires the original database/
administrator inventory, no other clients and confirmed PostgreSQL shutdown. After the bounded
Fetch lifecycle fix, the final 2026-11-13 container run exited zero: original Session TLS **3.47s**
and body TLS **5.22s** passed strict CA/Secure Cookie/current-authority/SQL/file checks. Cleanup
confirmed only initial databases/one administrator/zero other `client backend` processes and a
successful fast PostgreSQL stop; five PostgreSQL background processes are not clients. The container
was removed, while image/tools were retained. Native-account legacy NSS refusal remains unchanged.
Earlier body/metadata `reply-task-event-loading-aborted-response` failures were actually reproduced
before the fix; the older remote CI failure's unique cause remains unproven. No retry, fallback or
relaxed assertion supplies passing evidence. This local result does not cover remote uncommitted code.
This is test-runtime isolation, not a deployment or shared-kernel security guarantee.

### 2026-10-26 local metadata-save validation

On the uncommitted 0.6.3 working tree, `quality-gate.sh --backend-only` passed 636 common checks and
1,451 default Rust tests, with 1,030 ignored and no warnings. The three mock-API Chrome suites passed
12 cases each. Thirteen exact disposable SQL selections passed separately: the new metadata browser
case, the original plain Session and read-only Task browser cases, and ten Task-replacement cases.
Independent storage checks confirmed one saved revision/event, unchanged Artifact files, no stale
overwrite and no revoked-Session write. Metadata contracts passed 20 units within the common count;
the separate, still-unmounted content-save helper passed 36 units, not browser text-save acceptance.
The held-denial-header test failed before the clearing fix and passed afterwards; synthetic lifecycle
and controlled late-fetch cases retain their stated limits. Desktop/360px screenshots were checked.
At this 2026-10-26 checkpoint legacy NSS blocked TLS; the later [isolated result](#isolated-browser-tls-worker) is separate.
The socket-only PostgreSQL 18 fixture was stopped and its 56 MiB generated data removed; logs and
screenshots remain outside the repository. No version, commit or push was made for this slice.

For Next-backed page suites, use a **production frontend build** with a fixture-only `NEXT_PUBLIC_ENGINE_URL`. At browser-test time,
set matching `CYANREX_UI_ENGINE_URL` and the temporary frontend's `CYANREX_UI_BASE_URL`; configure
`CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH` if not available at their defaults. Inspect each
suite's helper before running: environment values and fixtures are not a connection to a real backend.
Production mode matters because some WebSocket fixtures would interfere with development HMR.

For the local payload/editor boundary:

```bash
npm --prefix frontend run test:task-payload-browser
npm --prefix frontend run test:multi-language-editor-browser
npm --prefix frontend run test:editor-intelligence-browser
```

`leseBody.browser.mjs` covers six languages, desktop and touch, handback, recovery and delayed replies.
It uses synthetic documents and offline result files. The default tests require no model credentials.
Run `node --test scripts/tests/leseRuntime.test.mjs` for the offline revision, package lock,
digest and Wasm interface checks. Run `npm --prefix frontend run test:lese-task-browser` to
isolate the Lese cases using a browser with Wasm JSPI. These check all six locales before
consent, refusal on a digest mismatch or missing JSPI, and the 256-byte title limit
with multibyte text. The tests compare the page with its
downloaded draft JSON and delay an actual Wasm Effect while navigating
away and returning. After a new grant, they release the old call and
inspect the replacement draft before submitting a fresh task.
The workspace shortcut opens the plan without a grant. Tests close the assistant during compilation
and during a delayed reply. They check that an old operation cannot restore access. For a cold editor,
the first manual line reaches the selected item unless the user moved focus to the title.
Tests also take over on both sides of the append. Before the write, focus returns to the title
and the previous item stays intact. After the write, typing on touch must survive a delayed
reply. The exported draft must contain the original item ID and the exact manual text.

For [list organization](local-files.md#organize-the-list-with-lese) and
[text review](editor.md#review-text-with-lese), build the production frontend first.
Use the local test URL and Wasm JSPI environment described above.

```bash
cd frontend
node --experimental-strip-types --test tests/{fileOrganization,documentReview,reviewNotes,reviewNotesCopy,localLeseCopy,localLeseAgent}.test.mjs
node --test --test-concurrency=1 tests/leseFiles.browser.mjs tests/leseDocument.browser.mjs tests/leseNotes.browser.mjs
```

- `leseFiles` covers the offline bookmark and portable page. Check type, name, size,
  duplicate names, export choices, restore and takeover. Save separately and reopen to
  verify the order persists without an undo or receipt. Previews cover the 512 KiB limit,
  six narrow layouts and locating results on another page.
- `leseDocument` uses synthetic minutes. Check the touch and Monaco selections, line endings
  after hand editing, item changes, late results and missing JSPI feedback.
- `leseNotes` checks picks across pages and searches, distinct excerpts on one line, returning to
  the source, replacing a comment and stopping a late result. Check that a download failure keeps
  the preview and a successful download matches it byte for byte. A separate draft gains just one
  item after confirming import. These local checks use emulated touch and do not cover physical
  phones or formal review submission.

For [document assembly](editor.md#assemble-documents-with-lese), run these offline checks from the
repository root. The browser suite uses synthetic documents, the local page and the Wasm JSPI
environment described above.

```bash
node --experimental-strip-types --test frontend/tests/documentAssembly.test.mjs frontend/tests/reviewedDraft.test.mjs
npm --prefix frontend run test:lese-task-browser
```

- `documentAssembly.test.mjs` checks selection order, duplicate names, a names-only index, item and
  draft size limits, and exactly one append with all originals in place. `reviewedDraft.test.mjs`
  checks one-use confirmation, two independent observations and no automatic retry after failure.
- `leseAssembly.browser.mjs` starts in the workspace draft and checks keyboard reordering, preview
  cancellation, narrow layouts in six languages and duplicate names in an index. Check that the
  index preview and new item omit all body text. Open a compilation, edit it by hand, download the
  draft and reopen it for an independent check of the originals and new item.
- `leseAssemblyHandback.browser.mjs` takes over before and after the write. Before the write, expect
  no new item. After the write, an incomplete check should leave one new item and a prompt to inspect
  it. A late reply must preserve manual edits and cannot turn that result into a verified one.
  The page and downloaded copy provide no evidence of a server save.

For [local drafts](editor.md#local-draft), `frontend/tests/localDraft.test.mjs` and `personalEntry.test.mjs`
check the coordinator, storage receipts and offline URL limits. The browser suite below includes
`personalEntry.browser.mjs`, `localDraftPreview.browser.mjs` and `localDraftStore.browser.mjs`.
Temporary Chrome profiles exercise the production page, standalone file and storage. Web cases switch simulated workspace
accounts, stop a loopback file server and pause a candidate before confirmation across an offline browser restart.
Mock accounts establish UI separation only. Exiting Chrome cannot establish disk durability under system power loss.

`npm --prefix frontend run test:documents` covers language fallback, cancelled reads and Markdown parsing.
After the production build, frontend CI runs both the full Task payload and document browser suites
through `bash scripts/test-frontend-task-browser-ci.sh`. To check just the reader against a local
production build, run `npm --prefix frontend run test:documents-browser`. It checks chapter navigation,
narrow-screen focus and article changes. The wrapper requires an existing Chrome with JSPI,
pins official Playwright 1.62.1 in an exclusive temporary directory and starts only its own loopback
Next server. It never retries a testcase or changes account trust. Local runs may explicitly reuse
`CYANREX_PLAYWRIGHT_MODULE` (version 1.62.1) and `CYANREX_CHROMIUM_PATH` instead of installing tooling.
The frontend runner allows three seconds to locate Chrome and ten seconds for a single `--version`
call, including cold startup. Once the process exits, both output streams must close within three
seconds or by the original deadline, whichever comes first. The runner cleans up only its own process
groups on success, failure or cancellation. A `chrome-version-pipe-timeout` means the process exited
with output still pending at the deadline. Earlier `chrome-version-timeout` reports could not distinguish
that case from slow startup. `frontendTaskBrowserCi.test.mjs` covers slow startup and
`chromeProbeChild.test.mjs` covers inherited pipes, output limits and process cleanup.

The project version checker also keeps stderr empty under GNU awk and mawk.
Keep warnings visible and metadata mismatch checks strict across AWK versions.
The Lese cases also hold actual effects across revocation, same-generation manual changes and whole-draft
replacement, checking that old effects cannot mutate the current draft. These fixtures are not server-save
or authentication acceptance.

The payload helper uses real pages and Monaco, permits only mocked identity/unread reads, and rejects
payload network writes and WebSockets. This is useful proof of local-only behavior, not a server-save
test. Other browser suites mock Engine routes for auth, classroom, learning, events, settings, Runner
administration and safety scenarios. They do not prove normal-application/SDK Task saving, which
remains unmounted; the independent platform-host SQL/TLS acceptance above is a separate path.

### Generated Monaco sanitizer fixture in 0.5.3

The DOMPurify follow-up adds default `test:tooling` units for the asset-generation boundary and
extends the common offline dependency guards to the DOMPurify 3.4.16 floor, alongside sharp and
source-map-js. Units check supported versions, original chunk hash and syntax shape, isolated official
ESM wrapping, unchanged bytes outside the vendor block, deterministic new chunk URLs and rewritten
references. Unknown input fails closed; the tests do not authorize patching `node_modules` or upgrading
Monaco silently. Live production npm audit remains separate, with its existing threshold.
Tooling units also inject preparation and patch-write failures to check private staging outside
`public` and preservation of existing assets before publication; they do not claim atomic publication.
The common Docker-input guard also requires dependency-stage generated assets and excludes the host's
Monaco asset directory from the build context; this source check is not a Docker image build.

The repository stores a SHA-256 manifest instead of the generated Monaco files. Install rebuilds
and verifies a private tree before replacing public assets. Dev, build and start verify existing
files and regenerate missing or changed output from installed dependencies. `check:monaco` is
read-only. For an intentional dependency change, run
`node frontend/scripts/sync-monaco-assets.mjs --print-manifest` to inspect the candidate without
publishing it. Review the differences before updating `frontend/scripts/monaco-assets.sha256`.

With matching installed dependencies and Playwright/Chromium available, regenerate the local assets
before selecting the browser fixture from the repository root:

```bash
node frontend/scripts/sync-monaco-assets.mjs
npm --prefix frontend run check:monaco
npm --prefix frontend run test:dompurify-browser
```

The original 0.5.3 fixture contains ten cases. Nine instrument the actual generated AMD chunk to inspect the
same DOMPurify instance used by Monaco, not merely the root npm package. They cover the patched
version, safe formatting and executable-markup removal, before/after-element and after-attribute
removal hooks including kept custom elements, rejected rawtext roots, healthy root identity, and
real Monaco hover rendering. Test instrumentation is not shipped in generated production assets.

The tenth case loads the unmodified AMD loader and editor entry, new hashed chunk and language-registration
graph. Requests to the synthetic `monaco-fixture.invalid` origin are intercepted and fulfilled only from
local generated files; unexpected origins and paths are rejected. The first nine cases reject every
network request. No case makes external network contact or starts a Next or Engine service.
The suite accepts the same optional Playwright/Chromium path settings above but needs
no production frontend build or Engine URL. These are component/browser regressions, not proof of
application exploitability, a deployed sanitizer version or end-to-end acceptance. Browser execution
is opt-in; the default frontend gate runs the pure tooling units, not these ten browser cases.
The suite inventory is not a passing result; dated outcomes remain in [project status](project-status.md).

### Unreleased sanitizer regression follow-up

The current contract requires DOMPurify 3.5.0. The same `test:dompurify-browser` entry retains the
original cases and adds attached-shadow template reassembly across DOM output modes, hooks removing
a parent or an unvisited sibling, and XHTML SMIL attribute targets. Safe text/animation controls and
positive shadow-root assertions prevent an empty result from passing. These tests use the actual
generated Monaco instance, block external requests, and neither evaluate template expressions nor
exercise Next.js vulnerabilities. Run them only after regenerating matching assets as above; they
remain opt-in and do not establish deployed-environment acceptance.

The 3.5.0 follow-up also checks nested-form and orphaned-closing-tag reassembly through two inert
math-marker cases, each after repeated HTML parsing. A control without `SAFE_FOR_TEMPLATES` must
reassemble markers, while the configured sanitizer must remove them and preserve safe formatting.
No template engine or submitted expression is executed; this uses the regenerated Monaco copy.

Real transport checks are separate. The ignored `runner_agent_client_tdd` case starts a loopback HTTP
server and uses Linux Clang with the BPF target; it compiles without attaching a program. The event
stream pressure harness checks real paced, overloaded and stalled sockets. Neither proves a real
LAN browser/teacher/student workflow, TLS deployment or VM isolation.

### Explicit isolated federation discovery

[F2a local identity](federation-node-identity.md), included in 0.7.0, adds default `federation_identity_tdd`,
`federation_identity_cli_args_tdd` and `federation_identity_cli_tdd`, plus private format/vector/fault
units. These exercise disposable local files and real subprocesses, not network/SQL/handshake authority.
CLI success fixtures require an ordinary non-root process; remapped owners must fail closed.

In 0.8.0, F2b adds `federation_node_proof_tdd`, private time and input tests, and compile-fail checks
for reuse of consumed states. Two temporary nodes and a separately encoded peer exercise signature
direction, protocol and fingerprint mismatches, stale responses and local key drift. Run on Linux
with `cargo test --locked --manifest-path engine/Cargo.toml --test federation_node_proof_tdd`.
The same suite exercises F2c with temporary OpenSSL certificates and real rustls handshakes in memory.
It checks fragmented and coalesced records, closure, wrong role and connection, and rejects resumption,
TLS 1.2 and incorrect ALPN. F2d adds approval tests with an independently encoded peer, including
replayed signatures, reflections back to the signer and local key changes. Separate unit tests check
the 120-second window from local proof completion.
For F2e, `federation_node_proof_tdd` and unit tests use disposable local directories to check reopening
pairings, local and peer key rotation, renewed approval and offline revocation. Retired and revoked
fingerprints must stay unusable. These tests use no LAN peer, database or desktop panel.

F2f adds `federation_pair_cli_tdd` to the default Linux Cargo suite. It runs two
`cyanrex-pair` processes on `127.0.0.1` with temporary TLS certificates. It exercises approval
and checks each saved record separately, including recovery after only one side saved. Run it with
`cargo test --locked --manifest-path engine/Cargo.toml --test federation_pair_cli_tdd`.
This loopback test does not establish physical LAN interoperability or desktop integration.

F1b first shipped in 0.6.6; F1c–F1i in 0.6.7; F1j–F1o are included in **0.6.8**. Older `Unreleased` labels below
preserve implementation stages and dated evidence, not pending source inclusion or deployment acceptance.

The Linux IPv4 adapter has default `federation_mdns_*_tdd` cases. The base isolated suite covers
seven F1b cases and three F1q cases over real UDP. Run them with the guarded script.

```bash
./scripts/test-federation-mdns-netns.sh
```

Prerequisites are cached locked Cargo dependencies, Node, Python 3, Linux user/network namespaces,
and `unshare`, `nsenter`, `ip` and `setpriv`. The runner creates two anonymous network namespaces
and two disposable virtual links; neither namespace has a host-network attachment or default route.
The Python standard-library peer is a test-only fixture, not a new application runtime dependency.
Nine ordinary cases run with zero capabilities. Only the address-removal case retains `net_admin`
inside the disposable namespace. Unsupported namespaces are a failed precondition: no host fallback.

Coverage includes the exact query and complete DNS/TXT → F0 → cache chain, TTL/port/destination/size
rejection, another interface's traffic, same-source goodbye, cancellation, descriptor cleanup and
address removal. Owned peer processes are stopped and namespace destruction removes their virtual
links/routes. Private build evidence stays in the reported `/tmp/cyanrex-mdns-netns-*` directory;
no application database, real LAN peer, credential or production payload is used. This is not generic
mDNS interoperability, physical-LAN deployment, pairing or traversal acceptance; see
[the federation profile](federation-discovery.md).

Unreleased F1c adds pure argument/output and no-network command tests in
`federation_discovery_cli_{args,output}_tdd` and `federation_discovery_cli_tdd`. Its real CLI target is
explicitly ignored by default: use `scripts/test-federation-mdns-netns.sh --with-cli` to also select
it in the isolated topology. This mode additionally needs existing `getsubids`, `newuidmap` and
`newgidmap` authorization for one subordinate UID/GID; it does not create accounts or change mappings
on the host. Child-only group clearing and a nested nonzero identity preserve the product process
gate. Lack of prerequisites fails, never skips a positive control or falls back to host networking.

Unreleased F1d `federation_mdns_announcement_tdd` is pure default coverage: independent DNS fields,
strict names/endpoint/time/size limits, unchanged goodbye data and parser/cache composition. Private
writer units cover the packet hard bound; no new UDP, interoperability or publication acceptance is implied.

Unreleased F1e `federation_mdns_probe_tdd` adds pure probe wire/time and per-packet claim tests,
including incomplete DNS-SD chains, questions/known answers/Authority distinctions, compressed names,
malformed tails and exact framing limits. Private decoder tests preserve raw class bits and sections.
No probe scheduling, live QU unicast reception, tiebreak/backoff or availability is accepted by these tests.

Unreleased F1f adds a private exact-destination/provenance unit and ten ignored
`federation_mdns_unicast_network_tdd` cases. Explicitly select
`scripts/test-federation-mdns-netns.sh --with-unicast`, optionally with `--with-cli`. Nine new
ordinary cases require all capability sets zero and no-new-privileges; the separate new address
deletion case retains only namespace-local `net_admin`. After it succeeds, the owned parent restores
only its fixture address before running the unchanged old deletion case. Existing zero-argument and
`--with-cli` selections stay seven/thirteen cases without the new flag. Tests cover exact-local
unicast → conservative F1e observation, multicast isolation in both open orders, two local interfaces,
TTL/port/foreign-source/empty/size rejection with positive controls, same-local/wildcard/dual-stack
collisions with every reuse mode, reverse collision, Drop/failed-open FD cleanup, bounded silence
and unchanged UDP-send/TCP-open counters. This is not product probe sending, physical-LAN/system-daemon
interoperability, a whole-flow quota or name-availability proof.

Unreleased F1g adds default pure schedule/lease/budget/classification/MTU/poll-failure cases and a
separate ignored `federation_mdns_probing_network_tdd` target. Select only through
`scripts/test-federation-mdns-netns.sh --with-probe`, optionally with both existing flags. Thirteen
new capability-free cases capture exact source port, TTL and complete probe layout; verify three
spaced sends plus the final listening interval, matching unicast defenses after sends 1/2/3,
multicast defense/competition, unrelated responses, port collision, cancellation, expired claims
and a valid TXT packet exceeding the selected MTU. Every case checks exact UDP-send deltas,
unchanged TCP opens, descriptor/listener cleanup and no later announcement. Real receive timestamps
use a conservative 240 ms lower-bound tolerance; pure units enforce exact 250 ms and sub-millisecond
boundaries. The peer captures at most four packets for 2.2 seconds with at most one fixed-target reply.
This is restricted isolated probing, not physical LAN, complete mDNS interoperability, process-wide
retry/cooldown, announcement lifecycle, authentication or ownership acceptance.

Unreleased F1h adds pure finite-gate/frozen-lifetime units, pure controller admission checks and
private guard-ordering regressions. `federation_mdns_controller_network_tdd` stays entirely ignored
by default. Explicit `--with-controller` selects eight new isolated cases, optionally combined with
all three existing flags; without it, the original selections remain unchanged. Seven ordinary
cases require all five capability sets to be zero: pure construction/drop, invalid source/timeout,
pre-cancel, expired claim, socket failure, cancellation while cooling and conflict → early cooldown
→ explicit quiet retry. Check exact counts/FDs/ports, permanent closure and no announcement; the
first retry packet must arrive at least five seconds after the conflict returned, without tolerance.
One separately guarded NET_ADMIN-only case renames the owned fixture interface after conflict:
early cooldown must not look it up; after cooldown the fixed pin must return `InterfaceChanged`,
close and send no extra packet. The owned parent restores only that interface's name before the old
address-removal tests. No host interface, route, account or daemon is modified. This verifies only
per-object history, not process-wide limiting, retained-I/O publication or physical-LAN acceptance.

Unreleased F1i adds pure review-window, inherited-bound handoff and retained-entry regressions, plus
ignored `federation_mdns_retained_network_tdd`. Explicit `--with-retained` adds eleven isolated
cases, optionally with all four existing flags. Ten ordinary cases require all five capability sets
zero: quiet retains two exact listeners/FDs and exclusive port, repeated reviews keep socket inodes,
close/Drop releases, queued late multicast response/proposal and unicast response close, cancellation
latches, repeated review cannot renew 250 ms, malformed data fails, early conflicts return no handle,
and invalid/cancelled preflight has no I/O. In late-packet cases, the existing peer injects synthetic
packets after quiet handoff; the fixture confirms queue occupancy before review. One NET_ADMIN-only case renames
the owned selected interface after quiet, requiring `InterfaceChanged`/release/terminal closure.
Its parent restores that exact name before the original mutation cases. Every case checks exact
UDP/TCP counts, descriptor/port cleanup, and no fourth probe/announcement/goodbye. No host networking,
account, peer protocol, startup, controller handoff or publication capability changes are implied.

Included in 0.6.8, F1j adds pure original-controller-bound handoff checks and ignored
`federation_mdns_controller_retained_network_tdd`. Explicit `--with-controller-retained` adds ten
isolated cases and can combine with every old selector; default selections are unchanged. Nine
ordinary cases require all five capability sets zero. They cover a quiet terminal controller with
the same socket inodes and no fourth send, Drop release, conflict/cooldown followed by explicit
retained quiet retry, queued late multicast/unicast responses and multicast proposals, cancellation,
the nonrenewing review deadline and occupied-port zero-send refusal. One NET_ADMIN-only case renames
the owned interface after handoff, requires permanent release and restores its exact name before
the original mutation tests. Existing peer RPCs and packet-capture limits stay unchanged. These tests
do not establish process-wide limiting, publication, pairing or physical-LAN/deployed acceptance.

Included in 0.6.8, F1k adds pure `federation_probe_cli_{args,output}_tdd` and no-host-network
`federation_probe_cli_command_tdd` cases. They cover the new 23-argument shape, exact byte/count
bounds, original duplicate/unknown-field decoding, endpoint/name/time/TXT preparation, fixed inert
observations, process-gate priority and broken pipes while preserving old browse tests.
`federation_probe_cli_network_tdd` stays entirely ignored by default; explicit `--with-probe-cli`
selects ten new cases. That selector independently requires the same existing subordinate-ID mapping
and nested non-root capability-free process as `--with-cli`, without implicitly selecting old CLI cases.
Coverage includes exact quiet proposals/timing/output, early/third-probe unicast responses, competing
proposals, malformed input, occupied-port zero-send refusal, identity-before-expired-input rejection,
missing interfaces and SIGINT/SIGTERM cleanup with no false quiet output. Actual traffic is confined
to disconnected namespaces; no host LAN, publication, automatic retries or pairing is exercised.

Included in 0.6.8, F1l's default `federation_mdns_announcement_schedule_tdd` is pure and opens no sockets.
It covers two caller-reported intents, completion-relative spacing, nanosecond clock/wait bounds,
frozen F0 lifetime/timeout, cancellation, invalid call order and permanent closure. Source guards
keep scheduling out of live probes, retained contexts, sockets, CLI and startup. These checks do
not validate actual announcement delivery, query responses, conflict resolution or withdrawal.

Included in 0.6.8, F1m's default `federation_mdns_response_conflict_tdd` remains pure. It covers all three
frozen unique tuples, each RR section, duplicate/equal/different records, TXT raw-byte differences,
SRV numeric and compressed/case-folded name equality, receive-header compatibility, zero-length
TXT and complete packet/record/question bounds. Earlier conflicts cannot hide later malformed
known IN RDATA. Unknown types/non-IN data remain opaque, and old probe behavior stays unchanged.
No live sender, ongoing conflict resolution, TTL rescue, cross-type CNAME logic or LAN acceptance
is established by these cases or the source guard keeping the entry disconnected from I/O.

Included in 0.6.8, F1n's default `federation_mdns_query_plan_tdd` covers exact/ANY direct matching,
Answer-only suppression with odd/capped TTLs and no summing of low TTLs, full known-IN validation,
compressed names and separate context reasons. No-match and all-suppressed sets remain distinct;
unsupported routing/sequence cases cannot become empty success. Keep the old F1m conflict tests
alongside the shared private record validator. No I/O, actual query response, NSEC/additionals,
continuous cache, timing, rate control or physical-LAN acceptance is established by these cases.

Included in 0.6.8, F1o's default `federation_mdns_query_response_tdd` checks separate Answer/Additional
sections, all direct/known masks, dependency suppression without revival, canonical frozen data,
fresh/odd/capped TTLs and context/error priority. Independent byte fixtures preserve the old
announcement, probe and goodbye layouts. Source guards keep response preparation out of live
I/O, CLI and startup; no MTU, network response delivery or complete responder acceptance is claimed.

In 0.7.8, F1p/F1q add lifetime and publication tests to `federation_mdns_query_response_tdd`.
The library tests under `federation_mdns::runtime::tests::publication` pass the prepared packets
through the receiver's real parser and candidate cache using synthetic senders and clocks.
The isolated suite above checks precomputed replies, same-name and other-name withdrawal,
and a fresh response generated from a captured query. A separate socket consumes the first
announcement before the browser starts. This keeps that packet from satisfying the query test.
Only the fixture performs the peer I/O in those F1q tests.

For [F1r](federation-discovery.md#f1r-short-lan-announcement), [F1s](federation-discovery.md#f1s-combined-presence-and-discovery) and [F1t](federation-discovery.md#f1t-live-candidate-list), run
`bash scripts/test-federation-mdns-netns.sh --with-publication` on Linux. This explicitly adds
22 cases in the disconnected network namespaces. The Rust sender and independent peer check the
three probes, two spaced announcements, delayed PTR reply and one withdrawal over the original
socket pair. They also check cancellation, conflicts, identical responses, QU questions,
cooldowns, port occupancy and MTU limits. Five cases exercise combined discovery, including exact
query counts, passive listening, expiry, removal, cancellation and conflicts after admission.
Nine watch cases cover stopping during probing, withdrawal after a positive reply, conflict and
cancellation during cooldown, list updates and expiry, a slow reader and socket release on drop.
The runner never falls back to the host LAN.
The default gate checks CLI parsing, process rejection, report shape, timing and local preconditions.
Live CLI execution under a mapped identity and physical LAN interoperability remain unverified.

### F1u desktop panel checks

From the repository root, run `bash scripts/test-lan-panel.sh` for the [Linux desktop panel](federation-discovery.md#f1u-linux-desktop-panel).
It tests discovery and the 0.8.1 [F2g desktop pairing flow](federation-node-identity.md#f2g-desktop-pairing-and-key-management),
including GTK 4 controls with simulated workers on an
isolated Xvfb display. The six desktop languages share the same keys and placeholders. Switch languages
while viewing live rows, entering a fingerprint, comparing codes and exchanging signatures. Check that
the original values and pending decisions survive without starting a new operation. These checks can also run separately.

```bash
node scripts/tests/lanLanguages.test.mjs
node scripts/tests/lanPanel.test.mjs
node scripts/tests/lanPanelModel.test.mjs
node scripts/tests/lanPairCodec.test.mjs
node scripts/tests/lanPairPanel.test.mjs
gjs -m desktop/lan/tests/transport.mjs
gjs -m desktop/lan/tests/pair-transport.mjs
```

After building the worker, run `gjs -m desktop/lan/tests/worker.mjs` separately. This starts the
actual Rust child over the panel's pipes with a mismatched UID and an invalid declaration, and
checks for rejection with exit code 77 before network access.
The 0.8.2 desktop form and Rust share one offline example in `engine/tests/fixtures/desktop-watch.json`.
The Node tests check the full argument list produced by a local review. Run
`cargo test --locked --manifest-path engine/Cargo.toml --test federation_probe_cli_args_tdd`
to parse that list, encode and decode the announcement and check protocol selection and expiry without a socket.
The GTK tests check both drafts and approval expiry. They compare synthetic claims with local records,
including duplicate claims, protocol changes, clock rollback and expiry without a new discovery event.
In all six languages, the mock window tests check that expiry and conflicts retire open forms,
that replaced and revoked fingerprints are read-only and that pending approvals still show an
unverified identity. They also click stale controls and check that the mock receives no action.
With `--native`, verify the new fingerprint after rotation and each side's independent records after
a one-sided save, replacement or revocation.

The Node tests also cover confirmation, stale events, deadlines, candidate validation and final
status. The GJS transport tests use a synthetic child to check pipe closure, truncated or oversized
rows and process exit. For pairing, check that a candidate alone cannot start proof or approve a peer.
Confirm that rotation and revocation target the intended fingerprints and that stopping discovery
leaves a separate pairing operation under operator control.
These offline checks do not establish physical LAN interoperability, execution under a mapped
identity or installation on a desktop.

After building `cyanrex-lan-worker`, `cyanrex-node` and `cyanrex-pair`, run
`bash scripts/test-lan-panel.sh --native` as an ordinary user with `setpriv`, `timeout` and OpenSSL.
This adds disposable identities and certificates in private temporary directories. Real GTK controls
exercise local creation, reopening and rotation. Two controllers use synthetic discovery rows and a
test-only loopback adapter with real Rust children for TLS, one-sided recovery, peer replacement
and offline revocation.

After a one-sided save, completion on the other side, local rotation, peer replacement and local
revocation, the test starts a fresh GTK process for each side. It loads the original directory through
**Pairing & keys** and checks each revision, fingerprint, protocol, successor and available action.
Synthetic announcements change the name and address, then reuse both with a different fingerprint.
Only the matching fingerprint gets the recorded state. Every announcement remains unverified.
The test compares the registry and digest byte for byte before and after each read. A final cold
start must reject an unfinished write. Separate temporary configuration directories exercise
[startup recovery](federation-node-identity.md#restore-a-local-identity-on-startup). A rotated key
must stop the old preference at the fingerprint check. The other side must read the latest revocation
and start empty after forgetting its directory. This covers application restarts. Physical LAN discovery
and pairing still need separate acceptance on two Linux devices.

## Live and release acceptance

`test-live-kernel-smoke.sh` uses mocks; **`live-kernel-smoke.sh` is different and performs real privileged
work**. Run the latter only on an explicitly designated disposable Linux stack after reviewing its
target, credentials, empty attachment requirement and cleanup. It binds an observed kernel event to
its program, detaches the exact pin and rejects residue. Candidate evidence must match the package
metadata, revision and image content it claims to validate.

Likewise, `test-distribution-tools.sh` is not an installation, while `distribution-install-smoke.sh`
can start a real stack. SSH fixture tests do not authorize a remote apply. See
[offline deployment and release acceptance](../../docker/README-DEPLOY.md), [acceptance](acceptance.md) and
[classroom connection](classroom-connection.md) before those operations. Keep real privileged runs,
mock tool checks, dependency advisory scans and benchmarks as separate evidence categories.

## Evidence and maintenance

The unreleased **C2-L storage run** passed 436 default Rust cases (416 ignored), 111 common script
checks and, separately, 176 exact PostgreSQL cases: 21 new plus the preceding 155 resource cases.
The database was a fresh private-socket PostgreSQL 16 instance, not a deployed service. No content
Session/browser adapter or migration was exercised; see the dated cleanup and scope in project status.

The unreleased **C2-K pure-contract run** passed 428 default Rust cases (395 ignored) and 110 common
script checks, including 26 new metadata/snapshot cases. It did not rerun PostgreSQL or browser tests.

The earlier **C2-J backend development run** passed 402 default Rust cases, 92 common script
cases and the preceding 155 resource PostgreSQL cases. The earlier **task payload/editor run** passed
164 default frontend tests and 35 browser cases. These were separate scoped runs recorded on
2026-10-03; they must not be added into a single fresh end-to-end acceptance claim. The backend run
did not rerun every durable-source or lifecycle database suite, and browser mocks do not prove live
server saving. See [project status](project-status.md) for exact qualifications and previous phases.

For every new run, retain date, source revision/worktree state, selected tests, exact environment,
passed/failed/ignored counts, fixture boundaries and cleanup status. Never count a repeated case as
new coverage. Preserve [the historical test network](testing-network.md) and its reports rather than
rewriting old failures, counts or source fingerprints. Update this guide when a runner, boundary or
test environment changes, and keep its [Chinese version](../zh-CN/testing-guide.md) aligned.
