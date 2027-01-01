# Current capability network and tensor context

[简体中文](../zh-CN/current-capability-network.md) · [Machine inventory](../current-capability-network.json) · [Architecture map](architecture-map.md) · [Architecture proposal](next-architecture.md)

**2026-12-29 · Sixth review**　Both groups now use their own regular pages for [stage six](development-order.md). **The two owners can agree to quote one post while each group keeps its own membership, archives and discussion.** After local publication, the sender can check the receipt. Acceptance on two independent physical Linux machines is still pending.

**Version note.** The baseline remains v0.9.0. Version 0.9.1 includes group lookup and date comparison from two originals. Version 0.9.2 includes the group reading fix and lets readers keep a third message for context. Version 0.9.2 shipped Lese 0.5.2. Version 0.9.3 ships Lese 0.5.3. The v0.9.0 evidence still covers Lese 0.5.1. The local checks below retain their original scope and maturity scores.

[v0.9.0](https://github.com/Team-silvortex/cyanrex-lab/commit/f840f72b021540b24aaecfc43bfb9ba3fe427800) includes local draft comparison and group quotations. The **working tree** also supports exact local IDs, literal text search and returning to a passage. Readers can move between review activity and the first unread message on one share, compare two original messages and return to an unsent reply. For an explicitly named item, a reader can compare two different dates and revise one line while keeping other arrangements intact. The tables match implementations and regressions by revision for each step. There is no aggregate completion percentage.

## Follow a set of meeting minutes

| Goal | Available entry | Where to check |
|---|---|---|
| 1　Reopen offline | Open a [personal draft](editor.md#local-draft) via E120 or the [library](local-files.md) via E157 before sign-in. Prepare each bookmark and save each record separately | WK11 holds one draft and FL06 one list of references. Entries survive a moved original. The standalone HTML uses manual snapshots |
| 2　Deliver only revision 3 | [Owner delivery](editor.md#deliver-one-local-text) E101. Export one saved text in plaintext, review the destination and append to an existing private task | Keep a check file at E121. E128 reads the original receipt. Never replay a lost reply or substitute a later version. Revision 4 stays private |
| 3　Ask for review | [Enable reviews](review-http.md#invite-someone-from-a-saved-version) via E158. E062–E064 cover the chosen version, invited opinion and owner acceptance. E065–E067 track discussion and reads separately | With three sessions, revoke one reviewer while the other keeps working. Chat cannot submit an opinion. A new revision needs a new invitation |
| 4　Share a large file snapshot | [Conversation files](conversation-files.md) E159, E161, E163 and E160. Share one item. The recipient can keep an independent list | E164 private upload, E165 separate grant, E166 confirmed save, E167 manual association. Viewing the card never downloads the original |
| 5　Deliver to a group | [Work identity and groups](work-groups.md) E170–E178. Admission, speaking for a member, delivery and succession are separate. E174 starts with a local file | At E136 a confirmed nomination opens earlier archives immediately, excluding earlier posts. At E176 the previous holder leaves only after all trial reads and explicit acceptance |
| 6　Quote one post in another group | [Cross-group sharing](work-groups.md#cross-group-sharing) requires the owner's own direct post from this term (E180), a paired contact and two current owner decisions (E184–E185). Both sides recheck before release (E186) | The recipient may decline or post locally (E187). Check uncertain receipts without resending (E188). Finding the recorded ID locally (E190) sends no remote query |

```mermaid
flowchart LR
  D["Ordinary task draft"] -->|"E009 Export"| F["Plaintext file"]
  F -->|"E100 Review, import and save"| L["Personal draft"]
  L -->|"E101 Selected text"| T["Private task revision"]
  T -->|"E062 Explicit invitation"| R["Review"]
  R -->|"E063 Independent opinion"| P["Approval"]
  P -->|"E064 Owner decision"| A["Acceptance"]
  R -->|"E162 Enable files separately"| C["One card"]
  B["Local library"] -->|"E159, E161 Selection"| C
  C -->|"E164 Private upload"| U["Private original"]
  U -->|"E165 Separate grant"| G["Original access"]
  G -->|"E166 Confirm and verify"| V["Recipient copy"]
  L -->|"E174 Choose group and audience"| H["Plaintext archive"]
  I["Work identity"] -->|"E170 Join"| M["Current membership"]
  M -->|"E175 Check audience"| H
  H -->|"E136 Named trial"| S["Pending succession"]
  M -->|"E171"| Q["Local discussion"]
  Q -->|"E180 Select original"| X["One quotation"]
  N["Paired nodes FD04"] -->|"E184"| O["Two owner decisions OR09"]
  M -->|"E185"| O
  O -->|"E186 Recheck"| X
  X -->|"E187 Local publication"| Q2["Receiving group record"]
  X -->|"E188 Check receipt only"| Y["Distinct original and local IDs"]
  Y -->|"E190 Find recorded ID"| Z["Read in context UI10"]
  Q -->|"E189 Find text"| Z
  X -.->|"E182 Open"| B2["Cross-group snapshot"]
```

A quotation needs both an eligible post and bilateral consent. An offer contains identifiers, length and digest. A digest can reveal predictable short text. Approving preview, releasing the body and publishing locally are separate decisions. Withdrawal cannot recall disclosed bytes. E068 and E069 cover a separate read-only copy for the same participant.

## What changed

<!-- current-summary:start -->
| Scope | Interpretation |
|---|---|
| 103 coordinates | 56 implemented, 16 prepared, 31 planned |
| Verification | V3 0, V2 70, V1 2, V0 31, unassessed 0 |
| 194 edges | 42 connected, 67 explicit, 85 missing |
| Missing edges | 65 open, 6 separate entry, 14 protected |
| Open edges by endpoint | 3 with both implemented, 2 with at least one prepared and neither planned, 60 with at least one planned |
| 84 paths | 9 connected, 28 explicit. By first gap, 30 open, 7 separate entry, 10 protected |
| Per-step regressions on paths without gaps | Base only 32, local sample only 2, both independently 1, other revision 0, mixed revisions 0, incomplete 2 |
| Distinct coverage | 96 coordinates and 167 edges. 7 missing edges outside these paths |
<!-- current-summary:end -->

| Inventory | 2026-12-07 | 2026-12-24 | Dec 26 third | Dec 26 fourth | Dec 27 fifth | Dec 29 sixth |
|---|---:|---:|---:|---:|---:|---:|
| Coordinates | 44 | 63 | 73 | 89 | 99 | 103 |
| Directed edges | 61 | 99 | 119 | 154 | 183 | 194 |
| Representative paths | 10 | 30 | 40 | 59 | 76 | 84 |
| Missing edges | 23 | 30 | 50 | 83 | 85 | 85 |

The [0.7.2 snapshot](../capability-network-2026-12-07.json), all 70 older mappings and every fifth-review coordinate ID, edge direction and path sequence remain intact. This review adds **4 coordinates, 11 edges and 8 paths**. The 85 missing edges have changed composition.

- **One quotation.** MS06 moves from design to an entry with local regressions. OR09 covers the two owners' choices for a named contact. MS07 reconciles the original with the recorded local copy. E180 becomes explicit. E181 is a separate entry because the actual flow uses FD04 pairing and group consent. FD05 workspace grants remain planned. New E191 keeps a speaking mandate within its group.
- **Reading and writing.** UI10 finds text or a local ID within the current membership's visible posts. UI11 compares an incoming copy or interrupted save. Inspecting differences neither replaces nor saves a draft (E192–E194). Equal text can refer to different messages.
- **Verification only.** TA02, TA03, RN02, FD02, OP01, OP02 and EV01 gain matching regressions on this version. Their authority and operations scores stay unchanged. RN01 still lacks a real kernel run and FD01 lacks independent LAN discovery acceptance. Both stay at V1.

### Why some edges should stay closed

The machine inventory labels missing edges with `gap_kind`. Older inventories retain unclassified gaps. There is no overall completion percentage.

| Class | How to use it | Examples |
|---|---|---|
| Open `open` | Choose an independently falsifiable check when needed | E122 private delivery still depends on the owner Session. It does not bind a group proof. E137 plaintext trial reads cannot prove future decryption |
| Separate entry `separate` | Check the distinct entry and its conditions | E014 ordinary save versus E100 and E101 manual handoff, E083 default versus E158 opt-in, E089 native versus E166 browser, E126 workspace roster versus E170 group admission, E139 private task versus E174 local file, E181 workspace grant versus E184 paired contact |
| Protected `protected` | Retain the prohibition and test rejection | E025 private opinion, E040 discovery and identity, E048 local guidance, E113 room speech. E168 viewing a card cannot retrieve bytes, E179 speech cannot authorize a personal assistant, E183 a group credential cannot sign in to the private workspace, E191 delegated speech cannot be shared with another group |

### Which questions can be checked against existing implementations?

Classify the 65 open edges by the less ready endpoint. Separate entries and protected boundaries stay outside this comparison. Two working endpoints still need an explicit decision on whether to connect them.

| Edge | What to inspect | Outstanding decision or check |
|---|---|---|
| E053 · OP03 → WK06 | The public SDK and the private task page both exist. This edge sits outside the representative paths | Decide whether to expose owner saves or keep them private. Existing SDK operations give no evidence of a private save |
| E122 · WK12 → ID08 | Owner delivery and group credentials each have their own entry | Changing identity during a destination check must invalidate the preview. A group credential grants no workspace access |
| E182 · MS06 → FL07 | Single quotations and private snapshots each work | Verify interruption, withdrawal and restart on two physical machines first. A future card requires an independent disclosure decision. Originals need a separate grant |
| E058 · EV01 → OP02 | Writes already record business events. Delivery is still in preparation | Test interruptions, deduplication and recovery. Existing telemetry cannot confirm business event delivery |
| E092 · FD08 → MS03 | A read-only copy exists for the same participant's devices. The message center lacks an entry | Distinguish a local copy, disconnection and stale content. Foreground refresh covers only the current workspace |

**Stage six remains in product verification.** On two independent Linux machines, use synthetic notes to check local work during disconnection, unilateral withdrawal, reconnection and receipt-only recovery. Local lookup, refusals and repeated text can be checked independently today. Record single-computer processes, virtual guests, a phone browser and physical hosts separately.

### What still needs its own evidence

| Scenario | Observed scope | Still outstanding |
|---|---|---|
| Local coordination and workspace assembly | E155 and E156 reuse the [page session](../../frontend/src/features/personal/useRecordSession.ts) with independent records and unlocks. E019 and E020 check [route capacity](../../engine/tests/platform_task_text_publication_host/capacity.rs) and [workspace configuration](../../engine/src/services/auth_service/durable_source/task_workspace.rs) | A late read must stop before decoding after lock. The evidence excludes cross-page grants, power loss, distributed transactions and background delivery |
| References and originals | After restart, two of nine blocks were reused and seven fetched. Retaining plaintext progress requires opt-in. Complete transfers tested up to 4 GiB plus 19 bytes | A 20 GiB sparse file checks selection, cancellation and no eager read. The 64 GiB protocol ceiling remains untested at full scale |
| Identity and autonomy | ID08 reopens an existing credential. OR07, OR08 and WK16 track fresh terms, revocable speech and original receipts. Re-entry preserves neither prior history rights nor mandates | ID07 product entitlement, ID09 owner recovery after loss, ID10 helper recovery, ID05 general administration and OP05 scaled self-hosting |
| Members and representatives | Current groups use fixed admission rules and independently revocable speaking rights | ID06 and OR01–OR04 cover common membership, multiple affiliations, roles, charters and representation. Test AI07 personal delegation separately from MS05 independent participation |
| Custody | A nomination pauses new deliveries. Cancellation, roster change or seven-day expiry ends the trial. Previously read plaintext cannot be recalled | WK13–WK14 independent custody and decryption per revision. Retain unknown outcomes and allow permanent loss of credentials or data |
| Optional Cloud Twins | CT01–CT06 are design only. E142 self-hosting and E143–E145 Pro links both need a personal selection E140 or an organizational grant E141 | Test association, decryption, backup E146, sync E148, migration and exit separately. Organizational assets require both named authority and organizational consent |

### Lese coverage by action

**0.9.3 · 2027-01-01.** UI02 and UI06 cover six tasks in the draft editor.
FL06 has three in the local library. Both offer text review and note previews, giving seven distinct registered tasks.
Each grant covers just one task.

| Task | Result | Checks on this page |
|---|---|---|
| `prepare_draft` | A title and a blank text item | [Take over between steps and keep finished edits](../../frontend/tests/leseTaskHost.browser.mjs) |
| `revise_text` | [Append a paragraph, replace all, restore or accept a reviewed model reply](editor.md#revise-body-text-with-lese) | [Compare the editor, revision and exported draft](../../frontend/tests/leseBody.browser.mjs) |
| `assemble_text` | [A new draft containing selected texts in the chosen order](editor.md#assemble-documents-with-lese) | [Revise after a manual edit and keep the originals](../../frontend/tests/leseAssembly.browser.mjs) |
| `index_text` | Numbered file names only, with original positions for duplicates | [Interrupt before and after the write and check late replies](../../frontend/tests/leseAssemblyHandback.browser.mjs) |
| `organize_files` | [Group by type, sort by name or size and confirm a restore](local-files.md#organize-the-list-with-lese) | [Check the order, selected file, export choices and offline reopen](../../frontend/tests/leseFiles.browser.mjs) |
| `review_document` | [Locate to-dos or exact text in a preview or the selected item](editor.md#review-text-with-lese) | [Read the original passage](../../frontend/tests/leseFiles.browser.mjs) and [compare the editor selection and hand-edited download](../../frontend/tests/leseDocument.browser.mjs) |
| `prepare_review_notes` | [A plain text preview of excerpts, line numbers and a personal comment](editor.md#take-review-notes) | [Pick across pages, revisit the source, download and import into another draft](../../frontend/tests/leseNotes.browser.mjs). Download and import are separate user decisions |

Open the new item to edit by hand or separately export a model request.
[The local check](ai-agent-integration.md#verification-and-references) includes reopening a downloaded copy.
Importing that copy ends prior grants. Cross-page execution, resuming after a restart and physical devices
remain unverified for these new actions. The release evidence and scores below are unchanged.

Inspect discovery, consent, verification and takeover through the relevant D/C/V/O coordinates and edges. There is no inventory of all eligible application actions from which to compute a global percentage.

| Observation | v0.9.0 evidence | Still unverified |
|---|---|---|
| Find and authorize actions | UI02, E008 and E094 allow plan inspection before consent. The registered writes change a title and add one blank text item | UI08 general action discovery by a client without a custom adapter |
| Verify and take over | UI06 and E095 compare the page and draft model. Takeover before append or during verification preserves completed edits. A late reply cannot append twice | UI07 cross-page work, restart continuity and physical devices |
| Configure by intent | UI09 and AI07 have design evidence only | Equivalent previews in GUI and Lese, revocation of delegation and cross-product acceptance |

## Entry points and write ownership

### Teaching, local drafts and the private host

The [teaching application](../../engine/src/application.rs) retains instance-local teacher and student authority. In single-user mode the user also manages deployment as the teacher.
eBPF remains a domain example. **E099** lets a person export a lesson and open its C source and notes as text. Grades, kernel permissions and attempts stay in the original system.
The Engine still combines control and privileged Linux execution. Process limits alone provide no isolation evidence.

The [draft controller](../../frontend/src/features/tasks/useTaskDraftController.ts) keeps state in page memory.
The [catalog](task-draft-publication.md) includes meeting minutes, lessons and report summaries. Third-party JSON mappings check OS compatibility.
Preview and replacement requests need distinct grants, each replacement needs confirmation, and updates require new grants.
DM03–DM05 cover bounded conversion. DM02, the executable plugin lifecycle, remains open. Physical Android downloads and restart recovery need separate checks.

The [low-privilege host](../../engine/src/bin/cyanrex-platform/serve_loopback/mod.rs) uses selected storage and a separate Session on Linux loopback with plain HTTP or native TLS.
The [Task page](../../engine/src/bin/cyanrex-platform/session_ui/task-edit.js) needs both the UI and publication flags for fixed-slot body saving.
A confirmed Artifact POST 201 precedes a revision-checked Task PUT 200. Previously confirmed text can survive a later failure.
Show conflict, denial and unknown outcomes separately. On uncertainty, stop and inspect the original record. Never automatically resend, delete or infer a historical receipt from current content.
Native file delivery and conversation files have separate grants. A native save cannot attach an artifact automatically (E039) or invoke browser resume (E089).

### From sharing to a decision

A [delegation intent](review-delegation-intent.md) describes a target. The host explicitly composes the [review router](../../engine/src/platform_http/review/mod.rs).
It supports a fixed pair or one owner and 1–8 named reviewers. Each grant selects one person and rechecks both accounts, the revision, ordered attachments and their bytes.
Removing someone from a roster does not revoke an issued grant. A different revision requires fresh authority.

**WK07 → WK09 → WK10** covers sharing or inviting, one invited opinion and an owner choosing an approval for explicit acceptance.
Read-only access cannot submit an opinion. Acceptance is recorded independently and leaves Task status unchanged.
WK08, policy-driven judgment and a general state transition, remains open.
The [report fixture](../../engine/tests/platform_review_preflight/gewyvern.rs) demonstrates the Rust adapter, explicit publication, invitation and acceptance in separate Sessions. It bypasses the normal draft entry entirely.

Optional MS01–MS03 provide mailboxes, activity, personal unread markers and the message center.
An active share admits exactly two participants, up to 100 messages, 2,000 UTF-8 bytes each, with 20 per history page.
A visible page checks for updates roughly every 2.5 seconds. Opening a list sends no read receipt.
PostgreSQL stores readable text. MS04 offers an independent discussion in the group host. Background push and offline sends remain open.

### Nodes and authorization

The [Linux panel](federation-discovery.md) requires a fresh confirmation for each timed discovery run.
[Key proof and pairing](federation-node-identity.md) require fresh verification and mutual approval. Local records support key rotation and revocation.
Optional directory restoration requires a matching local fingerprint. Discovery stays off at startup and a familiar announcement still needs proof.
FD08 requires a new TLS 1.3 connection and renewed source authorization on every page. Reopening starts the in-memory cursor at zero. Revocation blocks subsequent reads.
FD08 has no recipient write path. FD04 pairing conveys no workspace permission. MS06 lets the two owners release one post over a configured contact. Only the receiver signs a new local record. Cross-authority workspace grants FD05 and general direct, traversal or self-hosted relay transport FD06 remain open.

### People, models and workers

| Boundary | Available capability | Separate decision |
|---|---|---|
| UI02, UI06, UI07 | Lese 0.5.3 can change a title and add a blank item with page consent. The draft assistant shows a plan, verifies the result and hands back control while retaining completed edits | Registered actions, per-step consent, cancellation and reconciliation across surfaces |
| AI01, AI02 | Teachers store connection descriptions. SDK hosts select tools, provide guidance and approve writes | Trusted hosts retain secrets. Tool declarations do not create an autonomous AI03 identity |
| AI04, AI05 | Standalone `cyanrex-text` supports five protocol options. Choose a model, preview, submit once and review the result before appending | AI06 needs a disclosure, cancellation and posting policy inside a conversation. Real providers remain unverified |
| RN03, RN04 | Signed compute workers support probes and compilation checks | Durable generic runs, restart reconciliation and isolation evidence |

## Paths and their first gaps

Unmarked edges are connected. ⁺ requires configuration or confirmation. × marks a missing link. Only the first × determines the category. Later gaps remain visible. At a join, prerequisites outside the row still apply.

**Per-step regressions** apply only to paths without gaps. For each coordinate and edge, match implementation and execution by revision. Intersect the matching sets along the path. Base means v0.9.0. A local sample uses an exact digest. Both independently means that each revision covers every step. Mixed revisions means each step has evidence without a common revision. Incomplete means a step lacks a pair. A gap shows “—” even when a refusal test passed. A single end-to-end run needs its own evidence.

<!-- current-chains:start -->
| Path | Edges in order | Connectivity | Per-step regressions |
|---|---|---|---|
| Teaching-compatible execution loop | E002 → E003 → E004 → E005 → E006 → E007 | Connected | Incomplete |
| Local payload and semantic guide loop | E008 → E009 → E010 → E011 → E012 | Connected | Base |
| Explicit private-host Task save | E016⁺ → E019 → E021 → E022⁺ | Explicit composition | Base |
| Normal application persistence gap | E014× → E020 | First gap E014 (UI02 → WK06) · separate entry | — |
| No delegation from a private opinion | E023⁺ → E025× → E026× | First gap E025 (WK03 → WK07) · protected | — |
| Authorized delivery and later Artifact import target | E036⁺ → E037⁺ → E038⁺ → E039× | First gap E039 (FL04 → WK02) · protected | — |
| No identity by announcement | E040× → E041 → E042 → E043× → E044× → E045× | First gap E040 (FD01 → FD02) · protected | — |
| Separate local, AI-tool and autonomous agents | E048× → E049× → E050× | First gap E048 (UI02 → AI02) · protected | — |
| Generic Run and worker boundaries | E031× → E032× → E034× | First gap E031 (WK01 → RN04) · open | — |
| Recorded resource event is not delivery | E055⁺ → E058× | First gap E058 (EV01 → OP02) · open | — |
| Default draft to owner decision | E014× → E020 → E062⁺ → E063⁺ → E064⁺ | First gap E014 (UI02 → WK06) · separate entry | — |
| Private Task page to invitation | E019 → E083× | First gap E083 (WK06 → WK07) · separate entry | — |
| Saved version to owner decision | E062⁺ → E063⁺ → E064⁺ | Explicit composition | Base |
| Share, activity, text and center | E062⁺ → E065⁺ → E066⁺ → E067⁺ | Explicit composition | Base |
| From a share to a group | E066⁺ → E067⁺ → E085× | First gap E085 (MS03 → MS04) · protected | — |
| Workspace membership and grants | E090× → E091× | First gap E090 (ID02 → ID05) · open | — |
| Selected peer to local registry | E072 → E042 → E070 | Connected | Incomplete |
| Proven pair to federated review | E041 → E042 → E043× → E044× → E045× | First gap E043 (FD04 → FD05) · open | — |
| Authorized text to a second device | E065⁺ → E066⁺ → E068⁺ | Explicit composition | Base |
| Separate device prerequisite | E042 → E069⁺ → E092× | First gap E092 (FD08 → MS03) · open | — |
| Local text exchange | E073 → E074 → E009 | Connected | Base |
| Mapping review to replacement | E075 → E076 | Connected | Base |
| Report fixture to owner decision | E096⁺ → E097⁺ → E062⁺ → E063⁺ → E064⁺ | Explicit composition | Base |
| One text job through a trusted host | E079 → E080⁺ → E081⁺ → E082 | Explicit composition | Base |
| Share messages to a model | E066⁺ → E086× | First gap E086 (MS02 → AI06) · open | — |
| Take over the current Lese draft | E094 → E095 | Connected | Base |
| Draft to wider automation | E008 → E088× | First gap E088 (UI02 → UI07) · open | — |
| Native client to durable browser continuation | E037⁺ → E038⁺ → E089× | First gap E089 (FL04 → FL05) · separate entry | — |
| Verified identities to invitation | E098⁺ → E017⁺ → E084⁺ → E063⁺ | Explicit composition | Base |
| Teaching export to editable text | E099⁺ → E074 | Explicit composition | Base |
| Export and reopen a portable draft | E009 → E010 | Connected | Base |
| Review a local export, append the saved text and choose a share | E009 → E100⁺ → E101⁺ → E062⁺ | Explicit composition | Base |
| One roster to scoped role administration | E102× → E103× → E104× → E105× | First gap E102 (ID01 → ID06) · open | — |
| Charter proposal to joint representation | E106× → E107× → E108× | First gap E106 (OR02 → OR03) · open | — |
| Multiple affiliations to a meeting representative | E103× → E118× → E119× | First gap E103 (ID06 → OR01) · open | — |
| Personal delegation across surfaces | E109× → E110× | First gap E109 (ID06 → AI07) · open | — |
| Room membership cannot confer a personal mandate | E111× → E113× | First gap E111 (ID06 → MS05) · open | — |
| Group history and participation | E085× → E112× | First gap E085 (MS03 → MS04) · protected | — |
| From the draft plan to shared configuration semantics | E094 → E114× → E115× → E116× | First gap E114 (UI06 → UI08) · open | — |
| Copilot previews a scoped role change | E109× → E117× → E116× | First gap E109 (ID06 → AI07) · open | — |
| Personal editor entry and offline restart | E120 | Connected | Base |
| Reviewed file transfer and offline recovery | E009 → E100⁺ | Explicit composition | Base |
| Check acting identity and membership before delivery | E120 → E121⁺ → E122× → E123× | First gap E122 (WK12 → ID08) · open | — |
| Reconcile delivery and custody after disconnection | E121⁺ → E128⁺ → E139× | First gap E139 (WK01 → OR05) · separate entry | — |
| Self-hosted invitation, meeting and archive without Internet access | E124× → E123× → E103× → E104× → E105× → E126× → E112× → E127× | First gap E124 (OP05 → ID08) · open | — |
| Group deployment through succession and verified reading | E125× → E124× → E123× → E103× → E104× → E135× → E136⁺ → E137× | First gap E125 (OP01 → OP05) · open | — |
| Owner recovery and current membership checks | E129× → E130× → E123× | First gap E129 (ID08 → ID09) · open | — |
| Opt-in independent helper recovery and revalidation | E131× → E132× → E123× | First gap E131 (ID08 → ID10) · open | — |
| Personal version readability and permanent loss | E133× → E134× | First gap E133 (WK11 → WK13) · open | — |
| Archive authorization and actual readability | E139× → E138× | First gap E139 (WK01 → OR05) · separate entry | — |
| GUI and Lese succession preview with a separate read check | E114× → E154× → E137× | First gap E114 (UI06 → UI08) · open | — |
| Self-hosted backup and restore without a product account | E153× → E142× → E146× → E147× | First gap E153 (ID08 → CT01) · open | — |
| Pro link prerequisite · entitlement and available slot | E143× → E145× → E146× | First gap E143 (ID07 → CT02) · open | — |
| Pro link prerequisite · proof of work account control | E144× → E145× → E148× | First gap E144 (ID08 → CT02) · open | — |
| Owner selection and authorized Cloud Twin restore | E133× → E140× → E146× → E147× | First gap E133 (WK11 → WK13) · open | — |
| Named administrator with permission to back up an archive | E135× → E141× → E146× | First gap E135 (OR02 → OR05) · open | — |
| End future access by the former administrator’s Cloud Twin | E136⁺ → E152× | First gap E152 (OR06 → CT03) · open | — |
| Delegate sync settings to a personal Copilot | E109× → E117× → E151× → E148× | First gap E109 (ID06 → AI07) · open | — |
| Move to an independent host and check the new copy | E146× → E149× → E150× → E142× → E146× → E147× | First gap E146 (CT03 → CT04) · open | — |
| One saved text, original receipt and an independent review | E155 → E121⁺ → E128⁺ → E062⁺ → E063⁺ → E064⁺ | Explicit composition | Base |
| Enable invitations and open the conversation center | E019 → E158⁺ → E065⁺ → E066⁺ → E067⁺ | Explicit composition | Base |
| Choose a personal revision and approve it in the workspace | E120 → E101⁺ → E062⁺ → E063⁺ → E064⁺ | Explicit composition | Base |
| Two private lists after a selective export | E156 → E159⁺ → E160⁺ | Explicit composition | Base |
| Send one card and keep an independent list | E157 → E159⁺ → E161⁺ → E163⁺ → E160⁺ | Explicit composition | Base |
| Separate invitation, upload, grant, save and relink | E158⁺ → E162⁺ → E164⁺ → E165⁺ → E166⁺ → E167⁺ | Explicit composition | Base |
| Check both permissions before continuing | E169⁺ → E166⁺ | Explicit composition | Base |
| Opening a snapshot never downloads the original | E162⁺ → E168× | First gap E168 (FL08 → FL05) · protected | — |
| Join, discuss and reconcile an uncertain post | E170⁺ → E171⁺ → E177⁺ | Explicit composition | Base |
| Authorize a speaker and preserve both names | E170⁺ → E172⁺ → E173⁺ | Explicit composition | Base |
| Reopen a signed operation under the same identity | E178 | Connected | Base |
| Deliver a saved revision, verify each trial read and transfer custody | E120 → E174⁺ → E136⁺ → E176⁺ | Explicit composition | Base |
| Distinguish ordinary archive access from named trial access | E170⁺ → E175⁺ → E136⁺ | Explicit composition | Base |
| A speaking mandate cannot authorize an assistant | E172⁺ → E179× | First gap E179 (OR08 → AI07) · protected | — |
| Select an original, stop before a cross-group card | E171⁺ → E180⁺ → E182× | First gap E182 (MS06 → FL07) · open | — |
| Workspace permission is separate from group consent | E181× → E182× | First gap E181 (FD05 → MS06) · separate entry | — |
| Work proof never opens a private Session automatically | E183× | First gap E183 (ID08 → ID03) · protected | — |
| Pair, agree and publish in the receiving group | E184⁺ → E186⁺ → E187⁺ | Explicit composition | Base |
| Recheck the owner term and agreement, then look up a receipt | E185⁺ → E186⁺ → E188⁺ | Explicit composition | Base |
| Select and approve a post, then record a local quotation | E180⁺ → E187⁺ | Explicit composition | Both independently |
| Check a receipt and find the recorded copy by its own ID | E180⁺ → E188⁺ → E190⁺ | Explicit composition | Local sample |
| Read a passage in the current local discussion | E189⁺ | Explicit composition | Local sample |
| A speaking mandate stops at the group boundary | E172⁺ → E191× | First gap E191 (OR08 → MS06) · protected | — |
| Review a file before changing a personal draft | E192⁺ → E194⁺ | Explicit composition | Base |
| Review an interrupted save before choosing a copy | E193⁺ → E194⁺ | Explicit composition | Base |
<!-- current-chains:end -->

### Gaps outside the representative paths

| Edge | Endpoints | Current boundary |
|---|---|---|
| E013 | UI04 → UI05 | Local editor assistance has no external language server connection |
| E024 | WK06 → WK03 | Saving a private Task cannot submit an opinion on behalf of the owner |
| E029 | DM01 → DM02 | Domain descriptions and text mappings cannot install or run third-party programs |
| E030 | WK03 → WK08 | Private opinions cannot trigger automatic policy-based acceptance |
| E046 | AI01 → AI02 | A teacher's connection profile cannot enable SDK tools by itself |
| E053 | OP03 → WK06 | The public SDK has no bridge to private Task page saving |
| E087 | AI04 → AI06 | The standalone text host has no connection to a share conversation |

## Coordinates and evidence

Following the [proposed team guidance in §§15 and 20](https://chatgpt.com/space/page_f50918e58ea8819183fbebdc4a4d3bb1) and the [Cyanrex design book](https://chatgpt.com/space/page_df9d171ac64c819198eda0399c8929ed),
each project coordinate captures architecture, capability, implementation entry, actors, authority, persistence and a falsifiable next check.
Edges record their own contract, dependency, failure and evidence.
`hard` means necessary for that path, `soft` allows alternatives, and `research` awaits a decision. Unassigned owners and reviewers stay empty.

**D/C/V/O** track depth, connectivity, verification and operations independently. D1 denotes a target or contract, D2 an implementation, D3 additional review of guards and regression definitions.
C0 is absent, C1 is internal or requires composition, C2 has an application or tool entry that may need configuration. V0 has no execution credit, V1 covers source and test definitions, V2 adds a selected run for the specified revision and environment.
`?` means unassessed. Unlisted combinations are not scored as zero. Evidence types are D design, I implementation, R regression, A artifact, X joint and F field. This review assigns no X or F.
V2 covers only the stated `evidence.scope`. Neighboring edges inherit no execution credit.

<!-- current-network:start -->
| Coordinate | Capability | Plane | State | D/C/V/O |
|---|---|---|---|---|
| UI01 | Localized application shell and safe interaction | teaching-app | implemented | 2/2/2/? |
| UI02 | Page-local draft and Lese 0.5.3 actions | local-draft | implemented | 3/2/2/? |
| UI03 | Bounded payload import and local export | local-draft | implemented | 2/2/2/? |
| UI04 | Controlled payload editor and local language assistance | local-draft | implemented | 2/2/2/? |
| UI05 | External LSP and project workspace target | external-proposal | planned | 1/0/0/? |
| UI06 | Lese draft plan, verification and takeover | local-draft | implemented | 3/2/2/? |
| UI07 | Reviewed automation across work surfaces | external-proposal | planned | 1/0/0/? |
| TA01 | Teaching authentication and instance authority | teaching-app | implemented | 2/2/2/? |
| TA02 | Classroom discovery and invitation join | teaching-app | implemented | 2/2/2/? |
| TA03 | eBPF teaching template, attempts and saved scripts | teaching-app | implemented | 2/2/2/? |
| ID01 | Neutral collaboration identities and resource contracts | internal-preparation | prepared | 2/1/2/? |
| ID02 | Identity, membership, policy and lifecycle audit | internal-preparation | prepared | 2/1/2/? |
| ID03 | Durable Session, account and current-authority commands | internal-preparation | prepared | 2/1/2/? |
| ID04 | Explicit provisioning and read-only reconciliation | operator-tool | implemented | 2/2/2/? |
| ID05 | Workspace membership administration | external-proposal | planned | 1/0/0/? |
| WK01 | Revision-fenced Task content and owner commands | internal-preparation | prepared | 2/1/2/? |
| WK02 | Immutable Artifacts and exact owned text publication | internal-preparation | prepared | 2/1/2/? |
| WK03 | Private human Review history and exact targets | internal-preparation | prepared | 2/1/2/? |
| WK04 | Draft planning, checkpoints and journaled publication | internal-preparation | prepared | 2/1/2/? |
| WK05 | Low-privilege retained platform host and native TLS | private-host | implemented | 2/2/2/? |
| WK06 | Private Task routes and opt-in Session UI saves | private-host | implemented | 2/2/2/? |
| WK07 | Explicit share, invitation and revocation for one revision | review-router | implemented | 3/2/2/? |
| WK08 | Evidence-bound rule Review and generic Task acceptance | external-proposal | planned | 1/0/0/? |
| WK09 | One independent opinion on the invited revision | review-router | implemented | 3/2/2/? |
| WK10 | Explicit owner acceptance of an approved revision | review-router | implemented | 3/2/2/? |
| DM01 | Neutral domain definitions and typed teaching adapter | internal-preparation | prepared | 2/1/2/? |
| DM02 | Isolated executable plugin lifecycle | external-proposal | planned | 1/0/0/? |
| DM03 | Local payload catalog and built-in text adapters | local-draft | implemented | 3/2/2/? |
| DM04 | OS eligibility, permissions and mapping updates | local-draft | implemented | 3/2/2/? |
| DM05 | Selected report fields to a private review draft | local-draft | implemented | 3/2/2/? |
| RN01 | Local compiler and privileged eBPF execution | teaching-app | implemented | 2/2/1/? |
| RN02 | Local capacity leases and process budgets | teaching-app | implemented | 2/2/2/? |
| RN03 | Signed compute-worker probe and compile protocol | operator-tool | implemented | 2/2/2/? |
| RN04 | Durable generic Runs and managed isolation target | external-proposal | planned | 1/0/0/? |
| FL01 | Large-file staging, upload intent and chunk journal | internal-preparation | prepared | 2/1/2/? |
| FL02 | Published files and independent sharing grants | internal-preparation | prepared | 2/1/2/? |
| FL03 | Authorized manifest and chunk HTTP distribution | internal-preparation | prepared | 2/1/2/? |
| FL04 | Controlled file client, assembly and selected save | internal-preparation | prepared | 2/1/2/? |
| FL05 | Confirmed browser save and optional continuation | review-router | implemented | 3/2/2/? |
| FD01 | Timed LAN discovery and unverified candidates | operator-tool | implemented | 2/2/1/? |
| FD02 | Explicit local federation node identity | operator-tool | implemented | 2/2/2/? |
| FD03 | Proof of node key possession | operator-tool | implemented | 3/2/2/? |
| FD04 | Mutual approval, local pairing, key rotation and revocation | operator-tool | implemented | 3/2/2/? |
| FD05 | Scoped federated workspace grant target | external-proposal | planned | 1/0/0/? |
| FD06 | General federated transport and optional self-hosted relay | external-proposal | planned | 1/0/0/? |
| FD07 | Desktop recognition and optional directory restore | operator-tool | implemented | 3/2/2/? |
| FD08 | Read-only pull onto the same participant's paired device | internal-preparation | prepared | 3/1/2/? |
| AI01 | Teacher-reviewed AI connection profiles | teaching-app | implemented | 2/2/2/? |
| AI02 | Explicit SDK AI tool-format and call bridge | internal-preparation | prepared | 2/1/2/? |
| AI03 | Autonomous semantic delegation target | external-proposal | planned | 1/0/0/? |
| AI04 | Provider-independent single text request via cyanrex-text | operator-tool | implemented | 3/2/2/? |
| AI05 | Single-item export and confirmed text append | local-draft | implemented | 3/2/2/? |
| AI06 | Model assistance in a conversation | external-proposal | planned | 1/0/0/? |
| EV01 | Transactional resource outbox and delivery target | internal-preparation | prepared | 2/1/2/? |
| OP03 | Public API, SDK and declared module compatibility | teaching-app | implemented | 2/2/2/? |
| OP01 | Startup, diagnostics and SSH package operations | operator-tool | implemented | 2/2/2/? |
| OP02 | Owner telemetry and bounded event recovery | teaching-app | implemented | 2/2/2/? |
| OP04 | Tag-bound packaging and installation smoke check | operator-tool | implemented | 3/2/2/? |
| TM01 | Owned UTC and PostgreSQL compatibility | shared | implemented | 2/2/2/? |
| MS01 | Participant inbox, outbox and activity | review-router | implemented | 3/2/2/? |
| MS02 | Two-party text, history and private read positions | review-router | implemented | 3/2/2/? |
| MS03 | Conversation list and foreground refresh | review-router | implemented | 3/2/2/? |
| MS04 | Independent group discussion and audience check | group-host | implemented | 3/2/2/? |
| WK11 | Single personal draft and offline restart | local-draft | implemented | 3/2/2/? |
| ID06 | One membership model for people, AI and organizations | external-proposal | planned | 1/0/0/? |
| OR01 | Autonomous organizations with multiple affiliations | external-proposal | planned | 1/0/0/? |
| OR02 | Custom structures, roles and scoped permissions | external-proposal | planned | 1/0/0/? |
| OR03 | Proposed charters and change previews | external-proposal | planned | 1/0/0/? |
| OR04 | Representatives in a shared workspace | external-proposal | planned | 1/0/0/? |
| AI07 | Personal Copilot acting under delegation | external-proposal | planned | 1/0/0/? |
| MS05 | Acting as a member in a meeting room | external-proposal | planned | 1/0/0/? |
| UI08 | Shared GUI and Lese action descriptions | external-proposal | planned | 1/0/0/? |
| UI09 | Progressive configuration and Copilot previews | external-proposal | planned | 1/0/0/? |
| OP05 | Independent, self-hosted group collaboration | external-proposal | planned | 1/0/0/? |
| ID07 | Silvortex product entitlements | external-proposal | planned | 1/0/0/? |
| ID08 | Offline work identity and per-action proof | group-host | implemented | 3/2/2/? |
| ID09 | Owner recovery with an offline credential | external-proposal | planned | 1/0/0/? |
| ID10 | Pre-authorized independent recovery by helpers | external-proposal | planned | 1/0/0/? |
| WK12 | Owner handoff preview and original receipt check | private-host | implemented | 3/2/2/? |
| WK13 | Personal custody and per-version selection | external-proposal | planned | 1/0/0/? |
| WK14 | Per-version readability and permanent loss | external-proposal | planned | 1/0/0/? |
| OR05 | Named custody of one local group text archive | group-host | implemented | 3/2/2/? |
| OR06 | Named trial reads and explicit custody transfer | group-host | implemented | 3/2/2/? |
| CT01 | Replaceable, self-hosted Cloud Twin | external-proposal | planned | 1/0/0/? |
| CT02 | Private Pro work-account links and slots | external-proposal | planned | 1/0/0/? |
| CT03 | Scoped Cloud Twin access, decryption and revocation | external-proposal | planned | 1/0/0/? |
| CT04 | Retained backup and independent restore | external-proposal | planned | 1/0/0/? |
| CT05 | Multi-device sync, conflicts and deletion | external-proposal | planned | 1/0/0/? |
| CT06 | Migration between providers and exit | external-proposal | planned | 1/0/0/? |
| WK15 | Independent page sessions for private records | shared | prepared | 3/1/2/? |
| FL06 | Private library, saved references and offline restart | local-library | implemented | 3/2/2/? |
| FL07 | Selected .cyanrex snapshot and manual import | local-library | implemented | 3/2/2/? |
| FL08 | One snapshot in an active conversation | review-router | implemented | 3/2/2/? |
| FL09 | Private original upload and sender continuation | review-router | implemented | 3/2/2/? |
| FL10 | Separate original grant and withdrawal | review-router | implemented | 3/2/2/? |
| OR07 | Independent group invitations and membership terms | group-host | implemented | 3/2/2/? |
| OR08 | Revocable speaking mandate within one group | group-host | implemented | 3/2/2/? |
| WK16 | Group operation ledger and receipt reconciliation | group-host | implemented | 3/2/2/? |
| MS06 | Share one approved post between independent groups | group-host | implemented | 3/2/2/? |
| OR09 | Two owners authorize a single paired group contact | group-host | implemented | 3/2/2/? |
| MS07 | Reconcile an original with the receiving group’s local receipt | group-host | implemented | 3/2/2/? |
| UI10 | Find a group message and return to the reading position | group-host | implemented | 3/2/2/? |
| UI11 | Compare a local file or interrupted save before choosing | local-draft | implemented | 3/2/2/? |
<!-- current-network:end -->

### Evidence index

#### 2026-12-29 · Evidence for this review

- **Release baseline.** The December 28 [main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52286717214) and [v0.9.0](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52286717516) runs each passed eight jobs. Both [candidate jobs](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52286717416) passed. The service lists [archive 18046132745](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52286717416/artifacts/18046132745) at 783390631 bytes with SHA-256 `a50ee42cd5dab715aa87f06ad1e9ff72b98d4286974ef226ecfc73b42421bb27`. This review checked metadata without downloading or deploying the archive.
- **Local release checks.** The document, review and group browser runs passed 138, 92 and 41 cases respectively, including draft handoff in the group run. Record them separately because they overlap with CI. The [Rust job](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52286717516/job/161699892406) was checked against completed steps and pinned scripts. No test total was reconstructed from its raw log.
- **Group reading and library sample.** `sha256:311c583d21272468f980936873ddb49904fb67fc482d6f333cf7f553bb16bb5a` covers 19 distinct implementation, test and tool paths bearing that revision. Sort paths by byte order, concatenate `file SHA-256  path` with a newline per entry and hash the manifest with SHA-256. This identifies only the listed files. Isolated Linux loopback hosts, Chrome 159, Playwright 1.62.1 and synthetic minutes covered 19 host checks, 59 scripts and 53 browser cases including offline draft handoff, plus a separate full discussion benchmark. Five separate library cases used a dedicated PostgreSQL 16 cluster and three sessions. The interrupted run with exit 143 is excluded.
- **Opening a long post by ID.** Both [main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52457706647/job/162278843751) and [v0.9.1](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52457706657/job/162278843804) at `8decc53` failed the byline and ID check at index 16. On local Chrome 159.0.8154.112 the earlier sample `sha256:21935e0b7ffe7d2d859331c9510b1c07379d1df4896b3df7dee6aea2b7714b86` clipped the top of the byline at 10 of 19 text sizes from 99% to 200%. Preserving the top inset kept all 19 in view. The regression waits for the post to open and checks both elements against the list and screen bounds, including at 150% text. The browser test checks 32 bodies in the accessibility tree. The benchmark checks 512 separately. These local results cannot establish the exact offset on CI.
- **Current review sample (local only, after 0.9.1).** For MS03 and E067, `sha256:5bab4c8f653b98b1eade6484063dbfabdc47322c54d1c42e834dbec80aff5366` covers 24 paths. Local runs passed 234 related script checks, 119 Chrome review cases, 29 Chrome file cases and 17 entry checks. From 63 synthetic messages a reader picked two proposals and checked a separate condition by searching for sign-off. Only the pair supplied dates. A separate keyboard pass covered four languages at four sizes, starting in an open conversation.
- **Read the first line.** At 320×420 with double text size, following a source in any of the four languages could leave only the byline and other details in view. The English heading overflowed and opening search clipped its close button. Six new checks failed before the fix and passed afterward. They compare the title to the page width, check the button together with the search field and verify the byline, return button and first line before any more scrolling. The 119 browser cases include these six checks.
- **Check the dates before applying.** Chrome used to expose only the draft notice and the title “Reply preview” in the button description. The accessibility tree now includes the dates shown in the preview. In the sample, three lines appear initially. Changing the deadline to Friday leaves only that change, without the previous date or the handwritten budget. One regression per locale failed before the fix and passed afterward. The 119 cases include all four. Speech output remains unverified.
- **What reached the other person.** Five checks passed on a dedicated PostgreSQL 16 cluster with three separate sessions. One participant deliberately posted the third message. The other checked its context and left only the copy deadline undecided in an unsent draft. After restart all three messages could be read and selected again. After a second restart the previous searches, reference and draft did not reappear. Chat did not submit a review. In a separate check after explicit submission and acceptance, the same pair showed submission to the reviewer and acceptance to the owner. First-time readers’ understanding, spoken feedback on a phone and delegated resumption remain open.
- **Review sample in v0.9.1 (historical).** The same manifest rule over 17 paths gives `sha256:9a553f0bf050feea64707661d7ad6399e4233763dcd62dd8628454b64edaea1d` for MS03 and E067 alone. All 120 script tests and 88 Chrome 159 cases passed. Coverage includes four locales, 320 CSS pixels and doubled text. One case opens the two copy dates in messages 4 and 53 out of 63. A third schedule entry removes the shortcut. A separate message mentioning sign-off can be reached by keyboard without changing the chosen pair or draft. The links cover literal matches in loaded messages only. A changed date once stayed out of view even with the caret in the right place. After the fix, a short reply shows the budget and dates together. For a long reply at 320 CSS pixels and double text size, a simulated keyboard resize keeps the last appended line in view, respects manual scrolling and shows the whole revised line after a change. Other cases cover hand edits, clearing choices, reaching 100 messages and loss of access. All 16 host and entry checks passed.
- **Combined check in v0.9.1 (historical).** All five checks passed with a disposable PostgreSQL 16 instance and three sessions. The host picker received the actual third-edition download from the offline editor (task revision 2). The reviewer changed a date and changed it back, preserving the budget and other arrangements. The other participant could not see the unsent reply. An offline restart after the discussion found both the fourth edition and the earlier download intact. This covers explicit dates on one page. Free-form interpretation and delegated resumption remain untested.
- **Earlier comparison sample (historical).** Eight paths using the same manifest rule give `sha256:bf0422e132827fe3779e042c5574bf7d19fecb4d4dd5a3b06d5c827e6bf6d918` for MS03 and E067 only. All 110 script tests and 69 Chrome 159 cases passed. The sample includes 320 CSS pixels, doubled text and four locales. It checks messages 4 and 53 across pages, original context, the draft caret, clearing on denial and a read-only comparison at 100 messages. Chat leaves review decisions unchanged. The first isolated PostgreSQL 16 library run stopped (143). A new instance passed all five checks with three sessions. This does not establish a whole working-tree chain or delegated resumption.
- **Earlier local reading comparison.** The [full discussion benchmark](../../scripts/bench-group-reading.mjs) used 512 synthetic messages, three warmups and 21 samples per viewport. Median click to second frame fell from 97.9 to 65.2 ms at 1180×860 and from 97.6 to 65.3 ms at 360×740. Both working trees already had ID lookup. The figures do not measure the tag or a physical phone.
- **Still open.** [Separate checks](work-groups.md) used two isolated Linux guests and an Android 14 Chrome client with both hosts on one computer. Two physical Linux hosts, the new search on a physical phone and spoken screen-reader output remain unverified. No V3 or operations scores are claimed.

#### 2026-12-27 · Fifth and earlier reviews

The [fifth inventory in v0.9.0](https://github.com/Team-silvortex/cyanrex-lab/blob/f840f72b021540b24aaecfc43bfb9ba3fe427800/docs/current-capability-network.json) has SHA-256 `d99af1a8f2b95a69daa44b3899b0683d6b0820e4e63810766fd6128ebb3b6be1`. Its 31-path working-tree manifest can be reproduced at [v0.8.9](https://github.com/Team-silvortex/cyanrex-lab/commit/28367553b4fc677c67aa82b7c75df4cf8aeec207). The following records retain their original versions and scopes.

**v0.8.8.** [Main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52055989663) and [tag](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52067854432) each passed eight jobs. Both [candidate jobs](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52067854414) passed. OP04 evidence A identifies only the [candidate archive 17959069016](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52067854414/artifacts/17959069016), 783289382 bytes, SHA-256 `60791a895e65d403d649fc21abf2960480a2b413851928b02aeaa02d04bdf143`. Deployment remains unassessed.

- The [frontend job](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52067854432/job/160995557270) passed 144 task browser checks. E100 uses a simulated workspace to download JSON. Another profile reviews the import, saves it, restarts offline and compares the full object. E120 covers the signed-out entry. The E101 export check ends at a simulated host.
- The [Rust job](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/52067854432/job/160995557094) was checked against the [workflow](../../.github/workflows/ci.yml), [test selection](../../scripts/test-platform-browser-ci.sh) and step results. Remote raw logs were unavailable. [A lost reply after a real write](../../engine/tests/platform_browser_task_first_body/delivery.rs) and [three-session review and file delivery](../../scripts/test-platform-browser-collaboration.sh) have independent checks. Local tag verification separately ran the [combined two-library handoff](../../scripts/test-platform-browser-library.sh) outside routine CI.
- **Post-tag working tree.** Linux x86_64, Chrome 159.0.8154.112, Playwright 1.62.1. Retained records cover 147 frontend browser checks and 181 selected PostgreSQL integration cases on the reviewed sources. This review also ran 236 checks in `node scripts/check-collaboration-ui.mjs` and 30 in `bash scripts/test-platform-browser-groups.sh --with-draft`. The latter includes a real offline revision 3, restart, locking, revocation and succession. These suites overlap.
- **Local evidence boundary.** `sha256:d1ad2452972cbcc00f06b89710b54118dd418bc85c9ab7e3d52fbedcf7a1ab12` identifies the 31 distinct source and test paths carrying that revision in the evidence ledger. Sort the paths by byte order, form lines with each file's SHA-256, two spaces, repository path and LF, then hash the complete list. This covers those paths only. Of 58 V2 coordinates, 35 have only tag checks, 22 have both tag and local evidence, and only WK15 relies on the working tree alone. All O ratings remain unassessed.
- **Historical comparison.** The [fourth inventory pinned by v0.8.8](https://github.com/Team-silvortex/cyanrex-lab/blob/5167d6c97a8d080702b97ee1c1a962a01245931c/docs/current-capability-network.json) has SHA-256 `ae5ff55ae66d3a8afea420bcb7db036f4c3ede14da4816149b809771384fef22`. That review used [v0.8.5](https://github.com/Team-silvortex/cyanrex-lab/commit/da100393fe6a9cb7c013aad6e40ec62fb62e4750) [main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51559736171), [tag](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399234) and [candidate 17883602285](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399169/artifacts/17883602285). The 2026-12-26 draft sample of 21 files retains its own digest `sha256:309ba418e2eca449364024e2e9c50e929e72ab70f2e6b281b87da276c1af34ca`.
- **Historical comparison.** [v0.8.4](https://github.com/Team-silvortex/cyanrex-lab/commit/4a1d40bbf42a7aba7a2a13f66c32b4b7f7c1e14b) has separate [main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51521069090), [tag](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273827) and [candidate](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273863) runs. The six-file UI06 digest `afdc236ec3c098fbeea829e6979778416c9d488aff33ce4a858c765a8900ceaa` identifies the December 24 local sample only.
- See the [testing guide](testing-guide.md) for fixture and deployment boundaries. This inventory adds no physical Android, live provider, geographically separate node or production acceptance.

### Interfaces with the team design

| Team ID | Cyanrex evidence | What joint acceptance still needs |
|---|---|---|
| E04 · Gewyvern | DM05, E096–E097, a fixed report fixture becomes a summary and is explicitly published | A pinned real producer, authorized inputs, original evidence and positive and negative cases |
| E05 · Lese | UI02, UI06 and [the 0.5.3 revision and integrity pin](../../frontend/vendor/lese/pin.json) | Independently verified registered actions with takeover, per-step outcomes and revocation |
| E11 · Kyuubiki / Viento | WK02, WK07 and WK09 describe revision and review requirements | An agreed artifact contract, source revisions, rejection fixtures and independent review |

Team IDs and local three-digit edge IDs have separate namespaces. These interfaces remain candidates pending joint acceptance.

## Maintenance and history

```bash
node scripts/check-current-capability-network.mjs
node scripts/check-current-capability-network.mjs --summary en
node scripts/check-current-capability-network.mjs --verify-local
node scripts/check-current-capability-network.mjs --chains en
node scripts/check-current-capability-network.mjs --markdown en
node --test scripts/tests/currentCapabilityNetwork*.test.mjs
node frontend/scripts/sync-course-docs.mjs --check
```

The optional --verify-local compares current file bytes against this sample. Later edits can make the comparison fail.

The structural check reads the graph, validates references and checks historical mappings. It runs none of the referenced product tests.
Edit the machine graph and both reading views in `docs/`. Regenerate the course mirror with `npm --prefix frontend run sync:course`.
The [0.3.8 network](functional-network.md), [0.5.4 maturity snapshot](capability-maturity.md) and 0.7.2 archive retain their original evidence.
See the [platform network](platform-network.md) for component history and [project status](project-status.md) for release boundaries.
