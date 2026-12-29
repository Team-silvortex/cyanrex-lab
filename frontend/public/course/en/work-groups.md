# Independent work identities and self-managed groups

[简体中文](../zh-CN/work-groups.md) · [Development order](development-order.md) · [Loopback host](platform-loopback-host.md) · [Testing guide](testing-guide.md)

**Available in 0.8.8 as an optional local mode.** Start with a Linux computer and no product account. Alex and Blair write meeting notes. Casey joins later. Alex can hand the group and its archives to Casey and leave. Each person can have a different name and responsibilities in another group.

Each person opens their own group host over loopback on a trusted computer. Try three independent browser profiles. Version 0.9.0 adds [one-post exchanges between two paired groups](#cross-group-sharing). **The host can read the ledger and supplies the code that opens your key.** Use a computer and page you trust. The group ledger contains plaintext. There is no end-to-end encryption. Private drafts, two-person reviews, original file grants and existing accounts stay separate.

## Keep your identity safe

1. Run `node scripts/build-work-identity.mjs` from the repository root. Open `out/cyanrex-work-identity.html` directly in a browser with Web Crypto and Ed25519 support. This single file works offline.
2. Select **Create new**. Use a separate long passphrase of at least 12 characters. Choose **Save encrypted key file** and check that the download completed. **Keep your backup and passphrase separately.** Anyone with both can act as you.
3. Select **Open a saved file**, choose the downloaded `cyanrex-work-*.json`, enter the passphrase and select **Check locally**. If the download fails or you pick the wrong file, **Save again** gives you the same encrypted file. This page holds a temporary copy in memory until verification. Closing the page or confirming discard clears it. Exchange only the full 64-character public ID for invitations. Names and short suffixes are for display.
4. For a **new** installation only, the creator checks their key offline, expands **Set up a new group host**, confirms the address and downloads `cyanrex-group-config.json`. Other participants skip this step.

Losing the passphrase or all copies of the file may permanently lose the identity. A new identity needs an invitation. Losing the only owner's key can leave a group without anyone able to manage it. Hand over responsibility while the owner still has access. Product login, administrator reset, joint recovery and cloud recovery cannot restore the key.

## Run a local host

Check that `schema_version` is 1, `origin` is the exact loopback origin, `authority` is a nonzero UUID for this installation, and `founder` is the creator's Ed25519 public ID in 64 lowercase hex characters. The configuration contains no private key. Keep it. A new configuration at the same address cannot recover existing records.

Put the file in a dedicated directory owned by the process user. Set directory mode `0700` and file mode `0600` or `0400`. Use a regular file of at most 16 KiB with a single link, at a canonical absolute path without symlinks. Follow the [private input path requirements](platform-startup-input.md). Use an unprivileged nonroot user that meets the [process requirements](platform-process-startup.md). Keep live credentials and records outside the repository.

In this Bash example, adjust the build path and replace the example UID, GID and strictly increasing list of all supplementary groups with values you have verified. See `Groups` in `/proc/self/status`. Use `none` for an empty list. Effective, permitted, inheritable and ambient capability sets must be empty.

```bash
cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform
host=engine/target/debug/cyanrex-platform
config=/absolute/private/host.json
identity=(--uid 1001 --gid 1001 --groups 1001,1002 --group-config "$config")
```

Run `"$host" init-groups "${identity[@]}"` once for a new installation. It creates `groups-v1.ledger` beside the configuration, refuses to overwrite existing records and starts no listener. For each start, use only the following command.

```bash
"$host" serve-loopback "${identity[@]}" --bind 127.0.0.1:17483 --session-ui
```

When the host prints `platform loopback host ready`, open `http://127.0.0.1:17483/platform/` locally. Stop it with Ctrl+C or SIGTERM. The example uses the offline tool's default address. At creation you can choose `127.0.0.1` or `[::1]` and port 1024–65535. For [HTTPS](platform-loopback-tls-host.md), select the matching `https` origin in advance, use `serve-loopback-tls` and pass `--cert ABS --key ABS` before `--session-ui`. Scheme, address and port must match the original configuration.

**Got a 403 before the identity screen?** Opening a link from another app can send `Sec-Fetch-Site: cross-site`. The group host rejects that navigation. On the computer running your host, open a new tab and type the address from your own configuration, including `/platform/`, in the address bar. Check the address before selecting your identity file. On Android, `127.0.0.1` refers to the phone itself.

`--group-config` requires `--session-ui` and takes this entry point exclusively. It cannot be combined with `--config`, `--review-config` or `--task-text-publication`. The ordinary host has groups off. Group mode requires no application database and imports no existing workspace. Its pages and signed requests stay on loopback.

## Hand over meeting notes with three people

1. **Create.** Alex opens **My groups** with the file and passphrase, creates a group and chooses a name to use there. Only the configured creator may start groups. That privilege gives no access after leaving a group.
2. **Join.** In **Members**, Alex checks Blair's full public ID and confirms the invitation. Blair refreshes the home page, checks the group, ID and inviter, chooses a name and confirms joining or declines. Invitations expire after seven days. The owner can cancel one sooner. Pending invitees cannot read discussions, membership lists or archives.
3. **Discuss.** Alex and Blair each send a message, then invite Casey. Ordinary access begins at the current admission. Earlier discussions remain private. A visible, idle group view checks for new messages about every eight seconds. After a membership or permission change, refresh and review the audience before sending. An oversized paste stays intact for editing. Shorten it before sending. Ctrl+Enter or ⌘+Enter sends a message. Unsent text lives only in memory during this unlock.
4. **Delegate posting if needed.** Expand a member, check their full ID and allow them to post for you. They choose the delegation and confirm each such post. Messages identify both people. Expand the byline to check their full public IDs as recorded at posting time. Departure and handover do not change historical attribution. Either can withdraw the delegation without changing membership. It cannot authorize invitations, document delivery or handover. Chat text grants no rights and runs no actions.
5. **Deliver a copy.** Download the saved plaintext JSON from [Local draft](editor.md#deliver-one-local-text). In **Archives**, select a version 1 `cyanrex.text-handoff` file, expand **Current members** to check each public ID and confirm the group, filename, revision and text. If someone joins or leaves during the preview, the host refuses delivery. Reopen the group, select the file and review the updated list before confirming again. Only that revision is delivered. Later private edits remain private. Members with access can open the copy and explicitly save plaintext. Try delivering before Casey joins to check the earlier archive boundary.
6. **Hand over.** Alex expands Casey's entry and offers the handover. **Confirmation immediately lets Casey read all group archives, including documents from before joining.** Earlier discussions remain private. New deliveries pause. Casey opens, checks and confirms each copy, reviews the complete list and explicitly accepts. Alex leaves. Alex's delegations and all outstanding invitations are cleared. Casey can review the last handover record.
7. **Revoke and restart.** Either party can cancel before acceptance. A proposal expires after seven days. Admission or departure also ends it. Special read access ends with it. The owner can remove another member. Ordinary members can leave. Rejoining creates a new membership without old messages or delegations. Other groups are independent. Already read or downloaded copies cannot be recalled.

## Find earlier minutes in Discussion

**New in 0.9.1.** Find a message by ID or text, read it in context and return to your place. UI10 in the [capability network](current-capability-network.md) covers local checks only. Version 0.9.0 already supports individual quotations and receipt-only checks.

If you remember a phrase, expand **Find in text**, type the phrase and choose **Next** or **Previous**. Each message counts once, with its first match highlighted. Identical posts count separately. Search ignores case and treats punctuation literally. Choose **Read in context** to reach the passage in a long message.

Search runs on the message bodies already loaded in this group, including published quotations. It excludes bylines, source IDs, archives and unsent drafts. Your query stays on this page. Closing the search, switching group tabs or locking clears it. To check a receipt from another group, use **Find by ID** to identify the exact post.

When you browse earlier messages, you can visit Members or Archives and return to the same passage. If you were at the end, you return to the first message that arrived while you were away. Returning to the group list or locking clears the reading position and local count.

## Using a keyboard

| Goal | Steps |
| --- | --- |
| Open your identity | When creating a credential, focus returns to the short or mismatched passphrase. If opening fails, the page clears both inputs and focuses the file control. Select the file and enter the passphrase again. |
| Switch between Discussion, Members and Archives | Tab into the tab list. Browse with Left and Right, or jump to either end with Home and End. Press Enter or Space to switch. Tab leaves the list for the current view. Shift+Tab moves back. |
| Write a message | Choose **Skip to message form** when it receives keyboard focus. Check who you are posting for if a delegation is available. Ctrl+Enter or ⌘+Enter sends. Delegated posts and changes to the audience require confirmation. |
| Find specific minutes | Expand the byline to see **Message ID in this group**. From the Discussion tab press Tab twice, expand **Find by ID**, then tab to the field and enter the full ID. Enter opens and focuses the matching byline. Escape clears and closes the search. Your draft stays intact. |
| Search by phrase | In the search field or on a focused highlight, press Enter for the next matching message and Shift+Enter for the previous one. Results wrap around. Escape clears the search and returns focus to **Find in text**. |
| Catch up while reading earlier messages | **View new messages** takes you to the first new message and leaves your draft intact. The count belongs to this open discussion only. |
| Review or cancel | Focus starts on the review area. Use Page Down or End for long text, then Tab to reach the recipient list or buttons. Escape cancels. Canceling an offer returns you to that member. Select the file again after canceling a delivery. |

For members with the same name, use the suffix to distinguish rows and check the full ID before confirming. **Offering a handover immediately grants trial access to earlier archives.** Keep a separate copy of any draft you need before locking the view.

## Interrupted work, switching users and backups

- For an uncertain result, reopen **Check previous changes** in the same browser profile and host with the original identity and choose **Check receipt**. **Go to this receipt** beside a read-only draft moves focus to the matching button. Activate it to check. The browser keeps the operation ID and digest scoped to this host and identity. Checking never resends the text. A missing receipt still requires investigation. Dismissing a check cannot undo a change. Changes require working local storage.
- Lock before switching users. Leaving the page or 15 minutes without activity locks the view and clears unsent text. After suspension, the page checks elapsed time before acting on the first input or processing a reply. A change sent before locking may have been recorded. Unlock and check its receipt. After restart, reopen with the original credential. Current membership determines access. Confirmed reading receipts survive restart. Reopen any unconfirmed copy.
- Stop the host before protecting a matching, up-to-date copy of the configuration and ledger together. Only one writer may hold the directory. Check storage and time if startup fails because of missing data, an integrity error or a clock moving backwards. Avoid reinitialization, manual edits and overwriting with stale backups. Whole-directory rollback can go undetected and may restore revoked access.

## Cross-group sharing

**Experimental in 0.9.0. Both hosts must opt in.** Editorial (A) and Proofreading (B) open their own group pages. Each controls its own members, posts and history. Each host can configure one pair of groups and their named owners. Without this configuration local work continues and the **Other group** tab stays hidden.

### Share one post as an owner

1. In your group open **My ID → Group contact details**. Compare these three public identifiers with the other operator over a trusted channel. Follow the setup below. Keep your credential, passphrase, ledger and host file private.
2. Post your own minutes in Discussion. Expand the byline and choose **Select for sharing**, or choose the post later in **Other group**. Selecting a post or switching tabs starts no connection and sends no text. Only your direct posts from your current membership qualify, up to 4096 UTF-8 bytes each. Other members' messages, delegated posts, quotations and archives are excluded.
3. A selects **Wait for connection** and verifies the nodes, host, group and owner IDs. B checks the same details and selects **Connect to group** within 60 seconds. Either side can then propose a post, one at a time. Each host shares the owner term ID, member count and roster revision. The roster stays local.
4. A chooses **Ask to share**. The first request contains the original message ID, byte count, digest and round ID. A digest can reveal a predictable short sentence. B can decline or **Allow preview**. After A checks the original and confirms **Send text**, both hosts check consent again. B's owner can then read the preview.
5. B checks the local audience, then chooses **Post to this group** or withdraws. B's owner signs the local post. Its byline says **Shared from another group**, with the source host, group and message IDs in the details. A can open **Check identities and receipt** for the recorded message ID. To reply, reverse the speaking roles.

**When interrupted, check first.**

- **Sender A** may lose the local reply after confirming a send. The text may already have arrived. Note the full original message ID in the notice before you refresh and reopen the group. The same unlocked window and membership term can restore the original selection. After a lock or restart, open **Discussion → Find by ID** and enter the saved ID. Check the text and choose **Select for sharing**. Reconnect if needed, verify the selection, then choose **Check receipt only** and confirm. This never resends the body.
- **Receiver B** may lose the reply to a local publication. Use **Check receipt** with the original browser and identity. After publication, find the quotation by the ID recorded in B. The **Original message** ID in the byline belongs to A.

**Find by ID** checks only messages already loaded for your current membership in this group. It never checks the other group's receipts. Closing the search or locking the page clears the field. If you select another post with identical text, **Check identities and receipt** still shows the previous exchange. Compare the full IDs separately.

The receiver compares source host, group, message ID and content. Identical text in a new post counts separately. No match does not tell you whether the text arrived. A receipt reports what the other host recorded. It cannot establish that a member read the post or prove acceptance to a third party.

### Configure both hosts

Complete the [FD04 two-node pairing](federation-node-identity.md#f2f-pair-two-nodes) first. Use `cyanrex-pair show` on each side to verify active records, both node fingerprints and matching protocol versions. Use the current local registry `revision` on each side. The numbers can differ. A pairing alone grants no group access.

Stop both hosts and secure a consistent backup of each configuration and ledger. Merge the **`exchange` field** from the corresponding example into each existing top-level configuration. Keep `schema_version`, `origin`, `authority` and `founder` unchanged. Replace the uppercase placeholders. Use your own card's `peer_group` and `peer_owner` for `group` and `owner`. Use all three fields of the other card under their original names. Replace `PIN_A` and `PIN_B` with the full verified node fingerprints. Adjust paths, addresses, interfaces, port, protocol and revisions. The label is local.

**A waits**

```json
{
  "exchange": {
    "group": "GROUP_A",
    "owner": "OWNER_A",
    "peer_authority": "AUTHORITY_B",
    "peer_group": "GROUP_B",
    "peer_owner": "OWNER_B",
    "label": "Proofreading",
    "directory": "/home/alex/node-a",
    "local_node": "PIN_A",
    "peer_node": "PIN_B",
    "revision": 4,
    "protocol": 3,
    "endpoint": {
      "role": "listen",
      "local_ip": "192.168.1.10",
      "peer_ip": "192.168.1.11",
      "port": 4443,
      "interface": "enp3s0",
      "cert": "/home/alex/private/group-chain.pem",
      "key": "/home/alex/private/group-key.pem"
    }
  }
}
```

**B connects**

```json
{
  "exchange": {
    "group": "GROUP_B",
    "owner": "OWNER_B",
    "peer_authority": "AUTHORITY_A",
    "peer_group": "GROUP_A",
    "peer_owner": "OWNER_A",
    "label": "Editorial",
    "directory": "/home/blair/node-b",
    "local_node": "PIN_B",
    "peer_node": "PIN_A",
    "revision": 7,
    "protocol": 3,
    "endpoint": {
      "role": "connect",
      "local_ip": "192.168.1.11",
      "peer_ip": "192.168.1.10",
      "port": 4443,
      "interface": "enp4s0",
      "ca": "/home/blair/private/editorial-ca.pem"
    }
  }
}
```

- `directory` holds the local node identity and pairing registry. A's dedicated TLS certificate must contain the listening IP in its IP SAN. Keep its key separate from the node signing key. B supplies its trusted CA. Follow the same private PEM path and permission rules as for pairing. Leave system trust unchanged.
- On two Linux machines use the same private subnet, explicit local interface names and private IPv4 addresses. Use an available port from 1024 through 65535. For a single-computer exercise use separate directories and browser ports, use `127.0.0.1` in both IP fields on both sides, omit both `interface` fields and use a certificate matching loopback.
- Restart with the original command. Never repeat `init-groups`. Each browser still opens its own loopback address. Only an explicit owner action starts a separate TLS 1.3 exchange that verifies the paired nodes and group bindings. There is no automatic discovery, connection or retry. If the configured interface or certificate file was unavailable at startup, restore it and confirm **Wait for connection** or **Connect to group** again on the same page. Stop and remove `exchange` to resume local use with this build. Earlier binaries may be unable to read a ledger containing quotations.
- Keep the panel visible. A connection lasts up to five minutes. About 20 seconds without a foreground check, a membership change, starting a handover, a registry change or a restart ends that exchange. The final consent check and the wait for text each have a separate 10-second limit. Owners can take longer to read the preview. Recheck both configurations after key rotation, an ownership change or a registry update. Revocation cannot recall data delivered or in flight.
- Both hosts can read released text. They verify their respective local owner signatures and each other's node identities. Peers cannot write the other ledger. The receiving host returns the message ID after local publication and storage verification. This path excludes Internet traversal, shared timelines, attachments and instant revocation during a network partition.

## Limits and local verification

Each host supports up to 16 groups. Group names and member aliases have limits of 128 and 96 UTF-8 bytes respectively. Each group allows 32 members and pending invitations combined, 32 posting delegations, 512 messages of up to 4096 UTF-8 bytes each and 32 archives of up to 256 KiB of text each. Ordinary writes stop at 4096 entries or 16 MiB. Extra space is reserved for departure, revocation and completing an existing handover. Hard limits are 6144 entries and 20 MiB. There is no automatic rotation.

On Linux under the process conditions above, set `CYANREX_PLAYWRIGHT_MODULE` to an absolute Playwright module entry and `CYANREX_CHROMIUM_PATH` to the Chrome executable. Omit `--with-draft` for the base browser suite. The additional test uses installed frontend dependencies to export and deliver from a real offline draft.

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test platform_groups_tdd
node --test scripts/tests/work*.test.mjs
bash scripts/test-platform-browser-groups.sh --with-draft
```

To measure a full discussion on your machine, run these commands separately using the browser settings above. If you use a custom Cargo target directory, point `CYANREX_TEST_GROUP_BINARY` at the freshly built `cyanrex-platform`.

```bash
cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform
node scripts/bench-group-reading.mjs
```

The script posts 512 synthetic notes through the composer, restarts the temporary host and reopens the group in a fresh browser context. Each desktop and narrow viewport gets three warmups and 21 samples. Both timers start with the refresh click. `ready_ms` ends when the page clears its busy state and `second_frame_ms` waits for two more animation frame callbacks. Compare the median and P95 on the same computer, browser and build profile. The script also checks the message bodies, accessibility tree and journal. Timings have no pass threshold.

These checks use isolated temporary directories and synthetic material. They cover offline identity creation, three users in two groups, membership changes during delivery, withdrawal and readmission, handover, lost acknowledgements, locking and cold restarts. Host tests also check the limits of 16 groups, 32 membership slots and 32 archives and reject a handover missing the last archive check. The same key can own a group on one local host and join a group of the same name on another. Removal on one leaves the other unchanged. The browser suite also checks keyboard focus, same-name members, long previews, delayed responses, double text size in six languages and forced colors. The suite emulates narrow screens in desktop Chrome. Screen reader speech, cross-machine synchronization and sustained use at scale remain unverified.

A separate check used Chrome 159 on an Android 14 phone. The proofreading group’s owner wrote a reply, declined a request, withdrew consent before the text was sent and published a preview to the group. After both hosts restarted, the owners reconnected and verified both receipts without duplicating a post. Both groups could still write locally after one side revoked the pairing. The phone accessed its group page through a temporary ADB connection. Both hosts ran on one Linux computer. The test supplied a synthetic identity file and text through browser automation. It did not cover the Android file picker or manual keyboard input.

The regular group-page suite `workGroupPeer.browser.mjs` also requires `/usr/bin/openssl` and `/usr/bin/setpriv`. It uses temporary certificates and the actual pairing tools to connect two Linux loopback processes. It checks both directions, refusal, identical text under distinct IDs, revocation, membership changes, recovery after restart, mismatched groups, locking and fresh confirmation after restoring a certificate file.

Two isolated Linux guests on virtual Ethernet each ran their own Chrome and local host. Both owners used the regular group page to share and confirm notes in both directions, lock the pages and verify the saved posts after restarting their hosts and unlocking again.

A separate exercise used the production client modules directly. When the sender went offline after the other owner received a preview, that owner could still publish the delivered text. Both groups wrote locally and restarted offline. On explicit reconnection a receipt lookup found a single quotation without retransmission. Both groups kept writing after the receiver revoked the pairing, and the revocation survived a restart. Both exercises used synthetic notes and previously paired nodes. Two physical machines on a private LAN still need verification.

## MS06 local experiment

**Development use only.** One console lets you play both group owners. Each group has two synthetic members, a separate Linux loopback host, work credentials and its own journal. The console uses preset minutes. Closing the window normally or pressing Ctrl+C stops the hosts and cleans up the temporary directories. For each owner’s regular page, see [Cross-group sharing](#cross-group-sharing).

From the repository root, set the browser variables above and use Node 22 or later, Playwright 1.62.1 and local Chrome. No product sign-in, database or existing group configuration is needed. If you use a custom Cargo target directory, point `CYANREX_TEST_GROUP_BINARY` to the built executable.

```bash
cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform
node scripts/group-demo.mjs
```

1. In the editors' panel choose **申请转述** (request a quotation). In the proofreaders' panel choose **拒绝** (decline). Check that the text did not arrive. Only the local owner's own examples are eligible. Members' internal notes and incoming quotations stay local.
2. Request again and choose **同意接收** (accept). Choose **暂停交换** (pause), then **补一条示例** (add a sample) in each group. The proofreaders can choose **撤回同意** (withdraw consent). Choose **恢复交换** (resume). Both additions remain local and the old request stays withdrawn.
3. Request and accept again. Select the checkbox to lose the next acknowledgement and choose **确认转述** (confirm) as the sender. The proofreaders have a copy while the sender still sees an unknown result. Choose **只核对回执** (check receipt only). Verify there is still one copy, then try the other direction.

Run `node scripts/group-demo.mjs --check` without a display. The full group browser suite also runs `workGroupExchange.browser.mjs` for identically named groups, a stopped host, removal and readmission, two lost replies and cold restarts on both sides. A new process requires fresh consent. For a previously shared post the receiving group checks the original operation and digest against its durable receipt. Two distinct posts with identical text count separately.

**What can withdrawal prevent?** Before sending, withdrawal keeps the text in the source group. The full suite also pauses after the receiving owner signs and before local publication. If a member joins then, the host rejects publication to the changed audience. If the receiving group withdraws then, its history also stays unchanged. In both cases the text has already reached the receiving process and the sender sees an unknown outcome.

**What this verifies.** The fixture pins both groups' scopes. Two processes exchange notices and receipts over short-lived loopback TCP connections. A notice contains identifiers and digests. The body crosses only after both approvals. Each side uses existing signed operations on its own host and checks the authority, group, owner term and membership. The receiving owner quotes the selected text under their own identity, up to 4096 UTF-8 bytes including attribution. The sender gains no membership. Delivered copies cannot be recalled.

The console can see both synthetic histories. The exchange processes keep approvals and pending checks in memory. The connection trusts the local fixture. FD04 pairing and encrypted cross-machine transport are separate work. Two physical machines, immediate revocation during a partition, merged history, snapshots and original files remain unverified.
