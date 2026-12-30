# Sharing and reviewing an exact revision over HTTP

[简体中文](../zh-CN/review-http.md)

**R4a, 0.7.5.** The standalone Unix router lets two people review an exact version of a
Task. For example, the owner of meeting minutes can invite a colleague, read the opinion and
accept the approved version. This also works with an empty attachment list. Neither account
needs a teaching role, a code payload or a Run.

## Invite someone from a saved version

With [Files in a conversation](conversation-files.md) enabled, share one library snapshot from the discussion. Confirm file transfers separately from text and review decisions.

On a [loopback host](platform-loopback-host.md) started with `--review-config`, both people sign in to the same workspace at `/platform/` with their own accounts. Use separate browser profiles on one device. This mode does not expose the host to the LAN.

1. **Owner** — open the saved task, finish or discard pending edits and select **Share this version**.
   Choose a recipient. The default is **Read only** for one hour. For a formal opinion choose **Request one review**.
   Select **Check access**. Check the recipient, dates, task revision and every text on the list.
   Sharing covers the **whole saved revision**, including texts already there before [delivery](editor.md#deliver-one-local-text).
   Only the last confirmation sends the invitation. If the result is uncertain, keep the ID and check the outbox before sending anything else.
2. **Reviewer** — open **Reviews & messages** (`/platform/reviews/receipt`), choose the inbox and open the invitation.
   Use the discussion button on the entry to ask a question. The owner can reply from the outbox after choosing the same person.
   Opening the discussion does not send a message. A chat message saying “approved” has no effect on the decision.
3. **Reviewer** — on the review page check the revision, enter an opinion and confirm once. Read-only access cannot submit one.
   **Owner** — open that person's outbox entry, check the submitted approval and separately confirm acceptance. Check the acceptance receipt after signing in again.
4. To withdraw access, select the specific outbox entry and confirm revocation. Even a pending submission must be authorized again.
   Other invitations remain independent. Revocation cannot erase copies already seen or saved. A new revision requires a fresh invitation and review.

The combined host adds one owner-only `POST /platform/v1/reviews/audience` under the [request contract](#request-contract).
`{"schema_version":1}` returns `schema_version`, `owner_id`, `policy` (`name`, `version`) and `reviewers` (each with `reviewer_id` and `label`).
These are principal IDs. Account instances stay on the host. The roster reveals no task text and cannot grant access.
The standalone reviewer list and the default `--config` workspace keep their existing routes.

## Review a Gewyvern report

The offline [Gewyvern adapter](../../engine/src/domain_packs/gewyvern.rs) reads an existing
[validation harness v1 release report](https://github.com/Team-silvortex/gewyvern/blob/105899b937ea233e060ff563c468c9f4bc3b728e/docs/machine-contract.md#stable-core-validation-harness-json).
Try the [sample draft](../../examples/gewyvern-review.json) in **Task draft → Open task draft**.
Save your current draft first. In this example the check finished successfully (`ok = true`),
but coverage is incomplete and the report still calls for review (`needs_review`).

To convert a report locally, run the example from the repository root. Use a new output filename.

```bash
cargo run --locked --manifest-path engine/Cargo.toml --example gewyvern_review \
  < engine/tests/fixtures/gewyvern/release-gate.json > review-draft.json
```

Supply only a `release-gate` report up to 256 KiB. The converter retains the reported `ok` value,
an allowed `gate_posture` and `ship_signal` pair, and the number of the six documented stages
reported as run. It discards paths, host details, check names and follow-up instructions.
It never launches Gewyvern. The draft contains one editable text item. Different inputs can produce
the same summary. Verify the original separately before making a decision.

The editor keeps the draft local. A Unix integration can use
`ReleaseGateReview::parse_json(bytes)?.publication_plan()?` with the existing
[Session publication workflow](session-task-draft-publication.md). The host supplies the workspace
and current Session independently. Stop on an unconfirmed write and reconcile it before proceeding.

| Action | Who decides |
| --- | --- |
| Publish privately | The owner confirms the text. The host checks the Session separately when writing the text and the task. |
| Invite | The owner selects one reviewer and confirms the stored task revision and its exact text. Pairing a device grants no access. |
| Submit an opinion | Only the invited reviewer can submit once. A report marked `ready` carries no approval. |
| Accept or revoke | Only the owner can accept an approved revision. Revoking the invitation blocks further access and acceptance through that share. |

Acceptance records a decision about this summary. It cannot trigger a release, a capture or a command on another machine.
The [integration test](../../engine/tests/platform_review_preflight/gewyvern.rs) exercises these boundaries.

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
The combined router also offers [collaboration activity](#collaboration-activity).
Push notifications and SDK integration remain separate.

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
4. After a confirmed write, the owner can revoke the current share on this page or
   find it later in [My outbox](#owner-outbox). Reviewers can use their inbox or
   receive the receipt privately. If the response is lost, keep the original delegation
   ID and treat delivery as unknown. Do not automatically replay a write.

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
return 401 for a lost Session whether the recipient is listed or not. The HTML pages
indicate roster mode with `data-reviewers`. They embed no roster, labels or account
instances and do not fetch the list on page load.

**Revoke shares you want to end before removing a reviewer.** Once removed, neither
participant can use the old receipt through this host. The grant remains in the
[ledger](review-delegation-store.md). Restoring the same account can make an unexpired,
unrevoked share available again. A replacement account never inherits the old grant.

## Reviewing and accepting a revision

**R4b3, 0.7.7.** Both people use `/platform/reviews/receipt` on the same host as
the sharing page. Sign in separately through the host. Either person can paste the JSON
receipt from the owner page and choose an action. Keep the receipt out of URLs. It contains
only `schema_version`, `delegation_id` and `delegation_revision`. The server checks the
current Session on every POST. The pages provide no login or message archive for inactive shares.

1. **Reviewer.** Open the shared Task and check its owner, title, revision and ordered
   attachments. A read-only share lets you inspect the work. Only a pending invitation
   (`invited`) lets you submit an opinion. Choose approval, request changes or leave a
   comment. Preview the verdict and text, then confirm once. You cannot revise an
   opinion through this page after submission.
2. **Owner.** Read the opinion using the same receipt in your own Session. Check the
   reviewer, verdict, comment and Task revision. Only an approval enables acceptance.
   Preview and confirm the exact revision and opinion to record the decision. The Task status stays
   unchanged. You can also check the acceptance record without writing a new decision.

Use HTTPS or localhost so the browser can check attachment digests. Check the shared revision
above the title, then expand an attachment. Press Tab to focus its plain text and use Page Down
to keep reading. **IDs and checksum** shows the artifact ID, revision ID and SHA-256 digest.
Binary and empty files show their metadata directly. The preview never executes content or offers a download.

When invited to review, choose **Go to opinion** below the text. Choose a verdict or continue
your comment if you already chose one. **Back to attachment 2**, for example, returns to your
place in the second attachment. Switching languages keeps expanded texts open in this view.
Moving between panels leaves the opinion unsent until you preview and confirm it.

In the preview, check the title, shared revision and verdict above your comment. Focus starts on
**Go back**. Press Shift+Tab to read a long comment, then End to check its last line.
Only the separate confirmation submits the opinion.

Only **Approve** allows an empty comment. A comment containing only spaces, tabs or line breaks
counts as empty. If the preview needs a correction, focus returns
to the field with an explanation just above it. A screen reader can read the explanation
alongside the field's usual help. Choose **Go back** in the preview to edit your comment.

If a write response is lost, its outcome is unknown. The page never resends a write
automatically. Reopen the Task to check whether an opinion was submitted, or check
acceptance as the owner. An unavailable result cannot prove that a write failed.

## Collaboration activity

On `/platform/reviews/receipt`, choose **Activity** and then **Received** or **Sent**.
You can also open **Activity** from either mailbox. In roster mode, choose one reviewer
for sent updates. Switching between a mailbox and activity keeps that person selected
and starts at the first page because the two lists sort differently.

Each share shows its latest visible update in local time. Expand **Timeline and IDs**
for earlier events. **Refresh** checks the current page. Activity reads existing records
on request without polling or storing a separate copy of the messages.
Hosts can enable [personal unread markers](#conversation-threads).

- **Received** shows read-only shares, invitations and your own submission times.
  The owner's acceptance stays private and has no effect on the order of your updates.
- **Sent** shows the reviewer's verdict and whether you accepted that specific approval.
  Revocation replaces the entire summary with the delegation ID and revision, reviewer ID,
  issue time and revocation time. This record can outlast the original access window while
  both accounts remain available. The reviewer loses the entry.
- Opening a revision or opinion checks access again. **Back to activity** reloads the
  original page. To copy a receipt or revoke a share, use **My outbox**.
  Missing entries alone do not establish revocation or the outcome of a write.

Only the combined router exposes `POST /platform/v1/reviews/activity`. It shares the
request limit and headers of the mailboxes. Send `{"schema_version":1,"box":"inbox","offset":0}`
or change `box` to `"outbox"`. Include `reviewer_id` only for a roster outbox, where it
is required. The response echoes `schema_version`, `box` and `offset`, with `next_offset`
and `items`. The [inbox paging rules](#reviewer-inbox) apply, including sparse pages.
Results sort by latest visible time descending, then delegation ID ascending.

Each `active` item has `kind`, a mailbox summary in `entry`, `issued_at`, `reviewed_at`
and `accepted_at`. The latter two are null when absent or hidden. A `revoked` item
has only `kind`, `delegation_id`, `delegation_revision`, `reviewer_id`, `issued_at`
and `revoked_at`. Times are UTC to the second. No item contains an attachment,
opinion text or acceptance receipt.

## Conversation threads

When enabled, choose **Activity → Received** or **Sent**, then **View messages**.
Every share has its own conversation, even when two people review the same version.
The original PostgreSQL records supply the messages in order of issue, submission
and acceptance. Only participants entitled to each event can see it. Hosts can
also enable [two-way text messages](#two-way-text-messages).

**Unread on this page** counts visible conversations with an incoming message you
have not acknowledged. The reviewer receives the share or invitation. The owner
receives the submitted opinion. Each participant can receive at most one such
message per delegation. Your own actions never mark the other person's message
as read. Use the button on an incoming message to open its exact revision or
opinion. This runs a fresh check and does not change read status.

**Mark as read** saves your progress for this account across sessions and devices.
The other person does not receive a read receipt. A lost response leaves progress
unconfirmed. Reopen Activity to check. Revoked, expired and superseded shares
cannot open a conversation or accept a marker. The owner's minimal revocation
record carries no unread state.

### Host configuration

1. As the schema owner, select the intended schema-3 ledger and run
   [0026](../../engine/migrations/0026_collaboration_review_thread_reads.sql) once.
   Keep the existing ledger and read-only preflight grants unchanged. The command
   role needs SELECT and INSERT on `collaboration_review_thread_reads`.
2. Retain the original table OID with the trusted ledger configuration. Pass
   `state.with_activity_threads(table_oid)?` into `build_platform_review_router`.
   The host never installs the table on startup. A replacement table needs explicit
   review. Without this option, the original activity response is unchanged and
   both thread commands are unavailable.
3. The table stores only the installation, delegation, principal and account IDs.
   Row presence records one acknowledgement. Repeating it adds no rows. Existing
   incoming messages start unread. Historical markers remain after revocation.

The enabled activity response adds `unread` to each active item. The following
POSTs under `/platform/v1/reviews/` use the same Session and request checks as activity.
Both return `schema_version`, `box` and the current active `item`.

| Command | Fields in addition to the original three receipt fields |
| --- | --- |
| `thread` | `box` set to `inbox` or `outbox` |
| `mark-read` | The same `box`, `confirm: true` and `message` set to `share` for the inbox or `review` for the outbox |

Neither request accepts a participant ID. The current Session and the exact
delegation determine the pair. Marking a future opinion is refused.

### Two-way text messages

Open a share from the [Message center](#message-center), [Conversations](#conversations-and-message-history)
or **Activity → View messages**.
The sender and recipient can both write a question
or reply and choose **Send message**. They can discuss a read-only share without
changing editing, review or acceptance rights. The conversation updates while visible.
You can also select **Refresh messages**. If delivery is
uncertain, reopen the conversation and check before sending again. The page never
resends automatically. Drafts live only on the current page.

**Mark messages as read** covers incoming text up to the last reply displayed
when you clicked. A later reply stays unread. **Mark activity as read** separately
acknowledges the invitation or formal opinion. A conversation with both reminders
counts once on this page. Activity keeps its review ordering and hides message text.

Each share holds up to 100 plain text messages ordered by server sequence. The limit
per message is 2,000 UTF-8 bytes. Tabs and LF line breaks are allowed. Blank messages
and other control characters are rejected. A full thread remains readable and can
still be acknowledged. Revocation, expiry or a superseding version blocks subsequent
reads and sends. Revocation retains stored history and cannot recall previously
displayed content. The host stores readable UTF-8 bytes. Protect database and backup
access accordingly. This feature does not provide end-to-end encryption.

**Host setup**

Complete the 0026 setup above. Have the same schema owner run
[0027](../../engine/migrations/0027_collaboration_review_thread_messages.sql) once
in that ledger. Grant the command role only SELECT and INSERT on the two new tables.
Retain the original message and receipt table OIDs and pass
`state.with_activity_threads(read_oid)?.with_thread_messages(messages_oid, receipts_oid)?`.
Hosts with only 0026 retain the existing progress-only contract.
See [proposal #7](https://github.com/Team-silvortex/cyanrex-lab/issues/7).

When enabled, active items include `text_unread`. The `thread` and `mark-read` commands
and both commands below still return the current `item` and the full `messages` array.
Each message has `sequence`, `message_id`,
`own`, `text`, `sent_at` and the caller's `unread` flag. The new POSTs require the same
selector and `box` as `thread` plus the fields below.

| Command | Additional fields |
| --- | --- |
| `send-message` | `confirm: true`, a nonzero lowercase hyphenated UUID `message_id` and `text`. Repeating the same ID and text as the same sender on this share returns current history. A different sender or payload using the same key gets 409. |
| `mark-messages-read` | `confirm: true` and the last displayed incoming sequence in `through`. Older confirmations never move progress back. A future sequence or an outgoing message conflicts. |

### Message center

Choose **Message center** on the sharing or receipt page to open `/platform/reviews/messages`.
Only the combined router with `with_thread_messages` enabled serves this page. Other
configurations return 404. Opening the page loads no personal data. Choose **Received**
or **Sent** to start. In roster mode, select one reviewer before viewing sent shares.

**Unread on this page** filters the current list page. A conversation counts once
even if both review activity and text are unread. Returning from a conversation
keeps the filter on that page. Switching between Received and Sent, choosing a
different reviewer or clearing the page resets it.
Keyboard focus follows the same conversation when replies change the order. If the title spans
several screens, Tab starts at its first line. Refresh keeps your place unless you scroll away.
If a conversation leaves the unread list, focus returns to the list heading so Enter cannot open a different conversation.

Choose **Find next unread** to check up to three more pages, starting with the next
page in the same list. The search requests only `conversations` summaries and stops
on the first page with unread review activity or text. It never opens a conversation
or marks it as read. You can cancel while it runs.
If nothing matches, the result applies only to the pages just checked. You stay on
the last page checked and can search again if more pages remain. Automatic refresh
only updates the current view. Each list request uses the existing share permissions.

### Conversations and message history

You can also choose **Conversations** on `/platform/reviews/receipt`, then **Received** or **Sent**.
In roster mode, choose one reviewer for sent conversations. Each active share has one
conversation. The list sorts by the most recent text message, newest first, using
the issue time for shares without messages. Ties use ascending delegation ID.
The list shows the title, revision, time and unread badge without a text preview.
Revoked shares disappear from both participants' conversation lists.

Open a conversation to see its latest 20 messages. **Load earlier messages** adds up
to 20 older messages at a time and preserves your reading position. If earlier unread
replies exist, load the first unread one before marking messages as read. Paging and
automatic updates never acknowledge a message. When a reply arrives while you are
reading older messages, choose **New messages · Jump to latest** to see it.
**Back to conversations** reloads the list page you came from.

**Returning to a discussion (0.9.1).** Under the title, **Review activity**
shows the latest formal event visible to you for this share. Choose it to check the
history, then **Back to messages** to return to your place. Typing “approved” in
chat does not change the review outcome.

New messages keep keyboard focus on Send, Refresh, Mark as read or the button to open a document
or opinion while that action remains available. If you scrolled away to read, the page leaves you there.
If another device marks the messages as read, focus on **First unread message** moves to the messages heading.
When the 100th message arrives, focus on Send returns to your read-only draft. Copy any unsent
text you need before leaving. If the editor is empty, focus moves from the editor to the message limit notice.

Choose **First unread message** to resume reading. If the button says **Load up
to first unread**, the page fetches older messages as needed, up to 20 at a time
within the 100-message conversation. If you start typing or choose another place
while it loads, that action takes precedence. A successful jump keeps the current
unsent text, sends nothing and marks nothing read. Leaving the conversation or
losing access clears the unsent text.

Once two messages have loaded, choose **Compare messages**. Someone may have
proposed Thursday while a colleague says the venue only opens on Friday.
Select one message, load earlier messages if needed and select the other. Both
appear in sending order with their speaker, time and message number. **Revision**
comes from the share and can differ from the edition in a file name.

Choose **View in context** to read either message from its first line.
**Write a message** returns to your place in the draft. **Back to comparison**
keeps both originals in view. Only you see the comparison. It never inserts
quotes automatically, marks messages read or changes a review decision.
**End comparison** drops the selection and keeps the text in your reply.
Leaving the conversation or losing access clears both the comparison and the unsent reply.

**When there are more than two proposals (0.9.2).**
Suppose the discussion proposes Thursday, Friday and Saturday for copy.
Someone adds “Submission depends on editorial sign-off.”

After you select both quotes, check **Review activity** under the comparison
heading for the last formal event visible to you. A message saying “approved”
doesn’t count as a decision. When you change a date, the preview lists only
the affected lines. Choose **Update dates in draft** to apply the change.
All other text stays in your draft.

1. Choose **Compare messages → Find messages to compare**. Search for “Copy”.
   **Next** visits another match. **Select #53** refers to the original message
   number. After the first selection, keep the search or change the words to
   find the second message.
2. Choose **Find a reference**, search for “sign-off” and select **Keep as
   reference**. Use **View in context → Back to comparison** to check where
   it appeared. To read the Saturday proposal instead, **Choose another
   reference**. Only you see this selection. The date preview still draws from
   the original pair alone.
3. Search matches literal, case-sensitive text in loaded messages. A long
   result shows the first match. Choose **Load earlier messages** separately
   if needed. Dropping either quote or ending comparison clears the reference
   and keeps the text already in your draft.

**Check just the disputed date (0.9.1 prototype).** Suppose the first
message says “Copy: Thursday” and “Layout: Tuesday” on separate lines.
The second says “Copy: Friday” and “Room: Saturday”.

1. Open **Compare messages**. If the loaded messages contain exactly two
   comparable entries for the same item with different dates, select the
   item to open both originals. A third entry such as “Copy: Undecided”
   removes that shortcut. You can still pick two messages yourself. New arrivals
   flag an open comparison without replacing either selection.
2. **Check for conditions.** Suppose another message says “Copy needs editorial approval”.
   Expand **Other loaded messages containing “Copy”** and select the sender
   and message number to read it. Choose **Back to comparison** to continue.
   Matching uses the exact text in loaded messages. It can include unrelated
   remarks or miss a renamed item such as “Manuscript”. Following a link
   leaves the two selections and your reply intact.
3. **Dates** lists layout and room access and asks only about copy. Choose
   Thursday, Friday, **Undecided** or **Keep both**. Collapse the heading to
   read the original messages. Thursday for copy and Friday for room access
   can both go straight into the preview.
4. Check the preview, then choose **Add to draft**. This appends the dates
   after your existing reply, including any budget wording. Sending takes a
   separate action. Within this comparison, change a choice and select
   **Update dates in draft** to revise only the lines shown. A line you edited
   by hand stays under your control. You can still change other choices.
   Clearing the whole draft after insertion also clears the date choices.

Using a keyboard? Tab to the draft button. Its accessible description includes
the proposed dates. If you change only the copy deadline, the description
lists just that change. Your other dates and handwritten notes stay in the draft.

The preview covers at most eight explicit items. Use one `Item: date` per
line with full weekday names in Chinese, English or Korean or a valid
`YYYY-MM-DD`. A few short Chinese phrases such as “周四交稿” also work.
Item names match literally, including case. The page never infers a week,
synonyms or the meaning of free prose. Read the originals for repeated items
within one message or a mix of weekdays and calendar dates for the same item.
Unrecognized text stays out of the preview. Comparison uses only loaded messages
and sends no conversation text to a model.

If the draft already names an item, edit it directly. The whole reply must fit
within 2,000 UTF-8 bytes. An oversized change leaves every line untouched.
At 100 messages you can still compare and copy an existing draft. Adding dates,
updating them and sending are unavailable.

While the page is visible, the browser checks the current list page or fetches new
messages in the open conversation about every 2.5 seconds. If more new messages are
waiting, it fetches another page after about 250 ms. Hiding the page pauses checks.
Showing it again triggers an immediate check. Updates preserve the draft you are typing.
If a current read fails, access lapses or a reply fails validation, the page clears
the list or conversation and stops updating. Reopen it to check access. The server
does not push messages and the page does not retry failed requests automatically.

The combined router provides these read-only POSTs with the text message configuration
above. No additional migration is required. Each request checks the existing Session
and share permissions. Standalone routers and hosts configured only for activity
read markers do not provide these endpoints.

- `POST /platform/v1/reviews/conversations` uses the request fields, roster scope and
  paging rules of `activity`. The `items` array includes only `active` entries with
  `unread`, `text_unread` and an additional `last_message_at` in UTC to whole seconds,
  or null if nobody has sent a message.
- `POST /platform/v1/reviews/message-page` takes the three receipt fields and `box` used
  by `thread`. Omit the cursor for the latest 20 messages. Pass an integer `before`
  (2–100) for the preceding 20, or an integer `after` (0–100) for the next 20.
  The cursors are mutually exclusive and omit the indicated message. Invalid format
  or range returns 400. An otherwise valid cursor beyond the current total returns
  409 after authorization.

The page returns `schema_version`, `box`, the current `item` without `last_message_at`,
and `messages` in consecutive ascending sequence order. The conversation-wide `total`
is at most 100. The caller's `read_through` is the last acknowledged incoming sequence,
or 0. The earliest unread incoming sequence is `first_unread`, or null. Both this
field and `item.text_unread` cover the whole conversation, even when the current page
contains no unread messages.

### Read-only message sync between paired devices

Linux hosts can opt into the native `platform_http::review_message_sync` library. A participant's
second device can pull both sides of one shared conversation in one direction. The Message center
has no cross-node controls. The library starts no listener or background service and grants no
access to accounts in another authority.

1. Each device must have its own active [pairing record](federation-node-identity.md).
   Under [proposal #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4), pairing identifies
   nodes. Hosts separately authorize local users. Call `Source::bind` with the original storage
   configuration, messaging enabled and a trusted local `Grant` fixing both devices, protocol,
   validity, participants, viewer role, task revision and delegation revision.
2. Pass `Source::subscription()` to `Replica::open` over a trusted out-of-band channel. It selects
   only this binding. For each page the host supplies a fresh, certificate-verified TLS 1.3 stream
   with a full handshake and dedicated ALPN `cyanrex-review-sync/1`. The host handles endpoint
   selection and connection and handshake timeouts. Each call to `Source::serve` or `Replica::pull`
   has a shared 15-second budget for async work. It excludes the handshake and cannot preempt
   synchronous disk reads or signing.
3. Both devices verify key possession for this connection and subscription. For every page the
   source uses the selected participant's live local Session to recheck both accounts, the share
   and the exact revision. Credentials, task content and personal read markers stay at the source.
   Each page carries up to 20 texts, with 100 per share. The replica advances `Replica::through()`
   only after verifying a complete page, consecutive sequences, unique message IDs and a clean close.

Disconnects, timeouts and cancellation leave the cursor unchanged. Reconnect explicitly with the same
`Replica` to resume. Reopening starts at zero. The library neither retries nor persists a copy.
A successful send confirms neither remote storage nor reading. Share revocation, expiry or a change
in the pairing registry blocks further sync. Hosts must clear the display when access ends.
Already delivered text cannot be recalled.

## Reviewer inbox

**R4b4, 0.7.7.** On `/platform/reviews/receipt`, choose **My inbox** to see
revisions shared with you by the configured owner. Check the title, version, owner and
review state, then choose **Open**. This runs a fresh `open` request. If the summary
has changed, the page asks you to reopen the inbox. You can still paste a receipt.

When you focus **Open**, its description includes the title, review state, revision and
sharer. Expand **Receipt details** to check the task and delegation IDs separately.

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

To stop access after closing the sharing page, expand **Receipt and access** on
the specific row and choose **Revoke access**. Check the recipient ID, Task ID,
revision and delegation ID, especially if you shared the same revision twice.
**Keep access** returns to the list without a request. **Confirm revocation** sends
one `revoke` request for this delegation. Other shares, delivered copies and existing
acceptance records stay unchanged.

Only a matching receipt with the next delegation revision confirms revocation.
Choose **Back to outbox** to reload the same recipient and page. If the reply is
missing or inconsistent, access may still be active. Check the displayed delegation
ID with the operator. The page does not repeat the request.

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
Three activity cases check participant-specific timelines, revocation and paging.
Three more check the read markers after reconnection, account isolation and table replacement.
Three message cases cover concurrent sends, private progress, isolation and storage failures.
Two cases check conversation order, roster isolation, history paging and invalid off-page records.
One [device sync case](testing-guide.md) checks the source and, on Linux, incremental reads
and revocation over in-memory TLS. One case covers [Gewyvern report review](#review-a-gewyvern-report).
This runner selects 33 SQL cases in addition to the
eight standalone cases above.

Run the page and receipt checks with
`node --test scripts/tests/reviewConfirmationPage.test.mjs scripts/tests/reviewReceipt*.test.mjs scripts/tests/reviewActivityFlow.test.mjs scripts/tests/reviewThread*.test.mjs scripts/tests/reviewLiveFlow.test.mjs`.
For Chrome, set `CYANREX_PLAYWRIGHT_MODULE` and `CYANREX_CHROMIUM_PATH`, then run
`node --test scripts/tests/reviewConfirmation.browser.mjs scripts/tests/reviewReceipt.browser.mjs scripts/tests/reviewActivity.browser.mjs scripts/tests/reviewThread.browser.mjs scripts/tests/reviewSync.browser.mjs scripts/tests/reviewCenter.browser.mjs`.
The six suites load the actual pages and content security policy with simulated API responses.
They cover foreground updates, reading position and draft preservation. The Message center
suite checks the unread filter and the limits on searching subsequent pages.

To exercise the whole workflow, keep the Chrome settings, set `CYANREX_TEST_DATABASE_URL`
to an isolated PostgreSQL instance with role and database creation privileges, and run
`bash scripts/test-platform-review-browser.sh`. The first two Chrome scenarios
revoke on the original sharing page with a fixed pair and a two-person roster.
The third closes that page and revokes from a fresh outbox tab in roster mode.
The fourth enables threads for a fixed pair and confirms both personal markers in SQL.
The first four check both activity views after revocation. In the fifth, the reviewer
opens a share from Activity and asks a question. The owner follows the **Message center**
link on the receipt page, opens the same conversation and replies.
This checks automatic updates with a draft in progress, both text acknowledgements,
reload and denial after revocation. The number of read-only polls varies with timing.
Each scenario
uses separate owner and reviewer contexts and a fresh PostgreSQL fixture.
A private pipe forwards browser requests to the combined Axum router. Each scenario
allows 64 exchanges including GETs, POSTs and the completion message.
Host login, TLS and deployment on a LAN still require separate checks.
