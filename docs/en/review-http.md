# Two-person review over HTTP

[简体中文](../zh-CN/review-http.md)

**R4a, 0.7.5.** The standalone Unix router lets two people review an exact version of a
Task. For example, the owner of meeting minutes can invite a colleague, read the opinion and
accept the approved version. This also works with an empty attachment list. Neither account
needs a teaching role, a code payload or a Run.

## Integration boundary

A trusted caller supplies an initialized durable source, its original
[Session issuance workspace](review-delegation-store.md), two distinct human participants
in owner/reviewer order and one canonical browser origin. Use
`platform_http::ReviewHttpState::new(source, workspace, owner, reviewer, origin)` and pass
that state to `platform_http::build_review_router`. The default capacity is four.
`with_capacity` accepts 1–16. Clones share the same limit until response bodies finish or drop.

Each instance serves one exact pair. Every command checks the caller's own current Session.
The ledger filters both principal IDs and account incarnations on participant reads and
revocations. The original ledger quota still covers every pair. A caller cannot submit
account IDs, select a different workspace or change the configured recipient.

The adapter opens no listener and installs no schema. Neither the teaching application nor
the default platform host mounts these routes. The caller supplies Session issuance and
secure transport. Recipient selection, inbox delivery and SDK integration remain separate.

## Owner check before sharing

**R4b1, 0.7.5.** A separate Unix router offers only `POST /platform/v1/reviews/preflight`.
An owner can check whether a specific colleague is eligible to review the selected version of
a manual content Task. No invitation is sent. No slot is reserved. The check does not inspect
existing grants or return attachments. An actual share or invitation must repeat all checks.

Construct `platform_host::PlatformReviewLedgerExpectation` from the original private ledger
namespace, owner and five table identities, installation UUID, quota and saved Session binding.
Use `PlatformReviewBinding::new(ledger, origins, policy, owner, reviewer)` with a schema-3 Task
origin and a schema-1 Artifact origin, then `platform_http::build_platform_review_preflight_router(storage, binding)`.
Supply the retained `PlatformStorageConnector`. The four namespaces must be distinct.
No default router, listener or installation changes.

Use the same headers and issuance fields as `invite` below with `schema_version: 1`.
**Omit `delegation_id` entirely**, including null. A successful 200 response contains only
`schema_version`, `eligible: true`, `task_id`, `task_revision`, `reviewer_id` and `policy`.
An inaccessible or stale version, mismatched policy or expired window returns 404.
A lost Session returns 401. Unverified storage returns 503. None authorizes a later action.

The runtime role needs schema USAGE and SELECT on the five review tables. Public grants,
write privileges on the ledger and grant options are rejected. One transaction checks the
original Source, ledger marker, current participants, ordered pins and the bytes behind them.
The marker is checked again after waits. The host rechecks storage and samples Session and
window expiry together before commit. Only a confirmed commit permits a positive response.
The router shares four request slots across clones until each response completes or drops. A cancelled request cannot
free a file worker's slot before its blocking work ends. There is no automatic resubmission.

## Sharing from the owner page

**R4b2, 0.7.6.** A trusted Unix host can opt into
`platform_http::build_platform_review_router(storage, binding, state)`. Supply the retained
`PlatformStorageConnector` and `PlatformReviewBinding` from the owner check, plus the
`ReviewHttpState` for the eight commands below. Both sides must agree on the browser
origin, Workspace, ordered participants and account incarnations, resource origins,
policy, ledger installation, quota and Session binding. The constructor returns an error
for mismatched configuration. All nine POST operations share one request limit.

The preflight connection retains read-only access to the ledger. Each command uses the
separately supplied Session source in its own transaction and checks authorization again.
Commands also check the expected identities and owners of the ledger namespace and five
tables. The router creates no pool or tables. Both standalone routers remain available.

1. Sign in through the host as the owner. Open `/platform/reviews` on the configured origin
   without query parameters. The static page supports English, Simplified Chinese and
   Korean. Each POST checks the current Session independently of loading the page.
2. Choose read-only sharing (the default) or an invitation for one opinion. Enter the Task
   UUID and revision, the reviewer's public principal UUID and the policy name and version.
   For meeting minutes with no attachments, leave the list empty. Otherwise enter up to
   32 attachments in Task order, each with its Artifact UUID, revision UUID and SHA-256
   digest in lowercase hex.
3. Choose a duration and run the eligibility check. The window starts at the device time
   when you request the check. The server independently verifies that window. Check the
   UTC times, recipient, access, version and attachments before confirming. Editing,
   cancelling or expiry requires a new check. Only confirmation generates the delegation
   UUID and sends the share or invitation.
4. After a confirmed write, privately pass the three selector fields below to the reviewer.
   They use their own Session. The page lets you confirm revocation of this receipt only
   while it remains open. Save the selector before leaving if you will need to revoke via
   HTTP later. If the response is lost, keep the original delegation ID and treat delivery
   as unknown. Do not automatically replay a write.

