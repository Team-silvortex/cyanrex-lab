# Security and deployment boundaries

Source **0.6.8** includes F1c–F1o described below. Older `Unreleased` labels retain implementation
stages, not pending source inclusion or deployed acceptance; no announcement service is enabled.

Source **0.7.2** also includes the Classroom invitation, prepared OTP, local Runner lease and Agent registry time migrations described below. Their `Unreleased` labels retain implementation-stage evidence, not new deployment acceptance; at that released checkpoint, complete Chrono removal and remote job/executor/signing clocks remained separate work.

Included in 0.6.6, [federation F0/F1a](federation-discovery.md) parses bounded claims/TXT and caches only
inert source-bound hints. Claimed fingerprints and foreign Authority IDs do not prove identity or grant access.
Private addresses do not prove same-LAN trust; explicit public/relay opt-ins are not egress authority.
Linux discovery requires an explicit operation on a selected interface. It adds no startup listener,
pairing, traversal, gateway mapping or cross-authority exception is added. Its private-address/TTL
checks are provenance filters, not authentication; see the limited profile and isolated fixture scope.
The new [F1r announcement command](federation-discovery.md#f1r-short-lan-announcement) can disclose a
node's public declaration, labels and endpoint to other devices on that link and to local process observers.
Run it only on an intended link. The selected endpoint must match the advertised private address.
Normal withdrawal is best effort. An interrupted sender can leave unverified hints until expiry.
Neither receiving a response nor seeing a quiet link authorizes access to the node.
The [F1s combined mode](federation-discovery.md#f1s-combined-presence-and-discovery) uses this same
declaration for local compatibility filtering. Only multicast announcements and responses can
populate its candidate list. Unicast defenses can stop publication but cannot change that list.
Treat the final JSON as unverified peer metadata. A conflict returns no candidate list.
The [F1t live list](federation-discovery.md#f1t-live-candidate-list) also exposes peer metadata to stdout.
The CLI checks the worker identity before network access. Prior rows may outlive a peer or arrive
late. Replace the entire list on each active row and clear it on all other phases or stream loss.
Never use a row as authorization to pair, register or connect.

The [F1u Linux desktop panel](federation-discovery.md#f1u-linux-desktop-panel) starts with discovery off.
Run it from a trusted checkout as the specified non-root user. Confirm only a reviewed private
interface and a public declaration. The screen and worker arguments can expose the declaration,
so keep credentials, invitations and private content out of it. Each confirmation starts one local
worker with dedicated pipes. Stopping clears the display immediately. A missing final row or a
failed process exit leaves withdrawal unconfirmed. The panel provides no external control API.

The separate [`cyanrex-pair` command](federation-node-identity.md#f2f-pair-two-nodes) in 0.8.0
requires both operators to check the node fingerprints, protocol and full comparison code over
an independent trusted channel. Use that channel to exchange the approval signatures. Keep the
TLS key separate from the node signing key. A successful save confirms only the local record.
After rotation, verify the new fingerprint with each peer. Revocation stays local and does not
end remote sessions or change workspace grants.

The 0.8.1 [F2g desktop controls](federation-node-identity.md#f2g-desktop-pairing-and-key-management)
use these same tools. Enter paths to local PEM files only in the pairing view. Keep the announcement
public and supply the peer fingerprint from an independent source. Discovery and pairing run in
separate processes. Stopping discovery cannot recall a signature, cancel a pairing already started
or undo a local write. If an outcome is unclear, inspect the local identity and registry before acting.

F1c requires the existing non-root process gate and reports only unverified, non-reusable snapshots.
It does not read private configuration, modify accounts, advertise services or open business connections.
Unreleased F1d only prepares bounded announcement/goodbye bytes; cache-flush is not verified name
ownership. It adds no sender or permission to publish/withdraw, and leaves the fixed-query socket unchanged.
Unreleased F1e prepares probes and observes conservative per-packet claims, never name availability.
The browse socket does not receive all QU unicast defenses; its timeout cannot establish probing success.
Unreleased F1f separately opens an explicit receive-only exact-local IPv4:5353 socket. No port reuse,
wildcard bind or multicast-only fallback is allowed; an overlapping system listener makes it unavailable.
It retains selected ingress/local address, exact destination, TTL/source and interface-change checks.
It adds no probe sender, flow quota, startup listener, identity proof or name-availability decision.
Unreleased F1g separately composes both channels for one explicit, timed probe attempt. A private
typed sender checks current lease/source/MTU and forbids fragmentation; all consumed datagrams share
one budget and final silence still grants nothing. Poll faults, stale clocks/lease, cancellation or
interface changes terminate without partial quiet results. No automatic retry, announcement, startup
mounting, name-ownership permit, pairing or authorization is added; strict-profile and cross-call
cooldown limitations remain explicit in the federation guide.
Unreleased F1h adds per-object explicit retry history: four admissions within thirty seconds of
first use, and five seconds after conflicts. It freezes the original claim lease and interface;
active I/O checks both across attempts. Early `CoolingDown` does no interface/entropy/socket work;
other errors close. Checks are adjacent observations, not real-time syscall preemption. New objects
and direct `probe_once` calls bypass this history: no process-wide limiter is claimed. Quiet `attempt` finish
retains no sockets or publication authority; no announcement, automatic retry, pairing or grant is added.
Unreleased F1i independently retains a quiet attempt's original dual I/O for receive-only review.
The fixed 250 ms window cannot renew the original timeout, F0 expiry or ingress accounting. Relevant
late claims/errors close and release both channels; no public constructor, clone, FD export or sender
exists. Even expired idle handles keep FDs until close/Drop or a closing review; a quiet review keeps
them. There is no background validity/cancel monitoring. The independent F1i entry inherits no F1h history.
This continuity preparation is not publication, retained name authority or a complete responder.

Included in 0.6.8, F1j explicitly adds `MdnsProbeController::attempt_retained`: only a live quiet branch
moves original dual I/O and concrete frozen controller bounds into short receive-only review. The
original thirty-second origin, F0 expiry/watermarks, interface pin, per-attempt quota and 250 ms
window are not renewed. No callback escapes, copied observation creates a handle, or sender is added.
Quiet finishes the controller; handle failure/release cannot restart it. Idle FDs still require
review/close/Drop, not background monitoring. No CLI/startup, publication, pairing or grant is added.

Included in 0.6.8, F1k's explicit `probe-lan` command gates the process before strict original F0 preparation
and one `probe_once` call; it exposes neither controller nor retained context. The fixed bounded
JSON reports only an unverified historical observation, with ownership/publication/announcement
flags false. Nonsecret declaration argv is bounded and never reflected; no file/stdin/environment
input, timestamp renewal, automatic retry, service announcement, identity proof or grant is added.
Old browse arguments/output remain unchanged. Only the isolated `--with-probe-cli` fixture enables
its real network tests, using existing subordinate-ID authorization and the unchanged process gate.

Included in 0.6.8, F1l's `initial_schedule` is only a caller-driven two-intent model over frozen F0 expiry
and an explicit 2–5 second planning budget. `Prepare` has no bytes/TTL/permission; caller-reported
`record_completion` is not a send receipt. Cancellation, clock rollback, expiry, timeout or invalid
call order closes permanently; no model progress renews a declaration or the old probe/controller
bounds. It has no I/O, retained-context conversion, startup hook or actual withdrawal. Real
announcement/query/conflict handling still needs a separately reviewed live composition.

Included in 0.6.8, F1m's `observe_response_conflict` compares only three frozen unique IN tuples.
It validates all known IN A/PTR/TXT/SRV records before returning, including after a conflict;
identical data is not conflict, and no result is a sending/ownership permit. Unknown types and
non-IN RDATA stay bounded opaque data; `NoConflictingRecord` excludes neither cross-type semantics
nor required TTL rescue. It has no provenance/time checks, continuous monitoring or live action,
and leaves the old conservative probe observer, CLI, retained bounds and startup unchanged.

Included in 0.6.8, F1n's `plan_query` is a pure direct-record selection snapshot with Answer-only
known-answer suppression. Supplied source-port/destination metadata is not provenance; QU, TC,
Authority, legacy/direct-unicast and questionless cases explicitly require more context. Frozen
declaration checks and complete known-IN validation precede a successful result. No selected set
is a send permit, reusable TTL/clock lease, received record cache or complete responder decision.
Private shared record validation preserves F1m, while probes, CLI, sockets and startup stay unchanged.

Included in 0.6.8, F1o's `prepare_query_response` revalidates the raw query once; it never accepts a public
plan as authority. Frozen local data alone supplies positive Answer/Additional records with one
bounded TTL sample, full known-answer suppression and no Additional-only packet. Context and
complete validation precede nonpacket results too. Prepared bytes are not ingress/ownership proof,
a send receipt, live MTU validation or sending permission; no responder, scheduling, CLI or startup
wiring is added. Current unique RRSets have one member; multi-member flush rules remain separate.

Source **0.6.6** includes loopback/TLS hosting, limited Sessions, private Task commands and retained/
Task-bound text publication. Default CLI remains eight routes/seven response lanes; only explicit
`--task-text-publication` enables nine/eight. Fixed-slot body saving added in 0.6.6 requires that flag plus
`--session-ui`; normal-app/SDK saving, LAN platform hosting and migration remain absent. The older host `Unreleased` labels below
preserve original implementation stages, not pending source inclusion, new evidence or broader deployment acceptance.

Included in 0.6.4, [retained text publication](platform-text-artifact-connection.md) has a separate create-only
connector and POST adapter, explicitly selected by both loopback CLI hosts. Original root/storage checks,
deferred exact-head/byte validation and final
fresh Session authorization precede confirmed COMMIT; unknown outcomes preserve files without retry,
adoption or cleanup. Exact Origin/marker/Cookie, bounded body collection and response-lifetime admission
precede that command. The new constructor validates seven capacities before splitting one original
storage Arc; old constructors retain seven routes/six lanes without publication. HTTP response, actual
text workers (four) and global connections (16) remain distinct budgets, not 28 guaranteed requests.
The combined role retains old credential/Task/row-lock grants and adds only three Artifact INSERTs;
no automatic grants, pooled Artifact reads or teacher-wide permission are added by the connector.

Included in 0.6.5, `PlatformTaskTextArtifactConnector` adds a separately selected
[Task-bound text publication command](platform-text-artifact-connection.md#unreleased-task-bound-publication-capability).
One original transaction derives the current actor, locks and matches the complete owned manual
Draft baseline, then refreshes original Source/actor/Session authority after the Task wait and before
new file dispatch. Deferred new-head/byte and unchanged-Task checks, original root/storage guards and
final fresh Session checks precede COMMIT. The supplied owner is a consistency pin, not authority;
old payload bytes are not checked and the new Artifact is not attached to or saved into the Task.
Trusted provisioning additionally needs Task SELECT and lock-only `UPDATE(task_id)`, not Task business
writes/outbox INSERT or Artifact-head UPDATE. Explicit READ ONLY is never overridden. The separate
adapter and explicit opt-in workspace/CLI composition below select this capability; the separate
dual-flag Session editor calls it without normal-app/SDK or teaching-authentication integration.
The old five-field text POST and default eight-route/seven-lane CLI stay unchanged. Unknown files remain without retry,
adoption or cleanup; separate linking can still fail after confirmed publication. Distinct IDs may
publish against one unchanged Task
baseline; duplicate IDs are conflicts, not idempotency or an earlier receipt.

Included in 0.6.5, `TaskTextArtifactPublishHttpState` and `build_task_text_artifact_publish_router` provide
only standalone `POST /platform/v1/tasks/{task_id}/text-artifacts`. Its five-field body carries a full
`expected: {task, manifest}` consistency pin, new IDs and text, never permission to choose an owner.
All record levels are map-only with duplicate/unknown/missing-field rejection, required null
definition and string-only status. Equivalent timestamp offsets remain time-value pins; single
escaped known keys are valid JSON, while semantic duplicate keys are rejected. Exact path/scope and
profile checks precede dispatch; Origin/marker/dedicated Cookie gates precede bounded 2 MiB/two-second
body collection, with 256 KiB decoded text. Clone-shared four response slots (1–16) last through
admitted success/error body completion or drop, independently of actual file workers. Confirmed 201
returns only Artifact metadata; a local mapper gives Artifact conflicts 409 without changing the old
Task mapper. Pre-dispatch failures remain `not_attempted`, command errors `unconfirmed`. This is not
a Task update, old-byte validation, automatic retry/cleanup or whole-draft transaction.

Included in 0.6.5, `with_task_text_publication_capacities` validates all eight capacities before splitting
one original storage Arc, without recapturing observations. Only it or default-off CLI
`--task-text-publication` selects nine routes/eight response lanes; old constructors and default
CLI startup retain their original behavior. The flag is serve-only and precedes optional
`--notify-systemd` then `--session-ui`; only both publication/UI flags enable body editing, with no new environment/JSON input.
Both unbound and Task-bound publication remain present in this opt-in: it is not a Task-only
permission mode. Each has four independent actual file workers (eight together), separate from
response slots, other worker gates and the unchanged 16-network-connection limit. Existing combined
grants suffice; no installer, permission expansion, listener, trust change or migration is added.
Plain/native-TLS host tests are not browser-TLS, protected-LAN or complete Task-save acceptance.

Included in 0.6.3, [manual Draft manifest replacement](platform-task-replace-connection.md) adds only exact
`PUT /platform/v1/tasks/{task_id}/content` with schema version, expected revision and complete manifest.
The current owner may revise a Draft title or existing exact owned text references; old and new bytes
are checked around the Task/outbox mutation before final fresh authorization and COMMIT. The route
does not publish Artifacts, change status, accept a claimed owner or grant teacher-wide access.
Its metadata-only browser path below remains distinct from the dual-flag body flow and SDK. Unconfirmed results
still grant no retry, adoption or rollback certainty.

Included in 0.6.3, [empty Task creation](platform-task-create-connection.md) adds only current-owner manual Drafts
at `POST /platform/v1/tasks`. Its strict body contains only `schema_version`, `task_id` and `title`;
owner and workspace derive from current audited membership and the original storage binding. Exact POST
Origin/marker/Cookie and final fresh Session checks precede confirmed creation. No payload/Artifact
publication, browser saving, teacher-wide permission, retry, adoption or rollback certainty is granted.

The separate [retained Task content read](platform-task-content-connection.md), included in 0.6.3, adds only
GET reopening of current-owner empty/text Tasks. Exact bytes inherit the original root descriptor,
actual workers retain slots after cancellation, and final root/storage checks precede fresh Session
authorization and commit. No content writes, cross-owner review or browser saving is authorized.

The [retained Task index](platform-task-index-connection.md), included in 0.6.3, exposes only the current
owner's metadata in the explicit workspace host. Original storage checks precede final fresh Session
authorization; a teacher role grants no cross-owner listing. No credential-wide SELECT, content route,
automatic grant, schema installation or normal teaching-auth fallback is added.

The [native HTTPS loopback host](platform-loopback-tls-host.md), included in 0.6.3, uses private TLS material
and the original unprivileged Session path, without exposing Engine or providing a plaintext proxy.
Clients must validate their explicit CA and exact IP; server key/SAN matching is not PKI trust.
Secure Cookies are not port-isolated. LAN/DNS listeners and Cookie-safe browser deployment remain separate.

The default-off `--session-ui` flag adds thirteen fixed compiled assets on the exact literal-loopback
Origin, with external scripts/styles and restrictive CSP. The 0.8.1 panel provides labels in six languages. It calls existing
dedicated platform Session login/check/confirmed logout, current-owner Task index/content GETs and
the existing manifest PUT, plus Task-bound POST when both flags enable body editing. It adds no Next.js/teaching-auth fallback,
Task creation, Run writes, CORS, proxy,
storage or database grants. Explicit 20-entry pages do not establish content readability; reopening
validates exact scope, safe revisions, ordered pins and local SHA-256 before inert text display.
Duplicate/escaped JSON keys are rejected. Limits are 128 KiB index/50 MiB content wire, 16,384 frames
and 32 × 256 KiB decoded text. The ten-second browser bound limits waiting, not synchronous parse time
or server work. Task 401/403, Session checks, confirmed-logout dispatch and pagehide clear old private
data; stale replies cannot revive it. Malformed replies or disconnects remain unknown, not rollback
or automatic retry authority. Clearing password/OTP inputs on handoff is not secure erasure, and
Cookies remain host-scoped rather than port-isolated. The normal Next.js local draft and SDK stay separate.
Without Task-bound publication opt-in, the editor changes only a manual Draft's title and display
filename/language hints; pins/order/bytes/count stay fixed. Preview and dirty/unknown leave dialogs
default to Cancel. A single PUT is bounded to 64 KiB; only strict matching HTTP 200 metadata is confirmed,
with a 128 KiB/4,096-frame reply and ten-second browser wait, not a fresh content read. Conflict or
unknown never replays. Metadata 401/403 headers immediately empty private DOM, including previews;
context changes/pagehide also quarantine work in closed page memory. Only that same bounded denial
envelope may refine Session status, never reveal the buffer; changed epochs fence its completion.
A later Session cannot reveal, restore or replay it; explicit discard is required before continuing.
This is not secure erasure or rollback. No SDK surface, HTTP API or database grant is added.

The 0.6.6 body flow requires both flags; an actual text change freezes all existing slots before hashing and publishes them
in order against the same original full baseline. Every strict 201 receipt must match the allocated
IDs, exact bytes, owner/scope and original Task title before the final original-revision PUT can
change the edited title/labels and references. Strict 200 confirms that separate Task step; earlier
Artifact confirmations alone never do. Count/order stay fixed, with 32 × 256 KiB text and an 8 MiB
portable-draft budget including escaping. Unchanged CRLF and edited text's unchanged prefixes/suffixes
remain exact. Metadata-only edits still issue no POST. Cancel, conflict/unknown, 401/403 headers or
pagehide close the plan and preserve its confirmed prefix without retry, adoption, deletion or restoration.
The success view uses confirmed metadata plus frozen submitted text, not a fresh content reread.

The shared `request.js` admits only fixed canonical Session/read/PUT/Task-bound POST profiles;
arbitrary URLs, caller credential/header injection and unbound Artifact POST remain rejected.
Its clone guard must reach complete EOF within the original byte/frame budgets and pass fatal UTF-8
before native consumption of the original Response begins. Native length/every byte must agree;
failure cancels both tee branches without serial waiting, fallback or extra HTTP. Several bounded
copies and a decoded string coexist; these route budgets are not single-copy or process-wide memory quotas.
Raw responses first pass the existing lexical decoder (128 KiB save receipts, duplicate/escaped-key,
safe-number, token/depth checks), then the shared planner's exact semantic checks and current guards.
Four JS planner mirrors are generated from TS by the [fixed strip-only tool](task-draft-publication.md#unreleased-browser-side-existing-draft-save-attempt).
Mock body-browser tests alone do not establish SQL authority. A separate plain SQL/browser selector
passed natural login, two original-baseline/title POSTs and independent PUT, verifying exact Artifact
rows/outboxes/private files and Task revision/outbox. Conflict/revocation stop at the first POST with
no new writes. A further real 503-after-prefix case independently checks that the first confirmed
Artifact remains exact, the rejected second target has no rows/bytes and the Task never advances;
the real 401-after-prefix selector also passed. This is not late-ACK/BFCache, deployment or new trust.
The [browser runner](platform-loopback-tls-host.md#cookie-and-verification-boundaries) needs explicit
SQL/browser/trust prerequisites; local legacy NSS correctly blocks this native account's TLS selection.
Both original Session/body TLS selectors passed separately in the isolated worker, with strict
CA/Cookie/SQL/file checks and confirmed SQL shutdown. Do not bypass verification or modify host trust.
The [offline isolated-worker option](testing-guide.md#isolated-browser-tls-worker) uses an actual image
account, default HOME and container-owned SQL/NSS, not a host HOME/trust overlay. Preflight and selector
inventory do not prove TLS acceptance; network-off/capless containers are not kernel isolation.

Optional [service notifications](platform-host-notifications.md) send only fixed Ready/Stopping values
to an explicitly selected local datagram peer. Delivery is not manager acknowledgement, continuous
health or rollback; notification errors cannot skip the original shutdown drain.

Source release **0.5.8** (**2026-10-13**) includes these follow-ups. Dated `Unreleased` labels retain
their original implementation stage, source versions and verification scope. Source inclusion does not
mount preparation APIs, connect browser saving, switch live authentication, migrate storage or validate
a running deployment.

The [ordered download](large-file-download-client.md), [manifest HTTP](large-file-manifest-http.md)
and [exact manifest client](large-file-manifest-client.md), selected saving, observation/cancellation
and paired distribution router are now included in 0.5.8; dated 0.5.7 evidence stays separate.

This guide covers the current runtime, local editing and general collaboration preparation. The
platform direction does not make the deployed Engine unprivileged or migrate its authentication.
For relationships between modules, see [architecture](architecture.md) and the [feature map](platform-network.md).

## Key Conclusion

Cyanrex Engine is a privileged kernel experimentation environment, not a multi-tenant safe sandbox.

Docker requires access to host/VM eBPF, tracefs, BTF, and bpffs. Authenticated users, including students,
can perform kernel experiments; teachers also control deployment settings. Do not expose Engine to
untrusted networks or treat application roles as kernel isolation.

## General platform security boundaries

**Unreleased empty-Task page creation** reuses the existing current-Session collection POST, without
new schema, grant or identity API. Confirmation freezes one ID/title and defaults to Cancel. Strict
201 validates the empty manual Draft and previously observed Session-context workspace/owner pins;
the receipt is not a fresh GET or reusable authority. Unknown attempts remain terminal, local discard
cannot erase known pins or establish rollback, and a replacement Task may duplicate committed work.
Denial/context changes quarantine private DOM without cross-Session restoration. Thirteen fixed
assets, six locales, existing transport budgets and explicit reopening remain separate from
normal-app/SDK saving, sharing, Run and deployed acceptance.

**Unreleased first-text action** separately accepts exactly one new text only on a complete empty
manual-Draft GET baseline, behind both UI/publication flags. Existing nonempty-slot and metadata-only
contracts stay closed. One original-baseline Task-bound POST must confirm the Artifact before the
original-revision PUT can confirm the Task; even empty text cannot skip publication. No API/grant or
generated planner changes. Failure can retain an unattached Artifact, never implies whole-plan rollback,
and does not enable automatic retry, deletion or adopting later reads. New manual intentions after
explicit discard may leave additional unattached Artifacts; there is no idempotency/recovery claim.

**Unreleased append action** is separate from fixed-slot republishing: a complete nonempty manual
Draft read plus exactly one new final text, only when every old label/text is unchanged. The shared
planner checks old text hashes, preserves exact prefix references, rejects new IDs colliding with old
Artifact/revision IDs and applies the full-draft budget before dispatch. Only one new Artifact counts
as confirmed; retained references are not receipts for this attempt. One POST/201 and a separately
confirmed PUT/200 retain the same current-Session and expected-revision authority. Earlier items are
read-only while appending. No API/grant, automatic replay, cleanup, atomicity or recovery is added.

| Surface | Current guarantee | Not a guarantee |
|---|---|---|
| Local task payload editor | Bounded text/JSON, parent-owned revisions and target-bound confirmations | Persistence, server identity, execution safety or isolated JS/TS workers |
| Opt-in private Task editor | Explicit epochs; independent receipts, scoped plain/prefix and isolated TLS checks | Fresh reread, continuous revocation detection, late-ACK/BFCache or deployment acceptance, atomicity/recovery |
| Pure content-save attempt | Frozen existing-Draft pins, local hashes and single-use descriptors; supplied DTO consistency | Authentication, actual dispatch, network/COMMIT provenance, current-editor save or durable recovery |
| Direct Task/Artifact/Review stores | Explicit scope and trusted-owner filtering, bounded records and confirmed database writes | Authentication of a caller-supplied owner or historical Session provenance |
| Session resource commands | Current account incarnation, audited membership, namespace pins and final Session checks in one transaction | Teacher access to others' private content, cross-user Review authority or Task acceptance |
| Artifact publication and Task replacement | Immutable exact references; Draft changes check old/new inputs and expected revision | Atomic file/database rollback, automatic adoption or permission to delete newly published files on failure |
| Domain catalogue | Exact configured definition metadata | Trusted package installation, typed evidence validation by admission alone, or policy execution |
| Telemetry and business events | Separate live event history and transactional resource outboxes | Reliable dispatch, exactly-once workflow delivery or a complete security audit from the Events page |

The [browser-side attempt](task-draft-publication.md#unreleased-browser-side-existing-draft-save-attempt)
uses generation/revision/context-epoch guards only as local stale-work fences. Handed-out descriptors
stay conservatively unknown until a valid supplied confirmation; stale/late receipts cannot erase
pending uncertainty or authorize retry, deletion or restoration. It adds no transport or Cookie/Origin
configuration. The dual-flag Session shell reuses its generated mirror with fixed transport and
strict raw receipts; Cookie-safe deployment and late-ACK/BFCache remain separate from the scoped isolated TLS result.

Preparatory installers accept only explicit empty namespaces. Task storage schema 2 rejects schema 1;
do not edit a version number, drop data or rerun bootstrap to bypass refusal. Live teaching tables,
credentials, private Artifact roots and rollback material are not synthetic test fixtures. Retain
uncertain outcomes for reviewed reconciliation; timeout or lost acknowledgement is not proof of rollback.

For source-owned private work, see [Task inputs](session-task-inputs.md), [Draft replacement](session-task-revisions.md)
and [private Reviews](session-review-commands.md). These paths are not yet public browser APIs, so
their service tests do not establish live HTTP/CSRF or deployment acceptance. Application roles and
source-level abstractions still do not isolate the shared Linux kernel.

### Private metadata index boundary

The independent **2026-10-11 Unreleased [task-content index](task-content-index.md)**, on source
0.5.5, returns only owner-private metadata. Trusted listing does not authenticate a supplied owner;
Session listing derives that owner, locks bounded heads and rechecks namespace/current authority with
fresh database time before commit. Selected records and lookahead fail closed on corruption or
unconfigured definitions. A same-scope foreign/nonexistent cursor is only a position, never a grant.
No Artifact namespace or blob is accessed, so listing does not prove readable content, unscanned-row
integrity or whole-store health. No HTTP/SDK/UI, write, installation, migration or recovery is added.

The separate same-day **Unreleased [index HTTP adapter](task-content-index-http.md)** on source
0.5.5 delegates only to that current-Session command. Raw query fields cannot select an owner,
scope or namespace; the dedicated Cookie/marker and optional exact GET Origin precede shared
response-lifetime admission. Metadata stays private with `no-store`; the route remains unmounted,
without a Session issuer, browser/SDK connection, content-availability proof or global capacity quota.

### Private chunk staging boundary

The **2026-10-11 Unreleased [Unix staging API](large-file-staging.md)** on source 0.5.5 is trusted-only.
It pins an existing owned 0700 root, binds each exclusive entry to the entire typed manifest/index,
checks exact bytes, synchronizes file/directory and reads back the originally created inode.
All existing targets conflict. Creation/post-creation uncertainty retains files without adoption,
overwrite or cleanup. Current verification is not an earlier write receipt or upload progress.

Clone-shared worker slots belong to actual queued/running jobs after caller cancellation; separate
handles have additive budgets. Neither 0400 permissions nor metadata observations isolate the same
UID/root, and file work has no kill/deadline or reserved-disk quota. No upload journal, current-Session
authorization, publication/grant, public route or live composition is added.

### Trusted upload-intent boundary

The separate [upload ledger](large-file-upload-intent.md) binds supplied owner/account generation,
fixed namespace/table incarnations and persisted logical limits; it is not a current-Session guard.
Writers serialize quota admission and validate all bounded records, including foreign owners and
all account generations. Errors never release reservations or adopt staged bytes. Metadata reads
do not prove uploaded bytes, old commit provenance or retry authority. No transport is connected.

The separate [upload-bound staging adapter](large-file-upload-staging.md) captures the original source
and exact reservation, then rechecks them before and after file work using fresh READ COMMITTED reads.
Its one-shot in-memory attempt becomes Unknown before its first admitted await; only original-object
readback can produce a local receipt, which retains the original read-only descriptor. No SQL lock
spans IO and no cross-storage atomicity, persistent progress, retry or current Session grant is claimed.

The independent [chunk journal](large-file-chunk-journal.md) requires an acknowledged Unknown row
before file dispatch. Unique upload/index coordinates remain occupied in either status, regardless
of changed source/root bindings. The journaled wrapper rechecks original source/file observations
after final confirmation acknowledgement. A later error can leave recorded Confirmed with a caller
still Unknown; metadata inspection neither recreates a receipt nor permits retry or cleanup.

Separate [whole-upload verification](large-file-whole-verification.md) reads current `u1` bytes,
checks ordered chunk/whole digests and rechecks original source/root/entry observations. It neither
uses recorded status as byte proof nor changes it. Metadata results do not retain chunk descriptors
or establish original write provenance, permanent integrity, current Session authority or publication.

Separate [persistent publication metadata](large-file-publication.md) requires both original complete
confirmed journal metadata and fresh real whole-file bytes. Its immutable insert is create-only;
upload/version conflicts are never adopted. Original source, journal, publication and file checks
continue after acknowledgement. A later rejection can leave a published row and an Unknown caller.
Neither the row nor a matching read restores a receipt, grants download authority or proves current
file health, permanent physical sealing, rollback or permission to retry or clean up.

Separate [Session private metadata](large-file-session-metadata.md) requires a current audited active
Human/member, derives owner/account generation on the server and uses one source transaction with
original source/target pins, selected row/marker locks and a final fresh policy/expiry check.
Recreated accounts and teacher status cannot inherit another owner's records. Private reservations
and metadata reads grant no publishing, file-byte access or recipient permission.

Separate [pure file-grant contracts](large-file-access-contract.md) compare exact account generations
and versions with active state and a bounded expiry interval. Neither JSON nor a true `matches`
result establishes issuer provenance, current audited policy or download authority. A stale active
copy can still match after revocation; future commands must read and recheck current grants, not
reuse that boolean. Publisher revocation does not implicitly revoke independent recipient records.

The [Unreleased persistent publisher ledger](large-file-publisher-grants.md) records trusted issuer
and revocation actor attribution; it does not prove either caller's Registry permission. Own Session
reads require current audited Human membership, exact account generation, original grant/history
pins and final fresh authorization before commit. A coarse table SHARE fence also prevents history
append phantoms during that transaction. Expired/revoked records remain readable metadata, not
usable permission. Future management needs explicit `ManageFileGrants`; deployment grants and
teacher status cannot substitute. No recipient or byte-access authorization is added.

Later [Session grant management](large-file-grant-management.md) authenticates the exact current
account selected by trusted-host configuration, never a request-selected issuer or inherited role.
Issue rechecks the target's active audited Human membership; revoke permits retired/deleted subjects.
Replacing the host configuration does not revoke surviving clones/in-flight work; drain and destroy
old handles or restart. Persistent online management revocation, publication consumption and recipient
or byte-access authorization remain separate gates. Historical trusted attribution is not upgraded.

The independent [Session publication](large-file-session-publication.md) now requires the current
exact actor and an original active publisher grant before file work, then rechecks the first
source/Registry/grant pins in a fresh final source transaction. Original grant/upload/journal fences
cover the insert and deferred/final checks; the last clock sample covers grant and Session expiry.
No SQL lock spans files, and dispatched work is not continuously revoked or killed by cancellation.
Post-commit failures may leave Published with Unknown; downloads, recipient authority and recovery remain absent.

The later [recipient ledger](large-file-recipient-grants.md) stores trusted exact-file/account bindings
independently from publisher grants. Current own-recipient metadata remains selected and fenced through
source authorization and commit. Future/expired/revoked metadata is readable, not download permission;
neither a claimed file reference nor Active state proves an exact trusted Published version.

The October 12 [publisher-owned sharing](large-file-sharing.md) adapter authenticates the current
original publisher, matches every expected version coordinate to an own selected Published record,
and holds permission/history/publication/write fences through deferred and final fresh source checks.
Revocation matches original publisher/account before UPDATE and needs no live publishing grant,
publication or recipient. It grants no bytes or global teacher delegation; unknown commit is not rollback.

Independent [download-manifest observation](large-file-download-manifest.md) requires the current
audited recipient and an original Active exact-file grant. Recorded publisher/account and file/version
filter Published selection before decoding; full version comparison and original pins precede final
fresh grant/Session validity and acknowledged commit. A teacher or owner without a recipient grant is
denied. The manifest does not authorize later byte disclosure; publisher revocation does not cascade.

The separate [chunk reader](large-file-chunk-read.md) privately verifies at most 4 MiB before original
authorization reentry and commit. No caller sink sees an unverified prefix. Final same-clock Session/
grant expiry precedes disclosure, with no later IO; the result is a verified read-time byte snapshot,
not ACK-time pathname health or continuous authority. Returned bytes retain their capacity lease.

The independent [binary HTTP adapter](large-file-chunk-http.md) adds strict seven-key raw query,
dedicated cookie/marker/origin, empty-body admission and rejection of ranges/conditionals. Binary
data retains BOTH local budgets through the last owner-retaining Bytes reference, not merely body EOF;
an empty slice can detach without retaining sensitive data. The first
frame must be polled within ten seconds of source return; there is no autonomous lease-release timer,
poll-time authorization or remote-delivery guarantee. Source-approved bytes cannot be reclaimed by
later revocation. The router remains unmounted and emits no user filenames, hidden keys or partial bytes.

The separate [supplied-response receiver](large-file-chunk-receiver.md) rejects duplicate/mismatched
metadata, encodings/ranges/cookies, oversize/short data and any trailing error or trailer before
file dispatch. Explicit EOF, SHA-256, idle and fixed-total deadlines precede private exclusive
staging; queued/running work keeps the receiver's buffer/control after waiter cancellation. No
remote metadata selects a path. Conflict is not adoption; an ambiguous post-creation file outcome
is not rollback. This adds no requester, credential policy, current remote authority or live mounting.

The separate [explicit client](large-file-chunk-client.md) admits only a host-frozen canonical origin
and typed selectors. HTTPS validates certificates and SANs; plaintext requires literal-loopback
opt-in, not DNS localhost. Per-call sensitive cookies never enter query/errors/default state.
Retry/redirect/proxy/decode are disabled; header and body deadlines differ, and whole-call admission
travels into actual save work. It proves neither raw socket EOF, hard cancellation of remote/OS work,
current remote identity/workspace authority nor a mounted distribution service.

Separate [private whole-file assembly](large-file-chunk-assembly.md) prechecks legacy chunk bytes,
then exclusively creates a fixed manifest-bound output in the original 0700 root. Checked copying,
0400 sync/readback and original input/root rechecks precede acknowledgement. No user filename/path,
Source key or retained output is adopted. Creation uncertainty keeps evidence; cancellation neither
kills actual work nor permits cleanup/retry. Three payload passes use bounded buffers/metadata,
not disk reservation, atomic public publication, current remote authority or permanent same-UID sealing.

### Prepared HTTP admission follow-up

The [ordered downloader](large-file-download-client.md), included in 0.5.8, retains one
whole-flow slot across each actual save/assembly job. Cancellation cannot start the next request or
release a live job's slot. Empty success is zero-HTTP local assembly, not remote authentication.
Each nonempty server request still requires current recipient authority; no final continuous grant
check or original receipt-identity continuity is promised. Existing files conflict, never become resume.

The independent Unreleased [manifest GET](large-file-manifest-http.md) exposes only Source-selected
private metadata after current exact recipient authorization. Six selectors choose no scope/owner;
the existing credential/body gates and sanitized errors precede bounded JSON projection. HTTP slots
end with the body, not retained JSON Bytes. Returned snapshots and later revocation do not authorize
bytes; normal startup, Session issuer and live API remain unchanged.

The new [exact manifest client](large-file-manifest-client.md) checks bounded singleton headers,
actual framed EOF, strict raw JSON and the full expected version through the existing controlled
transport. Its composed empty-file case still requires remote metadata GET. That observation is not
continuous authorization or authenticated principal provenance; later chunks reauthorize independently.
Manifest cancellation releases metadata/flow gates before file work; real jobs retain the old flow
lease. No existing output is adopted, and there is no live mounting, UI save dialog or resume.

The new [explicit private save](large-file-save.md) uses the original pinned assembly descriptors,
not matching version metadata or an adopted replacement inode. The host's existing owned 0700 parent
and independent basename select an exclusively created file, with actual copy and original-inode
readback. No remote filename, overwrite, cleanup, remote grant or ordinary-directory/UI policy is
inferred. Real jobs retain staging admission after cancellation; uncertain output remains evidence.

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

The **2026-10-08 Unreleased C2-N follow-up** is not part of the published 0.5.4 tag.
Its [explicit content router](task-content-http.md) shares four request/response slots by default
(trusted range 1–16) across state clones, including independently built routers using those clones.
Cheap endpoint and credential-header checks precede admission; a full budget returns private 503
`capacity_exhausted` / `not_attempted` without body polling, SQL or `Retry-After`.

The slot covers collection, the existing Session command, serialization and the returned response
body until terminal frame/end, error or drop. Admitted error bodies also retain slots. Cancellation
does not prove rollback or terminate already-dispatched blocking I/O. Separate states have separate
budgets; this is not a global memory/worker/network/proxy-buffer quota, isolation or retry mechanism.
It adds no listener, Session issuer, public/browser API, live-auth cutover or journal integration.

### Prepared text publication boundary

The **2026-10-08 Unreleased C2-X** [text Artifact router](text-artifact-http.md) is also outside the
published 0.5.4 tag. Trusted configuration selects the source, scope and private file root; requests
cannot choose them or an owner. The dedicated Cookie/Origin/marker boundary delegates current
authorization to existing Artifact commands, fixes text kind/media type and rejects invalid text.
The 2 MiB wire budget is distinct from the 256 KiB decoded limit. Exact reads can materialize up to
1 MiB in the generic reader before stricter text projection; this is not a 256 KiB peak-memory guarantee.

Cloned text-router states share response-body-lifetime slots, but separate states and Task-router
budgets add together. Post-dispatch errors are unconfirmed; missing/foreign targets share 404, corrupt
content remains an error, and duplicate publication conflicts even when bytes match. Neither a lost
response nor a later Task failure permits retry, adoption or cleanup. No public mounting, automatic
router composition, journal dispatch, Session issuance or browser save is added.

### Prepared catalogue observation boundary

The independent **2026-10-11 Unreleased [C2-AA observation](session-catalog-task-draft-observation.md)**,
outside the published 0.5.4 tag, admits only the exact unknown target of its surviving catalogue
attempt. Its original token fingerprint is not authorization: one existing reader rechecks current
Session/account/membership and namespace pins. Full definition and actual-byte corruption remains a
typed error rather than a valid difference or absence. Body-free metadata is still private; a match
does not prove earlier commit provenance, and `NotVisible` does not authorize cleanup or retry.
Observation cannot change the attempt, adopt progress, restore it, cross into manual/journal types or
grant HTTP/browser access, provider execution or Task acceptance.

## AI Agent host boundary in 0.5.3

[Connection profiles](ai-agent-integration.md) store nonsecret metadata and symbolic credential names
only, behind teacher authority/CSRF. The Engine never contacts the configured URL or resolves its
reference; the browser has no secret input/storage. HTTPS or literal-loopback HTTP URL validation is
not provider identity verification. The trusted host owns secrets, transport and disclosure of private
tool outputs. The explicit SDK catalogue excludes authentication/settings/kernel writes, retains
server authorization and requires a separate trusted approval for every selected mutation. Model text
cannot approve itself. Call IDs are an in-memory guard, not durable exactly-once execution; cancellation
or a generic unconfirmed error must not become permission to repeat a write with a fresh ID.

### Standalone text host

Treat each downloaded request, profile and result as private. Use a trusted directory with restrictive
permissions. Do not send credentials in any file, prompt or URL. The [standalone CLI](ai-agent-integration.md#bring-your-own-key)
uses an operator-selected key name, exact destination and model. Review these separately from untrusted
documents. A copied profile survives a server-side edit. Revoke a compromised key at its provider.
A matching request ID cannot establish the origin or accuracy of generated text. The editor requires
fresh review before appending it. Browser OS hints are compatibility information only.

## Default Protections

The protections in this section apply to the existing runtime unless a preparation-layer contract is
explicitly named. They must not be treated as interchangeable authentication or storage policies.

- Docker published ports default to `127.0.0.1`. The native/WSL launcher currently sets
  `ENGINE_HOST=0.0.0.0`; verify actual listeners and restrict access before starting that mode on a LAN.
- First startup generates random DB, deployment-teacher, and TOTP secrets (legacy `CYANREX_ADMIN_*` keys).
- `.env` permissions are `0600` and ignored by git.
- User registration and OTP bootstrap are disabled by default.
- eBPF checks, semantic completion, script list/save/delete, and session-bound operations are available to authenticated users.
- Teachers own module changes, system settings, Runner Agent management and teaching; students cannot
  use these management APIs. Old administrator identities are compatible teacher identities.
- Public registration cannot select a role or claim a configured teacher/legacy-admin name. The seeded
  deployment teacher cannot delete itself, preventing a student-only, unmanaged instance.
- Temporary lockout after repeated login failures.
- Global and per-user Runner capacity, source size, and execution time limits are enforced for eBPF tasks.
- Runner status reports `shared_kernel`; local quotas do not claim tenant isolation.
- Local check/completion caches are owner-scoped. Their source workspaces use `0700` on Unix and
  cleanup guards run on return or cancellation; failed cleanup is logged. These are hygiene measures,
  not an independent-kernel boundary.
- DB stores session token hashes, not raw usable tokens.
- Cookie-authenticated `/ws/events` handshakes also enforce the configured Origin/Referer policy;
  CORS headers alone do not protect WebSocket connections. Native clients must send an allowed Origin.
  The existing `CYANREX_ALLOW_MISSING_ORIGIN` override also affects this endpoint; keep it disabled on
  a LAN unless its security tradeoff is explicitly accepted. See [Event Stream Recovery](event-stream.md).
- Event live queues use the authenticated owner rather than a client-supplied identity, preventing
  cross-owner queue eviction. Capacity is per active owner; this is not a global connection/memory quota
  or a tenant-isolation boundary. The existing Origin/session policy and shared-kernel limits still apply.

These measures reduce accidental exposure, but they do not make the privileged Engine a shared safe runtime.

### Teacher-authority upgrade

All existing teacher allowlist entries now grant deployment management, not merely teaching reads.
Review both `CYANREX_TEACHER_USERNAMES` and `CYANREX_ADMIN_USERNAMES` before deploying this change.
The default deployment account is the teacher in personal use; this never promotes the first public
registrant, trusts a client-supplied role, bypasses TOTP, or changes kernel/Agent privileges. Configure
additional teachers only after verifying an existing account's owner; see the [teacher guide](teacher-guide.md).

### Accidental-action safeguards

The UI asks for an explicit target/impact review before kernel runs, detach, destructive deletion,
draft replacement, administrative state changes and remote compiler selection. Bulk deletion/cleanup
requires a typed phrase; the default focus is Cancel. In-flight duplicate clicks are blocked, and failures
require checking state before a new confirmation. Event deletion freezes its time cutoff and does not
claim that the bounded visible count is the deletion total. These controls are browser-side ergonomics,
not server authorization, idempotency keys, transactional rollback or kernel isolation. A dispatched
request may complete even if the browser leaves the page. API clients still rely on the existing Engine
session, teacher/student role, CSRF, password and OTP policies. Role consolidation does not replace
these server-side checks.

### Sessions and database outages

Logout ends the current session, not every device's session or running kernel experiments. The browser
opens the login page only after an HTTP-success response explicitly confirms logout. Rejection, an
invalid response, timeout or network failure instead shows that the session may still be active and
requires a manual retry. Repeated clicks are blocked while waiting. Navigating away discards late UI
callbacks, but does not undo a request already received by Engine.

For PostgreSQL-backed authentication, logout, password change and account deletion require confirmed
storage writes. Failures return `503` without clearing the session cookie or publishing a memory-only
mutation. Session removal and account deletion commit in one transaction. Password/account writes use
the verified normalized username and credential snapshot; zero affected rows are rejected rather than
reported as success. A concurrent password change cannot silently overwrite newer credentials.
Logout with no affected row succeeds only after confirming the session is already absent.
Account deletion also verifies no session survived, including a suppressed cascade.

Login admitted while PostgreSQL is active must insert exactly one session and recheck its verified
credentials in the same transaction before publishing a cache token/cookie. A deleted/recreated
account or concurrent password change cannot accept the old pending login. An unconfirmed login write
returns `503` without a new cookie or memory-only success; cancellation before commit rolls back.
An already committed but unacknowledged login can leave a session until expiry. This does not remove
the existing read/registration fallback or provide distributed revocation.

A `503` or lost response is not proof that nothing committed: restore storage and verify the current
account/session state before explicitly retrying. A failed write alone does not disable persistence;
if an earlier read failure already latched permanent auth DB fallback, restore PostgreSQL and restart
Engine before these mutations. This also applies to temporary accounts registered during that outage.
Intentionally memory-only instances keep volatile account/session behavior. Do not switch a durable
deployment into memory-only mode merely to bypass an authentication storage error.

When PostgreSQL reports a missing or expired session, Engine also removes its memory fallback entry.
A missing account lookup removes that cached account and its cached sessions. Those observed
invalidations cannot reappear merely because a subsequent query fails. The existing volatile memory
fallback still cannot discover revocations or credential changes made elsewhere while the database is
unavailable; this is not a distributed revocation guarantee or a replacement for incident recovery.

The Unreleased live AuthService time migration uses owned UTC values for Session/login expiry and
lockout, retaining the original seven native samples, twelve-hour issuance, OTP window/casts and
expiry comparisons. A selected SQL expiry that cannot decode now denies that token and forgets only
its cached entry, without decoder panic, automatic row repair/deletion or disabling persistence.
The same pool can authenticate a repaired finite row again. A later query outage cannot resurrect the
forgotten token; the existing query-error fallback for unrelated cached sessions remains unchanged.
`/auth/me` still returns HTTP 200 with `authenticated: false` and three null fields; guarded routes
still return their existing 401. These reads issue no new Cookie. SQL microsecond precision and
native response/cache nanoseconds remain distinct. This is not distributed revocation, a new storage
error API, prepared-source migration or evidence that a malformed persistent token has been logged out.

The [C1-H source adapter](collaboration-password-change.md), included in 0.4.7, separately supports atomic
self-service password change and all-session revocation with current Session/password/TOTP checks.
It is not wired to the live endpoint described above, does not restore retired identity permissions,
and must not share activated source tables with the legacy live writer.

[C1-I bootstrap](collaboration-bootstrap.md) is explicit trusted-operator code for a fresh namespace,
not an unauthenticated setup endpoint or first-registration claim. It rejects existing/partially installed
schemas, commits initial identity/grants/audits together, and issues no Session. Lost acknowledgement
requires reconciliation, not deleting data or automatically creating a replacement manager.

The separate [C1-J local CLI](collaboration-provisioning.md) restricts endpoints to Unix sockets or
literal loopback, ignores ambient database/runtime settings, and requires private owned inputs plus
an explicit reviewed target digest. TOTP is written only after confirmed commit into an exclusively
reserved private file, never the console. Database commit and file delivery are not atomic: failure
can leave a committed account with missing/partial enrollment material. Preserve evidence and reconcile;
catalog-only `inspect` is neither a healthy-authority check nor a secret recovery or replay mechanism.

[C1-K reconciliation](collaboration-reconciliation.md) reads source/registry/full audit histories in
one bounded read-only snapshot. It rejects filtered/incompatible layouts and reports aggregate counts,
not credentials, token digests or individual identities. A consistent snapshot can precede an in-flight
commit; it neither proves an uncertain command's outcome nor authorizes reinitialization, secret
recovery or protected actions. Existing authorization still needs fresh Session checks and row locks.

The [durable Session-source follow-up](collaboration-auth-source.md), included in 0.5.1, pins namespace and
auth-table identity for login, validation and logout, including login's password-worker gap and
post-write path drift. Only one effective private schema and unfiltered permanent source tables are
accepted; no registry, migration or live authentication switch is implied. This prevents an empty
shadow read from falsely confirming logout, but is not public-issuer readiness.

The later Unreleased Session-time slice uses owned UTC for `DurableSession`, pending login expiry,
fresh database time, cleanup's expiry/creation snapshots and equivalent MAX guards. The original
`clock_timestamp()` plus twelve-hour issuance and post-wait expiry checks are unchanged; this is
not a native Session clock; that Session-only slice left prepared OTP's Chrono samples/callbacks unchanged.
Selected bad expiry remains `InvalidRecord`: the platform Session-status GET returns private
503 `service_unavailable`/`unconfirmed`, without a new or cleared Cookie, not live false/401.
It neither repairs nor deletes the row; trusted manual repair can recover on the same pool. Successful
status still exposes only `schema_version`/`authenticated`, never expiry. Cleanup keeps one fresh
cutoff, the 128-row cap, whole-batch validation, exact RETURNING snapshots and reinsertion checks;
SQL finite/MAX slots, standard `Instant` budgets and OTP-consumption policy remain unchanged.
This supplies no schema conversion, cache fallback, complete Chrono removal or deployed acceptance.

The separate Unreleased prepared-OTP slice now uses owned supplied values, native samples and
test-only callbacks. It preserves negative floor-second rejection even for raw leap fractions,
the 30-second/±1 window and exact pending watermark/credential binding. Login/rotation keep all
three fresh samples and the final recheck immediately before COMMIT; independent database Session
time and standard `Instant` budgets do not change. No new clock input, schema, recovery, public issuer,
live-auth cutover or guarantee against clock rollback/uncertain commit is introduced.

Prepared registration, login, password rotation and bootstrap now share a process-local gate of four
dispatched password jobs and twenty admitted jobs in total. A blocking job retains its capacity after
caller cancellation/timeout until it actually finishes; work waiting for a slot stays inside the
caller's existing deadline. Separately, prepared account reads and pre-admission verification enforce
the existing Argon2id v19/m19456/t2/p1/32-byte profile, including bounded PHC text, decoded salt and
rejection of duplicate/unknown parameters. Other profiles return `InvalidRecord`, without credential
rewrites or implicit Session revocation. This does not limit old live AuthService work, other processes,
wall-clock time or process RSS, and does not kill running computation. Timing enumeration
and ingress/session limits remain gates before untrusted Session issuance.

The 2026-10-07 login follow-up included in 0.5.2 gives a genuinely missing account the same supported password
profile through one synthetic verification on the shared gate, after source-pin rechecks and confirmed
commit of the lookup transaction. It never substitutes for corrupt credentials or a source/database
error. Login still separately requires the original real account, so matching the public synthetic
record or registering that name during verification cannot issue a Session or consume an OTP.
Input and attempt limits remain earlier checks, and dispatched work retains its permits on cancellation.
This removes the missing-account KDF shortcut, not every timing difference or enumeration channel;
there is no constant-time promise, new public issuer, live-auth switch or schema change.

Prepared login and rotation also recheck OTP freshness behind the writer fence and after the last
SQL wait before requesting commit. Expiry at that point rejects issuance or rolls back rotation.
The schema-2 follow-up also consumes a monotonic per-account counter in the same transaction as
Session issuance or password replacement/revocation. Current full credentials and the old watermark
guard the update; post-write checks and a bound exact-counter recheck precede COMMIT. Independent
sources cannot both commit the same step. Password changes preserve consumption; re-login needs a
later OTP. Collision handling rejects any matching consumed counter, not all future appearances of
the same six digits. Pure proposals alone are not durable state or account authority.

Only fresh explicit installation/bootstrap creates schema 2; existing schema 1 is rejected unchanged.
There is no counter reset, secret recovery, automatic migration or live AuthService switch. A lost
COMMIT reply may leave consumption committed without delivering a token: do not assume rollback or
reset state to retry. This is neither freshness at acknowledgement nor protection against every clock
rollback. Version fencing applies to cooperating prepared writers, not legacy or privileged SQL
writers; they must remain isolated. See [the full OTP contract](collaboration-auth-source.md).

The explicit `prune_expired_sessions` maintenance included in 0.5.2 selects at most 128 expired rows under the
source writer fence and one fresh database cutoff. It validates the complete batch before deletion,
compares returned full rows and confirms all selected digests are absent in the original pinned source,
including attempted reinsertion with future expiry. SQL rejects selected candidates' infinite or
out-of-range timestamps before decoding on this maintenance path. Corrupt/orphaned candidates fail
rather than being repaired. Only a confirmed commit returns the batch count; an empty or partial count
is not proof of global emptiness or a bound on Session storage. Cancellation or lost acknowledgement is not rollback
evidence. The primitive reads no credentials/OTP state and its explicit mutations target only Sessions;
these checks do not audit arbitrary trigger effects throughout the database. There is no automatic
schedule, CLI/HTTP entry or login/read cleanup side effect. Active-Session quotas and maintenance
admission/recovery remain separate policies; see [the cleanup contract](collaboration-auth-source.md).

The 2026-10-07 Session-expiry follow-up included in 0.5.2 rejects infinite and out-of-range `expires_at` values
inside SQL before the shared prepared Session reader decodes them. Validation, login writeback and its
calling guards receive `InvalidRecord`, not a panic or silent absence; normal finite expiry remains
unchanged. Read-only reconciliation keeps the range/expiry comparison in SQL, fetches only an expiry
boolean and returns `InvalidSource` for bad values, without exposing raw expiry. Registry timestamps
were outside that stage and are covered by the separate follow-up below. It changes no
dependency, live issuer, schema or public API; see [the Session contract](collaboration-auth-source.md).

The subsequent 2026-10-07 [registry guard](collaboration-reconciliation.md), also included in 0.5.2, checks stored
retirement and both identity/policy audit times in SQL before decoding. Legitimate NULL retirement
remains valid, while an independent validity flag rejects corrupt non-null retirement; mandatory audit
times cannot become missing receipts. Head/history/replay/append-readback and reconciliation paths
retain explicit errors rather than panic, skip or repair records. This changes no age/order rule,
dependency, schema or live authorization boundary and is not blanket timestamp-safety assurance.

### Browser diagnostic boundary

Browser inline compiler caches and pending checks belong to one editor mount and exact Engine/target/
source/header context, not a process-global pool. Leaving/re-entering the editor discards that cache;
cancelled callbacks cannot publish stale diagnostics. This does not observe cookies changed in another
tab, revoke sessions, erase saved drafts or create an authorization boundary. Diagnostic requests reject
redirects and request no-store; queue/lease ownership is still enforced by Engine. Timeouts and best-effort
job cancellation do not prove server-side rollback. See [bug hunt 03](functional-network-bug-hunt-03.md).

Semantic providers also reject foreign/disposed models and have editor-owned requests/cache; manual
header checks cancel on source or context changes. Completion and selected-header reads have ten-second
whole-request limits; manual checks use the local 20-second limit. All three request paths reject redirects
and request no-store. A failed metadata refresh displays the last successful list explicitly, never a
claim that no headers are selected. Client context revisions only invalidate UI work: Engine still chooses
the session owner and current headers, and teachers retain exclusive header mutation authority. There is
no atomic header snapshot, cross-tab revocation detection, remote completion or automatic execution added.
See [bug hunt 04](functional-network-bug-hunt-04.md).

### Browser runtime boundary

Manual run/detach requests include credentials, request no-store and reject redirects. A local admission
guard prevents concurrent dispatch from one controller; it is not cross-tab idempotency. Navigation aborts
browser waiting; editing hides old results, and neither action unloads an already dispatched program.
The 330-second mutation and 20-second inventory limits are active-browser waiting bounds, not proof of
server rollback. Uncertain results require review and never trigger an automatic retry or detach.
Only explicit `clean: true` confirms cleanup; a failed/malformed inventory is not empty success, and stale
inventory disables cleanup controls until refreshed. Engine still enforces session ownership, CSRF and
Runner authorization. The explicit `pin_path: null` bulk action retains its existing current-account scope,
including attachments added before execution, as disclosed in its typed confirmation; it is not a frozen
server snapshot. No new session-revocation detection or kernel inspection is added. See
[bug hunt 05](functional-network-bug-hunt-05.md).

Breakpoint session/line filtering, strict trace-marker parsing and model-owned highlights prevent stale
or malformed observations from being attributed to the current draft. They do not authenticate a kernel
producer: session markers in a shared trace log are not secrets or a tenant boundary. Only the Engine's
session/Origin checks and owner-scoped event subscription confer access. Event recovery snapshot reads
also request no-store and reject redirects; malformed frames retain a possible-gap notice, not a claim
of complete recovery. No new revocation, replay guarantee or automatic kernel action is added. See
[bug hunt 06](functional-network-bug-hunt-06.md).

### Event history and acknowledgement boundary

Event export/deletion and unread/acknowledgement requests retain credentials, request no-store and reject
redirects. Browser waiting is bounded to 20 seconds for export/deletion and ten seconds for unread state;
navigation cancellation is not server rollback. Failed or malformed deletion/acknowledgement responses
are never treated as success, and mutations are not automatically retried after failure. The unchanged
mark-read endpoint covers ALL events for the session owner, including rows outside the current filters
or 200-row view; the UI explicitly discloses this. It is not a per-record or durable acknowledgement.
MIME/filename checks prevent accidental wrong-format downloads, not spreadsheet formula sanitization,
archive authenticity, complete event replay or a new payload byte budget. See [bug hunt 07](functional-network-bug-hunt-07.md).

Engine event mutations now wait for earlier queued writes and retain per-owner admission through admitted
SQL work and cache publication. This closes local ordering/cancellation races without changing session,
CSRF or teacher authority. The private replacement helper rejects foreign-owner records. Queue overflow
and storage deadlines warn and latch volatile fallback; successful read/deletion HTTP responses still do
not promise durable revocation of events across restart or other processes. Do not use this stream as an
exactly-once security audit log. Transactions protect settings/trim and replacement, not the whole
publication/HTTP/recovery lifecycle. See [bug hunt 08](functional-network-bug-hunt-08.md).

### Learning data boundary

Learning record reads fail visibly on corrupt/unreadable storage instead of showing an empty classroom.
Successful learning projections and their storage errors are no-store. New local learning directories
and snapshots use Unix 0700/0600 and exclusive random temporary files with failure cleanup. Keep existing
data-directory ownership and parent permissions restricted; old directories are not automatically chmodded,
and this does not provide crash recovery or hostile-parent path protection. See [learning storage](learning-storage.md).

### Classroom connection boundary

Classroom onboarding uses a separate [discovery/invitation boundary](classroom-connection.md).
Discovery labels and IDs are not certificates; verify the exact HTTPS teacher origin independently.
Never send the shared Agent bootstrap token to students. Invitations are opt-in, short-lived,
name-bound and atomically single-use, with no automatic login or teacher promotion. Compatibility
checks the join protocol and required capabilities, not merely matching product patch numbers.
SSH management stays in the native operator CLI with strict host checking and explicit target review;
it cannot be triggered by a student invitation or discovered command. Neither entry changes kernel
isolation or listener exposure, or removes the need for trusted ingress and per-student isolation.

### Runner Agent credential boundary

The separate Unreleased signature clock replacement keeps the two original native floor-second
samples, raw timestamp HMAC text, strict symmetric freshness and inclusive observed-nonce retention.
HMAC still precedes nonce mutation, replay precedes capacity, and client preflight/body/header ordering
is unchanged. No new time input, recovery, authority or transport relaxation is introduced.
Since 0.7.4, only compatibility tests require Chrono and its SQLx codec.

Unreleased job DTO/queue/executor owned time retains the eight queue and two executor clock sites,
inclusive owned-queue age, strict lease deadline, signed completion retention and truncated signed
millisecond admission. It does not change HMAC/replay clocks, lease/owner checks, compile-only limits
or add public clock inputs, SQL, retries, generic scheduling or isolation; [scope](runner-agent.md#unreleased-remote-job-time).

Remote Agent registration is disabled by default. Enabling it requires a secret
`CYANREX_RUNNER_AGENT_TOKEN` of at least 32 characters. Keep the endpoints on a private management
network or behind TLS and source restrictions; never place the token in frontend code, logs, or a
repository. Rotate it when a node is lost or compromised.

The pre-shared Bearer token is accepted only for registration. Registration returns a distinct
256-bit Agent credential once with `Cache-Control: no-store`; re-registering the ID rotates it.
Heartbeat and job endpoints require HMAC-SHA256 over method, path, Agent ID, Unix timestamp, nonce,
and body hash. The timestamp has a bounded freshness window and each nonce is accepted once.

The Unreleased Agent registry time migration preserves serde/flatten inputs, the original five
native clock sites, full TTL/retention spans and capacity/credential rules. Offline still means strictly
past heartbeat expiry; retention still compares signed age, including future last-seen values.
Registry time is not signature freshness or a job execution lease. Their clocks and nonce checks
remain separate; no public clock input, SQL path, new authority or deployment acceptance is added.

A holder of the bootstrap token can still re-register and impersonate an Agent ID, so it remains a
high-value secret. Jobs have per-claim lease tokens, deadlines, cancellation acknowledgement, and
size-limited results. The editor's local compiler remains the default; explicitly selected remote
checks carry source to a capability-matched Agent but never load or return the object. The public
backend inventory omits labels and kernel details, remote jobs are bound to the authenticated user,
and each user is limited to two active checks. `/ebpf/run` remains local. Signed transport proves
which registered credential sent a result; it does not prove that compilation was honest. Consider
mutual TLS, node-bound keys, and attestation across a stronger trust boundary.

Lost leases observed before execution are discarded rather than executed or acknowledged as cancelled;
the polling loop remains available for later jobs. This does not interrupt compilation already in progress.
Unclaimed user checks expire after a 35-second wait on the next queue access, releasing source and user
quota; staff-managed unowned jobs keep their explicit cancellation policy. Response buffering rejects
more than 640 KiB while streaming, even without a declared length, before reading the whole response.

The bundled standalone Agent fails closed on non-loopback plain HTTP unless an explicit insecure-lab
override is set. It disables HTTP redirects and environment proxies, caps response bodies, and can
read the bootstrap secret from a mounted file. Compile mode is opt-in and rejected for
`shared_kernel`; it invokes only an absolute Clang path with fixed arguments, clears the environment,
uses private disposable workspaces, bounds process resources and captured output, and deletes the
object after hashing it. Source preflight also rejects non-literal or path-escaping include forms.
Run the Agent unprivileged without host PID mode, kernel mounts, Docker socket, or Linux
capabilities. Clang processes untrusted input, so retain a container or VM boundary.

The optional managed Compose profile applies that baseline automatically: numeric unprivileged UID,
read-only root filesystem, no published ports, all capabilities dropped, `no-new-privileges`, a
`noexec` temporary workspace, and PID/CPU/memory caps. Its manager writes the bootstrap value to a
mode-0600 host file mounted as a Docker Secret and never prints it. The profile remains disabled
until the teacher explicitly starts it. A dedicated internal network permits Engine control
traffic but blocks direct access to the default database/frontend network and external networks.

## Recommended Isolation

For multiple students submitting their own code, the chosen next-stage target is an unprivileged
teaching control service plus an exclusive Linux VM per active student. Desktops may host these VMs;
centralized execution hardware is optional. This target is not yet implemented. See
[Linux Desktop and LAN Classroom Isolation](classroom-isolation.md) for ownership, recovery, and the
limits of trusting results from student-administered machines. Do not enable remote loading by simply
giving the current compile-only Agent elevated privileges.

### Personal Computer

One instance per student. Windows users should use WSL2, Linux users choose native Linux or Docker. This is preferred.

### Remote Personal VM

One VM per student, accessed via SSH tunnel. A VM can be fully destroyed after class.

### Centralized Server

Do not share one Engine among multiple untrusted students. If resources are limited, isolate with VMs/microVMs,
independent lab nodes, and limit network, CPU, memory, and lifetime per node.

## Prohibited Operations

- Do not set `CYANREX_BIND_ADDRESS` to `0.0.0.0` and expose directly to public internet.
- Do not commit or share `docker/.env`.
- Do not mount Docker socket into Engine.
- Do not disable auth or treat public registration as classroom isolation.
- Do not allow unknown source programs from students.
- Do not run production workloads on the same trust boundary as teaching Engine.
- Do not treat verifier as a full malware sandbox.

## Remote Access

Prefer SSH tunnel:

```bash
ssh -L 3000:127.0.0.1:3000 \
    -L 8080:127.0.0.1:8080 \
    USER@SERVER
```

Long-running services should use TLS reverse proxy, source restrictions, and host firewall, and set
`CYANREX_SECURE_COOKIES=true`. Enable Secure Cookie only when browser access is HTTPS.

Current Compose uses `CYANREX_BIND_ADDRESS` for the published database, Engine, and frontend ports.
Changing it to a LAN address exposes all three, not just the browser entrance. Keep internal ports
private and verify listener/firewall behavior; dedicated classroom ingress configuration is pending.

### Optional persistence warning tuning

The following variables are optional and only affect diagnostics tuning for high-throughput event classes:

- `CYANREX_EVENT_PERSIST_QUEUE_WARNING_ENABLED` (default: `true`)
- `CYANREX_EVENT_PERSIST_QUEUE_WARNING_RATIO_PCT` (default: `80`)
- `CYANREX_EVENT_PERSIST_QUEUE_CLEAR_RATIO_PCT` (default: `40`)
- `CYANREX_EVENT_PERSIST_QUEUE_WARNING_INTERVAL_MS` (default: `10000`)

## Pre/Post-Class Checklist

Before class:

- Update dependencies and run `npm audit`, `cargo audit`.
- Verify random secrets and loopback binding.
- Snapshot or backup lab VMs.
- Run through all labs in dry-run mode.
- Ensure host is not running sensitive production workloads.

After class:

- Detach all eBPF attachments.
- Stop the lab stack.
- Clean temporary accounts/credentials.
- Check for stale files under bpffs.
- Prefer destroying and recreating VMs in shared environments instead of reusing unknown states.

## Dependency Audit Policy

- Unreleased frontend dependency floors are Next.js 15.5.29, DOMPurify 3.5.0, sharp 0.35.5 and source-map-js 1.2.2.
  The 2026-10-23 follow-up CI audit reports two affected packages, Next.js and DOMPurify.
  Next.js 15.5.28 addresses [SVG image optimization](https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw)
  and [Server Actions denial of service](https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r);
  the existing sharp 0.35.5 floor is retained. DOMPurify 3.4.17 addresses
  [shadow-root template expressions](https://github.com/cure53/DOMPurify/security/advisories/GHSA-cg2g-xh64-v4q7),
  [detached parent/sibling hooks](https://github.com/cure53/DOMPurify/security/advisories/GHSA-mrv2-3pqr-j5jr)
  and [XHTML SMIL attributes](https://github.com/cure53/DOMPurify/security/advisories/GHSA-c6gr-qvv4-5v3f).
  Audit severities may differ between npm and maintainer records; no threshold or exception is changed.
  The 2026-10-08 Unreleased gate found one moderate dependency finding in Next.js 15.5.24, covering
  the upstream [SSG/ISR page cache poisoning](https://github.com/vercel/next.js/security/advisories/GHSA-4jqv-mc3x-m676)
  and [catch-all route cache poisoning](https://github.com/vercel/next.js/security/advisories/GHSA-mcj8-r9mp-w47p)
  advisories; the Next.js floor is raised to the patched 15.5.27 release, included in source version 0.5.4.
  This dependency finding and patch do not establish that a deployment was exploitable, that deployed
  instances have been updated,
  or that deployment-specific exploit regression testing has passed.
  The Next.js/sharp floors retain fixes for the upstream
  [Windows server](https://github.com/vercel/next.js/security/advisories/GHSA-p293-qw3h-jr36),
  [AVIF optimization](https://github.com/vercel/next.js/security/advisories/GHSA-2xp9-vwfh-vxw4) and
  [sharp/libheif](https://github.com/lovell/sharp/security/advisories/GHSA-rgj7-g3m4-5g8c) advisories.
  The sharp update also addresses the [bundled librsvg issue](https://github.com/advisories/GHSA-wq5f-xc86-pv6w),
  and source-map-js addresses [indexed-map amplification](https://github.com/advisories/GHSA-68fv-2mgg-jv7q).
  Offline checks require the supported Next.js 15.x minimum and patched DOMPurify/sharp/source-map-js
  overrides and all locked copies,
  including cross-platform sharp 0.35.5/libvips 1.3.4 packages; live audit remains a separate check.
  Rebuild and redeploy to apply updated dependencies; editing the lockfile does not update a running
  container. A custom global libheif must also be at least 1.23.2; an npm audit is not host-library acceptance.
  The published 0.5.2 check on 2026-10-07 retained one low DOMPurify finding and no moderate/high/critical
  findings; that historical result is unchanged. The later 0.5.3 DOMPurify follow-up's fresh production
  audit reports zero findings in every severity category. Neither result proves all dependencies or deployed
  libraries safe, and the audit does not inventory vendor code embedded inside generated assets.
- We run `cargo audit` for Rust backend dependencies and track accepted exceptions in
  `scripts/security-audit-exceptions.json`.
- The Unreleased dependency floors are rustls 0.23.46 and quinn-proto 0.11.18. They address the
  0.6.3 CI findings RUSTSEC-2026-0346 through 0349 (rustls) and 0338 through 0342 (quinn-proto),
  while retaining the [TLS handshake fix](https://rustsec.org/advisories/RUSTSEC-2026-0285.html).
  The [quinn-proto 0.11.18 floor](https://rustsec.org/advisories/RUSTSEC-2026-0338.html) is necessary;
  0.11.17 does not fix all five findings. QUIC is not enabled by the current reqwest features, but its
  optional locked dependencies are still audited. No audit exception or TLS policy relaxation is added.
  A fresh audit also requires [rustls-webpki 0.103.16](https://rustsec.org/advisories/RUSTSEC-2026-0382.html)
  and [webpki-roots 1.0.10](https://rustsec.org/advisories/RUSTSEC-2026-0381.html) to reject distrusted
  emSign certificate paths and remove the affected bundled root.
  Rebuild and redeploy Engine, platform host and Runner Agent binaries/images; changing the lockfile
  alone does not patch a running process or published 0.6.3 artifacts. Offline preflight checks these
  known version floors; live audit checks for additional advisories.
- There are currently no accepted advisory exceptions. The former `rsa`/`sqlx-mysql` dependency
  chain is no longer in the lockfile.
- The post-0.6.9 CI follow-up requires [url 2.5.9](https://rustsec.org/advisories/RUSTSEC-2026-0592.html)
  for the nested `blob:` origin stack-overflow fix, together with its required `form_urlencoded` 1.2.3.
  The offline floor complements live audit; it neither changes URL admission/TLS policy nor patches
  existing 0.6.9 artifacts or running deployments. No advisory exception is added.
- The subsequent compatible dependency follow-up selects Tokio 1.53.3 for
  [AsyncFd I/O safety](https://rustsec.org/advisories/RUSTSEC-2026-0386.html) and rustix 1.1.6 for
  [zero-length xattr buffer initialization](https://rustsec.org/advisories/RUSTSEC-2026-0486.html),
  together with [xattr 1.7.0](https://github.com/Stebalien/xattr/releases/tag/v1.7.0) to adapt to the
  corrected rustix query behavior. It also replaces yanked chacha20 0.10.1 with 0.10.2 and
  pin-project-lite 0.2.17 with 0.2.19. These are not presumed harmless withdrawals:
  [RustCrypto's fix](https://github.com/RustCrypto/stream-ciphers/pull/580) removes an SSE4.1 intrinsic
  incorrectly used in the SSE2 RNG/legacy backend, and [pin-project-lite's release](https://github.com/taiki-e/pin-project-lite/releases/tag/v0.2.19)
  rejects macro combinations that can violate the pinned drop guarantee or bypass checks.
  The chacha20 chain is optional locked reqwest HTTP/3/Quinn metadata; current reqwest features still
  do not enable HTTP/3. No audit exception, feature expansion, version or tag change is introduced.
  Rebuild and redeploy affected binaries/images; lockfile changes do not patch existing artifacts or
  running deployments. This description does not claim that a fresh audit or quality gate has passed.
- The post-0.7.4 CI fix raises the `serde_json` minimum to 1.0.157 to cover
  [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html),
  [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) and
  [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html).
  The lockfile also replaces withdrawn `serde`, `serde_core` and `serde_derive` 1.0.229 with
  1.0.230. Existing 0.7.4 artifacts retain their original dependencies. Use a new build for these fixes.
- The [Chrono unmaintained notice](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) remains
  unresolved: all versions are affected and no patched release exists. The compatible updates above
  neither migrate its stored/wire/SQL timestamp contracts nor suppress this notice. A separately
  reviewed migration is required; a dependency warning is not dismissed because it is informational.
  [Proposal #5](https://github.com/Team-silvortex/cyanrex-lab/issues/5) now tracks that migration.
  Its synthetic compatibility corpus freezes old JSON, extended years, leap-second representation,
  ordering/arithmetic and the three release timestamp grammars before public type replacement.
  The `engine/src/timestamp.rs` boundary uses exact `time 0.3.55` with `large-dates` (Rust 1.88+)
  for checked calendar components, retaining separate leap parts, raw ordering and AutoSi output.
  Separate wire/FromStr/serde, strict RFC3339, release-UTC and archive parsers preserve their old
  acceptance rules; `TimestampParseError` retains no input. The bounded `TimestampSpan` uses
  `time::SignedDuration` and preserves checked arithmetic, including the old non-invertible leap
  behavior. Value equality/order must not be inferred from a flattened epoch count or zero difference.
  Release archive/metadata readers and evidence validation now consume the owned parsers, keeping
  the original full lexical gates and contextual error labels. Checked `TryFrom<SystemTime>` preserves
  pre-epoch nanoseconds; the separate native `now()` retains old pre-epoch/out-of-range rejection.
  It samples the nonmonotonic wall clock once, without adjustment, fallback or a public override.
  Release evidence now uses it with exactly three truncated fractional digits; AutoSi JSON is unchanged.
  Extended years remain format-capable but are still refused by the evidence reader's lexical gate.
  Release sources no longer call Chrono. The first persisted-model cutover changes public Rust
  `UserScript.created_at` and `updated_at` from Chrono values to `UtcTimestamp`, and its save clock
  uses the native boundary. Successful HTTP JSON/SDK timestamp strings retain the old contract;
  this is not Rust source-type compatibility. Cold legacy JSON reads preserve the exact snapshot
  bytes; corrupt timestamps still block local save/delete and cache publication until repaired.
  Local snapshot owner checks remain unchanged. Remaining model/authorization migration is separate.
  A separate checked SQLx TIMESTAMPTZ codec pins built-in scalar/array OIDs with strict type checks,
  without search-path name lookup or SQLx soft equality. It rejects wrong byte widths, infinity and
  out-of-range values with fixed input-free errors, preserving signed PG-epoch-relative truncation.
  SQL microseconds still fold leap claims; binary supports the finite legacy boundaries, while text
  retains old BC/unsigned-extended-year rejection and is not the wire grammar. Nullable corruption
  remains an error, not NULL. Existing SQL projection/validity guards stay in place before decoding.
  ScriptStore now consumes this codec for its two stored time fields: BC/offset values normalize
  as before, and SQL microseconds fold raw leap claims. Save returns sampled nanoseconds, while a
  cold SQL reload reflects the old PG-epoch-relative microsecond quantization; equality is not promised.
  `list_for_user` now returns `Result<Vec<UserScript>, ScriptListError>`, a Rust source API change.
  Rust callers should use checked `UtcTimestamp::parse_wire`/`from_unix_parts` constructors and
  `unix_seconds`/`subsec_nanoseconds` accessors, and handle the list Result rather than defaulting errors.
  If any selected SQL row cannot be decoded, the whole list returns fixed HTTP 503
  `{"error":"script storage unavailable"}`: no panic, partial list, local fallback or DB-disable latch.
  This applies only to row decoding; existing schema/query-error fallback is retained, as are empty
  results for invalid usernames and the old local read-error behavior. It is not general SQL hardening.
  `ArtifactRevision.created_at` also changes from `DateTime<Utc>` to `UtcTimestamp`, with the native
  create/revise clock. Rust callers use the checked constructors/accessors above; successful JSON
  retains its old string contract. Artifact revision and outbox snapshots are TEXT JSON, not
  TIMESTAMPTZ: reads accept the old lexical forms without rewriting stored text, retaining full
  nanoseconds and raw leap claims rather than script SQL quantization/folding. Full revision/event
  value equality, mismatch rejection, 16 KiB decoding bounds, owner/reference/digest checks and private
  file/root validation remain. Equivalent offset spellings do not invent a mismatch; flattened epoch
  equality never substitutes for raw leap-value equality. No schema, Session authority, namespace/OID
  checks, Task/Review types or authentication clocks are switched by this Artifact slice.
  A separate Review slice changes only `ReviewRecord.created_at` and its create/revise clocks to
  `UtcTimestamp`, another Rust source-type change using the same checked constructors/accessors.
  JSON decoding retains old lexical forms and successful output keeps AutoSi; revision/outbox TEXT
  JSON preserves full nanoseconds and raw leap claims without read-time rewriting or the TIMESTAMPTZ codec. Exact
  history/supersedes, fixed-subject checks and whole record/event value equality remain; creation time
  adds no chronology, freshness or approval rule. The 64 KiB bounds, namespace/OID pins, reviewer and
  evidence checks and current-Session transaction/commit boundary are unchanged. Bad persisted-time
  rejection adds no rewrite/repair; existing cancellation and uncertain-commit semantics remain.
  This does not turn recorded opinions into current approval or Task acceptance, change Task/auth
  time types, install a schema, authorize new evidence access or remove Chrono.
  The later Task slice changes `TaskSnapshot.created_at`/`updated_at`, content-index service/wire
  projection and Task-bound publication's map-only expected DTO to `UtcTimestamp`. The six existing
  create/transition/replacement clock samples stay in place. Schema 2/3 head/outbox TEXT JSON retains
  full nanoseconds/raw leaps without read-time rewriting, SQL quantization or a created-before-updated
  rule. Full expected/head/event equality, duplicate/required-field and MapOnly checks, UUID pagination
  with strict lookahead, bounds, schema/owner pins, exact old/new Artifact checks and final current-Session
  authorization remain. Invalid persisted times fail closed, not as filtered/partial pages or fallback;
  uncertain outcomes still authorize no retry. This does not change authentication clocks or schemas.
  A separate prepared `EventEnvelope` slice changes only `occurred_at` to `Option<UtcTimestamp>`
  and required `recorded_at` to `UtcTimestamp`. Omitted/null occurrence remains `None`, emitted as
  null; recording time never defaults to now. Old JSON grammar, full nanoseconds/raw leaps and
  whole-value equality remain, without chronology/freshness rules or a clock sample. These generic
  values add no database/SQL codec, persisted rewrite, resource-outbox connection, EventBus conversion,
  dispatcher or online-service authority. Existing telemetry, authentication clocks and their storage
  remain separate; decoding an envelope is still not authenticated or durable audit evidence.
  The policy-audit slice changes public `LegacyPolicyAuditEntry.recorded_at` and all six policy
  range bindings to the owned SQL boundary, preserving finite/max projection before decoding and
  mandatory-time `InvalidRecord`/reconciliation `PolicyHistoryMismatch` errors. TIMESTAMPTZ,
  database `DEFAULT NOW()` and microseconds remain; unlike resource JSON this is no raw-leap/nanosecond
  storage promise. Sequence/state history, digest/replay and current-manager/final-Session checks are
  unchanged. It adds no application clock, new age/order rule, schema rewrite or fallback; identity
  audit, retirement and authentication remain separate, not an incidental authorization cutover.
  The independent identity-audit slice changes only `LegacyIdentityAuditEntry.recorded_at` and its
  six range bindings to owned SQL time, retaining mandatory `InvalidRecord`/`IdentityHistoryMismatch`
  rejection, database `DEFAULT NOW()` and microseconds. That recorded-time-only slice left retirement
  and before/after JSON separate; their validity, state/digest and incarnation checks do not change.
  Current-manager replay, last-manager and final Session transaction/commit gates remain intact.
  Historical receipts authorize neither reactivation nor account deletion; there is no new native
  sample, chronology rule, schema, fallback or authentication-time migration.
  The retirement slice then changes nullable `StoredLegacyIdentity.retired_at` and its two range
  bindings to owned time. Missing/null JSON remains None and emits null; JSONB snapshot strings keep
  legacy parsing/AutoSi, nanoseconds and raw leap-value equality while SQL remains microsecond-based.
  CASE/`valid_retired_at` still prevents corrupt non-null values from appearing active. The writer
  keeps its original single database `statement_timestamp()` sample, and repeated retirement keeps
  the old value. Finite trigger changes to the intended retirement remain readback failures, not
  adopted state; history, incarnation, current-manager and final Session/commit checks are unchanged.
  No native sample, stored rewrite, new age/order rule, fallback or authentication-time cutover is added.
  The read-only reconciliation slice changes public `AuthorityReconciliation.observed_at`, the
  existing `clock_timestamp()` result and source cutoff/maximum bindings to owned time. Its one
  sample stays in the namespace-check query within READ ONLY REPEATABLE READ. Session expiry remains
  a guarded SQL boolean, not a fetched raw timestamp; invalid results remain `InvalidSource`.
  The aggregate report stays Serialize-only with compatible output, not a new input parser or
  authorization receipt. Namespace/schema, budgets, history and current-manager checks remain;
  there is no live Session/OTP/shared-clock or final-check cutover, stored write or new clock policy.
  The independent environment slice changes `EnvironmentReport.generated_at` and its native clock
  to owned time, sampling once only after the original asynchronous diagnostics, ordered checks and
  `overall_ok`. The five-field report remains Serialize-only and the helper returns it directly as JSON;
  Rust source callers use the checked constructors/accessors above, not a new report-input contract.
  Constructed nanosecond/raw-leap values do not mean the native clock invents leaps. Isolated command
  fixtures and actual time brackets are not kernel/eBPF acceptance, monotonicity or authorization.
  This adds no SQL/schema/storage path or Session/OTP/shared-clock/final-check cutover.
  A later Unreleased slice changes only `TeacherLearningOverview.generated_at` and its one native
  sample after aggregation/student sorting. The four-key report remains Serialize-only with
  compatible JSON; nested attempt/progress/activity/feedback time types and min/max rules remain.
  Loading still succeeds before aggregation, and the HTTP layer still filters current Student
  roles and recomputes their count after the report is generated. Constructed timestamp values,
  aggregate time brackets and cold-file/staff HTTP checks do not grant authority or prove lab/kernel
  readiness. This report time has no SQL column/bind/decoder and changes no storage-error API,
  Session/OTP/shared authorization clock, stored state or completed Chrono-removal status.
  A separate Learning read-decode repair guards finite/Chrono-maximum `created_at` and feedback
  times in explicit SQL projections before the old binary decoder, without filtering out bad rows
  or changing original owner/order/limit selection. Revision zero remains legitimate absence;
  nonzero-revision missing/bad feedback becomes an error rather than disappearing. Fallible decode
  reaches all five public read paths through existing Results and fixed HTTP 500/no-store, with no
  partial list, read fallback or DB-disable latch. Persisted Chrono types, both original write clocks,
  local JSON, write/fallback policies, staff/owner checks and authorization remain unchanged.
  The following feedback-only slice changes public Rust `LabTeacherFeedback.updated_at` and its
  original native save sample to `UtcTimestamp`, using the checked constructors/accessors above.
  Input/comment and checked revision validation still precede that sample; schema, SQL and local
  locks still follow it. Only CAS parameter four uses the owned SQL codec, retaining signed
  PG-epoch-relative microsecond truncation/leap folding; save returns sampled nanoseconds while
  cold SQL reads return stored microseconds. Local JSON keeps its old grammar/nanoseconds/raw
  leaps without a cold-read rewrite. Revision-zero absence, nonzero mandatory-field errors, all
  selected-read finite/Chrono-MAX guards, Result/HTTP boundaries and owner/staff/CAS rules remain.
  Attempt/progress/activity times, schema, fallback policy and authorization clocks are not migrated.
  Synthetic comparisons and disposable codec/ScriptStore/Artifact/Review/Task SQL checks are not production data
  acceptance, current-Session cutover, data migration or removal of Chrono. Source 0.7.0 includes these
  staged migrations; live authentication/OTP/Session, EventBus and remaining learning times stay separate.
- Each accepted advisory has a review deadline and must be re-evaluated before it expires.

### DOMPurify and Monaco asset hardening in 0.5.3

The 2026-10-07 follow-up raises DOMPurify to 3.4.16, the upstream fix for
[detached hook subtrees](https://github.com/cure53/DOMPurify/security/advisories/GHSA-p98j-92pf-mc4p) and
[force-removed rawtext roots](https://github.com/cure53/DOMPurify/security/advisories/GHSA-6688-9rhm-gjv2)
in `IN_PLACE` mode. This follow-up is included in source release 0.5.3, not the earlier 0.5.2 release.
The production audit threshold is unchanged, and no advisory exception is added.

Monaco 0.55.1 embeds a separate DOMPurify 3.2.7 copy in its AMD assets; changing the npm override alone
does not replace that copy. Asset synchronization checks the exact supported Monaco version, original
chunk SHA-256 and JavaScript syntax-tree shape before replacing only the vendor block with the official
DOMPurify 3.4.16 ESM implementation inside an isolated IIFE. A new content-derived chunk filename and
rewritten AMD references avoid reusing the old chunk URL. Unknown versions, digests or shapes fail the
operation instead of falling back to the old sanitizer. Only generated assets change: `node_modules`
and the Monaco package version are not modified.

Validation, copying and patch writes finish in a private temporary directory outside `public` before
replacing the generated asset directory. Preparation failures preserve existing public assets; the
final removal-and-rename publication is not an atomic transaction.

The frontend Docker recipe copies verified postinstall `public/monaco` assets from the dependency stage
after copying the checkout. Its build context excludes the host's `public/monaco`: Docker directory
copies merge, so copying fresh assets alone would not remove stale host chunks. A common source guard
checks this input boundary; it does not establish that an image was built or deployed.

Default tooling tests cover the replacement contract. Nine cases in the explicit
[browser fixture](testing-guide.md) instrument the actual generated AMD chunk to capture the sanitizer
instance used by Monaco. They check sanitization, hook-detached subtrees, rawtext-root refusal,
healthy-root identity and the real hover consumer. A tenth case uses the unmodified AMD loader and
editor entry to resolve the new chunk and language-registration graph from intercepted local files.
The fixture starts no Next or Engine service and makes no external network contact; it does not prove
an application exploit or validate a deployed frontend. Rebuild and redeploy generated assets to apply
the change; a clean dependency audit alone does not replace those steps.

### Unreleased frontend audit follow-up

The current asset contract requires DOMPurify 3.5.0 while retaining the original Monaco 0.55.1
chunk digest, syntax checks and exact reference inventory. Regeneration replaces the generated
sanitizer chunk and all AMD references together, with a new content-derived URL; changing the
override alone leaves previously generated or deployed assets unchanged. The 0.5.3 evidence above
remains historical. The explicit browser fixture additionally exercises shadow-root template
reassembly, hooks removing a parent or unvisited sibling, and XHTML SMIL attributes, with safe
content controls. These isolated sanitizer checks do not establish Next.js exploit resistance or
deployed-environment acceptance. Rebuild and redeploy the frontend to apply both package fixes.

The 2026-12-07 follow-up adopts the upstream fixes for
[nested-form template reassembly](https://github.com/cure53/DOMPurify/security/advisories/GHSA-qm7q-q8h9-jg8q)
and [orphaned-closing-tag reassembly](https://github.com/cure53/DOMPurify/security/advisories/GHSA-hrxw-jjj6-2g2j).
Both the npm copy and generated Monaco copy are updated; audit thresholds are unchanged. Two
additional browser regressions check inert math markers after repeated HTML parsing, retaining safe
formatting without loading a template engine or evaluating expressions. Earlier dated audit results
remain historical; these local checks do not assert an application exploit or deployed acceptance.

## Security Incident Response

If you suspect credential leakage or unknown programs:

1. Immediately disconnect lab node network.
2. Stop Engine.
3. Do not keep using the same password after only an in-app change.
4. Export required logs and attachment details.
5. Destroy single-use VM and rebuild.
6. Rotate DB, admin, TOTP, and SSH credentials.
7. Check host workloads for secondary impact.
