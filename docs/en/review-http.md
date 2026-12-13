# Sharing and reviewing an exact revision over HTTP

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

This standalone configuration serves one exact pair. Every command checks the caller's own current Session.
The ledger filters both principal IDs and account incarnations on participant reads and
revocations. The original ledger quota still covers every pair. A caller cannot submit
account IDs, select a different workspace or change the configured recipient.

The adapter opens no listener and installs no schema. Neither the teaching application nor
the default platform host mounts these routes. The caller supplies Session issuance and
secure transport. The combined router can offer reviewer selection as described below.
Notifications and SDK integration remain separate.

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
for mismatched configuration. Preflight and all eight commands share one request limit.
In 0.7.7 (2026-12-12), both mailboxes and the optional reviewer list share that limit too.

The preflight connection retains read-only access to the ledger. Each command uses the
separately supplied Session source in its own transaction and checks authorization again.
Commands also check the expected identities and owners of the ledger namespace and five
tables. The router creates no pool or tables. Both standalone routers remain available.

1. Sign in through the host as the owner. Open `/platform/reviews` on the configured origin
   without query parameters. The review and receipt pages in 0.8.0 support English, Simplified Chinese
   and Korean. The 0.8.1 pages also offer **繁體中文** (`zh-Hant`).
   Each POST checks the current Session independently of loading the page.
2. Choose read-only sharing (the default) or an invitation for one opinion. Enter the Task
   UUID and revision, then the policy name and version. In pair mode enter the reviewer's
   public principal UUID. With a configured roster, select the reviewer as described below.
   For meeting minutes with no attachments, leave the list empty. Otherwise enter up to
   32 attachments in Task order, each with its Artifact UUID, revision UUID and SHA-256
   digest in lowercase hex.
3. Choose a duration and run the eligibility check. The window starts at the device time
   when you request the check. The server independently verifies that window. Check the
   UTC times, recipient, access, version and attachments before confirming. Editing,
   cancelling or expiry requires a new check. Only confirmation generates the delegation
   UUID and sends the share or invitation.
4. After a confirmed write, keep the receipt for later revocation via HTTP. Owners can
   find active receipts in their outbox. Reviewers can use their inbox or receive the receipt privately.
   The page lets you revoke only the current receipt. If the response is lost, keep the
   original delegation ID and treat delivery as unknown. Do not automatically replay a write.

## Choosing a reviewer from a roster

**R4b6, 0.7.7.** A trusted host can configure one owner and **1–8 reviewers**
on the combined router. Each share or invitation goes to one selected person. To invite
two people to review the same minutes, check and confirm each invitation separately.
Each gets a distinct receipt and can submit one independent opinion.

1. Create `platform_host::PlatformReviewRoster::new(owner, entries)` with ordered
   `(ReviewParticipantRef, String)` entries. All members belong to one authority and
   have distinct principals and account instances. Supply unique display labels of
   1–64 UTF-8 bytes without surrounding whitespace, control characters, bidirectional
   controls or a byte order mark. Keep account IDs, contact details and secrets out of labels.
2. Pass the same roster, including order and labels, to
   `PlatformReviewBinding::with_reviewers(ledger, origins, policy, roster)` and
   `ReviewHttpState::with_reviewers(source, workspace, roster, origin, max_in_flight)`.
   Use `build_platform_review_router` with the two matching configurations. Even a
   one-entry named roster uses this mode. The standalone preflight constructor
   rejects a named roster. The standalone command router returns 404 for named
   roster state. The original pair configuration has no reviewer-list endpoint.
3. On the sharing page, choose **Load reviewers** and select one person. There is
   no default selection or manual ID entry in roster mode. Changing the selection or
   reloading the list invalidates any earlier confirmation. Check the public ID and
   revision before granting access.

Only the owner's current Session can call `POST /platform/v1/reviews/reviewers`.
Use the standard headers below and send exactly `{"schema_version":1}`. The 200
response contains `schema_version` and a `reviewers` array, possibly empty. Each
entry contains only `reviewer_id` and `label`. The host filters its configured order
to currently available participants. Other authenticated users get 404.
When the request format and host policy match, preflight, sharing and invitation
return 401 for a lost Session whether the recipient is listed or not. The two HTML pages carry only the `data-reviewers` mode flag. They embed no roster, labels
or account instances and do not fetch the list on page load.

**Revoke shares you want to end before removing a reviewer.** Once removed, neither
participant can use the old receipt through this host. The grant remains in the
[ledger](review-delegation-store.md). Restoring the same account can make an unexpired,
unrevoked share available again. A replacement account never inherits the old grant.

## Reviewing and accepting a revision

**R4b3, 0.7.7.** Both people use `/platform/reviews/receipt` on the same host as
the sharing page. Sign in separately through the host. Either person can paste the JSON
receipt from the owner page and choose an action. Keep the receipt out of URLs. It contains
only `schema_version`, `delegation_id` and `delegation_revision`. The server checks the
current Session on every POST. The pages provide no login or historical archive.

1. **Reviewer.** Open the shared Task and check its owner, title, revision and ordered
   attachments. A read-only share lets you inspect the work. Only a pending invitation
   (`invited`) lets you submit an opinion. Choose approval, request changes or leave a
   comment. Preview the verdict and text, then confirm once. You cannot revise an
   opinion through this page after submission.
