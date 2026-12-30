# Proposed development order

[简体中文](../zh-CN/development-order.md) · [Project status](project-status.md) · [Capability network](current-capability-network.md) · [Target architecture](next-architecture.md)

**Discussion draft, 2026-12-29**

Start with one person returning to work the next day. Then let two people finish a handoff. Carry the same workflow into groups and across nodes.
**How should new requests enter the queue?** Fix data loss, unauthorized access and regressions first. Then favor connecting existing capabilities, one demonstrable outcome at a time. A new design should address a specific obstacle in the current step.

## Take each feature through prototype → usable product → generalization → polish

When few precedents exist, start by naming the biggest uncertainty and a result that would disprove the idea. Each feature advances independently. Keep scoring implementation, integration and verification separately in the capability network using observed results.

| Stage | Question to answer | Example from [local draft comparison](editor.md#compare-two-local-drafts) |
| --- | --- | --- |
| Prototype | Does a small example expose the problem? | Two people each edit the same minutes once. The titles and revisions match, the meeting times differ and Alex has one extra private note. What would a title alone reveal? |
| Usable product | Can someone finish, cancel, reopen and verify the result from the regular entry point? | Exchange actual JSON downloads between two offline browser profiles. Compare, cancel and restart to check both copies. Separately check that replacing a draft still needs a deliberate save |
| Generalization | What can a second workflow share? Which decisions stay separate? | Reuse the read-only comparison after a save interruption. Keep separate confirmations for replacing the open draft and choosing the revision to retain |
| Polish | What reproducible problem improved? What guards against regressions? | Check that Enter on reading controls cannot confirm a replacement. Switch among 32 long items and check narrow screens, double text size and six languages |

Record the scope of each check. The example uses files that people select and exchange manually. It exercises local operations in WK11 and E100. Step six uses separate synthetic minutes to test individual quotations, deduplication on reconnection and unilateral withdrawal in MS06.

## Start with one meeting

Use the same minutes, a whiteboard photo, a 20 GiB recording and a private note throughout. Alex organizes the material, Blair reviews it and Casey helps check that revocation affects only the intended recipient.

| Order | What a user can demonstrate | Why now |
| --- | --- | --- |
| **1 · Locally checked** | Alex recovers a private collection after an offline restart. Blair gets only the selected snapshot | Closing the library used to lose unexported work. Make one device useful over time |
| **2 · Locally checked** | Alex saves a chosen revision of the minutes to a self-hosted workspace and verifies the outcome | Both parties need to know which revision an invitation covers |
| **3 · Locally checked** | Blair reviews that revision, Alex explicitly accepts it and revoking Casey leaves Blair unaffected | Check the different rights to share, discuss and decide with the fewest participants |
| **4 · Locally checked in 0.8.8** | Blair can inspect the snapshot before obtaining and confirming access to the original | Verify the peer, size, destination and interruption handling before moving large files |
| **5 · Locally checked in 0.8.8** | Three independent work IDs can collaborate, deliver, hand over a group and restart on one computer | Check membership, posting delegation and custody separately |
| **6 · Regular pages connected, two machines pending** | Owners can exchange one post at a time, refuse or reconcile after restart on their own pages | Check independent membership, pairing and durable receipts |

Local files and local drafts have separate entry points. Step 1 preserves how someone organizes files. Step 2 hands off the minutes as text. They can be built independently. Daily loss of personal work takes priority.

## 1. Return to the collection tomorrow

Version 0.8.6 can save one encrypted [local draft](editor.md#local-draft). In 0.8.7, [Local files](local-files.md) supports a separate encrypted collection on the website. The standalone HTML edition continues to use manual snapshots.

`frontend/tests/personalEntry.browser.mjs` checks that an unsaved list reopens empty. `frontend/tests/localCollection.browser.mjs` checks interrupted writes, another restart after editing with the server stopped and the original moved, and independent edits across two browser profiles. The save test uses a sparse 20 GiB file to check that it stays unread. The handoff test uses small synthetic files. Use these cases for follow-up checks.

1. Alex changes display names, order and notes for three files, saves and exits the browser. **Restart offline the next day** and recover the last confirmed revision without importing a snapshot. The existing draft stays intact. Saving the list neither copies originals nor scans the recording in full.
2. **Keep entries for missing files** and ask Alex to select the originals again. If a fingerprint exists, reject different bytes under the same name and size. Mark entries without fingerprints as unverified. An interrupted write, a wrong passphrase or concurrent edits in two tabs must never silently replace the saved revision.
3. **Alex shares a snapshot of just the photo and recording** after checking the title, names, notes and covers. Show the volume to read before the first fingerprint calculation and allow cancellation. Blair opens the snapshot in another browser. The private note is absent, no originals download automatically and reordering Blair's list leaves Alex's intact.

Store only encrypted collection metadata in this pass. Clearing site data may lose the list. Defer device changes, standalone HTML persistence and multiple collections. Repeat phone-sized interface checks on physical hardware.

## 2. Deliver one revision to the workspace

Version 0.8.7 supports appending one text to your own private draft. Follow [Deliver one local text](editor.md#deliver-one-local-text) to keep a plaintext copy of the current saved revision. Review your own identity, workspace, destination and text on the host, save a check file and confirm. Delegated delivery and direct save from the regular editor (E014) remain separate work.

`frontend/tests/personalEntry.browser.mjs` downloads revision 3 after a cold offline launch and hands the actual file to the workspace UI in a separate browser with a simulated API. Revision 4 stays local. A real PostgreSQL and browser test on the host discards a successful reply, revokes the old session, advances the workspace and checks the original revision from a fresh session. Insufficient evidence leaves the result unknown. There is no automatic resubmission.

In 0.9.1, the optional combined check `scripts/test-platform-browser-library.sh` also passes the offline editor’s actual third-edition download to the file picker on a separate host. The author continues to a fourth edition. After both participants compare messages, the three-session check reopens the offline editor and verifies the fourth edition and the original download. The regular host tests still use a synthetic file with the same bytes.

Since the fifth review, the [capability network](current-capability-network.md) records E101 as an explicit owner delivery using the E020 private save. E121 checks the preview and E128 reads the original receipt. The workspace verifies the owner through its current Session. E122 still lacks a binding to independent work identity and acting capacity.

## 3. Finish a handoff with two people and check isolation with three sessions

**Available in 0.8.7 on a [host configured for reviews](platform-loopback-host.md#optional-invitations-and-reviews).** Follow [Invite someone from a saved version](review-http.md#invite-someone-from-a-saved-version). This connects the private task to the existing review and conversation routes (E158, E062–E067) in the opt-in host. E083 remains open for the default workspace.

The Linux test `scripts/test-platform-browser-collaboration.sh` starts the host with disposable PostgreSQL. Alex delivers a text, then separately shares a read-only version and issues two invitations. Revoking Casey during confirmation blocks that submission and subsequent reads. Blair and Alex can still discuss it. A message saying “approved” leaves the decision empty. Blair submits an approval and Alex explicitly accepts the corresponding revision.

After a host restart, all three sign in again and check their own mailboxes and receipts. A new revision starts with an empty discussion and requires a new review. After Alex accepts the new version and withdraws the invitation, Blair cannot reopen the text or messages. PostgreSQL retains both acceptance records unchanged. These are isolated browser sessions on one machine. Cross-device transport and group publication remain separate work.

## 4. Share materials in a conversation

Follow [Files in a conversation](conversation-files.md). The owner selects one item from Local files and sends a snapshot to the verified recipient. Private upload, grant and receipt each require separate confirmation. A snapshot is separate from text messages. Save it to open it while the original is offline.

`scripts/test-platform-browser-library.sh` links two offline libraries to a three-session loopback host using actual exports and downloads. It checks selection, permission, receipt, relinking, denied reads, cancellation, revocation during transfer and the whole digest. The sender only fills missing blocks after restart. Opting in to plaintext recipient checkpoints lets a fresh browser reuse two blocks and request the remaining seven. The browser download uses 4 MiB plus 19 bytes. Direct writing uses 32 MiB plus 19 bytes. Two further runs transferred 1 GiB and 4 GiB, each with 19 extra bytes, in 257 and 1,025 blocks each way respectively. Both reopened the saved file and independently compared each block to the source, including the 19 bytes starting at the 4 GiB boundary. A separate scale check reads every block of a sparse 20 GiB file plus 19 bytes and cancels before confirming upload. Full transfer at that size remains untested.

## 5　Work as an independent group

Follow [work identities and self-managed groups](work-groups.md). Three offline credentials enter a Linux loopback host without product sign-in. Invite, post and withdraw delegations independently across two groups. A member who leaves and rejoins sees discussion only from the latest admission.

Deliver the saved meeting notes from Local draft. The incoming owner checks each archived revision before accepting. Stop, restart and unlock again. Check that the former owner has left and other groups are unchanged. Also test lost receipts, unsent text across membership changes and access after cancelling a handover. These checks cover a trusted local host with plaintext records. Custom hierarchies and joint recovery remain open.

## 6　Exchange minutes between two independent groups

Can each group retain its own membership and history while sharing one mutually approved post? Try the [MS06 local experiment](work-groups.md#ms06-local-experiment). Stay at the prototype stage if a refusal still lets the body through, a rejoining member inherits an old approval or a lost reply causes a duplicate.

**Product stage.** The owners use their own [group entry points](work-groups.md#cross-group-sharing). On one computer the tests use two independent Linux host processes, FD04 pairing, TLS 1.3 and separate work credentials. Each group keeps its own timeline and can work while the other is offline. The receiving owner decides whether to publish after previewing the text. The [sixth review](current-capability-network.md) tracks the selected original (E180), separate approval and publication (E184–E187) and a receipt check without resending (E188). E181 remains separate. No FD05 workspace grant is required or issued. Version 0.9.1 adds local lookup by message ID and text (E189–E190).

## What comes next

While devices are unavailable, revisit the stage 3 discussion. **Locally checked** shortcuts show one share’s formal activity, first unread reply, two originals, context and unsent draft. The [date prototype](review-http.md#conversations-and-message-history) distinguishes explicit dates for copy and room access. If one item has two dates, the reader can change just that choice. Other untouched dates remain available for revision. Readers can check other loaded messages containing the same wording and come back to the same choice. The preview changes the on-page reply only after explicit action.

**Local verification in 0.9.2.** In 63 synthetic messages with three proposed deadlines, readers can find two originals by their wording and keep a third as a reference. Searching for “sign-off” can surface a condition even if the writer used “Submission” in place of “Copy”. The reference stays out of the date preview. Search, comparison and the unsent reply last only for this opening.

**Next question.** Can first-time readers tell which two statements shaped the preview, which one was a reference and what reached the other party? We have no user study showing that readers distinguish “pending sign-off” from a confirmed Friday deadline. Check that distinction before assessing [delegated resumption](next-architecture.md). Neither chat nor a summary supplies a formal decision. Stage 6 still needs two physical devices.

| Order | When to start and what to demonstrate |
| --- | --- |
| 6 · MS06 · Product verification | Check private LAN pairing, revocation, independent work offline and receipt-only recovery on two authorized Linux machines before E182 snapshots or originals on demand |

Use the same permission checks for manual actions and new LeseLang actions at each step. A personal assistant acts under an individual's delegation. An independent participant acts under membership. Revoke one and check the other separately.
Defer complex hierarchies, multi-party recovery, cloud twins and additional plugins until a concrete use case needs them. Preserve the eBPF example and compatibility tests.

**When can we move on?** Demonstrate success and a failure from the user entry point. Record the release or working tree, device, reproduction steps and unverified boundaries. Record simulated phones and physical devices separately. Update the capability network only on new evidence. Keep intentional limits, such as chat messages granting no authority, as regression tests.