The page covers owner sharing and revocation. Reviewing the work, reading opinions and
accepting a revision still use the HTTP API. The page supplies no login or inbox.

## Request contract

Send JSON by `POST` to `/platform/v1/reviews/` followed by one of the exact names below.
Include the dedicated platform Session cookie, matching `Origin`, `X-Cyanrex-Platform-Request: 1`
and `Content-Type: application/json`. The adapter also accepts the UTF-8 charset parameter.
Keep selectors in the body. Query strings, alternate credential headers, unknown fields,
duplicate fields and positional records are rejected. The body limit is 32 KiB with a
two-second read deadline. The deadline ends before the Session command starts.

Each of the eight standalone commands contains `schema_version` equal to 1 and a canonical `delegation_id`.
Use a fresh UUID for each share or invitation. Every other action also requires the exact
`delegation_revision` returned at issuance. These three fields form the selector.
Until inbox delivery is available, the owner passes just the selector to the reviewer through
an agreed private channel. The reviewer uses their own Session. The selector alone grants no access.

| Action | Caller | Additional request fields | Successful result |
| --- | --- | --- | --- |
| `share` | Owner | Issuance fields below | 201 with the selector for read-only access |
| `invite` | Owner | Same issuance fields | 201 with the selector for one human response |
| `open` | Reviewer | None | Exact Task, review state, manifest and ordered inputs |
| `submit` | Reviewer | `verdict`, `comment` | Independently attributed opinion |
| `opinion` | Owner | None | The submitted opinion |
| `accept` | Owner | Decision fields below and `confirm: true` | Recorded decision with `accepted_at` |
| `acceptance` | Owner | Decision fields only | Current matching decision |
| `revoke` | Owner | `confirm: true` | Updated selector |

Issuance requires `task_id`, `task_revision`, the configured public `reviewer_id`,
`targets`, `policy` and `validity`. The ordered targets each contain `artifact_id`,
`revision_id` and `sha256`. Use `[]` for a Task without inputs. The policy has `name` and
`version`. Validity uses UTC Unix seconds from `not_before` inclusive to `expires_at`
exclusive. The [intent limits](review-delegation-intent.md) apply.

Other successful requests return 200. When opening a Task, show its owner, title, status,
revision and attachments together. The `definition` field holds only this Task's stored
catalog definition, or null for manual work. Each input includes its pin and `bytes_base64`. Treat
the decoded bytes as untrusted data. The same transaction supplies `review_state` and
`policy`. Read-only shares return `read_only` and a null policy. Invitations report
`invited` or `submitted` with the policy. Reopening omits the opinion text and verdict.
A state displayed earlier cannot authorize a later action.

## Confirming the exact version

1. The reviewer submits `approved`, `changes_requested` or `commented`. Only approval permits
   an empty comment. A comment can contain at most 8192 UTF-8 bytes.
2. The owner reads `opinion` and checks the author, verdict, comment and exact work version.
   Copy the selector and the five decision fields from that response. These fields are
   `task_id`, `task_revision`, `policy`, `review_id` and `review_revision`.
3. Only after explicit owner confirmation, send `accept` with those fields and
   `confirm: true`. This requires a current approval and leaves Task status unchanged.
   Cancelled Tasks cannot be accepted.
   Omit `confirm` entirely for `acceptance`. Revoke separately to close future access.
   Revocation cannot recall bytes already received.

Responses are private and marked `no-store`. Missing, inaccessible or obsolete selectors
normally produce 404. Duplicate submissions and decisions produce 409. A rejected request
before dispatch reports `error.outcome` as `not_attempted`. Errors after dispatch report
`unconfirmed`. Preserve uncertainty on a lost response. Never automatically replay a write.

## Verification

Run `bash scripts/test-session-review-http.sh` with `CYANREX_TEST_DATABASE_URL` pointing
to a disposable PostgreSQL database. Eight cases exercise real Axum requests in process,
independent Sessions, ordered text and binary inputs, pinned catalog definitions, read-only shares,
revocation, account and pair
isolation, exact approval, a failed write and shared capacity. They exercise neither a
browser nor an actual LAN deployment.

Run `bash scripts/test-platform-review-preflight.sh` on an isolated PostgreSQL instance
with database and role creation privileges. The seven preflight cases include two members
without teaching roles, changed grants and table identities, a replaced root and marker or
expiry changes during a confirmed Task lock wait. The fixture provisions its own ledger.
Four more cases cover the combined router, including an invitation with an attachment
through acceptance and revocation, read-only sharing, rejection after preflight, configuration
mismatches and shared capacity.

Run `node --test scripts/tests/reviewConfirmationPage.test.mjs` for page checks.
With `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH` configured, run
`node --test scripts/tests/reviewConfirmation.browser.mjs`. Chrome uses the actual assets
and content security policy with simulated responses to check mobile confirmation and
revocation, changes after preflight, language switching and uncertain delivery. Verify the
database workflow and deployed LAN separately.