2. **Owner.** Read the opinion using the same receipt in your own Session. Check the
   reviewer, verdict, comment and Task revision. Only an approval enables acceptance.
   Preview and confirm the exact revision and opinion to record the decision. The Task status stays
   unchanged. You can also check the acceptance record without writing a new decision.

For Tasks with attachments, use a secure browser context such as HTTPS or localhost so
the page can check the SHA-256 digests. Expand UTF-8 text to read it as plain text.
For binary inputs, the page shows identifiers, size and digest. It neither executes
attachments nor offers a download.

If a write response is lost, its outcome is unknown. The page never resends a write
automatically. Reopen the Task to check whether an opinion was submitted, or check
acceptance as the owner. An unavailable result cannot prove that a write failed.

## Reviewer inbox

**R4b4, 0.7.7.** On `/platform/reviews/receipt`, choose **My inbox** to see
revisions shared with you by the configured owner. Check the title, version, owner and
review state, then choose **Open**. This runs a fresh `open` request. If the summary
has changed, the page asks you to reopen the inbox. You can still paste a receipt.

Only `build_platform_review_router` serves `POST /platform/v1/reviews/inbox`. Both
standalone routers return 404. Use the headers below and send exactly
`{"schema_version":1,"offset":0}`. The offset must be a multiple of four from 0 to 252.
Each configured reviewer can list only their own incoming shares. In both modes the
Session identifies the reviewer. The inbox rejects a supplied `reviewer_id`.

The 200 response contains `schema_version`, `offset`, `next_offset` and `items`.
Each item contains the three receipt fields, `task_id`, `task_revision`, `title`,
`owner_id` and `review_state` (`read_only`, `invited` or `submitted`). Each page
checks up to four candidates. If all four Tasks have changed, the page can be empty
with a **Next** button. Follow `next_offset` (the current offset plus four) until it
is null. Refreshing checks the current page again. Results can change between requests.

## Owner outbox

**R4b5, 0.7.7.** On the same receipt page, choose **My outbox** to find active
shares to the configured reviewer. Expand a row to copy the private receipt, even
before the reviewer responds. Revoked, expired and superseded revisions disappear
on a fresh read. An empty page cannot establish whether an earlier write succeeded.

**View opinion** makes a separate `opinion` request. The page checks the original
receipt, Task revision, reviewer and verdict before showing the opinion. For an
approval, preview and confirm the decision as above. An already accepted entry
offers a read-only check of that decision. **Back to outbox** requests the original page
again with the latest progress. Viewing either list never submits a decision.

Only the configured owner can call `POST /platform/v1/reviews/outbox` on the combined
router. Both standalone routers return 404. Pagination matches the inbox. The request
depends on how the host configured the participants.

| Mode | Owner action | Required request body |
| --- | --- | --- |
| Pair | Choose **My outbox** | `{"schema_version":1,"offset":0}` |
| Roster | Choose **My outbox**, select one reviewer and choose **Show shares** | `{"schema_version":1,"offset":0,"reviewer_id":"<public UUID>"}` |

In roster mode the owner loads the available reviewers by opening **My outbox**.
Refresh, paging and **Back to outbox** retain the selected reviewer ID. Even an empty
page shows the selected name and public ID until you clear the page. The client
rejects a page containing a different reviewer. The inbox and all actions on an
existing receipt keep their original request fields.

Each item uses `reviewer_id` in place of `owner_id` and one of these `review_state` values.

| State | Meaning |
| --- | --- |
| `read_only` | Shared without an invitation |
| `invited` | Waiting for an opinion |
| `commented` | The reviewer left a comment |
| `changes_requested` | The reviewer requested changes |
| `approved` | The reviewer approved the revision |
| `accepted` | The owner recorded acceptance based on this exact opinion |

If several invitations concern the same revision, only
the opinion backing the decision qualifies as `accepted`. An `approved` row alone
cannot establish eligibility for acceptance. Neither list includes opinion text,
opinion IDs, policy details or attachments.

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
A receipt from either list or pasted manually grants no access on its own.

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
mismatches and shared capacity. Six mailbox cases check paging across stale revisions,
participant isolation, request contracts, expiry during a lock wait and the distinction
between different opinions on one accepted revision. Three roster cases exercise
two independent reviewers, unavailable accounts, list privacy and request validation.
This runner selects 20 SQL cases in addition to the eight standalone cases above.

Run the page and receipt checks with
`node --test scripts/tests/reviewConfirmationPage.test.mjs scripts/tests/reviewReceipt*.test.mjs`.
For Chrome, set `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH`, then run
`node --test scripts/tests/reviewConfirmation.browser.mjs scripts/tests/reviewReceipt.browser.mjs`.
Both suites load the actual pages and content security policy with simulated API responses.

To exercise the whole workflow, keep the Chrome settings, set `CYANREX_TEST_DATABASE_URL`
to an isolated PostgreSQL instance with role and database creation privileges, and run
`bash scripts/test-platform-review-browser.sh`. The fixture runs two independent
Chrome scenarios, one fixed pair and one selection from a two-person roster.
Each uses separate owner and reviewer contexts and a fresh PostgreSQL fixture.
A private pipe forwards browser requests to the combined Axum router. Each scenario
allows 64 exchanges including GETs, POSTs and the completion message.
Host login, TLS and deployment on a LAN still require separate checks.
