# Independent work identities and self-managed groups

[简体中文](../zh-CN/work-groups.md) · [Development order](development-order.md) · [Loopback host](platform-loopback-host.md) · [Testing guide](testing-guide.md)

**Available in 0.8.8 as an optional local mode.** Start with a Linux computer and no product account. Alex and Blair write meeting notes. Casey joins later. Alex can hand the group and its archives to Casey and leave. Each person can have a different name and responsibilities in another group.

This mode runs on one trusted computer over loopback. Try three independent browser profiles. **The host can read the ledger and supplies the code that opens your key.** Use a computer and page you trust. The group ledger contains plaintext. There is no end-to-end encryption. Private drafts, two-person reviews, original file grants and existing accounts stay separate.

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

`--group-config` requires `--session-ui` and takes this entry point exclusively. It cannot be combined with `--config`, `--review-config` or `--task-text-publication`. The ordinary host has groups off. Group mode requires no application database, imports no existing workspace and does not expose a LAN listener.

## Hand over meeting notes with three people

1. **Create.** Alex opens **My groups** with the file and passphrase, creates a group and chooses a name to use there. Only the configured creator may start groups. That privilege gives no access after leaving a group.
2. **Join.** In **Members**, Alex checks Blair's full public ID and confirms the invitation. Blair refreshes the home page, checks the group, ID and inviter, chooses a name and confirms joining or declines. Invitations expire after seven days. The owner can cancel one sooner. Pending invitees cannot read discussions, membership lists or archives.
3. **Discuss.** Alex and Blair each send a message, then invite Casey. Ordinary access begins at the current admission. Earlier discussions remain private. A visible, idle group view checks for new messages about every eight seconds. After a membership or permission change, refresh and review the audience before sending. An oversized paste stays intact for editing. Shorten it before sending. Ctrl+Enter or ⌘+Enter sends a message. Unsent text lives only in memory during this unlock.
4. **Delegate posting if needed.** Expand a member, check their full ID and allow them to post for you. They choose the delegation and confirm each such post. Messages identify both people. Expand the byline to check their full public IDs as recorded at posting time. Departure and handover do not change historical attribution. Either can withdraw the delegation without changing membership. It cannot authorize invitations, document delivery or handover. Chat text grants no rights and runs no actions.
5. **Deliver a copy.** Download the saved plaintext JSON from [Local draft](editor.md#deliver-one-local-text). In **Archives**, select a version 1 `cyanrex.text-handoff` file, expand **Current members** to check each public ID and confirm the group, filename, revision and text. If someone joins or leaves during the preview, the host refuses delivery. Reopen the group, select the file and review the updated list before confirming again. Only that revision is delivered. Later private edits remain private. Members with access can open the copy and explicitly save plaintext. Try delivering before Casey joins to check the earlier archive boundary.
6. **Hand over.** Alex expands Casey's entry and offers the handover. **Confirmation immediately lets Casey read all group archives, including documents from before joining.** Earlier discussions remain private. New deliveries pause. Casey opens, checks and confirms each copy, reviews the complete list and explicitly accepts. Alex leaves. Alex's delegations and all outstanding invitations are cleared. Casey can review the last handover record.
7. **Revoke and restart.** Either party can cancel before acceptance. A proposal expires after seven days. Admission or departure also ends it. Special read access ends with it. The owner can remove another member. Ordinary members can leave. Rejoining creates a new membership without old messages or delegations. Other groups are independent. Already read or downloaded copies cannot be recalled.

## Using a keyboard

| Goal | Steps |
| --- | --- |
| Open your identity | When creating a credential, focus returns to the short or mismatched passphrase. If opening fails, the page clears both inputs and focuses the file control. Select the file and enter the passphrase again. |
| Switch between Discussion, Members and Archives | Tab into the tab list. Browse with Left and Right, or jump to either end with Home and End. Press Enter or Space to switch. Tab leaves the list for the current view. Shift+Tab moves back. |
| Write a message | Choose **Skip to message form** when it receives keyboard focus. Check who you are posting for if a delegation is available. Ctrl+Enter or ⌘+Enter sends. Delegated posts and changes to the audience require confirmation. |
| Catch up while reading earlier messages | **View new messages** takes you to the first new message and leaves your draft intact. The count belongs to this open discussion only. |
| Review or cancel | Focus starts on the review area. Use Page Down or End for long text, then Tab to reach the recipient list or buttons. Escape cancels. Canceling an offer returns you to that member. Select the file again after canceling a delivery. |

For members with the same name, use the suffix to distinguish rows and check the full ID before confirming. **Offering a handover immediately grants trial access to earlier archives.** Keep a separate copy of any draft you need before locking the view.

## Interrupted work, switching users and backups

- For an uncertain result, reopen **Check previous changes** in the same browser profile and host with the original identity and choose **Check receipt**. **Go to this receipt** beside a read-only draft moves focus to the matching button. Activate it to check. The browser keeps the operation ID and digest scoped to this host and identity. Checking never resends the text. A missing receipt still requires investigation. Dismissing a check cannot undo a change. Changes require working local storage.
- Lock before switching users. Leaving the page or 15 minutes without activity locks the view and clears unsent text. After suspension, the page checks elapsed time before acting on the first input or processing a reply. A change sent before locking may have been recorded. Unlock and check its receipt. After restart, reopen with the original credential. Current membership determines access. Confirmed reading receipts survive restart. Reopen any unconfirmed copy.
- Stop the host before protecting a matching, up-to-date copy of the configuration and ledger together. Only one writer may hold the directory. Check storage and time if startup fails because of missing data, an integrity error or a clock moving backwards. Avoid reinitialization, manual edits and overwriting with stale backups. Whole-directory rollback can go undetected and may restore revoked access.

## Limits and local verification

Each host supports up to 16 groups. Group names and member aliases have limits of 128 and 96 UTF-8 bytes respectively. Each group allows 32 members and pending invitations combined, 32 posting delegations, 512 messages of up to 4096 UTF-8 bytes each and 32 archives of up to 256 KiB of text each. Ordinary writes stop at 4096 entries or 16 MiB. Extra space is reserved for departure, revocation and completing an existing handover. Hard limits are 6144 entries and 20 MiB. There is no automatic rotation.

On Linux under the process conditions above, set `CYANREX_PLAYWRIGHT_MODULE` to an absolute Playwright module entry and `CYANREX_CHROMIUM_PATH` to the Chrome executable. Omit `--with-draft` for the base browser suite. The additional test uses installed frontend dependencies to export and deliver from a real offline draft.

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test platform_groups_tdd
node --test scripts/tests/work*.test.mjs
bash scripts/test-platform-browser-groups.sh --with-draft
```

These checks use isolated temporary directories and synthetic material. They cover offline identity creation, three users in two groups, membership changes during delivery, withdrawal and readmission, handover, lost acknowledgements, locking and cold restarts. Host tests also check the limits of 16 groups, 32 membership slots and 32 archives and reject a handover missing the last archive check. The same key can own a group on one local host and join a group of the same name on another. Removal on one leaves the other unchanged. The browser suite also checks keyboard focus, same-name members, long previews, delayed responses, double text size in six languages and forced colors. Narrow views use desktop Chrome emulation. Physical phones, screen reader speech, cross-node synchronization and long-running large installations remain unverified.
