# Local files and snapshots

[简体中文](../zh-CN/local-files.md)

Choose **Local files** on the sign-in page or dashboard. No account is required. Collect recordings, photos,
spreadsheets and project files in one list, give them display names, then hand off the items you choose.
Reordering, renaming and removing entries leaves the originals on disk unchanged.

## Choose an entry point

- **Website bookmark.** Open `/personal/files.html` over HTTPS or loopback. Bookmark it when **Available offline**
  appears. The same browser profile can reopen it without a network. Clearing site data can require another visit.
  The sign-in page and dashboard still need the site.
- **Offline edition.** With the frontend dependencies installed, run `npm --prefix frontend run build:local-files`
  at the repository root. Open your build of `out/cyanrex-local-files.html` in a browser that supports local files
  and Web Crypto. Even a first launch can work offline. Only run a trusted build of the app.
  Use **Open .cyanrex** inside the app for snapshots you receive.

The website offers **Save locally**. The standalone HTML edition keeps only the current tab's collection.
Export a snapshot and check the download before closing it. Neither entry reads originals on restart.
The [local draft](editor.md#local-draft) has its own encrypted record and passphrase.

When you open a preview or confirmation dialog with the keyboard, focus starts on **Close** or **Cancel**.
When previewing a file, checking a replacement list or inspecting a prepared snapshot, press
`Shift+Tab` to reach the reading area and `Page Down` to read further. Press `Esc` to exit and keep the current list.
Removing an item moves focus to the selected row. After removing the last item, press `Tab` to add originals again.

If you switch entries, remove an item, start saving or reopen the picker, the earlier file choice expires.
Choose the file again for the current entry. Opening a snapshot starts a fresh undo history for the list name.
Canceling a conversion in your input method preserves the selected text in the title, display name or note.

## Organize the list with Lese

Add at least two items and choose **Lese · Organize list**. Check the original positions
and the current selection in the preview before choosing **Confirm new order**.

- **Group by type** lists documents, spreadsheets, images, audio, videos, archives and other
  items in that order. Only the display name extension counts. A picture renamed to end in
  `.txt` joins the documents group. Its contents and format stay the same.
- **Display name** uses the interface language and sorts 2 before 10. **Largest first** uses
  exact byte counts. Ties and items within a group keep their relative order.
- Only the list order on this page changes. The selection, notes, original file references and
  export choices follow the items. Organizing reads no originals and never saves automatically.
  To undo the last sort, choose **Restore original order**, check it and confirm separately.
  Editing an item, moving it manually or reopening the list clears this option.

If you take over after the order changed, check the list. An unverified change remains in place
without a retry. To keep the order after reopening, save the list separately on the website or
export a snapshot from the portable edition.

With a linked local text file selected, choose **Lese · Review text** or
[locate to-dos in a text preview](editor.md#review-text-with-lese). This opens a bounded
preview. Choose **Start review** to search. Preview support depends on the original file's
extension and size. You can group PDFs without reading their contents.
To keep a few passages together, select them across pages, open
[Review notes](editor.md#take-review-notes) and check the text before downloading it.
Save the plain text separately before leaving the preview. Lists and snapshots omit the notes.
Organization, review and notes run locally with the included Lese 0.5.3.
Without Wasm JSPI you can still arrange the list by hand,
read previews and export snapshots.

## Continue on this device

1. Open the website library, add files, change names, reorder items or write notes. Choose **Save locally**.
   Set a passphrase of at least 12 characters for one private list in this browser profile. Wait for **Saved**
   and the revision number before closing the page. An unsaved list starts empty on restart.
2. Open the bookmark offline on the same site in the same browser profile. Enter your collection passphrase
   and choose **Unlock list**. A save keeps the title, order, display names, sizes, notes, covers and existing
   fingerprints without scanning originals. The record excludes originals, file handles, directory paths and
   workspace credentials.
3. **Original not linked** indicates that a fingerprint exists. You can still pass the reference along.
   **Unverified** entries have no saved fingerprint and cannot yet be included in a snapshot. Confirming a
   selected file starts a full read to establish its first fingerprint. This cannot prove the file matches the
   previous one. Save again to keep the new fingerprint.
4. Check the name and item count before confirming an update. Exporting a snapshot leaves the saved list
   unchanged. **Manage** shows the last saved revision and time. Deleting the list requires confirmation
   and clears this tab. Originals on disk and exported snapshots stay in place.

You can cancel before confirming. Once a local write starts, wait for its result. When you confirm with
the keyboard, focus moves to the dialog heading. If the dialog reports a write failure, read the message,
then press Tab to reach **Cancel** and Enter to return to the collection.

**Lock each tab before sharing a device.** Locking discards open file links and unsaved changes in that tab.
Signing out of the workspace leaves the library open. Choose **Use a temporary list** while locked or if
storage is unavailable. A temporary list can export snapshots but cannot replace a saved list.

| Situation | How to proceed |
| --- | --- |
| Interrupted save | Reopen and unlock. Compare the last confirmed and unconfirmed copies, then choose and confirm one to keep. An interrupted first save may leave only an unconfirmed copy |
| Another tab saved changes or the result is unknown | The current tab retains edits and blocks writes. Preserve any changes you need before reopening to check the stored revision. There is no automatic retry |
| Incorrect passphrase or damaged record | The field clears and the record stays intact. Check the message and enter the passphrase again. The passphrase cannot be reset. Clearing site data, device loss or browser storage eviction may make the list unrecoverable |

The site uses a dedicated IndexedDB database. The collection is encrypted locally. The revision number,
save time and ciphertext size remain visible. Storage is specific to this browser profile. Keep separate
backups of the originals and their organization. Check the selection before exporting plaintext snapshots.

## Hand off a collection

When you use the keyboard to add files or open a snapshot on an empty shelf, focus moves to the
selected item. Press Tab to reach its actions. If you switch items, edit a note or open the local save
prompt while a file choice is pending, choose the file again. Opening another picker ends the
previous choice, even if you cancel the new one.

1. Choose **Add files** or drop files onto the page. Adding an original records its name and size without reading
   its contents. Dropping a single `.cyanrex` opens it as a snapshot.
2. Name the collection. If both saving and exporting are unavailable, check for a hint under the name.
   Select a file and choose **Name & note**. Enter a display name and, if useful, a single-line note.
   Use a name without path separators. If **Apply** returns you to a field, follow the hint there.
   Your other edits stay in the dialog. Use **Move up** or
   **Move down** to change the order. Optionally choose a cover, such as a still frame for a video. Each adds
   15 KiB. **Hide covers** affects display only. Remove a cover to exclude it from the snapshot.
3. Select **Export snapshot**. Uncheck private items. Use the row number, size and note to tell same-name files apart.
   Review the title, names, notes, covers and amount to read.
   The first fingerprint requires a full local read of each selected original. Cancel to stop after the current
   block. Existing fingerprints pin their original version. You can pass along a snapshot without the files.
4. Check the selection and choose **Save .cyanrex**. Your browser gets a request to save `collection.cyanrex`.
   Your browser may limit downloads in quick succession. Check each file in the downloads list before leaving.
   Even after a full export, you may see a warning when leaving a list with changes you haven't saved locally.
   If the system supports sharing this file type, **Share snapshot** opens the system share sheet.
   Check delivery in the destination app. Exporting a subset leaves your list intact. Export the whole list
   separately to keep your own copy.

After you confirm a subset, the open list remembers it even if you stop the read or the browser
refuses the download. Check excluded or newly added entries yourself to include them. Confirming
all items restores the default. Review the selection again after reopening or replacing the list.

If a file moved and cannot be read, the shelf selects its row and shows its number and display name
above **Locate original**. From the keyboard, press Tab at the error to reach that action.
An existing fingerprint must still match. If there is no fingerprint, confirm which file to use
as the first reference. Notes and order stay in place.

Snapshots are plaintext. Anyone with the file can see the title, order, display names, notes, covers, sizes and
content fingerprints. Keep personal details out of those fields. Automatic fields exclude device paths, original
contents, credentials and access grants. Sharing a snapshot does not publish originals, post a message or create
a download address.

In a workspace with [Files in a conversation](conversation-files.md) enabled, the owner can open the discussion for a saved revision, choose an exported snapshot and send one entry. Upload and grant access to the original separately if needed.

## Receive a snapshot

1. Choose **Open .cyanrex**. If a collection is open, confirm replacement. Invalid or oversized snapshots and
   canceled replacements leave the current list intact.
2. **Original not linked** means the original is unavailable in this tab. Read the sender's notes, view any covers,
   rearrange the list or export your own copy. Descriptions and covers are sender-provided. Browsing, returning
   online and reopening the page never fetch the originals.
3. If you have a local copy, choose **Locate original** and confirm the name, size and local read. Renamed
   copies can match. Same-name files of equal size with different contents fail verification. A match verifies
   consistency with this list. It cannot authenticate a sender or establish that a file is safe to use.
4. **Save a copy** checks the local file first. Review its actual name, size and available space, then choose
   **Confirm download**. This asks the browser to save a copy of the local file. Check the browser's downloads
   for the outcome. If you lack the original, obtain it separately from the source.

## Limits and compatibility

| Item | Local behavior |
|---|---|
| Collection | 1 to 32 items. Each source needs a known size of at most 64 GiB. |
| Saved list | Up to 640 KiB of encoded private metadata, enough for 32 entries with covers. The snapshot budget is separate. |
| Snapshot | At most 64 KiB for the entire UTF-8 JSON, including text and covers. Uncheck items, remove covers or shorten notes to fit. |
| Text | Local UTF-8 TXT, Markdown (MD, MARKDOWN, MDOWN), CSV, TSV, JSON, LOG and SRT files up to 64 MiB. A manual preview reads at most the first 512 KiB. |
| Images | Manually selected PNG and JPEG files up to 4 MiB. Header and dimension checks precede local decoding. The rendered preview is capped at 512 KiB. |
| Other files | Large videos, PDFs, archives and other formats show details and an optional cover. No automatic unpacking, execution or remote content. |

Version 1 of the internal `cyanrex.references` format uses a fixed field order. The reader accepts only the canonical
encoding emitted by the app. Each cover is a Base64 string of 96 × 60 big-endian RGB565 pixels without image metadata.
For `chunksSha256`, hash each 4 MiB block with SHA-256, then hash the ordered concatenation of the raw 32-byte
digests with SHA-256. Keep the final block at its actual length. The list of digests for an empty file is empty.
Verification also checks the byte count. This local identifier is distinct from the whole-file digest in the
[distribution core](large-file-core.md). The library mounts no distribution routes and has no remote session,
node control or task execution integration.
