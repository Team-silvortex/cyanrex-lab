# Native HTTPS loopback Session host

Included in source **0.6.4**, Linux `cyanrex-platform serve-loopback-tls` serves the existing three
[Session routes](platform-session-router.md), [private Task index](platform-task-index-connection.md), [content GET](platform-task-content-connection.md)
and [empty manual Draft POST](platform-task-create-connection.md), plus [Draft manifest PUT](platform-task-replace-connection.md), through native TLS under
[host proposal 3](https://github.com/Team-silvortex/cyanrex-lab/issues/3). It shares the
[plain loopback host](platform-loopback-host.md)'s original storage, process and HTTP boundaries,
without a local plaintext proxy. Only `127.0.0.1` and `::1` on ports 1024–65535 are supported.
It does not add LAN/DNS listening, normal-app saving or deployment acceptance.

Included in 0.6.4, both CLI hosts explicitly mount [retained private text POST](platform-text-artifact-connection.md)
through the same plain/TLS startup. Existing workspace constructors still leave publication disabled.

Optional trailing flags are ordered `[--task-text-publication] [--notify-systemd] [--session-ui]`. Notifications add only
[service-state reporting](platform-host-notifications.md), not client trust or continuous health.
All flags default off; unflagged startup remains unchanged. Explicit `--session-ui` enables the
[fixed Session/private Task shell](platform-loopback-host.md#optional-browser-session-shell) at `/platform/`
and its twelve compiled JS/CSS assets on this exact HTTPS Origin. The 0.8.1 shell supports six
languages, including Traditional Chinese (`zh-Hant`). Only combining
it with `--task-text-publication` enables the 0.6.6 fixed-slot body editor: sequential strict
201 original-title Artifact confirmations, then the original-revision manifest PUT and strict 200.
Metadata-only edits retain one PUT/no POST. This adds no Next.js/SDK/teaching login, CORS, proxy or grants;
mock body-browser coverage does not establish real SQL saving, browser TLS or Cookie-safe deployment.

With both UI and Task-bound publication enabled, the host adds three [local delivery modules](platform-loopback-host.md#local-draft-delivery-and-receipts). Check files require the original scheme, host and port. HTTP and HTTPS check files are not interchangeable. Delivery recovery has been exercised on loopback HTTP. The lost-reply scenario over HTTPS still needs separate verification.

## Explicit private inputs

For [invitations and reviews](platform-loopback-host.md#optional-invitations-and-reviews), replace `--config ABS` with `--review-config ABS` and add `--task-text-publication --session-ui`. Keep the same TLS arguments. The private companion refers to the format 3 workspace. The review command role and session ledger must be provisioned separately. The default command below does not mount these routes.

The unflagged 15-argument shape is:

```text
cyanrex-platform serve-loopback-tls --uid UID --gid GID --groups GID,...|none --config /absolute/private/input.json --bind 127.0.0.1:PORT --cert /absolute/private/chain.pem --key /absolute/private/key.pem
```

The bind policy is unchanged: canonical `127.0.0.1:PORT` or `[::1]:PORT`, no DNS, wildcard, mapped IPv6,
other 127/8 address, low port or automatic port selection. Private JSON remains complete format 3;
its Origin must be exactly `https://` followed by the canonical bind authority. TLS flags add no
JSON fields, input version, environment fallback or change to `check-config`/`check-storage`.

The process gate still checks the actual nonroot identity, groups and zero effective/permitted/
inheritable/ambient capabilities and sets `no_new_privs=1` before reading secrets. Format/Origin
rejection precedes TLS-file access. The mode then loads and validates TLS material before observing
the Artifact root, creating the runtime or dialing the database, and rechecks the process even when
loading fails. Original catalog/five-marker/root checks, one expected-storage opener, private role
selection, signal registration and final bind/Ready ordering are shared with the plain mode.

Each JSON, certificate and key file independently uses the existing descriptor-relative no-follow
reader: at most **16 KiB**, owned single-link 0400 or 0600 regular file and an owned 0700 final parent.
Certificate files must satisfy this private-file policy too. Symlinks, FIFOs, hard links, broad modes,
unsafe ancestors or changed snapshots fail without repairs. Inputs are read once per startup; there
is no hot reload or atomic transaction across the three files. File reading and PEM/DER/key parsing
are synchronous startup work; byte/count bounds do not make them preemptible or give a hard wall-clock
deadline. Keeping loaded material in memory
does not mean all original PEM/password buffers are securely zeroized.

## Certificate material and client trust

The certificate file contains 1–8 `CERTIFICATE` PEM blocks, leaf first. The key file contains exactly
one unencrypted PKCS8 `PRIVATE KEY`, PKCS1 `RSA PRIVATE KEY` or SEC1 `EC PRIVATE KEY` block. Only ASCII
whitespace may surround blocks; extra text, mixed types, additional keys, encrypted keys or trailing
junk are rejected. BEGIN/END markers occupy exact lines, with LF or CRLF; padding on a marker line
is not outer whitespace. No subprocess, shell expansion, system certificate lookup or automatic generation
is used by the host.

The explicit ring provider must positively confirm certificate/private-key matching; an unknown
match result is not success. Startup also parses the leaf and verifies its IP SAN against the exact
bind IP. This is not a complete PKI check: it does not establish trust, certificate-chain signatures,
validity time, EKU or revocation. `platform loopback host ready` means startup and binding completed,
not that a client will trust the certificate. Clients must perform their own normal chain, validity
and exact-IP verification using an explicitly trusted CA. Never disable verification to get a login
working. CA installation, certificate issuance/renewal and client trust distribution remain external.

IP clients normally send no DNS SNI; this mode permits absent SNI and refuses every DNS SNI, even if
the certificate also lists that DNS name. TLS 1.2 and 1.3 are supported. ALPN offers can select only
`http/1.1`; mixed offers select it and h2-only offers fail. Absent ALPN uses HTTP/1.1. There is no HTTP/2,
Upgrade or plaintext fallback. TLS client certificates are not an authentication path: current
Session commands still authorize every operation. Session caching, tickets, early data and key logging
are disabled; no process-global crypto provider is installed.

## Admission and shutdown

The same 16-connection fail-fast budget is acquired before spawning or beginning a TLS handshake and
held through HTTP response writing. An independent two-second whole-handshake deadline includes
idle and partial input. Stop cancels unfinished handshakes; failed or timed-out handshakes close only their
connection. Successful TLS enters the same HTTP/1.1 driver with a separate two-second complete-header
deadline, 32 headers, 16 KiB parser buffer, exact single Host and one request per connection.

Handshake and parser failures do not run business commands or promise private JSON/HTTP headers.
Host-gate failures after valid TLS retain their empty private 400 responses. Forwarded headers do not
choose HTTPS, authority or storage. All eight explicitly selected workspace routes retain their strict HTTP contracts;
creation accepts only `schema_version: 1`, `task_id` and `title`, with no payload, code or Run prerequisite.
Replacement PUT takes only schema version, expected revision and the complete title/existing-reference
manifest. The separate private `POST /platform/v1/text-artifacts` keeps its strict five-key body, 2 MiB/two-second wire limit
and decoded 256 KiB text limit; the 16 KiB parser buffer is not a total-body limit. Login body/rate limits
remain unchanged. Both CLI modes default to `with_text_publication_capacities` with four slots in
each of seven login/lifecycle/index/content/create/replace/publish response lanes, configurable to 1–16.
All seven capacities are checked before a single retained storage Arc is split. With Task-bound publication enabled,
`with_task_text_publication_capacities` adds an eighth lane with four slots shared by the bound text POST and receipt GET.
Old constructors keep
seven routes/six lanes and publication disabled; `with_replace_capacities` still validates all six.
The global 16-connection gate remains, not guaranteed 28-request concurrency. Four actual text file-job
slots remain independent. Combined-role provisioning retains old grants and adds only three Artifact INSERT
grants, as in the [plain host](platform-loopback-host.md). No pooled Artifact reads, status writes,
generic text saving or SDK/OpenAPI is connected; no new dispatched-command or complete-connection timeout is added.

The existing 30-second soft signal drain and one-second runtime shutdown wait remain unchanged.
Synchronous file access and already-dispatched blocking work prevent a hard process-exit guarantee.
Shutdown/disconnect is not SQL rollback, OTP restoration, Session compensation or retry authority.
Both modes retain the same fixed Ready/stopped/failed notices and serve-only private panic hook;
ordinary errors do not disclose PEM, passwords, paths or tokens.

## Cookie and verification boundaries

Confirmed HTTPS login adds Secure to the existing host-only HttpOnly SameSite=Strict Cookie at
Path `/platform/v1`; confirmed logout clears it with the same Secure policy. No token is returned in
JSON. HTTP loopback keeps its old non-Secure policy and is not a fallback for failed TLS.

Secure does not isolate cookies by port, and actual TCP/TLS delivery does not prove browser receipt.
Do not mix unrelated services on this Cookie host or describe HTTPS loopback as completed Cookie-safe
domain planning. Dedicated HTTPS host/domain policy and broader authorized LAN/browser integration remain
separate; the privileged teaching Engine and its cookies are unchanged.
The optional shell uses existing dedicated Session login/check/confirmed logout and owner-private
Task index/content GETs. Explicit 20-entry pages and inert text/empty-payload reopening stay separate
from execution and normal Next.js local drafts. It inherits the [plain host's reader bounds and validation](platform-loopback-host.md#optional-browser-session-shell):
128 KiB index/50 MiB content wire, 16,384 frames, 32 × 256 KiB decoded text, strict scope/revision/pins
and local SHA-256 before display. Session changes and pagehide clear old private data; late epochs
cannot revive it. Its ten-second waiting
deadline or an invalid reply leaves an unknown outcome, not rollback or permission to retry. Secrets
are cleared from inputs on handoff without claiming secure erasure; no automatic write retry is added.

The **0.6.4** metadata-save slice uses the existing expected-revision PUT only for an owned manual Draft's
title/display filename/language edits, preserving pins, order, bytes and count. Preview/leave dialogs
default to Cancel; dirty/unknown work is not discarded silently. The one-PUT body is at most 64 KiB;
only strict matching HTTP 200 metadata confirms save, with a 128 KiB/4,096-frame reply bound and ten-second
browser wait. It is not a fresh text read. Metadata 401/403 headers immediately clear private DOM;
pagehide also quarantines work in closed page memory, without cross-Session restore or replay;
explicit discard is required to continue.
The dual-flag body flow described above separately publishes all fixed slots and confirms the final PUT;
cancel/conflict/unknown or denial/pagehide closes its confirmed prefix without retry or recovery.
CRLF and unchanged edit prefixes/suffixes stay exact. No SDK, HTTP API or database grant is added.

```bash
cargo test --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform
cargo test --manifest-path engine/Cargo.toml --locked --test platform_serve_loopback_tls_defaults_tdd
bash scripts/test-platform-loopback-tls-host.sh
bash scripts/test-platform-text-publication-host.sh
bash scripts/test-platform-task-reader-browser.sh
bash scripts/test-platform-task-metadata-browser.sh
bash scripts/test-platform-task-body-browser.sh
bash scripts/test-platform-browser-session.sh
bash scripts/test-platform-browser-tasks.sh
bash scripts/test-platform-browser-task-metadata.sh
bash scripts/test-platform-browser-task-body.sh
```

Native TLS test fixtures require OpenSSL for bounded generation of disposable CA/certificates/keys;
the product host does not invoke it. Tests do not install a system CA or commit private keys. Default
private synthetic routers exercise transport/material handling, not SQL authorization. Eight exact
SQL selections require disposable `CYANREX_TEST_DATABASE_URL` administration and runtime-role password
authentication: five cover HTTPS children, Secure Cookies, peer refusal, original drift, permissions
and observed drain; three cover optional plain/TLS notifications. No tests establish a deployed LAN
or browser workflow; those native TLS cases are not browser TLS acceptance.
The publication runner separately inventories six real SQL/workspace/plain/TLS selectors; inventory
does not establish a passing run or browser acceptance.

The browser Session runner inventories two real SQL/browser selectors, plain and TLS. Supply an
explicit disposable `CYANREX_TEST_DATABASE_URL`, absolute `CYANREX_PLAYWRIGHT_MODULE` and
`CYANREX_CHROMIUM_PATH`, OpenSSL, `certutil` and usable isolated browser/NSS trust. It never installs
a user/system CA or ignores certificate errors. Local legacy NSS correctly blocks this native
account; the separate isolated-worker passing result below does not disable that guard.
The read-only Task runner selects a separate plain-host SQL/browser case, not TLS acceptance;
the Task UI and metadata fixtures each inventory 12 mock-API cases. The metadata SQL/browser runner
selects a separate plain-host case. CI requires four mock and four SQL/browser runners, six CDP and
eight mounted-transport Chrome cases; wiring is not remote acceptance. The body mock runner has 13 cases.
Its separate SQL/browser runner requires independent plain/TLS selectors. The plain selector passed
on 2026-11-13, checking two confirmed publications, independent Task replacement, exact SQL/files and
first-POST conflict/revocation rejection. The TLS selector refuses this machine's legacy NSS before
database setup, with no HOME/trust change or plain fallback. Two separate plain partial-prefix
selectors cover second-step 503 and 401; both passed exact SQL/file/UI checks. They do
not establish late-ACK/BFCache or TLS saving by themselves. The [offline isolated-worker runner](testing-guide.md#isolated-browser-tls-worker)
uses an actual image account and private container SQL/trust without mounting host HOME/NSS; default
preflight is not TLS acceptance, and both original TLS selectors require explicit `--run-tls`.
On 2026-11-13 both original Session and body TLS selectors passed in isolation after the mounted Fetch
lifecycle fix. The final container command exited zero with exact CA/Secure Cookie/SQL/file checks,
only initial databases/one administrator/zero other client backends and confirmed PostgreSQL stop;
five PostgreSQL background processes are not clients. No host HOME/NSS/system trust changed.
This is scoped browser/TLS acceptance, not deployed LAN, Cookie-host planning or real lost-ACK/BFCache coverage.
