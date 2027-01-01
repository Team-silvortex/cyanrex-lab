# Cyanrex Next Generation Architecture

Long-term architecture proposal v0.5 · Initial draft 2026-09-27 · Historical comparison 2026-10-03 · Network review **2026-12-29**

Target repository: `Team-silvortex/cyanrex-lab` · This work does not reset the Cyanrex software version line.

**Cyanrex is a local-first, decentralized collaboration platform.** People can work independently or form workspaces, meeting rooms and autonomous organizations with others. Each organization can choose its own terminology. The teaching example retains teachers, students and eBPF courses.

**Version 0.8.8.** [Work identities and self-managed groups](work-groups.md) implement a small part of the common membership model on one trusted computer. Individuals keep their credentials. Each group grants membership separately from posting delegation. The host stores plaintext archives. Handover requires explicit acceptance by a named member. The broader organization and recovery models remain design goals.

## 2026-12-29 Step into a disagreement and hand the remaining work back

“Get the minutes ready to deliver. Keep the budget figures. Ask me if the date is disputed.” A person can give that instruction without knowing which tools handle search or formatting. When they return, they should be able to tell **who received which revision, where people disagree, what needs their decision and who carries on afterwards**. A local correction should affect only the commitments it changes.

**What exists.** The author delivered the third edition of the minutes and kept the fourth private. In v0.9.0, [delivery checks](editor.md#deliver-one-local-text), [review of a specific revision](review-http.md#invite-someone-from-a-saved-version) and [quoting a single post in another group](work-groups.md#cross-group-sharing) each refer to a specific object and outcome. The receiving group publishes a separate copy with its own ID. Version 0.9.1 adds local passage lookup (UI10) and [a way to return to one discussion](review-http.md#conversations-and-message-history) (MS03). A reader can check formal activity, find the first unread message, compare two originals and return to a draft. A previous jump to a long passage left its first line above the screen. A text match alone tells us little about whether a reader can start at the beginning, check the wording and return to their own draft.

**When to interrupt.** In one synthetic case on the real host, the author’s third edition of the minutes was task revision 2. A reader may just need to know that a colleague has yesterday’s delivery and today's draft is still private. The shared task revision is available for closer inspection regardless of the filename. A Thursday submission and Friday venue access may both be correct. Establish what each date refers to before treating different dates as a dispute.

**Prototype in 0.9.1.** In [Compare messages](review-http.md#conversations-and-message-history) a reader can follow two dates for the same item to both originals, keep one, keep both or leave the item undecided. Other dates, such as layout and room access, stay in the preview. After an explicit insertion, changing a choice revises only the corresponding untouched lines from this comparison. A person retains control of a line even if they edit it back to its original wording. Other choices still work. This tests how far a single intervention should reach. The preview recognizes a small set of date formats and cannot establish whether two speakers actually disagree.

**Matching words are reading cues.** In a synthetic meeting, an entry equivalent to “Copy: wait for sign-off” withdrew the two-date shortcut. A sentence saying that copy required approval left both dates available. Readers can now follow the exact wording to another loaded message, check the condition and return with the same choice and unsent reply. Literal matches can miss a renamed item or include unrelated remarks. People can inspect the source without first having to explain why they changed their minds.

**Where a third opinion belongs (0.9.2, verified locally).** An author and a reviewer suggest three different copy deadlines. A later message says “Submission depends on editorial sign-off.” Readers can search for “Copy” and “sign-off” separately, choose two messages to compare and keep another beside them. Only the chosen pair supplies dates. Leaving the deadline undecided preserves the budget and everyone’s original words. Closing the comparison keeps the unsent draft on the page. On return, the published condition is still in the thread. Which message the reader kept as a reference stays private. This gives a future assistant a clear limit when it resumes work. A reader’s choice of background material cannot establish a team decision.

**What remains to test.** The table describes the broader goal. Date comparison runs on the page. No model receives the messages. An assistant that can independently revise the minutes and resume after the reader leaves remains future work.

| Moment | Desired outcome | Boundary |
| --- | --- | --- |
| The author leaves | Continue formatting within the original remit, preserve the budget and set the two proposed dates side by side | Unrelated work can proceed. Keep unsupported claims open and the private fourth revision out of the discussion |
| The author returns | Show changes since the last decision. Let the reader follow “Thursday or Friday?” to both original statements on the same revision and expand the context | Distinguish speakers, revisions, quotes and interpretations. Preserve dissent. Agreement in chat cannot submit a review |
| The author corrects one point | “Leave the date blank for now. Carry on with the rest.” Keep the delivered third revision, the budget and the unsent personal draft intact | Preserve the delivery record. Review a new revision separately. Carry over neither approval nor a lasting preference inferred from a single exception |
| The author leaves again | Continue the remaining authorized work. Next time show new results, unresolved questions and any reason work stopped | Recheck the revision and participation rights. Pause affected work if either changed. Check the original receipt for uncertain delivery and leave it unresolved if no evidence is available |

**How to disprove it.** If a reader must reread the entire chat to describe the dispute or take over every step after changing the date, the experience falls short. Someone proofreading a contract may want to read every line. Keep the full source accessible. Validate one handback with ordinary minutes before generalizing.

**Local review in 0.9.3 · 2027-01-01.** In the library and the editor, a reader can keep both dates, look up the condition, return to each source passage and [take review notes](editor.md#take-review-notes) without picking a winner. A personal comment travels separately from the quoted lines. A reader who confirms the text file in another draft adds one item. The [seven local Lese tasks](current-capability-network.md) cover individual decisions on one page. The file carries no ongoing assignment, proof of delivery or formal decision. Resumption across pages (UI07) and personal delegation (AI07) remain unverified.

## 2026-12-26 Common membership, autonomous organizations and LeseLang

The [Space design book](https://chatgpt.com/space/page_df9d171ac64c819198eda0399c8929ed) records the decisions on member autonomy, group self-hosting and optional Cloud Twins. The [sixth capability review](current-capability-network.md) distinguishes v0.9.0, local discussion search added after the tag and open boundaries. The original vision of a precursor to the Nuis OS collaboration environment remains historical context.

| User question | Coordinates and current boundary |
|---|---|
| Can a group collaborate without product accounts? | ID08 joins a group on a trusted local machine. Owner delivery WK12 uses a separate workspace session. Multi-device hosting OP05 remains open. ID07 covers optional product entitlement |
| Who can recover the identity after all devices are lost? | ID09 defaults to the owner alone. The owner may separately enable ID10 independent helper recovery in advance |
| Which versions remain readable after recovery? | WK13 personal custody and WK14 version-level readability distinguish permanent loss of identity from permanent loss of data |
| Who can read archives after a handover? | OR05 and OR06 cover per-item trial reads and succession in a plaintext group archive. Organizational grants and successful decryption still need separate evidence |
| What can a Cloud Twin access? | CT01 replaceable hosting, CT02 optional Pro links and CT03 asset grants. Test CT04 backup, CT05 sync and CT06 migration independently |

Of the 16 original design coordinates, ID08, WK12, OR05 and OR06 have the limited implementations above. OR07, OR08 and WK16 track group admission, speaking mandates and original receipts. Two current owners can agree to quote one of their own direct posts (OR09, MS06) and check its receipt independently (MS07). Each group retains its own history. Acceptance on two physical Linux hosts is pending.

### Groups run their own collaboration services

**Design goal.** A group should be able to establish and operate an organization on the devices and servers it chooses. Even if nobody has a Silvortex account, the group can admit members, set rules, hold meetings, deliver work, revoke permissions and hand over archives. Individuals, organizations and alliances choose their own deployment arrangements.

| Where work happens | Who decides the rules | When Silvortex is unavailable |
|---|---|---|
| Personal device | The holder chooses a work identity and looks after private records | Local work continues. Material already on the device requires no product sign-in or renewal |
| Self-hosted organization | The group manages membership, roles, meetings, tasks and storage | Members who can reach the group's services can collaborate, including inviting new members and changing who is in charge |
| Several organizations working together | Each party confirms representatives, scope, custody and exit terms | The parties use connections they choose without requiring an official directory, central approval or common subscription |

**As a group grows**, it can add capacity, distribute administrative responsibilities or federate with independent deployments. Participants retain control of rosters, authorization decisions, shared records and recovery. [Cloud Twins](#cloud-twins-and-replaceable-hosting-services) can be self-hosted. Silvortex Pro slots apply only to that hosting offer. They place no limit on group size, membership or collaborations in self-hosted deployments.

**Proposed first acceptance exercise.** Keep the LAN connected and block external access on a fresh deployment that has never signed in to Silvortex. Create an organization, invite two members, discuss minutes, deliver a chosen revision, transfer responsibility, revoke the prior mandate, restart and check records and permissions. Require no official account, online activation, official relay or model service.
Separately disconnect the client from the group's own services. Private writing continues and unconfirmed shared outcomes remain pending. Check original receipts and current grants on reconnection. This tests independence. Capacity at scale and recovery from failures require separate trials.

### Start with personal work

**Verified WK11 scope.** Open the [local draft](editor.md#local-draft) from the sign-in page and prepare the offline entry. Write minutes without signing in or configuring a model, save and restart offline. The same browser profile unlocks the confirmed revision. An interrupted candidate requires a separate decision. This is E120.
Moving from the regular editor requires an export, a reviewed import and a separate save (E100). The first E101 flow is documented in [Deliver one local text](editor.md#deliver-one-local-text). Version 0.8.8 supports keeping one selected revision, confirming delivery as yourself on the host and checking that revision independently. Delegation is still out of scope.
During a disconnection, private work should continue. Distinguish local edits, the last confirmed shared state and unknown outcomes. Reconcile the original record on reconnection. Long-term reliability requires power loss, network interruption, restore and revocation exercises.

The local library FL06 and draft WK11 have independent page sessions (WK15). FL07–FL10 distinguish portable references, a shared card, a private upload and an original grant. Browser save FL05 requires recipient confirmation. See [development order](development-order.md) for disconnection and revocation checks.

### Product entitlement and work identity

Someone using one client can write private notes, review a document on behalf of organization A and join a meeting independently in B. At each change of context the client should make it clear **who is acting, whom they represent, which task they are working on and which grant covers the action**.

| Question | Who answers it | Boundary |
|---|---|---|
| Which product services are available? | A future Silvortex product entitlement, similar to a serial number | A subscription alone conveys no data or task access. A separate [Pro Cloud Twin link](#silvortex-pro-cloud-twin) can grant access to and decryption of specific material |
| In what capacity am I participating? | A work identity held by an individual or organization, with a mandate when representing another party | Proof can be presented to the task independently of a product account. Selecting an identity confers no membership |
| May this change take effect? | The membership, resource and action rules accepted by that task | Check the target organization, task, revision and current grant. A role in A conveys no authority in B |

**Local unlock** opens a private copy only. Product and work authentication are independent. A draft passphrase serves neither purpose.
The existing `/auth/login` still serves the current deployment. The [membership model](../../engine/src/models/collaboration/identity.rs) and [session commands](collaboration-session-commands.md) are useful starting points. Independent work identities across organizations remain a design goal.

### Local coordinator

The proposed coordinator keeps the context of each piece of work on the device. Private writing works offline. When the user chooses to share, show the acting identity, represented party, target workspace, task and exact revision. A change to any of these requires another review. Offline clients can report the last confirmed shared state. A local receipt cannot establish remote acceptance. On reconnection, check the original outcome and current permissions first.

The website's [local draft](../../frontend/src/features/tasks/localDraft/coordinator.ts) and [file collection](local-files.md) each create a [local coordinator](../../frontend/src/features/personal/coordinator.ts). They share the code for locking, unlocking, switching revisions and recovering interrupted saves. Each has a separate database, encryption context and unlock state. The collection stores a list. Links to original files last only for the current page.

Pages handle editing and confirmation. The [page session](../../frontend/src/features/personal/useRecordSession.ts) handles reopening, busy state, locking on page exit and late results. The draft page immediately hides and clears the editor on exit. The collection can keep a temporary selection only in an ordinary unsaved editing tab with no protected record, open prompt or active record operation.

Locking invalidates the operation immediately. An outstanding browser read can still finish, but its result cannot reach the reopened page or trigger a download. After preparing a text handoff, the coordinator checks the original revision again before download. The [record layer](../../frontend/src/features/personal/record.ts) and [IndexedDB](../../frontend/src/features/personal/indexedStore.ts) compare and write in one transaction, then confirm through a separate read. Reopen to check an uncertain write. No daemon, work credentials or cross-node writes are involved. See the [local and workspace checks](testing-guide.md#local-workspace).

Relevant precedents include [Holochain Conductor](https://developer.holochain.org/resources/glossary/#conductor) for coordinating application and identity contexts on a device,
[W3C DID](https://www.w3.org/TR/did-core/#authentication) for authentication and [Verifiable Credentials](https://www.w3.org/TR/vc-data-model-2.0/) for presenting claims.
[Matrix room rules](https://spec.matrix.org/latest/rooms/v12/#authorisation-rules) illustrate local authorization and [Fabric endorsement policies](https://hyperledger-fabric.readthedocs.io/en/latest/endorsement-policies.html) illustrate joint approval. These are references only. Personal writing requires no global ledger.

### Establishing and recovering a work identity

**Design decisions, pending implementation.** A work identity is a persistent virtual identity for collaboration. Its holder can change devices, and one device can serve multiple identities.
The identity proves who is acting. Private data, organizational records and device pairings have separate controls. Recovering an identity does not automatically restore the ability to decrypt any of those records.

**The holder chooses a recovery policy before losing all devices.**

| Prior choice | Available recovery paths | Insufficient evidence |
|---|---|---|
| Holder only, the default | The holder uses a separately stored offline recovery credential | Access to the product account cannot replace a lost recovery credential |
| Holder opts into independent group recovery | The holder retains the original path. Even if the credential is lost, the agreed number of preselected helpers can recover the identity together | Too few approvals, a superseded roster, counting one helper twice or combining approvals for different requests |

Before enabling the second path, show the helpers and required count. Make clear that **enough helpers acting together can take control of the identity**. Nobody can appoint new helpers after losing access.
Being a helper confers no right to read content. Someone who takes control may request access as the recovered identity. Each custodian still needs to check the new device and current permissions.

**Proposed flow.** A locally created identity can start working independently. On joining an organization, the organization verifies the identity and establishes a local membership. The existing [PrincipalRef](../../engine/src/models/collaboration/references.rs) includes both an authority and a principal ID. Matching names, a shared product account or [device pairing](federation-node-identity.md) cannot merge records across authorities.
When an old device is available, confirm the new device and retirement of the old one separately. After total loss, use the preselected recovery policy and replace the lost device authorizations. Show each party's confirmation separately, marking outstanding checks as pending. If continuity cannot be proved, create a new identity and request fresh invitations. Preserve prior attribution and receipts.

### Who looks after the data

**Design decisions, pending implementation.** The author, represented party and custodian may differ. Individuals manage encryption and backups of private material. The organization determines custody, succession and recovery of its records.
**The organization retains its assets. Encryption and decryption rights bind to individual administrators' work identities.** Each grant identifies the administrator, represented organization, assets and permitted actions. The same person managing A and B needs separate grants. A job title, shared account or server alone cannot stand in for an individual holder.

| Material | Who can read it | When people or roles change |
|---|---|---|
| Personal notes on a device | The individual decides. Organizational roles and product entitlements confer no access | A usable copy and its unlock material are still necessary. The current [local draft](editor.md#local-draft) passphrase cannot be reset |
| Records held by A, including confidential meeting archives | A's current highest administrator can read all records in A's custody. Other members need applicable grants. Ordinary administration alone confers no blanket reading rights | A can hand over records after the author leaves. On succession, make retained archives available to the new highest administrator and stop granting fresh access to the predecessor |
| A joint task between A and B | Identify the custodian and the exact revision each party will receive before delivery. If each retains a copy, each highest administrator can read the copy in their own organization's custody | Ending the collaboration does not erase copies legitimately received by the other party. A parent organization or alliance gains no access to a member's archives through affiliation alone |

The highest administrator's reading authority covers only material in that organization's custody. It confers no right to sign as the author, take over a member's identity or unlock a private copy. Reading still requires a working decryption path. Appointing a new administrator cannot recreate lost decryption material. Revocation cannot recall plaintext already read or copies already exported.
We propose recording access for organizational review. If the predecessor later recovers their work identity on a new device, the organization still checks current grants. Mutual recognition, key custody and offline revocation mechanisms remain open design questions.

### Organizations set their own handover rules

**The organization chooses the holders, approval requirements, succession arrangements and risks it accepts.** Policy options could include a single custodian, several independent holders or joint approval. The platform imposes no universal headcount, appoints no automatic successor and retains no universal credential to decrypt an organization's records.

**Proposed first tool.** A handover preview lets a person using the GUI or Lese ask “If we revoke Lin's grant now, who can still open these records?” The read-only preview lists affected assets and revisions within the operator's scope without reading the content. Each organization decides which risks warrant a warning or an additional approval.

| Known facts | What to show | Organizational options |
|---|---|---|
| No other known holder after revocation | List the records that could become inaccessible | Grant access separately, proceed under local policy or make other arrangements |
| Zhou is authorized but untested | Authorized, recovery unverified | Zhou can use their own identity to test reading a specific revision in the self-hosted environment |
| Successful test read | Record the verified revision, time and accountable individual | Keep the receipt. Check other revisions, attachments and backups separately |
| Group services unreachable or grants changed | Pending verification, previous conclusions no longer current | Recheck grants and original receipts |

A warning conveys no rights and should not interfere with emergency revocation permitted by the organization. Losing the last known grant signals risk. It does not establish permanent loss.

### Permanent loss is possible

**People and organizations may decline additional recovery paths and accept the consequences.** When creating an identity, archiving encrypted material or removing the last known path, show which identities, revisions and attachments could be permanently lost. Never keep a hidden universal unlock mechanism for the platform, highest administrator or provider.

| Situation | What to communicate |
|---|---|
| A service is offline, too few helpers are available or an unlock attempt failed | Verification or unlock is currently unavailable. Keep the original record and avoid declaring permanent loss |
| A separately authorized path remains | Show its exact scope. For example, a Cloud Twin may still read revision 4's text without access to attachments or control of the work identity |
| Work credentials are permanently lost and every identity recovery path has failed permanently | The original work identity cannot be recovered. A new identity can seek new invitations without inheriting grants or rewriting attribution |
| Only ciphertext remains and all decryption and recovery paths are confirmed permanently lost | This revision cannot be decrypted. Resetting a product account, appointing a new administrator or changing providers cannot restore its contents |

Assess identity and data separately. A holder might recover the identity and lose the original document, or lose the identity yet retain an independent copy. If external backups cannot be inventoried, report only the verified scope. Irrecoverability triggers no automatic deletion or overwrite.

### Impact of losing a credential

**The easier a credential is to lose, the less important the data that depends on it alone should be.** Custodians assess importance by the consequences of loss. A public charter may require permanent retention, while a temporary note may be confidential. Evaluate both recovery after loss and what someone who finds the credential could read.

| Example | Credential lost | Credential in someone else's hands |
|---|---|---|
| A temporary session and reproducible preferences | Start again with at most the current session's progress lost | Limit exposure to the session's narrow scope. The credential alone cannot change recovery settings or open important archives |
| A personal original intended for long-term use | The owner can verify a backup and its unlock path away from the original device | Losing control of a cloud account authorized to decrypt backups puts the authorized material at risk. Originals outside the link must stay isolated |
| Official organizational records | Rehearse handover using the organization's planned recovery path with both the author's and the former administrator's devices unavailable | Confirm the actor and current authority again for sensitive reads. Neither a former administrator's stale session nor a personal recovery credential alone can retrieve the archive |

**Proposed check.** Take the original device out of service and restore a specific revision. Then provide only one lost everyday credential and check the limits of its authority. Storing the only copy and its only unlock material on one device risks losing both together. The current single-slot draft confirms only a local write. A remembered passphrase cannot reconstruct a lost sole copy. See [NIST SP 800-57 Part 1, Appendix B](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-57pt1r5.pdf#page=148) for recovery considerations.

**Example delivery.** The author has written revision 4 of private minutes and chooses to send only revision 3. Both the UI and Lese should first disclose “Organization A will hold revision 3. Its highest administrator can read it.” Check A's receipt after delivery. Revision 4, private history and unlock material stay personal. A meeting recorded for organizational custody should disclose its audience before recording starts.

**Joint acceptance scenario.** While all devices are lost, A withdraws the review mandate and B retains the independent meeting membership. After recovery, check the original submission receipt first. Refuse a resubmission under the old mandate. Participation in B resumes after B's own check. A's highest administrator can still read archived revision 3 and cannot retrieve private revision 4. Without a personal backup, recovering the identity cannot reconstruct revision 4.

See [W3C DID recovery](https://www.w3.org/TR/did-core/#did-recovery), [verification relationships](https://www.w3.org/TR/did-core/#verification-relationships) and [IETF group access control](https://www.rfc-editor.org/rfc/rfc9750.html#section-6.4) for technical context. Cyanrex sets its own recovery defaults and highest administrator reading policy.

### Membership and representation

- **ID06** gives people, AI and organizations a common membership model. One roster, roles and resource policies determine participation. Preserve provenance and accountability. Display names and model choices confer no rights.
- **OR01 and OR02** let organizations join several others while keeping internal autonomy. Each defines its own hierarchy, terms, roles, resource scopes and actions. Membership grants do not propagate by default. Cycles add no rights. Leaving one association should preserve other independent memberships.
- **AI07 and MS05** distinguish a personal mandate from participation in one's own capacity. A Copilot can be bound to an account or an explicitly authorized application. The goal is for users to choose whether to delegate almost any application action through Lese on an ongoing basis and to take over at any time. An independent participant uses their own role. Automated actions also require host permission. Record the actor, the represented party and the applicable grant.

For example, the same assistant may prepare private notes and participate in a meeting. A room request for minutes gives no access to those notes. Revoking the mandate leaves the independent membership intact. Copies already disclosed need separate handling.

**Open decisions.** OR03 proposes versioned charters with change previews. OR04 concerns representative terms, replacement and decision rights in a joint workspace. Voting, co-approval and the conditions for sharing memory across rooms remain open.

### Lese as a native interaction protocol

LeseLang is shared Silvortex infrastructure. Cyanrex should design GUI and Lese actions together, with explicit descriptions, authorization, observable results and takeover (**UI08**). The application owns collaboration policy. Shared requirements for describing, verifying and handing over actions can inform Lese. Users choose their model and provider.

**UI09** starts with templates and lets users inspect roles, actions, scopes and expiry on demand. Copilot may preview changes based on settings it can read. Manual configuration remains available without a model. Manual and delegated edits should follow the same rules. An authorized party must decide any expansion of scope. Stale previews must preserve intervening edits.

The longer-term test is for a client with no Cyanrex-specific adapter to use the published Lese contract and application descriptions alone to complete the same bounded edit in two locales, recognize a refusal and hand back control. Kyuubiki, Viento Studio, Gewyvern, Suzaku-map and the future ns-nova integration each need independent checks. Cross-product acceptance is separate.

### Cloud Twins and replaceable hosting services

**Design decisions, pending implementation. A Cloud Twin extends an individual's presence to the cloud. Responsibility stays with that individual.** An organization recognizes one membership for the same work identity across desktop, mobile and the Cloud Twin. Enabling it creates no extra meeting seat or independent bot identity. Work accounts and self-hosted collaboration continue when it is disabled.

People and groups can build, extend or replace their hosting services. For example, Lin can run a compatible service on a home NAS, and A can provide hosting exclusively on its LAN. Even if collaboration and the twin share a server, disabling the twin should leave membership intact. Self-hosting requires no Silvortex account, official registry or Pro license.

**An active link also gives the holder's cloud account the right to access and decrypt authorized material.** The personal account, linked identity list and personal data are private. Providing storage or operating the service confers no decryption rights. Each organization can verify only the identity and grants relevant to its own collaboration.

#### Extending hosting services

**We propose a public, versioned hosting interface with compatibility examples.** The local coordinator checks work identities, mandates, asset scope and receipts. Providers advertise supported operations and capacity. The GUI and Lese configure the same interface so collaboration logic stays independent of vendor choice.

| Capability to verify | Requirements for adoption and exit |
|---|---|
| Connect a self-hosted service | Allow manual selection and verify service identity, interface version, capacity and supported operations. A backup-only service exposes only backup. Never silently switch providers |
| Backup and restore | Store and retrieve selected content and manifests by revision. Verify receipts. Offer a portable export readable outside the original service, identifying unlock requirements and missing items |
| Incremental sync | Distinguish additions, changes and deletions. Check grants by individual and asset. When unavailable, keep local changes without silently sending them elsewhere |
| Migration and revocation | Confirm destination and scope separately. Move selected revisions, verify their content at the destination, then handle the old link. Do not transfer live grants, sessions or queued actions |

**Proposed acceptance exercise.** With Silvortex unreachable, use two independent implementations to back up, migrate and restore the same minutes on a replacement device. Turn off the old service and verify the destination copy, attachment manifest and original attribution. Stop all twin hosting and confirm that the self-hosted organization can still admit members, revoke grants and continue working. If migration is interrupted, retain the last confirmed copy and show incomplete items.

#### Grants for personal and organizational assets

**Personal device replacement.** The owner authorizes the cloud account to back up and decrypt the text of revision 4 of private minutes, excluding recordings, attachments and later revisions. Even after losing all previous devices, the holder can retrieve the backed-up text by proving control of the cloud account on a new device while the link and grant remain valid. Control of the work identity follows its own recovery policy. Access to data conveys no authority to sign a review.

**Organizational assets in a Cloud Twin.** Administrators enable their own twins for authorized organizational assets. Even when using an enterprise account, the organization grants rights to individuals. Check the administrator's encryption and decryption rights, the organization's permitted sync scope and the individual's selection. Only the intersection enters that administrator's twin. Custody and ownership stay unchanged.
Each operation identifies the accountable individual, represented organization, actual actor, grant and scope of data. When an assistant acts through Lese, preserve the delegation as well. Use a locally recognized member reference for accountability without exposing the personal cloud account, unrelated affiliations or unrelated content.

**Handover example.** A transfers responsibility for revision 3 from Lin to Zhou. In a routine handover A can authorize Zhou personally, verify that Zhou can read revision 3 through the group's services, then revoke Lin's grant and future access through Lin's twin. Zhou can optionally enable a twin under Zhou's own link and grant. Zhou gains no access to Lin's account, private revision 4 or identity in B. Existing receipts retain the responsible individual at the time.

**Proposed linking rules**

| Stage | Operation and boundary |
|---|---|
| Link | Verify the hosting service, the individual who controls the twin, the work account and scope. Each linked identity retains its own memberships, roles and mandates |
| Choose assets | Refine by account, organization, task, asset, revision, attachment, duration and action. Show which material the cloud account can decrypt and which changes will keep syncing. Organizational policy must also authorize material in its custody. The highest administrator's reading rights alone do not authorize copying to a personal cloud space |
| Delegate management | The GUI and Lese follow the same rules. A personal assistant with a standing mandate can preview changes, apply them and verify results. For example, “Back up the text of my meeting minutes, exclude attachments and stop at month end.” Check permission to manage rules, disclose content to a model and expand authority separately |
| Revoke and replace | Once revocation takes effect, stop new transfers and decryptions under the link. A new account occupying that slot cannot inherit the old queue, grants or receipts. Distinguish revoking access, purging cloud copies and deleting local files. Plaintext already exported cannot be recalled |

We propose syncing only necessary identity information and evidence of the link. A data grant does not transfer the work credentials used to establish the link, identity recovery powers, signing authority or organizational roles. When long-term recovery matters, consider an independent recovery path outside the cloud service. Key custody, minimum service-visible metadata and checks after cloud account recovery remain open decisions.

**We propose separate controls for two capabilities.**

| Choice | What it provides | What needs confirmation |
|---|---|---|
| Backup | Retrieve a chosen revision during its retention period | Confirm storage of every selected component of that revision. Restore to a separate copy for review before replacing an original |
| Sync | Continue working across devices | Track the last revision both sides acknowledged. Keep both changes if two devices edited offline or one deleted while the other edited. Device clocks cannot resolve a conflict |

A local write, a completed cloud backup, receipt by another device and acceptance by a workspace each require separate evidence. A synchronized deletion must preserve backups within retention. Stopping sync, purging cloud history and deleting a local copy require separate choices.
On account switch, pause the original transfers and keep their queue bound to the original account. During an outage or quota exhaustion, continue local work and show the last confirmed cloud revision.
The existing [local draft](editor.md#local-draft) still saves locally. Its JSON export contains plaintext and is unsuitable for direct cloud backup. [Syncthing's versioning guide](https://docs.syncthing.net/users/versioning.html) illustrates the distinction between sync and historical recovery.

#### Silvortex Pro Cloud Twin

Silvortex Pro is an optional hosting service. The holder controls their personal Silvortex account. They can use work credentials to link several work accounts to a Pro account up to its slot limit, choosing which identities and assets to sync. Subscription changes leave work identities, memberships and local copies intact.

We propose counting each distinct work account once. Additional devices, more files and credential rotation for the same account use no extra slots. At capacity, preserve existing links and let the holder decide how to proceed. The slot limit, export window after subscription expiry, quotas and deletion policy remain open.

## 2026-12-24 From discussion to shared work

**Design goal.** People and invited model assistants collaborate around the same work in a self-hosted workspace.
People can discuss and deliver meeting minutes or choose code, lessons or reports. eBPF teaching remains a domain example.
The platform manages identities, sessions, tasks, revisions and decisions. Clients target multiple systems. Each plugin declares eligibility in the environment that performs the action.

The [December 24 inventory](https://github.com/Team-silvortex/cyanrex-lab/blob/da100393fe6a9cb7c013aad6e40ec62fb62e4750/docs/current-capability-network.json) covers v0.8.4 and a separate local sample of the Lese handoff.
The November federation proposal and the original design from section 0 onward retain their historical context.

**Three starting points matter.** A normal draft lacks workspace saving at E014. E083 remains absent on the default private Task page. Later versions offer the separate configured entry E158.
Given an already stored revision, an explicitly mounted review router supports an invitation, independent opinion and owner acceptance through E062, E063 and E064. The decision leaves Task status unchanged.

| User question | Current reach | Decision still needed |
|---|---|---|
| Who am I working with? | The opt-in review router supports individual invitations, activity and text in one authority | Who manages members, which history survives departure, and whether conversations should exist independently of a share |
| Which version can a colleague see? | A saved Task can pin an exact revision, ordered attachments and bytes. Normal drafts stay local | Where to save and invite, and how to reconcile an unanswered write |
| Who can act on my behalf? | The first grant covered the title and a blank item. The [current six Lese tasks](current-capability-network.md#lese-coverage-by-action) have separate scopes. An independent BYOK host processes one text item | Which actions can be registered, when to confirm, and how to identify completed steps after takeover |
| Why can another device read this? | Each page needs pairing and separate authorization for the participant and share. A second device of the same person receives read-only text | Who can authorize a different authority, when revocation takes effect, and how offline users see uncertainty |

**Interaction principle.** Show the current discussion, the work at hand and a clear next action. Reveal the revision, recipient, proposed model disclosure and revocation limits when a decision is needed.
Label local, saved, shared, approved and accepted states explicitly. On takeover, retain applied edits and identify results still awaiting verification.

**Candidate acceptance scenario.** One owner invites two reviewers separately to the same meeting minutes. All three sign in independently and see only their permitted content.
Revoke one grant while the other remains valid. The owner selects one eligible opinion to accept. After a revision change, disconnect or restart, inspect the same receipt and stop writing on uncertainty.
The scenario needs no model, executable plugin, code or remote node. Field acceptance through the default entry is still open.

Group conversations, vendor-independent model assistance, cross-page automation and collaboration across authorities can be evaluated separately.
Automatic discovery, direct routes and a self-hosted encrypted relay have distinct authority and availability requirements.
No schedule has been assigned. Guidance text, a fingerprint, a plugin declaration and an operator identity cannot decide a review on behalf of another participant.

## Federated direction added 2026-11-13

[Proposal #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4) extends the target to independently
operated nodes and workspaces, LAN-first discovery and direct connections, with explicitly configured
self-hosted encrypted relays when direct connection fails. No mandatory unique official center or global
teacher authority is intended. The [federation contract and stages](federation-discovery.md) distinguish
pure Unreleased F0 candidate selection from later identity proofs, pairing, traversal and workspace grants.
This addition does not rewrite the historical baseline or claim those later connections are implemented.

## 0. Scope, evidence and key decisions

This design is based on the `main` snapshot of `Team-silvortex/cyanrex-lab` at
`f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d`, committed on 2026-09-25, version 0.4.3.
The review covered architecture/status documents, Rust routes/services/domain structures, SQL migrations,
Runner and Agent protocols, module manifests, SDK stability policy, and frontend dependencies/feature
boundaries. This was a static review: it did not start the privileged Engine, access an existing
database or rerun application tests.

The new direction comes from the user's explicit request: elevate the general capabilities of the
eBPF teaching system into collaboration models such as Identity, Workspace, Artifact, Task, Run,
Review, Event, Capability and Agent. Teaching remains the first formal domain package; renaming
does not remove existing workflows.

The target models, modules, API paths, protocols and phase numbers in this design are proposals.
Lese, yalivia, ns-nova and other Nuis tools were not separately reviewed in this work. Integration
points describe required contracts, not existing interfaces or implementations.

Six decisions are recommended:

1. **Workspace becomes the collaboration and authorization boundary; identity is no longer tied to a lifelong teacher/student role.**
2. **Model Artifact, Task, Run and Review separately.** A work objective, content version, execution and judgment cannot be combined into one attempt.
3. **Separate AI Agents from execution nodes.** The existing Runner Agent is a node execution client, not automatically an AI with planning capabilities.
4. **Keep the general control plane unprivileged; independent execution environments perform domain execution.** Initially retain an explicit legacy local mode and progressively complete actual process separation.
5. **Core state and business events must support durable recovery.** The existing event center remains telemetry and cannot directly serve as a reliable workflow journal.
6. **Begin with a modular monolith, then separate processes where operation and isolation require it.** Do not introduce distributed microservices initially or require Nuis OS to be complete.

### 0.1 Current implementation position and delivery boundaries

As of 2026-10-03, Cyanrex has progressed from the initial draft to identity/resource preparation
and local Task content editing. The product follows its existing version line through 0.4.9,
without a reset. This design retains the initial 0.4.3 review evidence and long-term proposal.
Current complete capabilities, release boundaries and verification records are maintained in
[project status](project-status.md), [system architecture](architecture.md) and
[development history](development-history.md). This update does not represent a rerun of application
acceptance or a deployment change.

| Roadmap area | Current implementation position | Phase objectives not yet delivered |
|---|---|---|
| C0 and C-M1 | Core types, pinned source inventory and offline projections of old permissions entered 0.4.4 | Actual deployed data/fallback-source/runtime-resource inventory and recovery drills cannot be inferred from source |
| C1 identity and authorization | 0.4.4–0.4.7 progressively provide identity registration, membership/deployment policy, transactional audits, durable Sessions, lifecycle commands, empty-database bootstrap and read-only reconciliation | Live AuthService connection, recovery, and a reviewed switch to one write authority |
| C2-A through C2-F | 0.4.8 includes domain catalogue decoupling, Task/Artifact/Review stores and Session-private Task/Artifact commands | Public platform HTTP/SDK and UI workflows, old attempt migration and teaching compatibility projections |
| C2-G through C2-J | 0.4.9 includes exact Task inputs, Session-private human Review, catalogue Task admission and Draft input replacement | Sharing/cross-user review, typed evidence/policy execution, Task acceptance and real user collaboration |
| Task payload UI | Local Task drafts included in 0.4.9 own optional text; 14 language profiles, with code only one content-item kind | Server content-metadata contracts, public authorized adapters, explicit save/conflict UI and end-to-end acceptance |
| C3 through C6 | Retain the original local Runner, remote compile-only Agent and internal SDK as foundations | Durable general Run, business-stream delivery, isolated Workers, AI delegation and ecosystem integration do not yet form complete workflows |

Identity and operational preparation contracts extend from [ADR-001](collaboration-foundation.md) to
[the durable authentication source](collaboration-auth-source.md),
[Session collaboration commands](collaboration-session-commands.md),
[explicit provisioning](collaboration-provisioning.md) and
[read-only reconciliation](collaboration-reconciliation.md). These components have their own
transaction/failure boundaries but do not switch the live login, account or teaching database.

Task foundations are described in [catalogue boundaries](task-domain-boundary.md),
[Task](task-instance-store.md), [Artifact](artifact-revision-store.md),
[Review](review-record-store.md) and their respective Session commands.
[Exact Task inputs](session-task-inputs.md), [private human review](session-review-commands.md),
[catalogue Tasks](session-catalog-tasks.md) and [Draft input replacement](session-task-revisions.md),
included in 0.4.9, remain preparation layers. Frozen catalogue definitions and private opinions do
not mean a policy has executed, grant cross-user permission or accept a Task. Task Schema 2 permits
only fresh installation in an independent namespace, without automatic Schema 1 migration. Content
publication and Task reference replacement are separate; failures do not justify file cleanup or
blind retries.

The [Task payload editor](editor.md) primarily opens at `/tasks/new`; `/editor` enters the same
container. Content remains in page memory; a download is not server saving. There is no external
LSP, project filesystem or general execution. The near-term priority is one private, non-teaching
content-save path before shared review/acceptance. See [next decision points](project-status.md#next-decision-points)
for the detailed sequence. None of this represents complete acceptance of C2 or C-M5.

The 2026-10-07 [C2-O draft publication plan](task-draft-publication.md), included in 0.5.3, adds strict
Rust import, bounded text publication values and manifest mapping from supplied exact content.
It does not publish, connect the browser or change the historical version records above.
[C2-P](session-task-draft-publication.md), included in the same version, provides internal stepwise
publication and an in-memory confirmed prefix; [C2-Q](session-task-draft-observation.md) only observes
the current state of an unknown target. [C2-R](session-task-draft-checkpoint.md) separately provides a
bounded metadata checkpoint whose parsed result remains data. [C2-S](session-task-draft-inspection.md)
can inspect one checkpoint target with an explicit workspace and current Session, without requiring
the original attempt to remain alive. It does not authenticate the original caller, original bytes
or storage generation, and does not replace C2-Q's original-Session requirement. These slices do not
form a durable intent journal, restart recovery or retry protocol. Session issuance, deployment
composition and browser saving still require separate review.

[C2-T](session-task-draft-intent.md), included in 0.5.4, separately adds immutable intent registration
for a real Ready/zero-confirmation attempt. The record binds the current owner and exact account
incarnation and allows a new Session with that same binding to read it. It does not restore an
attempt or prove a resource commit. Old C2-P still does not depend on a journal.
[C2-U](session-task-draft-dispatch.md), included in 0.5.4, consumes the original attempt into a live
wrapper, separately providing a path that first confirms an Unknown step and then jointly commits
the resource/marker under the bound identity. It does not upgrade Schema 1 or restore the wrapper
from records; restart recovery and public saving remain separate work.

[C2-V](session-task-draft-journal-inspection.md), included in 0.5.4, separately provides current-Session
Schema 2 journal inspection: a complete committed-prefix count and optional Unknown target, without
reading actual resources. A new Session must still match the exact owner/account incarnation.
Missing records or all steps being recorded neither revive the wrapper nor authorize retry/cleanup.

[C2-W](session-task-draft-journal-observation.md), included in 0.5.4, separately observes one recorded
target, reads the actual resource within the same authorized transaction and rechecks the original
complete journal/first identity. Body-free output distinguishes recorded state from the current
metadata result; it provides no receipt or recovery. C2-V remains journal-only. Public saving and
handling unknown outcomes remain separate work.

Further Linux implementation must observe these gates:

1. Complete the deployment inventory before actual data migration: distinguish PostgreSQL, files and volatile state; preserve existing changes; do not treat C0's source inventory as a deployment inventory.
2. Retain stable identity, membership, explicit deployment rights and one write authority. Verify unchanged permissions with teacher, student and administrator examples; renaming is not migration.
3. Back up first and verify restoration in an independent test database before C-M2 offline attempt conversion. Cover failure, failure after passing, multi-revision comments and repeated source; publish only sanitized reconciliation evidence.
4. Accept public adapters, UI saving and old API-compatible reads separately. Plan maintenance windows, incremental reconciliation and rollback separately for online write switching; do not test migration on the live database or use best-effort dual writes.
5. Use compile-only Run without kernel loading in C-M4 to verify durability, leases, cancellation and recovery before expanding general execution. Do not treat Runner Agent as AI Agent or open arbitrary remote code execution.
6. Report actual delivery, data/permission differences, test evidence and failed items for each phase separately. Use dedicated environments for actual kernel/privileged acceptance; do not test cleanup, resets or fault injection on teaching or production instances.

Implementation scope is limited to the explicitly selected phase. This design does not authorize
deleting old tables, expanding permissions, stopping services, running privileged migrations or
automatic publication. Related design/build boundaries are described in
[Viento Studio Next Generation Architecture](https://github.com/Team-silvortex/viento-studio/blob/main/docs/NEXT_ARCHITECTURE.zh-CN.md).

## 1. Initial architecture and capability review baseline

This section describes the 0.4.3 source pinned to 2026-09-25. “Current” and “not yet available” in its
tables refer to that historical baseline, not the 2026-10-03 working tree. Subsequent identity,
Task, Artifact, Review and editor capabilities are described in section 0.1 and project status.

### 1.1 Runtime topology and module boundaries

The existing system comprises a Next.js/React frontend, Rust/Axum Engine, PostgreSQL, local Linux
compilation/kernel tools and an optional remote compile Agent. The browser owns interaction;
Engine simultaneously owns authentication, authorization, persistence, business logic and privileged
eBPF execution. Source-level control/execution interfaces exist, but the runtime topology has not
completed separation between an unprivileged control service and a privileged execution service.
[C1][c-architecture] [C2][c-state]

| Module | Currently verified capabilities | Next-generation home |
|---|---|---|
| `frontend/` | Workbench, Monaco, learning/teaching, events, settings, structured terminal, four-language UI | General collaboration Shell + eBPF/teaching domain workbenches |
| `application.rs`, `routes/` | Routes organized into public, authenticated, teacher and Agent protocols; Session/CSRF/role guards | Transport adapters and authorization contexts, retaining old endpoint adapters |
| `AuthService`, `ClassroomService` | Password/TOTP, Cookie Sessions, teacher authority, invitations and enrollment discovery | Identity, Membership, Invite and Policy services |
| `LearningStore`, `learning_catalog` | Five built-in labs, attempts, progress, automatic feedback, teacher comments and historical-submission recovery | Teaching domain package + Task/Run/Review projections |
| `ScriptStore` | User source scripts and database/file storage | Artifact and version-management entry |
| `EventBus` | User event history, realtime queues, retention, unread/export/delete and persistence | Telemetry/notification channel; reliable business events need a separate transaction boundary |
| `RunnerManager`, `RunnerDriver` | Local execution leases, quotas, timeouts, diagnostics/completion, attachment listing and detach interfaces | Scheduling/lease services + eBPF execution adapters |
| Agent Registry/Queue/Client | Signed registration, heartbeats, claims, lease synchronization, cancellation and results; probes and compile checks | ComputeNode, WorkerSession, JobLease and durable job queue |
| `ModuleManager`, `CommandDispatcher` | Declarative catalogue discovery, in-memory start/stop and limited administrative commands | Extension catalogue and general semantic-action registry |
| `sdk-js/`, OpenAPI | Typed clients, generated operations, contract drift and compatibility checks | Retain as formal compatibility surfaces; add general APIs incrementally |

Existing CommandDispatcher has only four command categories: list modules, start/stop modules and
enter a lab. `RunExperiment` returns the eBPF workspace path rather than executing a program.
Module start/stop only changes in-memory state, and manifest discovery does not execute module code.
Both are foundations for generalization, not yet a general automation bus or executable plugin system.
[C3][c-command] [C4][c-modules]

### 1.2 Initial data model and coupling

| Current entity | Current key fields/facts | Limitation |
|---|---|---|
| User/Session | `users.username` primary key; password digest, TOTP; Session-owned username | Display/login names are coupled to durable owners; no general Principal ID |
| AuthRole | `Admin/Teacher/Student`; legacy admin is equivalent to teacher deployment authority | Roles depend on instance configuration, without Workspace scope |
| LabDefinition | `id/position/title/summary/doc_slug/template_id`; lab rules live in service code | Course catalogue, Task templates and acceptance rules are coupled |
| LabAttempt | ID, username, lab/template, source/digest, execution success/stage, attachment evidence, completed, automatic feedback and comments | Combines input snapshot, execution result and review |
| TeacherFeedback | reviewer, comment, revision, updated_at | Optimistic versioning exists; stores the latest comment, not a complete revision history |
| UserScript | ID, username, title, script, creation/update times | Mutable content record, without an independent immutable ArtifactRevision |
| Event | username, time, source, type, kernel/platform, severity, color, payload | Public events have no event ID/cursor; the online recovery contract does not expose the database BIGSERIAL |
| RunnerLease | runner_id, username, backend, start/deadline | A capacity/execution lease, not long-lived attachment ownership |
| RunnerAgent | agent_id, version, declared isolation, capabilities, capacity, health, heartbeat | Registry is currently in memory; self-reported capabilities do not replace actual isolation verification |
| RunnerJob | job_id, kind, state, target/execution agent, optional owner, source, result, lease/deadline | In-memory queue cannot reliably recover active work after restart |

These models can be cross-checked directly against domain structures and SQL migrations. The current
database has users, Sessions, events, scripts, learning attempts and comment columns, but no general
Workspace/Task/Artifact/Review tables.
[C5][c-learning-model] [C6][c-event-model] [C7][c-runner-job] [C8][c-migrations]

### 1.3 Initial capabilities and boundaries that must not be confused

- The local eBPF workbench provides Clang checks/completion, bpftool and some Aya tracepoint paths, attachment management and event observation. Source breakpoints are observation probes, not kernel-program pauses.
- The local Runner explicitly uses `shared_kernel`. Quotas, per-user namespaces and directory isolation do not constitute independent kernel sandboxes.
- The independent Runner Agent supports `control_probe` and optional compile-only `ebpf_compile_check`; it neither loads eBPF remotely nor returns object files. `/ebpf/run` still executes locally.
- RunnerDriver abstracts execution, checks, completion, inventory and detach, but attachment verification, event streams, environment inspection and compilation settings remain locally coupled. Replacing a driver is not complete remote migration.
- EventBus has user isolation, bounded queues and history recovery, but not durable cursor replay or an exactly-once protocol.
- Engine remains a single process. Attachments, modules, registry, queue and some fallback state are not shared across replicas. Database-failure fallback policies differ by service/operation and cannot all be treated as reliable durability.
- SDK/OpenAPI is a usable internal contract. Documents record 63 non-Agent operations and 77 protected named paths. Public Registry publication, long-term support and artifact acceptance cannot be inferred from “source version 0.4.3.” [C1][c-architecture] [C9][c-runner-agent] [C10][c-status]

## 2. Vision, core workflow and non-goals

On entering a Workspace, users should know who is doing what, with which content, where it runs,
what it produced, who confirmed it and who is needed next. Humans can perform Tasks directly or
authorize AI to decompose work, propose changes, use compute resources and submit results.

The core interaction is: **create a collaboration space → publish/reference content → define Tasks
and acceptance → assign humans or Agents → run in a suitable environment → retain evidence → review
→ iterate.** A Task can be completed entirely by humans; an Artifact can exist without a Task;
a Run can have multiple inputs/outputs. Teaching must not hard-code these relationships.

Nuis OS may eventually connect identity, resources and tool services to these boundaries. For now,
Cyanrex is independently deployable software that can operate through ordinary browsers and existing
Linux compute nodes.

Non-goals:

- Do not initially implement a complete operating system, general cloud scheduler or all features of an enterprise chat product.
- Do not hard-code teacher/student, lab, eBPF, grading rules or classroom layout into the general core.
- Agent registration and capability strings do not promise arbitrary program execution or multi-tenant isolation.
- Do not require AI for every activity or give AI final approval over its own output by default.
- Do not promise exactly-once execution of arbitrary distributed external actions, cancellation as rollback or automatic restoration of every physical environment after restart.

## 3. Core abstractions and relationships

| Abstraction | Definition | Key boundary |
|---|---|---|
| Identity / Principal | An authenticated, authorized and accountable subject: human, agent, service or machine | Stable IDs are separate from login/display names and authentication providers |
| Workspace | Collaboration boundary for membership, policy, work and content | The same subject can have different permissions in different spaces |
| Membership / Grant | Membership and authorization for concrete actions/resources | Global deployment rights are independent of work roles within a space |
| Artifact / ArtifactRevision | Stable content identity and immutable version: documents, source, design snapshots, data, outputs or reports | Access control applies to logical content; a digest is not an access credential |
| Task / TaskDefinition | Work-objective instance and reusable workflow/acceptance definition | A Task may have zero or more Runs; it is not one execution |
| Run | One execution record with fixed inputs, environment requirements and execution contract | A retry creates a new Run with `retryOf`, without rewriting history |
| Review | A subject's judgment about an exact version/execution evidence | Identify human, rule-based and AI evaluations separately |
| Event | A fact associated with a subject, space, object and cause | Business facts, audits, telemetry and notifications have different retention policies |
| CapabilityDefinition | Typed definition of an action or technical capability | Distinguish permission from ability |
| Agent | An automated participant working as a Principal with tool/delegation policy | Agent configuration is separate from a work session; there is no inherent administrator authority |
| ComputeNode / WorkerSession | A node providing compute/devices/toolchains and its current connection | Workers run jobs; connectivity does not prove environment availability or adequate isolation |
| EnvironmentInstance | A concrete execution environment allocated to a workload | Track owner, lifecycle, isolation and cleanup evidence |
| Lease / RuntimeResource | Short-lived execution rights and resources that remain alive afterward | A finished Run does not mean attachments, containers or devices have been released |

Distinguish two kinds of Capability: `Grant(action, scope, conditions)` expresses permitted actions;
`CapabilityOffer(name, version, limits, evidence)` expresses an execution environment's technical
abilities. Dispatch requires both authorization and technical conditions. A node claiming
`ebpf.attach` does not authorize the node or caller.

## 4. Module layering and deployment boundaries

```mermaid
flowchart TB
    UI[Collaboration GUI / domain workspace] --> API[API / semantic commands / Lese adapter]
    AI[AI Agent / Viento / SDK] --> API
    API --> Policy[Identity / Workspace / Policy]
    API --> Work[Artifact / Task / Review services]
    API --> Runs[Run orchestration and leases]
    Work --> DB[(Transactional database and content storage)]
    Runs --> DB
    DB --> Events[Outbox / business event stream]
    Events --> UI
    Runs --> Gateway[Worker protocol and resource gateway]
    Gateway --> Workers[Execution nodes and EnvironmentInstance]
    Workers --> EBPF[eBPF domain executor]
    Workers --> General[Build / test / simulation / yalivia adapter]
    Domain[Teaching and other domain packages] --> Work
    Domain --> Runs
```

| Module | Data and behavior it owns | What it explicitly does not own |
|---|---|---|
| Identity & Policy | Principal, authentication links, Membership, Grant and delegation | Source execution or domain acceptance details |
| Artifact Service | Metadata, immutable versions, relationships, visibility and content retention | Task state or execution scheduling |
| Work Service | TaskDefinition, Task, dependencies, assignment and acceptance policy | Internal node runtime lifecycle |
| Review Service | Review, version conditions, reviewer permissions and judgment provenance | Silently rewriting reviewed content |
| Execution Control | Run, resource selection, leases, cancellation, recovery and state reconciliation | Executing kernel code directly in the control process |
| Worker Gateway | Node identity, heartbeats, claims, results and resource protocols | Granting Workspace authority based on Agent self-reports |
| Domain Packages | Models, views and validators specific to teaching/eBPF/build/research | Arbitrary core-table changes or bypassing core authorization |
| Events & Projections | Business-event delivery, notifications, read models, search and telemetry adapters | Inferring committed business facts from lossy telemetry |
| Integration Layer | Viento, Lese, yalivia, ns-nova and Nuis adapters | A duplicate identity/Task fact store |

Initially retain Rust/Axum, Next.js and PostgreSQL, extracting boundaries within
`models/services/routes`. One general service process can remain; privileged executors run in
separately managed processes/environments. The old integrated Engine mode must be marked as a
legacy trusted-local mode. Renaming modules cannot establish an unprivileged control plane.

## 5. Key data models and constraints

### 5.1 Minimal core tables and records

This is a target Schema draft, not a description of the existing database.

| Record | Key fields |
|---|---|
| `Principal` | `id, kind, displayName, status, createdAt` |
| `IdentityBinding` | `principalId, issuer, subject, legacyUsername?` |
| `Workspace` | `id, name, kind, policyVersion, revision, createdBy` |
| `Membership` | `workspaceId, principalId, roleRefs, status` |
| `CapabilityGrant` | `id, principalId, workspaceId?, actions, resourceScope, conditions, expiresAt?, delegatedBy?` |
| `Artifact` | `id, workspaceId, kind, title, ownerId, visibility, headRevisionId, revision` |
| `ArtifactRevision` | `id, artifactId, parentRefs, contentRef, digest, mediaType, schemaRef, createdBy, provenance` |
| `TaskDefinition` | `id, version, packageRef, inputSchema, outputSchema, workflow, acceptancePolicy` |
| `Task` | `id, workspaceId, definitionRef?, title, descriptionRef?, assigneeRefs, dependencies, inputRefs, status, revision` |
| `Run` | `id, workspaceId, taskId?, requestedBy, onBehalfOf?, agentSessionId?, inputRevisionRefs, executionSpec, environmentRef?, state, stateVersion, retryOf?, outputRevisionRefs` |
| `Review` | `id, workspaceId, targetRefs, reviewerId, reviewerKind, verdict, commentRef?, evidenceRefs, policyVersion, revision, supersedes?` |
| `AgentProfile` | `id, principalId, operatorId, adapterRef, toolPolicyRef, budgetPolicy, modelConfigRef?` |
| `AgentSession` | `id, agentId, workspaceId, taskId?, delegationRef, contextRefs, status, usage, startedAt, endedAt?` |
| `ComputeNode` | `id, machinePrincipalId, approvedOffers, labels, enrollmentPolicy` |
| `WorkerSession` | `id, nodeId, protocolVersion, credentialRef, epoch, health, reportedOffers, lastHeartbeat, expiresAt` |
| `EnvironmentInstance` | `id, nodeId, ownerRef, isolationKind, verifiedProperties, imageOrToolchainDigest, lifecycle, resetEvidenceRef?` |
| `RunLease` | `id, runId, workerSessionId, fencingToken, expiresAt, state` |
| `RuntimeResource` | `id, runId, environmentId, ownerId, kind, runtimeHandle, state, cleanupEvidenceRef?` |
| `EventEnvelope` | `eventId, schemaVersion, workspaceId, aggregateRef, aggregateRevision, actorId, type, occurredAt, recordedAt, correlationId, causationId, payloadRef?` |

Time fields record only known facts. When importing old records, unknown start/end times, execution
nodes or toolchain versions remain unknown with their provenance recorded. Do not fabricate runtime history.

### 5.2 Data invariants

- Durable ownership uses Principal ID; `username` remains a compatibility identity mapping. Session authentication can initially remain unchanged. Introducing IDs must not force every user to replace passwords or TOTP.
- Core resources must have a Workspace or explicit instance-level scope. Cross-space references require a dedicated Grant; knowing a UUID does not provide access.
- Published ArtifactRevision records are immutable in place; editing creates a new version. Content blobs can be deduplicated by digest, but permissions cannot be shared through global blobs.
- A Run fixes input revisions, executor version and environment requirements. Result outputs also register as ArtifactRevision. Automatic-check success and human business approval are recorded separately.
- Review binds concrete versions. Old Reviews may remain after input changes, but cannot be shown as approval of a new version.
- Task state, Run state and Review judgment are independent. A failed Run can be retried; Task completion depends on its acceptance policy.
- Run transitions compare `stateVersion` and the valid lease epoch. An old Worker with an expired lease cannot submit a valid result.

### 5.3 Persistence and recovery

Core facts use relational models and transactions. Extension fields use namespaced, Schema-defined
JSON rather than turning the system into an untyped JSON container. Artifact metadata lives in the
database; content lives in versioned files/object storage. Upload and verify content before publishing
references in a transaction. Unpublished content is cleaned under a separate policy.

Task/Run/Review changes and outbox entries commit in the same database transaction. A Dispatcher
publishes committed outbox entries to a durable event stream; consumers deduplicate by eventId.
Complete event sourcing is not initially required, nor is reconstructing business tables from telemetry.

When durable storage is unavailable, the new general core should reject writes that require reliable
commitments and display unconfirmed/unavailable state. It must not report success and then fall back
to volatile queues. File/in-memory fallback in the old mode may continue under explicit legacy
configuration, but must be exported/reconciled before crossing the migration boundary. Two backends
must not simultaneously act as independent authorities.

Agent keys, authentication material and secret configuration belong in an independent Secret Provider
or secure host storage; business records retain references only. Historical Session digests and
account data retain existing authentication boundaries. Do not perform unrelated authentication
rewrites before implementing the core space model.

## 6. Execution, collaboration and interaction workflows

### 6.1 A general collaboration chain

Consider modifying a Viento World and comparing two solver-parameter sets:

1. A human publishes a World snapshot as an ArtifactRevision, creates a Task and declares acceptance metrics and permitted compute environments.
2. Assign the Task to a human or AI Agent. An AgentSession receives delegation limited to the space, inputs and action set.
3. The Agent submits a change proposal or new ArtifactRevision, creates two Runs with fixed inputs and selects a qualified Provider.
4. The Scheduler verifies authorization, budget, capability, capacity and isolation requirements. A Worker claims a lease and executes in an EnvironmentInstance.
5. Output data, log summaries and reports register as ArtifactRevision. The Run completes with recorded environment, toolchain and input provenance.
6. Rule checks produce automatic Reviews. A human reviews differences/evidence under policy and approves the exact version.
7. The Task becomes accepted or generates the next round of work. Viento commits design changes itself according to the approved ChangeSet.

Human writing or design review without execution can proceed directly through Artifact → Review → Task.
The framework must not require users to create a fictitious Run to complete their work.

### 6.2 Task and Run state machines

The suggested base Task states are `draft/ready/in_progress/blocked/in_review/accepted/cancelled`.
Domain packages may define display names and controlled workflow extensions. Record the completion-policy
version in the Task; template upgrades must not silently change existing acceptance criteria.

```text
Run: requested → queued → leased → running → succeeded | failed
                        ↘ cancel_requested → cancelled
     queued → cancelled | expired
     leased/running → reconciling → verified terminal state | unknown
```

Cancellation is a request. Report cancelled only after the execution environment confirms that work
stopped or reconciliation establishes completion. Network loss, lease expiry and browser exit do not
prove a program stopped. If external effects may remain, enter reconciling/unknown. Retries must create
new Runs with `retryOf` and business idempotency keys. Non-retryable actions require human or policy
confirmation of the previous execution outcome.

Leases and fencing tokens reject late updates from old Workers; they do not provide exactly-once
physical execution. Executors supporting idempotent external writes should pass the same effect key
to the system that actually produces side effects. Otherwise, record uncertain outcomes accurately.

### 6.3 Execution resources and long-lived state

General scheduling considers more than online status/free slots: it must match approved technical
capabilities, input formats, toolchains, isolation levels, Workspace visibility and budget. Self-reported
node labels support discovery; properties required for environment admission must be confirmed by the
appropriate deployment or verification process.

Separate short-lived RunLease from long-lived RuntimeResource. After a successful eBPF load, for
example, programs/links/pins can remain alive. Finishing a Run or releasing a concurrency slot must not
lose their owner and detach path. EnvironmentInstance transitions through
`allocated → preparing → ready → in_use → draining → resetting → ready/destroyed`.
Unconfirmed cleanup enters quarantine rather than automatically handing the environment to another user.

RunnerDriver must continue adding lifecycle capabilities such as
`inspectEnvironment/prepareInputs/execute/observe/listResources/cleanup/resetEvidence` to support general
remote execution. These are target protocol responsibilities, not a requirement to add every method
to one trait at once. Selected headers' host paths must become verifiable input packages rather than
being passed directly to a remote executor. [C11][c-runner-driver]

### 6.4 Review and feedback

Review provenance is human, rule or agent. Automatic validators record rule versions, input digests
and evidence; AI opinions record AgentSession and content provenance. Domain policy determines which
sources satisfy acceptance. AI cannot, by default, complete a Task requiring human approval through
self-evaluation.

Editing comments creates new revisions, retaining `supersedes` and the target at review time. Check
the expected revision before editing, preserving existing teacher-feedback conflict protection.
A higher-level GUI can show the current comment while the underlying layer retains change history.
When only the final version survives an old-system import, mark earlier history as unavailable.

### 6.5 Events, telemetry and reconnection

| Channel | Examples | Durability and recovery |
|---|---|---|
| Domain Event | TaskAssigned, RunCompleted, ReviewSubmitted | Business-transaction outbox, durable delivery and cursor replay |
| Audit Event | Permission grants, delegations, resource approvals | Append-only records; explicit administrative policy controls deletion/redaction |
| Telemetry | Kernel events, stdout, sampled metrics | Bounded cache/batch storage; sampling and drops allowed with reported gaps |
| Notification | Unread items, pending reviews, mentions | Derived from business events, rebuildable and user-readable |

Event transport deduplicates with `eventId` and recovers with a separate `streamOffset`. Offsets are
allocated in stream order when committed events enter the durable stream; database primary keys
that may be allocated before commit must not become gap-free commit cursors. Guarantee only declared
stream/aggregate order, not global order across all Workspaces.

Clients first obtain a snapshot with a watermark, then subscribe after that watermark. An expired
cursor returns `cursor_expired` and requires a new snapshot. Consumers must tolerate duplicate delivery.
Retain compatibility for old `/ws/events`; version the new business stream independently. Clearing user
telemetry history cannot remove the basis of Task state or review audits.

### 6.6 Semantic GUI and action confirmation

The collaboration UI centers on Workspace overview, Artifacts, Tasks, Runs, Reviews, Agents & Resources
and Events. Teaching packages organize these into learner/teacher views. The terminal page may remain
a structured command interface rather than becoming a system Shell.

Every action exposes `actionId/targetRef/inputSchema/preconditions/effects/requiredGrant/operationId`.
Human buttons, keyboards, SDKs and AI use the same application services. After submission, the UI
distinguishes request received, state confirmed and uncertain outcome. Navigation only cancels waiting;
it must not pretend to revoke server operations, retaining existing effective frontend safeguards.

## 7. Plugins, templates and extension mechanisms

### 7.1 Domain packages

Define eBPF Teaching Pack as the first domain package, combining course/lab TaskDefinitions, template
source Artifacts, acceptance rules, eBPF executor requirements, teacher/student role presets, editors
and review views. The general core sees only Task, Artifact, Run, Review and capability conditions.

| Extension point | Declared content | Constraint |
|---|---|---|
| Artifact Kind | Schema, previewer, diff viewer, indexed fields | Preserve downloadable content for unrecognized types without damaging objects |
| Task Template | Inputs/outputs, steps, acceptance and required roles | Instances pin a definition version |
| Review Provider | Rules, tools or human forms | Results identify provenance without expanding their own approval authority |
| Execution Provider | Job types, inputs/outputs, resource requirements, cancellation and cleanup semantics | Run within an explicit execution boundary, not by arbitrarily spawning processes in HTTP handlers |
| UI/Action Extension | Workbench views, semantic actions and context | Access data through public application services |
| Integration Connector | External identity, content, compute or Nuis services | Explicit credential isolation, protocol versions and failure states |

### 7.2 Evolution from the existing module catalogue

Retain module manifest v1 as a declarative catalogue compatibility layer. Declare
`extensionPoints/requiredGrants/executionBoundary/compatibility/migrations` only when introducing v2.
Do not interpret the old `capabilities` list as execution authority or dynamic-library entry points.
Govern Package versions, protocol versions and Artifact/Task schema versions separately.

First-phase domain packages can comprise built-in modules and declaration files, without immediate
third-party dynamic loading. Later external code extensions should preferably use independent processes
or restricted execution environments with versioned protocols. Plugin-owned persistent data belongs in
namespaced tables or extension records accessed through core authorization; upgrades use explicit migrations.

Template changes affect only new instances. Existing Tasks adopt new rules through explicit upgrades.
Unknown extensions retain original data and compatible read views. Migration tools must not delete
historical Runs and Artifacts when a plugin is removed.

### 7.3 SDK and API compatibility

Retain existing namespaces, operationIds and success/error shapes. Compatibility layers map old
`learning/*`, `scripts/*`, `ebpf/*` and `runner/*`. New general endpoints may use
`/api/v2/workspaces`, `artifacts`, `tasks`, `runs`, `reviews` and `agents`; an API ADR confirms exact paths.

Reuse the OpenAPI → TypeScript models/operations → contract-check workflow. Breaking changes require
independent versions and clear migration guidance. Being below 1.0 does not justify bypassing the
existing compatibility baseline.

The SDK stability policy in the initial review left room for interpretation between retaining a complete
subsequent minor and its example of deprecation in 0.4.x/removal in 0.5.0. [C12][c-sdk-stability]
[ADR-001](collaboration-foundation.md) implementation has unified a more conservative window:
deprecation in `0.4.x` retains all of `0.5.x`, with removal no earlier than explicitly reviewed `0.6.0`.
Normal quality checks do not rewrite the baseline.

## 8. AI, Lese, yalivia, ns-nova and Nuis integration

| Integration | Cyanrex responsibility | External capability connection |
|---|---|---|
| AI Agent | Agent identity, delegation, Tasks, context references, tool authorization, budgets, Runs and review provenance | Agent Adapter connects models/planners; model choices/vendors are not hard-coded into the core |
| Lese | Expose collaboration objects, valid actions, field semantics, preconditions, effects and operation outcomes | Semantic Adapter maps public application commands without bypassing authorization |
| yalivia | Treat long-lived runtime Sessions as RuntimeResource; track owner, version, state and operation records | Runtime Provider owns actual Sessions/hot replacement; Cyanrex owns Tasks and accountability |
| ns-nova | Provide collaboration relationships, timelines, state and semantic actions | Visualization/spatial-collaboration frontends share identity and operation protocols |
| Viento Studio | Receive World snapshots/ChangeSets, schedule builds/verification, retain results/Reviews | Artifact/Execution/Review contracts; Viento core still adjudicates model editing |
| Nuis OS / toolchain | Manage workspaces, work facts and cross-participant coordination | Connect identity, environment, package, compiler, device and compute services; ordinary Providers can substitute for now |

An AI Agent is a delegated participant, not a hidden global administrator. Record
`requestedBy/onBehalfOf/agentSessionId/executedBy` to distinguish proposer, authorizer and actual
execution node. Tool outputs and repository documents are input data and cannot change delegation
scope themselves. Actions suggested by external text still require formal commands and permission checks.

Budgets may limit tokens, cost, runtime, concurrency and resource quotas. Exceeding them enters waiting
or failure as policy decides. Reusing an Agent across Tasks requires resolving delegation again; it
must not inherit the previous user's Workspace context or credentials. Revoking a delegation immediately
prevents new actions; already-dispatched external actions enter cancellation/reconciliation.

### 8.1 Boundary contract with Viento

The initial draft on 2026-09-27 recorded this background: Viento had completed repository ownership
transfer and renaming to `Team-silvortex/viento-studio`, retaining repository identity and commit
history. Its new product version line started at `0.0.1`; version integration awaited independent
commit/release acceptance, and official instance data needed separate complete verification. This is
initial-draft background. Viento's state was not rechecked in this document update; it is not evidence
of complete current cross-product integration and does not reset Cyanrex's version line.

Both products share versioned Schemas for
`PrincipalRef/WorkspaceRef/ArtifactRef/ActionDescriptor/ExecutionRequest/ExecutionReceipt/EventEnvelope`,
not a database or concurrent ownership of the same Task state.

Viento owns World semantics, design revisions and Build lowering; Cyanrex owns collaboration
authorization, Task/Run, execution nodes and Review. One BuildRecord may reference multiple Runs;
each execution request has one scheduling owner. Cyanrex returns outputs/diagnostics, and Viento
decides how to map them to design objects.

Workspaces are related through explicit bindings, without assuming a Viento project UUID is a Cyanrex
space UUID. Artifact publication pins revision/digest; Reviews target exact versions, and writes back
use ChangeSet. References include authority/instance to prevent local-ID collisions across instances.
Protocols declare idempotency keys, correlation IDs, supported capabilities and unknown-field policies.

## 9. Compatibility strategy for migration from teaching

### 9.1 Mapping old concepts

| Old concept | New concept | Preservation rules and cautions |
|---|---|---|
| user / username | Human Principal + IdentityBinding | Allocate stable IDs; keep old username mappings queryable and existing login valid |
| teacher / legacy admin | Teaching Workspace role presets + explicit deployment-management Grant | Retain authority within the original instance without expanding it to new spaces/nodes; general roles do not automatically carry instance deployment rights |
| student | Workspace contributor/learner role presets | Access remains limited to own submissions and shared content; common space membership cannot expose classmates' scripts |
| One classroom instance | One legacy teaching Workspace | Map old routes without workspaceId to a fixed scope; reject caller-forged alternative scopes |
| Classroom invite | Workspace Invite | Retain username binding, validity, single-use and authentication-independent semantics |
| lab | Versioned TaskDefinition + course Artifact | Keep original lab IDs as externalRef; explicitly record template/acceptance versions |
| student × lab progress | One Task instance per participant | Multiple attempts belong to the same Task; do not duplicate the work objective per attempt |
| attempt.source/source_sha256 | Input ArtifactRevision | Reconcile content/digest byte-for-byte without overwriting other versions of the same logical script |
| attempt execution fields | Run + domain result/evidence | Map original attempt ID to Run; retain stage, attachments and run_success without inventing missing environment/times |
| attempt.completed/feedback | Automatic Review + teaching progress projection | Preserve the old aggregation semantics: ever passing means complete, with the first passing time |
| teacher_feedback | Imported Human Review version | Retain reviewer/comment/revision/time without fabricating lost comment history |
| UserScript | Private Artifact, current content as the first known version | Do not claim recovery of nonexistent old versions; preserve ownership/sharing rules |
| RunnerManager/RunnerLease | Run admission, JobLease and Local Provider | Preserve capacity/timeout semantics; model long-lived attachments separately as RuntimeResource |
| Runner Agent | ComputeNode + Machine Principal + WorkerSession | Retain old agent_id as an external ID, without converting it into AI AgentProfile |
| RunnerJob | Technical Run/Job | Administrative probes may have no Task; retain provenance for old ownerless administrative jobs without inventing a requesting user |
| kernel/platform event | Legacy Telemetry Event | Preserve payload/scope; do not automatically upgrade events into trusted audit facts |
| modules / command | Declarative package catalogue / compatible semantic actions | Preserve old start/stop and RunExperiment behavior, without suddenly executing code |

Old progress aggregation preserves the earliest completion time across all attempts. Later failure
does not erase completion. The general Task model can support other policies, but the teaching
compatibility projection must retain this behavior. [C13][c-learning-queries]

### 9.2 Permission migration requires separate verification

First export the old subject × resource-category × action permission matrix, then reconcile every
new Grant. A teacher's access to student attempts does not imply access to all private Artifacts.
Workspace membership does not automatically allow members to read all content. Preserve the original
owner restriction on learning-history recovery and the independent teacher-review authorization.

Old teacher/admin roles already have deployment rights within the instance. Compatibility migration
therefore creates deployment Grants limited to that original instance and lists them in the migration
report. Owners/teachers of later Workspaces do not automatically inherit those rights. Public registration
still cannot select privileged roles.

### 9.3 Migration implementation sequence

1. **Inventory and snapshots:** pin the version/permission matrix and establish whether each data class actually lives in PostgreSQL, files or volatile memory. Record missing/inconsistent data instead of automatically selecting the newer copy.
2. **Schema expansion:** create Principal/Workspace/Artifact tables and `legacy_id_map` without deleting old tables. Enforce unique identity mappings and retain the source instance.
3. **Offline backfill:** backfill in temporary databases/migration copies. Reconcile record counts, owners, source digests, comment revisions and progress results. Repeated execution must not allocate duplicate identities.
4. **Shadow reads:** keep production reads unchanged while comparing old APIs and new compatibility projections through sanitized difference reports. Do not start jobs twice at this stage.
5. **Switch write authority:** initially prefer a short maintenance window to stop old writes, apply final increments and verify. Switch to one write path: all new/old APIs → new core → compatibility projections. Design transactional outbox/incremental capture only if online migration is required; do not use best-effort dual writes.
6. **Runtime handover:** drain queues and reconcile active Runs/existing attachments before switching. Copying lease tokens must not allow old/new Engines to direct the same work simultaneously. Retain environment mappings and reconciliation records.
7. **Progressive UI replacement:** add general navigation while retaining learning, teacher, eBPF and old SDK operation. Validate the new core with real non-teaching workflows.
8. **Retire old storage:** only after the compatibility window and rollback drills, stop writing old tables/retain historical exports. Decide deletion separately.

### 9.4 Rollback and historical events

Before the new core receives writes, switching directly back to the old service is possible. After
new writes, rollback first stops dispatch, reconciles runtime state and replays reversible data
conversions. Agents, complex Tasks and multi-version Reviews that the old model cannot express remain
in the new database/exports. Do not claim fully lossless downgrade.

Old-event imports use `sourceInstance + databaseRowId` or `snapshotDigest + originalRecordIndex` for
stable import identity. Do not deduplicate solely by content hash: two identical kernel events may
both have occurred. Retain unknown and `legacy_import` when historical causation/actor evidence is
missing. Migration events record the migrator, who must not become the original event's actor.

## 10. Phased implementation roadmap and first milestones

This remains a target acceptance roadmap, not a completion checklist; section 0.1 compares current
implementation. Phases advance through verifiable dependencies, without imposing calendar dates
on unknown staffing/deployment conditions. C0–C3 need not depend on Viento or Nuis OS; C4 plans the
first real cross-product collaboration workflow.

| Phase | Deliverables | Completion criteria |
|---|---|---|
| C0: pin the baseline | Data/permission/API inventory, migration fixtures and core-terminology ADR | Explicit old-role authority, owner queries, fallback sources, runtime resources and compatibility window |
| C1: Identity/Workspace | Principal ID, Membership, Policy and legacy workspace adapter | Existing login/teacher/student workflows work; cross-space negative tests pass; old permissions are not expanded |
| C2: Artifact/Task/Review | Content versions, Task definitions/instances, Review and teaching compatibility mappings | Old attempts can be completely recovered as inputs, Run records and Reviews; progress/comment results match |
| C3: reliable execution/events | Durable Run/Job/Lease, transactional outbox, reconnect cursors and recovery reconciliation | Control-process restart retains work facts; duplicate submissions do not create duplicate Runs; old-lease results are refused |
| C4: first general collaboration version | Non-teaching workflow, AgentProfile/Session and Viento adapters | Human Task creation, Agent proposals, Worker execution and human review form one evidence-complete chain |
| C5: complete execution boundary | Unprivileged control plane, general Workers, EnvironmentInstance and resource cleanup | Full eBPF lifecycle runs in the correct environment; failed cleanup prevents reuse; remote failure never falls back to privileged local execution |
| C6: Nuis ecosystem connections | Formal Lese semantic interface, yalivia Sessions, ns-nova views and Nuis identity/toolchain | Changing frontend/executor does not change work facts/permissions; cross-client recovery/review remains valid |

### First milestones and current gaps

C-M1 has produced type/permission ADRs, not a complete C0 deployment inventory. C-M2 offline conversion,
C-M3 old API-compatible projections and C-M4 durable compile-only Run have not been delivered.
Current private text fixtures and the local editor prepare C-M5, but without authorized two-participant
collaboration or a server-save path they do not complete C-M5. C-M6 has no real integration acceptance yet.

| ID | Work item | Reviewable acceptance output |
|---|---|---|
| C-M1 | Define core IDs, ArtifactRef, EventEnvelope and Principal/Workspace models | One Schema/permission ADR with mappings verified against current teacher, student and administrator examples |
| C-M2 | Complete one offline attempt migration | Cover failure, failure after passing, comments, multiple revisions and repeated identical-source submissions; no ID/digest/progress/ownership reconciliation differences |
| C-M3 | Make old learning APIs read compatibility projections of new models | Old SDK/frontend calls still list, review, provide feedback and recover; queries to recover another owner's data remain refused |
| C-M4 | Persist the first general Run type: compile-only checks | Submission, claims, results and cancellation are recoverable; restart/late/duplicate/uncertain cancellation cases have explicit outcomes |
| C-M5 | Implement a non-teaching document-edit-and-review workflow | Two humans or a human+Agent collaborate on a specified version without hard dependencies on lab_id or teacher/student |
| C-M6 | Connect one Viento build snapshot | Artifact → Task → Run → output → Review → Viento object location; all steps traceable |

C-M5 accepts generalization: if Tasks, content and review cannot be expressed after removing teaching
terms, only labels have changed and domain dependencies remain in the core. Complete C-M4 before
opening arbitrary remote execution, using existing compile-only capabilities to verify reliability first.

Continue reusing Rust route/permission regressions, real PostgreSQL integration, Runner protocol
tests, OpenAPI/SDK compatibility checks and frontend asynchronous-state regressions. New tests address
real cross-layer risks: migration idempotency, unchanged privacy, transaction interruption, lease
generations, event-replay gaps and lingering long-lived resources. Actual kernel, LAN and offline
distribution acceptance remain separate; mocks/unit tests cannot replace them.

## 11. Risks, tradeoffs and starting decisions

| Risk | Specific impact | Response and advancement gate |
|---|---|---|
| Only renaming teacher/student | General Tasks still depend on lab and username | Accept through non-teaching workflows and multi-Workspace permissions |
| Workspace migration expands visibility | Students read classmates' source; teachers see additional private content | Pin the old permission matrix, generate Grants individually and run negative access cases |
| Treating node Agents as AI | Confused authority, accountability, capacity and planning Sessions | Separate Principal/AgentProfile/WorkerSession/Environment |
| Depending on volatile queues | Lost execution state or repeated execution after restart | Durable core state, outbox, idempotency keys, lease generations and reconciliation |
| Treating EventBus as a reliable journal | Telemetry drops/user deletion destroy work facts | Separate business events/telemetry and retention/recovery policies |
| Abstracting only Runner execute | Remote execution still uses local attachment queries/cleanup | Complete lifecycle contracts and real target verification before remote eBPF |
| Opening arbitrary code too early | General collaboration inherits shared-kernel risk | Unprivileged control plane, explicit environment isolation/recovery; initially trusted self-hosting only |
| Dual writes or dual scheduling | Divergent data, repeated side effects or bypassed permissions | One write authority and one scheduling owner per Run |
| Over-abstracting the core | Complex configuration for every page and degraded teaching experience | Built-in teaching packages retain default workflows; expand abstractions after a second-domain check |
| AI expands its own authorization/approves itself | Untrustworthy accountability or acceptance | Core-enforced delegation intersections, provenance, budgets and review policy |
| Migration breaks SDK contracts | Unusable old clients or silently changed permissions | Dual versions/compatibility layer, pinned baselines and explicit deprecation windows |

The first round must settle ADRs for Principal/username mapping; Workspace visibility and instance
deployment rights; Task/Run/Review state machines; ArtifactRevision storage/retention; new-core failure
policy; event-stream commit order; Worker credential/lease recovery; and old-data write switching/rollback.

The initial recommended starting sequence was stable identity/workspaces → migrate a real attempt set
→ general Artifact/Task/Review → durable compile-only Run. Actual implementation completed identity
preparation first, then advanced independent resource stores and local payload editing. Offline attempt
conversion was not completed by that work. Near-term work should connect private non-teaching content
saving, then separately accept shared review, compatibility migration and reliable Run, always retaining
the existing teaching product as a usable compatibility surface.

## 12. Pinned version evidence index

Implementation evidence links in this section are pinned to the reviewed commit. Navigation to current
guides and related architecture follows the mainline and is not evidence of implemented capabilities.
Existing tests/acceptance cited here are repository records; this review did not rerun them or change
running deployments.

- [C1: runtime topology, permissions, events, Runner and current limitations][c-architecture]
- [C2: AppState and actual service composition][c-state]; [routes and access tiers][c-application]
- [C3: actual command dispatch implementation][c-command]
- [C4: module manifests and the non-execution boundary][c-modules]
- [C5: Lab/Attempt/TeacherFeedback data models][c-learning-model]
- [C6: public Event structure][c-event-model]
- [C7: RunnerJob structure][c-runner-job]; [in-memory queue implementation][c-job-queue]
- [C8: current SQL migration directory][c-migrations]
- [C9: current Runner Agent scope/protocol][c-runner-agent]
- [C10: 0.4.3 capabilities and acceptance status][c-status]
- [C11: RunnerDriver and LocalProcessRunnerDriver][c-runner-driver]
- [C12: SDK stability policy][c-sdk-stability]
- [C13: actual learning-progress aggregation semantics][c-learning-queries]
- [Existing authentication-role model][c-auth-model]; [user-script model][c-script-model]; [in-memory Agent registry][c-agent-registry]

[c-architecture]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/architecture.md
[c-state]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/state.rs
[c-application]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/application.rs
[c-command]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/command_dispatcher.rs
[c-modules]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/modules/module-protocol/README.md
[c-learning-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/learning.rs
[c-event-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/event.rs
[c-runner-job]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/runner_job.rs
[c-job-queue]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_job_queue.rs
[c-migrations]: https://github.com/Team-silvortex/cyanrex-lab/tree/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/migrations
[c-runner-agent]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/runner-agent.md
[c-status]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/project-status.md
[c-runner-driver]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_driver.rs
[c-sdk-stability]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/sdk-js/STABILITY.md
[c-learning-queries]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/learning_store/queries.rs
[c-auth-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/auth.rs
[c-script-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/script.rs
[c-agent-registry]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_agent_registry.rs
