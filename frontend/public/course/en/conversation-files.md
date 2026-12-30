# Share files in a conversation

[简体中文](../zh-CN/conversation-files.md) · [Local files](local-files.md) · [Invitations and reviews](review-http.md) · [Testing](testing-guide.md#one-workspace-three-sign-ins)

**Available in 0.8.8 on a host with file sharing enabled.** Start by sharing a small snapshot of a recording. The recipient can save it for offline use. The sender can decide later whether to store a private copy of the original in the self-hosted workspace. The recipient chooses a destination and confirms before the browser requests the original.

## Send one item from your library

1. Organize the files in [Local files](local-files.md). Check their display names, notes and optional covers, then export a `.cyanrex` snapshot. Computing a new fingerprint reads the entire original locally.
2. Sign in separately to the [collaboration workspace](platform-loopback-host.md#optional-invitations-and-reviews). Open the conversation for the same active invitation and saved revision. Choose **Files**. If the button is missing, check the host configuration below.
3. As the owner, choose the exported file and preview **one item**. A collection with multiple items starts with no selection. Check the revision, recipient, collection title, display name, size, note, fingerprint and optional cover. Remove any private information from the title or note before choosing **Send snapshot**. Other entries, file handles, paths, original bytes and download rights stay out of the card.
4. As the recipient, open or refresh **Files**, choose the item and select **Save snapshot**. Open the downloaded `snapshot.cyanrex` in Local files. A saved snapshot remains readable and editable while the source is offline. Save your own collection separately to keep your changes. Viewing a card in the conversation alone creates no offline copy.

The file list is separate from chat. Sharing leaves task content, messages, read positions, reviews and acceptance decisions unchanged. Each invitation holds up to 16 snapshots. The owner sends to one specific recipient. A new revision or invitation needs a new share.

If you close **Files** or switch cards while choosing a file, check the current card and choose the file again.
Even if you return to the same card, a late choice cannot open a snapshot preview or enable the original check.
Cancelling a confirmation returns keyboard focus to the relevant file, download or permission control.
When folder settings have collapsed, focus returns to the button that expands them.

## When the original is needed

- **Prepare a private copy.** Choose the matching original and select **Check this file locally**. The size and ordered block fingerprint must match. A renamed file with identical contents works. Confirm the upload to the displayed workspace. The browser reads the file again in blocks. The host verifies the complete contents. The published copy is still private.
- **Grant download access separately.** Check the recipient, revision and latest possible expiry, then confirm **Allow download**. The owner needs an active publisher grant. Invitations, text, snapshots and digests alone grant no download rights.
- **Choose a destination.** Refresh the card and check the source. Up to 32 MiB, **Download with browser** delegates final placement to the browser. Check its download history for the result. Confirmation shows the suggested name. Unknown extensions get a `.bin` suffix. A name unsuitable for local use is replaced with a suggestion based on the snapshot fingerprint. Larger originals require a browser supporting **Save to a folder**. Choose a dedicated folder and grant read/write permission. Optionally enter a local name. The browser checks for an existing file and stops if it contains data. No file is created or original requested before confirmation.
- **Confirm download.** Check the byte count and destination. To switch files, cancel the confirmation and choose another card from the list. The browser reads, verifies and writes one block at a time, checks the whole digest and rechecks access. For a direct save, the browser reopens the selected file, reads each saved block once locally and checks the destination, length and modification time again. This extra pass makes no download requests. If you stop the check or it fails, the copy stays on disk and is marked unverified. Link your copy to the received card in Local files to verify the fingerprint again.

Blocks are at most 4 MiB. The 64 GiB protocol limit per original also depends on available byte and block quotas, grant lifetime and free disk space. It is not a measured transfer size.

## Optional recipient resume

**Progress retention is off by default.** For direct saves over 4 MiB, select **Keep verified blocks to resume later**. Choose a folder, then check the final name and extra space before selecting **Start or resume**. A blank name gets a digest-based suggestion. Unknown extensions get a `.bin` suffix. Use a dedicated folder and leave the target untouched in other apps during the transfer.

- Use one folder per resumable original. Its `Cyanrex-parts` subfolder contains a binding marker and **plaintext** blocks. Allow up to nearly one additional copy. The final block always comes from the host. The app does not retain a directory handle or absolute path.
- After interruption, sign in, select the same conversation, card, folder and local name, enable resume again and confirm. The host must confirm the grant and exact version. Each locally reused block requires another grant check and a fresh digest. Missing or empty entries require a download. Choosing an empty folder starts over.
- A different name, revision, mismatched marker or damaged block stops continuation. Never treat a part as a complete file. Parts remain after cancellation, revocation and successful saving. Inspect and remove your plaintext parts when you no longer need them.
- A browser download or ordinary direct save creates no checkpoint directory. Interruption can leave an empty target. Wait for explicit completion before treating a direct save as finished.

## Recover from an interruption

| Situation | Next step |
| --- | --- |
| Upload stopped, browser closed or receipt lost | Sign in again and refresh the same conversation. For an unfinished upload, select the original again, check it and confirm continuation. Only missing blocks are sent. If any write lacks a reliable receipt, stop and ask the operator to check. Avoid sending duplicate cards. |
| Download stopped, mismatch or lost permission | The browser discards uncommitted writes. Check the destination if the result is uncertain. Confirm again. If you opted to retain blocks, follow the steps above to check progress. |
| A card fails to load after a selection change | Refresh checks the same card. If it has left the list, close and reopen **Files** and check which item you want. |
| A folder or a nonempty file has the requested name | Pick another name and check the destination again. A folder created during confirmation also stops the save. |
| A file named `Cyanrex-parts` blocks progress storage | Choose another destination folder or turn off resume. Changing the final filename cannot free the progress folder name. Leave the existing file in place. |
| Folder access lost, drive disconnected, storage full or file in use | Check the device and free space, close other editors and choose a writable folder again. If you retained blocks, check their directory too. |
| Original status unavailable | A freshly authorized list can still yield a snapshot. Refresh successfully before acting on the original. |
| Original access revoked | Future blocks are denied. The snapshot stays readable in the active conversation. This grant cannot be reopened. |
| Invitation withdrawn, membership changed or session lost | Stop reading. Sign in again or ask the owner to check the invitation. Revocation cannot recall files or snapshots already delivered. |

## Host preparation

Keep the [Linux loopback host](platform-loopback-host.md#optional-invitations-and-reviews) switches, format 3 workspace, command role and pinned review ledger. Change the companion `--review-config` file to `format_version` 2 and supply `files`. Version 1 retains the previous UI and rejects this field. Startup creates no tables, permissions or directories.

1. Have the administrator apply [0028](../../engine/migrations/0028_collaboration_review_thread_files.sql) separately in the existing schema 3 review ledger namespace. Pin the new table OID as `thread_oid`. Leave the three `ledger.thread_oids` unchanged. Grant only `SELECT, INSERT` on the new table to the command role.
2. Prepare the five separate [transfer stores](large-file-distribution.md) for the same database and workspace under the review ledger owner. Record distinct installation UUIDs and namespace OIDs, plus ordered relation OIDs. The operator issues a publisher grant in advance for this exact owner account and records `publisher_grant_id`.
3. The command role needs `USAGE` on these namespaces and `SELECT, UPDATE` on the tables for reads and lock acquisition. It also needs `INSERT` except on marker tables and throughout `publishers`. Keep extra grants, public access, ownership and migrations outside this role. Pre-create an absolute, private [staging root](large-file-staging.md) owned exclusively by the host user with mode 0700. Neither it nor the artifact directory can contain the other. Use a path without symlinks. Each parent must belong to root or the host user, with no group or other write access except for root-owned sticky directories. A writable shared parent can prevent startup even if the last directory has mode 0700.
4. `max_bytes` and `max_files` apply to both the workspace and its single owner. `max_files` also limits publications. `max_chunks` bounds the entire journal to at most 16,384 blocks. `max_grants` limits each grant store separately. Match the installed values exactly. Budget for retained data, since revoking access leaves stored copies in place.

Use each store’s `install_empty_namespace` on a fresh namespace. The linked table definitions alone leave out the installation markers. The table omits the common `collaboration_file_` prefix. The example shows only the value of `files`. All numbers and IDs are illustrative. Use the trusted values retained at provisioning. See [files.rs](../../engine/tests/platform_browser_collaboration/files.rs) for the isolated test setup.

| Field | Table definition | Table order in `relation_oids` |
| --- | --- | --- |
| `uploads` | [0018](../../engine/migrations/0018_collaboration_file_uploads.sql) | `upload_schema`, `uploads` |
| `journal` | [0019](../../engine/migrations/0019_collaboration_file_upload_chunks.sql) | `upload_chunk_schema`, `upload_chunks` |
| `publications` | [0020](../../engine/migrations/0020_collaboration_file_publications.sql) | `publication_schema`, `publications` |
| `publishers` | [0021](../../engine/migrations/0021_collaboration_file_publisher_grants.sql) | `publisher_grant_schema`, `publisher_grants`, `publisher_grant_changes` |
| `recipients` | [0022](../../engine/migrations/0022_collaboration_file_recipient_grants.sql) | `recipient_grant_schema`, `recipient_grants`, `recipient_grant_changes` |

```json
{
  "root": "/srv/private/room/files",
  "thread_oid": 58100,
  "publisher_grant_id": "33f17ed4-e874-4353-baaf-ca15f8921f13",
  "max_bytes": 68719476736,
  "max_files": 16,
  "max_chunks": 16384,
  "max_grants": 16,
  "uploads": {
    "namespace": "room_uploads", "namespace_oid": 58101,
    "installation_id": "00fbf223-13a8-42dd-9461-d599c328c8ff", "relation_oids": [58102, 58103]
  },
  "journal": {
    "namespace": "room_journal", "namespace_oid": 58104,
    "installation_id": "734dae54-8116-44ce-8b8d-0e967fa7c5c3", "relation_oids": [58105, 58106]
  },
  "publications": {
    "namespace": "room_publications", "namespace_oid": 58107,
    "installation_id": "e73e397e-39bf-4380-ac38-4c540c6a08be", "relation_oids": [58108, 58109]
  },
  "publishers": {
    "namespace": "room_publishers", "namespace_oid": 58110,
    "installation_id": "97942c20-0332-45cc-822b-a6fab21b480d", "relation_oids": [58111, 58112, 58113]
  },
  "recipients": {
    "namespace": "room_recipients", "namespace_oid": 58114,
    "installation_id": "bad93314-deee-4755-891f-94534d101d76", "relation_oids": [58115, 58116, 58117]
  }
}
```

## Interface scope

File requests stay on the current site. The browser must send the matching `Origin`. If it sends a
`Referer`, it includes only the site origin, with no document path or query. Redirects remain blocked.

Only this mode mounts same-origin POST requests under `/platform/v1/reviews/files/`. Use `list`, `send` and `status` for cards and status. Upload uses `reserve`, optional `progress` checks, `upload` and `publish`. Recipient grants use `allow` and `revoke`. Confirmed downloads use `manifest` and `chunk`. The manifest pins the file, version and access deadline. Original requests bind the conversation, task revision, peer, card ID and whole digest. Transfer selectors stay out of URLs. Every call requires the participant's own active session.

The [testing guide](testing-guide.md#one-workspace-three-sign-ins) distinguishes real transfers from simulated cases. This entry supports one conversation pair and a centralized copy. Group distribution, direct desktop transfers, automatic downloads and remote execution remain outside it.
