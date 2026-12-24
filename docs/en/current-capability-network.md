# Current capability network and tensor context

[简体中文](../zh-CN/current-capability-network.md) · [Machine inventory](../current-capability-network.json) · [Architecture map](architecture-map.md) · [Architecture proposal](next-architecture.md)

**2026-12-24 · v0.8.4**　Two people can discuss, review and explicitly accept a saved version of meeting minutes
in one workspace when the host mounts the review router. A person starting at `/tasks/new` still has a local draft.
The first missing connection is a confirmed server save **E014**. Even the private Task page lacks a direct path to sharing **E083**.

## Follow a set of meeting minutes

| Starting point | What works today | What would establish the next step |
|---|---|---|
| [Normal draft](editor.md) | Pick, preview, edit, download and reopen JSON. IDs belong to the page | Save to a selected workspace and reopen the exact revision after sign-in. Never silently overwrite on conflict or a lost reply |
| [Private host](platform-loopback-host.md) | A limited Session can reopen owned Tasks. Explicit body saving supports text publication and revision changes | Start at a saved revision and distinguish preflight, read-only access and a review invitation |
| [Separately composed review page](review-http.md) | Choose a revision and one recipient. Discussion, opinion and owner decision have separate records | Use three independent Sessions. Revoke one share without affecting the other and reconcile a lost decision reply |
| [Another paired device](review-http.md#read-only-message-sync-between-paired-devices) | The Linux library pulls one share's text for the same participant. The browser has no pull control | Disconnect after 20 messages and revoke the share. A request for message 21 must fail with the cursor still at 20 |
| [Your own model](ai-agent-integration.md) | Hand off one text request through files, inspect the result and append a new item | Preview the exact proposed disclosure in a conversation and cancel. No post or edit without confirmation |

```mermaid
flowchart LR
  D["Local draft"] -.->|E014| S["Private Task page"]
  S -->|"E020"| T["Exact saved revision"]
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

The baseline is the [v0.8.4 commit](https://github.com/Team-silvortex/cyanrex-lab/commit/4a1d40bbf42a7aba7a2a13f66c32b4b7f7c1e14b).
**UI06, E094 and E095** describe the Lese handoff recorded in the working tree before its inclusion in v0.8.5. The local labels below identify that evidence. All other implementation evidence refers to v0.8.4.
The inventory also includes proposed capabilities. Totals measure scope and cannot yield a completion percentage.

| Measure | 2026-12-07 | 2026-12-24 |
|---|---:|---:|
| Coordinates | 44 | 63 |
| Directed edges | 61 | 99 |
| Representative paths | 10 | 30 |
| Missing connections | 23 | 30 |

- **Continuity.** The [0.7.2 working-tree snapshot](../capability-network-2026-12-07.json) is archived byte for byte. All 44 coordinates, 61 directed edges and 10 original paths included in 0.7.3 remain traceable. Earlier mappings cover 70 coordinates without inheriting their scores.
- **Changes in scope.** WK07 now covers same-authority grants and revocation. FD03 and FD04 have proof and pairing implementations. E041 and E042 now connect. The other 21 previous gaps remain. Nine of the 38 new edges are missing, accounting for the higher gap count.
- **Intentional boundaries.** E025 keeps private opinions private. E040 prevents adopting an announced identity as one's own. E048 separates the local guide from model tools. An actual invitation starts at E062. An operator can separately request proof via E072.
- **Evidence coverage.** 30 coordinates have an application or tool entry, 21 require explicit composition and 12 are proposals. Of 36 coordinates with scoped regression evidence, 35 refer to the tag and one to local changes. Another 15 have source and test definitions only. The remaining 12 have design evidence only. Operations are unassessed throughout.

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
| UI02, UI06, UI07 | Pinned Lese 0.5.1 can change a title and add a blank item with page consent. Local changes show a plan, verify effects and hand back control while retaining applied edits | Registered actions, per-step consent, cancellation and reconciliation across surfaces |
| AI01, AI02 | Teachers store connection descriptions. SDK hosts select tools, provide guidance and approve writes | Trusted hosts retain secrets. Tool declarations do not create an autonomous AI03 identity |
| AI04, AI05 | Standalone `cyanrex-text` supports five protocol options. Choose a model, preview, submit once and review the result before appending | AI06 needs a disclosure, cancellation and posting policy inside a conversation. Real providers remain unverified |
| RN03, RN04 | Signed compute workers support probes and compilation checks | Durable generic runs, restart reconciliation and isolation evidence |

## Paths and their first gaps

Of 30 representative paths, 6 have entry points throughout (including one local-only change), 8 need explicit composition and 16 have gaps.
They traverse 55 distinct coordinates and 72 distinct edges. The seven gaps outside these paths follow the table.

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
| Local changes only · takeover | E094 → E095 | Connected |
| Draft to wider automation | E008 → E088× | First gap E088 (UI02 → UI07) |
| Download to durable resume | E037⁺ → E038⁺ → E089× | First gap E089 (FL04 → FL05) |
| Verified identities to invitation | E098⁺ → E017⁺ → E084⁺ → E063⁺ | Explicit composition |
| Teaching export to editable text | E099⁺ → E074 | Explicit composition |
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
| UI06 | Local change only · Lese plan, checks and takeover | local-draft | implemented | 3/2/2/? |
| UI07 | Reviewed automation across work surfaces | external-proposal | planned | 1/0/0/? |
| TA01 | Teaching authentication and instance authority | teaching-app | implemented | 2/2/2/? |
| TA02 | Classroom discovery and invitation join | teaching-app | implemented | 2/2/1/? |
| TA03 | eBPF teaching template, attempts and saved scripts | teaching-app | implemented | 2/2/1/? |
| ID01 | Neutral collaboration identities and resource contracts | internal-preparation | prepared | 2/1/1/? |
| ID02 | Identity, membership, policy and lifecycle audit | internal-preparation | prepared | 2/1/2/? |
| ID03 | Durable Session, account and current-authority commands | internal-preparation | prepared | 2/1/2/? |
| ID04 | Explicit provisioning and read-only reconciliation | operator-tool | implemented | 2/2/2/? |
| ID05 | Workspace membership administration | external-proposal | planned | 1/0/0/? |
| WK01 | Revision-fenced Task content and owner commands | internal-preparation | prepared | 2/1/2/? |
| WK02 | Immutable Artifacts and exact owned text publication | internal-preparation | prepared | 2/1/2/? |
| WK03 | Private human Review history and exact targets | internal-preparation | prepared | 2/1/1/? |
| WK04 | Draft planning, checkpoints and journaled publication | internal-preparation | prepared | 2/1/2/? |
| WK05 | Low-privilege retained platform host and native TLS | private-host | implemented | 2/2/2/? |
| WK06 | Private Task routes and opt-in Session UI saves | private-host | implemented | 2/2/2/? |
| WK07 | Explicit share, invitation and revocation for one revision | review-router | prepared | 3/1/2/? |
| WK08 | Evidence-bound rule Review and generic Task acceptance | external-proposal | planned | 1/0/0/? |
| WK09 | One independent opinion on the invited revision | review-router | prepared | 3/1/2/? |
| WK10 | Explicit owner acceptance of an approved revision | review-router | prepared | 3/1/2/? |
| DM01 | Neutral domain definitions and typed teaching adapter | internal-preparation | prepared | 2/1/1/? |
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
| AI01 | Teacher-reviewed AI connection profiles | teaching-app | implemented | 2/2/1/? |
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
<!-- current-network:end -->

### Evidence index

- [Main CI](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51521069090) and [tag CI](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273827) each passed eight jobs. R follows the tag's [job selections](../../.github/workflows/ci.yml), including [review SQL](../../scripts/test-platform-review-preflight.sh), [platform browser](../../scripts/test-platform-browser-ci.sh), [draft and plugin](../../scripts/frontend-task-browser-ci.mjs) and SDK cases. Repeated runs and unselected ignored tests add no credit.
- [Candidate validation](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273863) passed both jobs. OP04's A applies only to the [checked bundle](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/51533273863/artifacts/17745479745). Field installation, recovery and performance qualification need separate evidence.
- Local UI06 used Node 22.23.2, Chrome 159.0.8154.112, Playwright 1.62.1, real local Wasm and simulated sign-in for [takeover before append and during verification](../../frontend/tests/leseTaskHost.browser.mjs). Hashing the output of `sha256sum` over the six paths, sources then tests in inventory order, gives `afdc236ec3c098fbeea829e6979778416c9d488aff33ce4a858c765a8900ceaa`. This identifies only the reviewed sample.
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
