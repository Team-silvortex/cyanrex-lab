# Current capability network and tensor context

[简体中文](../zh-CN/current-capability-network.md) · [Machine inventory](../current-capability-network.json) · [Architecture map](architecture-map.md) · [Architecture proposal](next-architecture.md)

**2026-12-26 · Fourth review**　Sign-in and dashboard pages open a [personal draft](editor.md#local-draft) without requiring a workspace login. After initial setup, the same browser profile can reopen the confirmed revision offline. **0.8.6 includes this editor.** The review records local checks after v0.8.5 separately from the tag runs. The regular task editor still holds its draft in page memory.

**Choose the entry first.** E120 opens the personal editor directly. From `/tasks/new`, E009 and E100 require a plaintext JSON download, a reviewed import and a separate local save. Both paths end on the device.
Publishing the chosen personal revision **E101**, saving directly from the regular editor **E014** and inviting from the private Task page **E083** are still open.
If the minutes are already saved in the workspace, two people can discuss, review and explicitly accept an exact version when the host mounts the review router.

**Version 0.8.7, after this review.** [Delivery](editor.md#deliver-one-local-text) appends a text to your own workspace. Hosts explicitly started with `--review-config` now let owners [invite someone from the saved task](review-http.md#invite-someone-from-a-saved-version). Separate browser sessions verify discussion, review, acceptance and revocation on [one loopback host](development-order.md). E083 and E101 below describe the default page and direct publication gaps at review time.

**Version 0.8.8, local file checks.** Tests for [conversation files](conversation-files.md) cover snapshots, private chunked uploads, separate permission, confirmed downloads and revocation during a transfer on one opt-in host. The sender can resume after a restart. With opt-in recipient checkpoints, a fresh Chrome process and host required another sign-in and confirmation, reused two of nine blocks and requested just seven. A different output name or a revoked grant prevented continuation. This local sample covers one E089 path. The table and machine inventory retain the fourth review scores.

**Version 0.8.8, local group checks.** [Self-managed groups](work-groups.md) cover offline identities, three members, discussion, withdrawal of a posting delegation, exact text delivery, named handover after reading and restart on one trusted computer. This local evidence leaves the fourth review scores unchanged. Cross-node operation and joint recovery remain unverified.

## Follow a set of meeting minutes

| Starting point | What works today | What would establish the next step |
|---|---|---|
| [Personal draft](editor.md#local-draft) | E120 opens one encrypted slot per origin and browser profile with its own passphrase. Interrupted writes require a decision | Deliver one selected revision. Recheck identity, version or destination changes and reconcile the original receipt after a disconnect |
| [Regular draft](editor.md) | Requires sign-in. E100 transfers a downloaded file into the personal editor. Offline recovery requires a separate save | Check consent, conflicts and an unknown outcome when saving directly to a workspace |
| [Private host](platform-loopback-host.md) | A limited Session can reopen owned Tasks. Explicit body saving supports text publication and revision changes | Start at a saved revision and distinguish preflight, read-only access and a review invitation |
| [Separately composed review page](review-http.md) | Choose a revision and one recipient. Discussion, opinion and owner decision have separate records | Use three independent Sessions. Revoke one share without affecting the other and reconcile a lost decision reply |
| [Another paired device](review-http.md#read-only-message-sync-between-paired-devices) | The Linux library pulls one share's text for the same participant. The browser has no pull control | Disconnect after 20 messages and revoke the share. A request for message 21 must fail with the cursor still at 20 |
| [Your own model](ai-agent-integration.md) | Hand off one text request through files, inspect the result and append a new item | Preview the exact proposed disclosure in a conversation and cancel. No post or edit without confirmation |

```mermaid
flowchart LR
  D["Local draft"] -->|E009| F["File export"]
  F -->|E010| D
  H["Sign-in or dashboard"] -->|E120| L["Personal draft and offline restart"]
  F -->|"E100 manual import and save"| L
  L -.->|E101| T["Exact saved revision"]
  D -.->|E014| S["Private Task page"]
  S -->|"E020"| T
  S -.->|E083| G["Explicit share or invitation"]
  T -->|"E062 separate composition"| G
  G -->|"E063 invitation only"| R["One independent opinion"]
  R -->|"E064 approval only"| A["Owner accepts this revision"]
  G -->|"E065–E066 opt in"| M["Two-person text"]
  M -->|"E068"| P["Read-only replica"]
  K["Paired devices and separate authorization"] -->|"E069"| P
```

Dotted lines mark absent entry points. Solid lines indicate implementation within the named scope.
The replica requires **both E068 and E069**. The main application, private host and review router retain separate storage and authorization boundaries.
Chat has no direct path to acceptance.

## What changed

[v0.8.5 · da10039](https://github.com/Team-silvortex/cyanrex-lab/commit/da100393fe6a9cb7c013aad6e40ec62fb62e4750) remains the release baseline. The [inventory in that tag](https://github.com/Team-silvortex/cyanrex-lab/blob/da100393fe6a9cb7c013aad6e40ec62fb62e4750/docs/current-capability-network.json) records the December 24 review of v0.8.4 and a local takeover sample. On December 26 the third review used tag jobs. The fourth adds a separate personal editor sample and [design targets](next-architecture.md).

| Measure | 2026-12-07 | 2026-12-24 | Dec 26 · third | Dec 26 · fourth |
|---|---:|---:|---:|---:|
| Coordinates | 44 | 63 | 73 | 89 |
| Directed edges | 61 | 99 | 119 | 154 |
| Representative paths | 10 | 30 | 40 | 59 |
| Missing connections | 23 | 30 | 50 | 83 |

- **Changes.** The [0.7.2 snapshot](../capability-network-2026-12-07.json), mappings for 70 earlier coordinates and all previous coordinates, edge directions and paths remain intact. E041 and E042 were already connected. Only E100 changed status, to explicit composition. This review adds E120, 34 open connections, 16 design coordinates and 19 paths.
- **Evidence.** 31 coordinates have product or tool entry points, 21 require explicit composition and 37 are planned. Tag regressions support 40 coordinates. Only WK11 has local post-tag execution credit. Another 11 have source and test definitions only and 37 have design evidence alone. Operations remain unassessed.
- **Boundaries.** 38 edges are connected, 33 require explicit composition and 83 are missing. E025 protects private opinions. E040 blocks adopting an announced identity. E048 separates the draft guide from model tools. E113 requires a negative check that a room message cannot grant personal authority. A lower gap count would give a misleading measure of progress.

### From personal work to collaboration

| Capability | Current scope | Next acceptance check |
|---|---|---|
| Local continuity WK11 | E120 supports offline restart from a prepared bookmark. E100 requires manual file transfer | E101 delivers only the chosen revision and checks the destination's receipt |
| Common membership ID06 and autonomy OR01–02 | ID01 has identity contracts. ID05 still lacks a membership administration entry | E102–E105 check equal roles, two simultaneous affiliations and leaving one without affecting the other |
| Charters OR03 and representatives OR04 | Rules and terms remain proposals | E106–E108 and E118–E119 distinguish previews, representative replacement, joint decisions and personal speech |
| Personal mandate AI07 and room participation MS05 | AI04 processes selected text. MS04 still lacks a group room | E109–E113 revoke a mandate without removing a member. A room request cannot access private notes |
| Native interaction UI08 and layered settings UI09 | UI02 and UI06 cover the current draft only | E114–E117 compare manual, template and Copilot role changes. A stale preview must preserve a manual override |

### Self-hosting, identity and custody

**All 16 coordinates below are design targets.** Each row describes an independently testable outcome. Product entitlement, work identity, data grants and actual readability require distinct evidence.

| Target | Outcome to verify | Failure case to check |
|---|---|---|
| Group self-hosting OP05 | With no external network from first boot and no product accounts, invite members, meet, deliver a revision, revoke access and confirm the result after restart | Disconnect the group host separately. Continue writing privately and reconcile shared outcomes later. Test capacity independently |
| Product entitlement ID07, work identity ID08 and local coordinator WK12 | Check the acting and represented parties, destination, task, action, revision and receipt | Product login, pairing and draft unlock cannot grant membership. A change of identity invalidates the preview |
| Owner recovery ID09 and optional independent helper recovery ID10 | The owner retains an offline credential by default. A previously enabled quorum of designated helpers can recover independently | No late enrollment. Without proof of continuity a new identity needs a fresh invitation |
| Personal custody WK13 and version readability WK14 | Restore an identity without its text, then read an approved backup without recovering the identity | Distinguish an unreachable host, no remaining known holder and confirmed permanent loss. Preserve records and ciphertext |
| Organization archive OR05 and handover OR06 | Zhou verifies revision 3 before Lin and Lin's Cloud Twin lose future access under the old grant | The organization sets its own succession policy. The highest administrator's read scope ends at the organization's own holdings and excludes private revision 4 |
| Self-hosted twin CT01, optional Pro links CT02 and grants CT03 | Choose an independent host. For Pro, require both entitlement E143 and work-account proof E144 before E145 can enable scoped decryption | Slot reuse must not carry old rights or queues. Organizational assets require the administrator's rights, the organization's allowed scope and individual selection together |
| Backup CT04, sync CT05 and migration CT06 | Check versions, attachments and authorship across two independent hosts on an isolated network. Keep group operations running after both stop | Preserve edit versus delete conflicts. Keep retained backups independent of sync deletion. No silent fallback during an outage |

**Combine conditions for each action.** E142 and E145 are alternative provider routes. Require E140 for a personal selection or E141 for an organization grant. Delegation adds E151. No single incoming edge to CT03 is sufficient to grant reading access. Backup E146 and sync E148 are independent choices.

### Lese coverage by action

Inspect discovery, consent, verification and takeover through the relevant D/C/V/O coordinates and edges. There is no inventory of all eligible application actions from which to compute a global percentage.

| Observation | v0.8.5 evidence | Still unverified |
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
File distribution has its own grants, chunks and verification. Direct attachment E039 and durable resume E089 remain open.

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
PostgreSQL stores readable text. Rooms independent of shares, background push and offline sends are separate design decisions.

### Nodes and authorization

The [Linux panel](federation-discovery.md) requires a fresh confirmation for each timed discovery run.
[Key proof and pairing](federation-node-identity.md) require fresh verification and mutual approval. Local records support key rotation and revocation.
Optional directory restoration requires a matching local fingerprint. Discovery stays off at startup and a familiar announcement still needs proof.
FD08 requires a new TLS 1.3 connection and renewed source authorization on every page. Reopening starts the in-memory cursor at zero. Revocation blocks subsequent reads.
The replica has no write path. Cross-authority grants FD05 and general direct, traversal or self-hosted relay transport FD06 remain open.

### People, models and workers

| Boundary | Available capability | Separate decision |
|---|---|---|
| UI02, UI06, UI07 | Pinned Lese 0.5.1 can change a title and add a blank item with page consent. The tagged UI shows a plan, verifies the result and hands back control while retaining completed edits | Registered actions, per-step consent, cancellation and reconciliation across surfaces |
| AI01, AI02 | Teachers store connection descriptions. SDK hosts select tools, provide guidance and approve writes | Trusted hosts retain secrets. Tool declarations do not create an autonomous AI03 identity |
| AI04, AI05 | Standalone `cyanrex-text` supports five protocol options. Choose a model, preview, submit once and review the result before appending | AI06 needs a disclosure, cancellation and posting policy inside a conversation. Real providers remain unverified |
| RN03, RN04 | Signed compute workers support probes and compilation checks | Durable generic runs, restart reconciliation and isolation evidence |

## Paths and their first gaps

The 59 paths traverse 82 distinct coordinates and 127 distinct edges. 8 have entry points throughout, 9 need explicit composition and 42 contain gaps.
When a regular draft moves through a file to personal storage and then to publication, the first gap moves from E100 to E101. The paths cover 76 distinct gaps. The other 7 follow the table.

Follow the edge order. An unmarked edge has an entry point, ⁺ needs an explicit handoff by a person or host, and × has no direct connection.
The first × is the first gap on that path. A path with no × still needs its own end-to-end evidence.

<!-- current-chains:start -->
| Path | Edges in order | Connectivity |
|---|---|---|
| Teaching-compatible execution loop | E002 → E003 → E004 → E005 → E006 → E007 | Connected |
| Local payload and semantic guide loop | E008 → E009 → E010 → E011 → E012 | Connected |
| Explicit private-host Task save | E016⁺ → E019 → E021 → E022⁺ | Explicit composition |
| Normal application persistence gap | E014× → E020 | First gap E014 (UI02 → WK06) |
| No delegation from a private opinion | E023⁺ → E025× → E026× | First gap E025 (WK03 → WK07) |
| Authorized delivery and later Artifact import target | E036⁺ → E037⁺ → E038⁺ → E039× | First gap E039 (FL04 → WK02) |
| No identity by announcement | E040× → E041 → E042 → E043× → E044× → E045× | First gap E040 (FD01 → FD02) |
| Separate local, AI-tool and autonomous agents | E048× → E049× → E050× | First gap E048 (UI02 → AI02) |
| Generic Run and worker boundaries | E031× → E032× → E034× | First gap E031 (WK01 → RN04) |
| Recorded resource event is not delivery | E055⁺ → E058× | First gap E058 (EV01 → OP02) |
| Default draft to owner decision | E014× → E020 → E062⁺ → E063⁺ → E064⁺ | First gap E014 (UI02 → WK06) |
| Private Task page to invitation | E019 → E083× | First gap E083 (WK06 → WK07) |
| Saved version to owner decision | E062⁺ → E063⁺ → E064⁺ | Explicit composition |
| Share, activity, text and center | E062⁺ → E065⁺ → E066⁺ → E067⁺ | Explicit composition |
| From a share to a group | E066⁺ → E067⁺ → E085× | First gap E085 (MS03 → MS04) |
| Workspace membership and grants | E090× → E091× | First gap E090 (ID02 → ID05) |
| Selected peer to local registry | E072 → E042 → E070 | Connected |
| Proven pair to federated review | E041 → E042 → E043× → E044× → E045× | First gap E043 (FD04 → FD05) |
| Authorized text to a second device | E065⁺ → E066⁺ → E068⁺ | Explicit composition |
| Separate device prerequisite | E042 → E069⁺ → E092× | First gap E092 (FD08 → MS03) |
| Local text exchange | E073 → E074 → E009 | Connected |
| Mapping review to replacement | E075 → E076 | Connected |
| Report fixture to owner decision | E096⁺ → E097⁺ → E062⁺ → E063⁺ → E064⁺ | Explicit composition |
| One text job through a trusted host | E079 → E080⁺ → E081⁺ → E082 | Explicit composition |
| Share messages to a model | E066⁺ → E086× | First gap E086 (MS02 → AI06) |
| Take over the current Lese draft | E094 → E095 | Connected |
| Draft to wider automation | E008 → E088× | First gap E088 (UI02 → UI07) |
| Download to durable resume | E037⁺ → E038⁺ → E089× | First gap E089 (FL04 → FL05) |
| Verified identities to invitation | E098⁺ → E017⁺ → E084⁺ → E063⁺ | Explicit composition |
| Teaching export to editable text | E099⁺ → E074 | Explicit composition |
| Export and reopen a portable draft | E009 → E010 | Connected |
| Local restart to selected publication | E009 → E100⁺ → E101× → E062⁺ | First gap E101 (WK11 → WK01) |
| One roster to scoped role administration | E102× → E103× → E104× → E105× | First gap E102 (ID01 → ID06) |
| Charter proposal to joint representation | E106× → E107× → E108× | First gap E106 (OR02 → OR03) |
| Multiple affiliations to a meeting representative | E103× → E118× → E119× | First gap E103 (ID06 → OR01) |
| Personal delegation across surfaces | E109× → E110× | First gap E109 (ID06 → AI07) |
| Room membership cannot confer a personal mandate | E111× → E113× | First gap E111 (ID06 → MS05) |
| Group history and participation | E085× → E112× | First gap E085 (MS03 → MS04) |
| From the draft plan to shared configuration semantics | E094 → E114× → E115× → E116× | First gap E114 (UI06 → UI08) |
| Copilot previews a scoped role change | E109× → E117× → E116× | First gap E109 (ID06 → AI07) |
| Personal editor entry and offline restart | E120 | Connected |
| Reviewed file transfer and offline recovery | E009 → E100⁺ | Explicit composition |
| Check acting identity and membership before delivery | E120 → E121× → E122× → E123× | First gap E121 (WK11 → WK12) |
| Reconcile delivery and custody after disconnection | E121× → E128× → E139× | First gap E121 (WK11 → WK12) |
| Self-hosted invitation, meeting and archive without Internet access | E124× → E123× → E103× → E104× → E105× → E126× → E112× → E127× | First gap E124 (OP05 → ID08) |
| Group deployment through succession and verified reading | E125× → E124× → E123× → E103× → E104× → E135× → E136× → E137× | First gap E125 (OP01 → OP05) |
| Owner recovery and current membership checks | E129× → E130× → E123× | First gap E129 (ID08 → ID09) |
| Opt-in independent helper recovery and revalidation | E131× → E132× → E123× | First gap E131 (ID08 → ID10) |
| Personal version readability and permanent loss | E133× → E134× | First gap E133 (WK11 → WK13) |
| Archive authorization and actual readability | E139× → E138× | First gap E139 (WK01 → OR05) |
| GUI and Lese succession preview with a separate read check | E114× → E154× → E137× | First gap E114 (UI06 → UI08) |
| Self-hosted backup and restore without a product account | E153× → E142× → E146× → E147× | First gap E153 (ID08 → CT01) |
| Pro link prerequisite · entitlement and available slot | E143× → E145× → E146× | First gap E143 (ID07 → CT02) |
| Pro link prerequisite · proof of work account control | E144× → E145× → E148× | First gap E144 (ID08 → CT02) |
| Owner selection and authorized Cloud Twin restore | E133× → E140× → E146× → E147× | First gap E133 (WK11 → WK13) |
| Named administrator with permission to back up an archive | E135× → E141× → E146× | First gap E135 (OR02 → OR05) |
| End future access by the former administrator’s Cloud Twin | E136× → E152× | First gap E136 (OR05 → OR06) |
| Delegate sync settings to a personal Copilot | E109× → E117× → E151× → E148× | First gap E109 (ID06 → AI07) |
| Move to an independent host and check the new copy | E146× → E149× → E150× → E142× → E146× → E147× | First gap E146 (CT03 → CT04) |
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
C0 is absent, C1 requires explicit composition, C2 has an application or tool entry. V0 has no execution credit, V1 covers source and test definitions, V2 adds a selected run for the specified revision and environment.
`?` means unassessed. Unlisted combinations are not scored as zero. Evidence types are D design, I implementation, R regression, A artifact, X joint and F field. This review assigns no X or F.
V2 covers only the stated `evidence.scope`. Neighboring edges inherit no execution credit.

<!-- current-network:start -->
| Coordinate | Capability | Plane | State | D/C/V/O |
|---|---|---|---|---|
| UI01 | Localized application shell and safe interaction | teaching-app | implemented | 2/2/2/? |
| UI02 | Page-local draft and Lese 0.5.1 actions | local-draft | implemented | 3/2/2/? |
| UI03 | Bounded payload import and local export | local-draft | implemented | 2/2/2/? |
| UI04 | Controlled payload editor and local language assistance | local-draft | implemented | 2/2/1/? |
| UI05 | External LSP and project workspace target | external-proposal | planned | 1/0/0/? |
| UI06 | Lese draft plan, verification and takeover | local-draft | implemented | 3/2/2/? |
| UI07 | Reviewed automation across work surfaces | external-proposal | planned | 1/0/0/? |
| TA01 | Teaching authentication and instance authority | teaching-app | implemented | 2/2/2/? |
| TA02 | Classroom discovery and invitation join | teaching-app | implemented | 2/2/1/? |
| TA03 | eBPF teaching template, attempts and saved scripts | teaching-app | implemented | 2/2/1/? |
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
| WK07 | Explicit share, invitation and revocation for one revision | review-router | prepared | 3/1/2/? |
| WK08 | Evidence-bound rule Review and generic Task acceptance | external-proposal | planned | 1/0/0/? |
| WK09 | One independent opinion on the invited revision | review-router | prepared | 3/1/2/? |
| WK10 | Explicit owner acceptance of an approved revision | review-router | prepared | 3/1/2/? |
| DM01 | Neutral domain definitions and typed teaching adapter | internal-preparation | prepared | 2/1/2/? |
| DM02 | Isolated executable plugin lifecycle | external-proposal | planned | 1/0/0/? |
| DM03 | Local payload catalog and built-in text adapters | local-draft | implemented | 3/2/2/? |
| DM04 | OS eligibility, permissions and mapping updates | local-draft | implemented | 3/2/2/? |
| DM05 | Selected report fields to a private review draft | local-draft | implemented | 3/2/2/? |
| RN01 | Local compiler and privileged eBPF execution | teaching-app | implemented | 2/2/1/? |
| RN02 | Local capacity leases and process budgets | teaching-app | implemented | 2/2/1/? |
| RN03 | Signed compute-worker probe and compile protocol | operator-tool | implemented | 2/2/2/? |
| RN04 | Durable generic Runs and managed isolation target | external-proposal | planned | 1/0/0/? |
| FL01 | Large-file staging, upload intent and chunk journal | internal-preparation | prepared | 2/1/2/? |
| FL02 | Published files and independent sharing grants | internal-preparation | prepared | 2/1/2/? |
| FL03 | Authorized manifest and chunk HTTP distribution | internal-preparation | prepared | 2/1/2/? |
| FL04 | Controlled file client, assembly and selected save | internal-preparation | prepared | 2/1/2/? |
| FL05 | User-facing delivery with durable resume | external-proposal | planned | 1/0/0/? |
| FD01 | Timed LAN discovery and unverified candidates | operator-tool | implemented | 2/2/1/? |
| FD02 | Explicit local federation node identity | operator-tool | implemented | 2/2/1/? |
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
| EV01 | Transactional resource outbox and delivery target | internal-preparation | prepared | 2/1/1/? |
| OP03 | Public API, SDK and declared module compatibility | teaching-app | implemented | 2/2/1/? |
| OP01 | Startup, diagnostics and SSH package operations | operator-tool | implemented | 2/2/1/? |
| OP02 | Owner telemetry and bounded event recovery | teaching-app | implemented | 2/2/1/? |
| OP04 | Tag-bound packaging and installation smoke check | operator-tool | implemented | 3/2/2/? |
| TM01 | Owned UTC and PostgreSQL compatibility | shared | implemented | 2/2/2/? |
| MS01 | Participant inbox, outbox and activity | review-router | prepared | 3/1/2/? |
| MS02 | Two-party text, history and private read positions | review-router | prepared | 3/1/2/? |
| MS03 | Conversation list and foreground refresh | review-router | prepared | 3/1/2/? |
| MS04 | Conversations independent of one share | external-proposal | planned | 1/0/0/? |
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
| ID08 | Independent work identity and acting capacity | external-proposal | planned | 1/0/0/? |
| ID09 | Owner recovery with an offline credential | external-proposal | planned | 1/0/0/? |
| ID10 | Pre-authorized independent recovery by helpers | external-proposal | planned | 1/0/0/? |
| WK12 | Local coordination of delivery and reconciliation | external-proposal | planned | 1/0/0/? |
| WK13 | Personal custody and per-version selection | external-proposal | planned | 1/0/0/? |
| WK14 | Per-version readability and permanent loss | external-proposal | planned | 1/0/0/? |
| OR05 | Organization archives and named administrator grants | external-proposal | planned | 1/0/0/? |
| OR06 | Archive handover preview, read check and revocation | external-proposal | planned | 1/0/0/? |
| CT01 | Replaceable, self-hosted Cloud Twin | external-proposal | planned | 1/0/0/? |
| CT02 | Private Pro work-account links and slots | external-proposal | planned | 1/0/0/? |
| CT03 | Scoped Cloud Twin access, decryption and revocation | external-proposal | planned | 1/0/0/? |
| CT04 | Retained backup and independent restore | external-proposal | planned | 1/0/0/? |
| CT05 | Multi-device sync, conflicts and deletion | external-proposal | planned | 1/0/0/? |
| CT06 | Migration between providers and exit | external-proposal | planned | 1/0/0/? |
<!-- current-network:end -->

### Evidence index

**Working-tree sample for WK11, E100 and E120 only.** The [local coordinator](../../frontend/src/features/tasks/localDraft/coordinator.ts) under [proposal #8](https://github.com/Team-silvortex/cyanrex-lab/issues/8) manages the open copy only. Linux x86_64, Node 24.21.0, Chrome 159.0.8154.112, Playwright 1.62.1, loopback sites, temporary profiles and synthetic minutes. All 16 relevant unit checks and all 109 browser checks passed. The 109 cover the whole suite, including [personal entry tests](../../frontend/tests/personalEntry.browser.mjs).

- E120 starts from the sign-in page. Prepare a bookmark, save, close the browser and reopen the confirmed revision offline in the same profile. Separate checks cover dashboard entry, interrupted writes, stale tabs and a stopped server. No physical power loss, replacement device or real Android acceptance.
- E100 downloads JSON from the ordinary editor with a mock workspace identity, imports it in another profile after review and saves separately. After an offline restart it checks local revision 1 and the entire re-exported JSON object. No workspace write occurs.
- Sample identifier `sha256:309ba418e2eca449364024e2e9c50e929e72ab70f2e6b281b87da276c1af34ca`. Combine the 21 relative paths from WK11 `sources` and `tests`, sort in byte order, run `sha256sum` on those files from the repository root and hash the full output including paths and LF with SHA-256. This identifies only those reviewed files. The tag evidence follows.

- [Main CI](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51559736171) and [tag CI](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399234) each passed eight jobs. R follows the tag's [job selections](../../.github/workflows/ci.yml), including [review SQL](../../scripts/test-platform-review-preflight.sh), [platform browser](../../scripts/test-platform-browser-ci.sh), [draft and plugin](../../scripts/frontend-task-browser-ci.mjs) and SDK cases. Repeated runs and unselected ignored tests add no credit.
- [Candidate validation](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399169) passed both jobs. OP04's A applies only to the [checked bundle](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399169/artifacts/17883602285). Field installation, recovery and performance qualification need separate evidence.
- The [frontend job](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399234/job/160378882561) passed all 86 Task and Lese browser checks, including [takeover and late replies](../../frontend/tests/leseTaskHost.browser.mjs). UI06, E094 and E095 now use tag evidence. AI01 uses separate settings unit tests in that job.
- The [Rust job](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51874399234/job/160378883004) checks workspace-qualified identities for ID01, a non-teaching task with no run for DM01 and the limits of management grants on private reviews for WK03.
- **Historical comparison.** [v0.8.4](https://github.com/Team-silvortex/cyanrex-lab/commit/4a1d40bbf42a7aba7a2a13f66c32b4b7f7c1e14b) has separate [main](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51521069090), [tag](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273827) and [candidate](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273863) runs. The six-file UI06 digest `afdc236ec3c098fbeea829e6979778416c9d488aff33ce4a858c765a8900ceaa` identifies the December 24 local sample only.
- See the [testing guide](testing-guide.md) for fixture and deployment boundaries. This inventory adds no physical Android, live provider, geographically separate node or production acceptance.

### Interfaces with the team design

| Team ID | Cyanrex evidence | What joint acceptance still needs |
|---|---|---|
| E04 · Gewyvern | DM05, E096–E097, a fixed report fixture becomes a summary and is explicitly published | A pinned real producer, authorized inputs, original evidence and positive and negative cases |
| E05 · Lese | UI02, UI06 and [the 0.5.1 revision and integrity pin](../../frontend/vendor/lese/pin.json) | Independently verified registered actions with takeover, per-step outcomes and revocation |
| E11 · Kyuubiki / Viento | WK02, WK07 and WK09 describe revision and review requirements | An agreed artifact contract, source revisions, rejection fixtures and independent review |

Team IDs and local three-digit edge IDs have separate namespaces. These interfaces remain candidates pending joint acceptance.

## Maintenance and history

```bash
node scripts/check-current-capability-network.mjs
node scripts/check-current-capability-network.mjs --chains en
node scripts/check-current-capability-network.mjs --markdown en
node --test scripts/tests/currentCapabilityNetwork*.test.mjs
node frontend/scripts/sync-course-docs.mjs --check
```

The structural check reads the graph, validates references and checks historical mappings. It runs none of the referenced product tests.
Edit the machine graph and both reading views in `docs/`. Regenerate the course mirror with `npm --prefix frontend run sync:course`.
The [0.3.8 network](functional-network.md), [0.5.4 maturity snapshot](capability-maturity.md) and 0.7.2 archive retain their original evidence.
See the [platform network](platform-network.md) for component history and [project status](project-status.md) for release boundaries.
