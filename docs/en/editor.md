# Task payload editing

For a shareable list of photos, recordings and documents, open [Local files](local-files.md).

## Local draft

To write personal notes, choose **Local draft** on the sign-in page or workspace dashboard. The editor opens in a new tab
without requiring a workspace account, organization or model. This is the [WK11](current-capability-network.md) entry
from [proposal #8](https://github.com/Team-silvortex/cyanrex-lab/issues/8). **New task draft** still opens the signed-in
`/tasks/new` editor and keeps changes in page memory.

1. Open `/personal/draft.html` over HTTPS or loopback the first time. When you see **Available offline**, bookmark the page.
   You can reopen that bookmark offline in the same browser profile. The sign-in page and dashboard still need the site.
   If you see **Online access needed**, you can save locally but need the original site to reopen this page.
   **Download offline editor only** gives you a standalone editor without your text. Expand the status for
   instructions on moving a draft between the two editors.
2. Enter a title and some text. Choose **Save locally** or press Ctrl+S or ⌘S. Set a unique passphrase of at least 12 characters.
   Wait for **Saved locally** and a revision number. Changes after that point need another save.
3. Lock the draft or quit the browser. Reopen the bookmark, unlock the draft and check the saved revision and text.
   If unlocking fails, the passphrase field clears. Check the message beside it and enter the passphrase again.
   If a save was interrupted, review the unconfirmed copy. You can download each available revision before deciding which to keep.
4. If another tab has saved changes, the stale tab keeps your edits and blocks overwrites.
   Use **More → Download JSON**, check the downloaded file, then reopen the local copy.

**Using the keyboard.** If you open the first save dialog from the title or body, press Esc to return to your selection.
Finish choosing a word in your input method before saving. When replacing selected text in the title or body,
canceling the conversion or exceeding the size limit keeps the original text.
After you use **Save**, focus moves to the saved revision. Saving with the shortcut keeps your text selection.
When you confirm the first save, focus moves to the dialog heading. If the dialog reports a write failure,
press Tab to move from the message to **Cancel**.
Open **More** and press Tab to reach the first available file action. Esc inside the group returns to **More**.
If you close **More**, switch items, start saving or reopen the file picker, the earlier file choice expires.
Choose the file again if you still want to import it.
If a JSON file is invalid or too large, your current draft stays intact. Use **More** to choose another file.
Switching text items starts a fresh undo history for the body. Confirming a new draft also clears the
title's history, even when the new text looks the same. Canceling the import keeps your edits and undo history.
In the handoff dialog, focus starts on **Cancel**. Press Shift+Tab to read the selected text and check its filename
and revision. Esc closes the preview without downloading a copy.

**Use separate browser profiles on shared devices.** The site has one encrypted draft per browser storage area, shared across
workspace accounts in the same profile. The passphrase unlocks the local copy only. Signing out or switching workspaces
leaves open drafts unlocked. Lock or close every draft tab before handing over the device. Clearing site data can remove both
offline access and the draft. There is no passphrase reset. The saved time, revision number and encrypted size remain visible in storage.

**For a standalone file**, open the offline status at the top while you have access to the site and choose
**Download the offline editor**. Open that HTML file in a regular desktop Chrome profile to use it offline.
The file contains only the editor. It stores drafts separately from the web page. Keep a backup before moving the file
or changing browser profiles or storage policies.

**JSON downloads contain the full draft in plain text.** Protect them separately. To move work between editors, choose
**More → Open JSON draft** in the destination, review the replacement and save it. Version 1 preserves item revisions
and language labels. Each editor assigns its own local revision. Local saves never publish tasks, run plugins or contact assistants.

### Compare two local drafts

Two people editing copies of the same draft can end up with identical titles and revision numbers but different text.

1. Choose **More → Open JSON draft** and select a full draft. Check both titles, the item counts and the counts unique to each side. Items only in the open draft will leave the editor if you replace it. The comparison includes your unsaved edits.
2. If items differ, choose **Review changes**. Items are paired by local ID. Two items with the same filename but different IDs appear separately. Expand an item to check its position, filename, language, revision and text. IDs and revisions cannot establish authorship or which copy to keep.
3. Use **Previous change** and **Next change** to move between passages. Long passages open at the first difference. Page back or forward on either side to read the surrounding text. A highlighted range may include unchanged text between edits. When whitespace is visible, `·`, `⇥`, `␍` and `↵` indicate a space, tab, carriage return and line feed respectively.
4. Press Esc or choose **Cancel** to keep your edits. **Replace open draft** replaces the entire draft without merging. To keep both, cancel and download your current draft first. Updating the saved local revision still requires **Save locally**.

After a save interruption, use **Review changes** if both the saved and unconfirmed revisions are available. Opening a passage or turning a page leaves the decision pending. If only the unconfirmed revision exists, read it or download it before deciding whether to use it.

## Deliver one local text

You can set aside revision 3 of your minutes and continue writing revision 4 offline. The two editors count revisions independently. Delivering that copy to a newly created private draft advances the workspace from revision 1 to revision 2.

1. In **Local draft**, select the text and save it. Choose **More → Prepare handoff**, review the filename, language, revision and text, then **Download copy**.
   Once you have `cyanrex-handoff-r3.json`, you can keep writing. The draft title, other items and local collection stay on your device.
   Keep a copy of each revision you need while it is current. The editor cannot reconstruct overwritten revisions.
2. Separately open `/platform/` on your [self-hosted workspace](platform-loopback-host.md#local-draft-delivery-and-receipts), sign in with your work identity and open **your own private draft**.
   If you just created one, open it from the list. The host needs both `--session-ui` and `--task-text-publication`. The default Docker teaching app does not offer this step.
3. Expand **Local draft delivery → Choose a copy** and choose the handoff file. Check your identity, host, workspace, target draft, expected revision change and the full text. For drafts with identical names, expand **Task and authority identifiers**.
   Cancel to leave the workspace unchanged. Delivery appends one item as yourself, preserving the title and earlier items. Empty drafts and drafts with text are supported, up to 32 items in total.
4. Choose **Save check file**. Verify that `cyanrex-check-r…json` is in your downloads before choosing **File saved, deliver**.
   If the target changed, reopen and review it. On success, note the **workspace revision**. Delivery sends no review invitation and runs no code.

**If the reply is lost**, keep the check file. Sign in again at the same origin, open the same draft and select the file under **Check a delivery**.
The browser queries the original workspace revision without uploading the check file or resending text. It can confirm an earlier delivery even after later edits.
A conflict means a different edit used that revision. If the outcome is unknown, retain the files and inspect the workspace first. The host may already hold the text. Sending another copy could duplicate it.

**Keep both files private.** The handoff is plaintext. Each text is limited to 256 KiB and the file to 2 MiB. Full draft backups and `.cyanrex` collections cannot be delivered here.
The check file contains the host address, identity and task identifiers and a digest. It carries no text or login credentials. Checksums detect accidental changes but cannot authenticate the author. Use your own files.

**After delivery**, you can [invite a reviewer](review-http.md#invite-someone-from-a-saved-version) if the host explicitly enables collaboration.
Open the saved workspace revision and choose **Share this version**. Check every entry, including any older texts. The recipient sees all texts on that revision. The handoff file, your local draft and later edits stay separate.

## Workspace draft editor

**Local plugin catalog (0.8.4).** In **Task draft**, open **Plugin catalog** and choose
**eBPF lesson → Preview example** to try the [teaching pack](task-draft-publication.md#ebpf-lessons).
Review the proposed replacement before confirming. Edit the diagram and class notes as separate
text items. Use **Download in this format** on the lesson card for lesson JSON, or download the
complete draft to retain extra files and local revisions. Neither operation starts the teaching runtime.
The same catalog supports [minutes and reports](task-draft-publication.md#built-in-payload-adapters)
and [permission-controlled text mappings](task-draft-publication.md#third-party-text-mappings).

The 2026-10-13 Unreleased [multi-file text import](local-text-file-import.md), after source 0.5.8,
adds a confirmed atomic batch without replacing the title, old payload or selected editor.
It stays local-only; JSON whole-draft replacement remains a different action.

Source release **0.5.5** (**2026-10-11**) includes the portable-language follow-up. Its dated
`Unreleased` label retains the original implementation stage and verification scope. The task editor
remains local-only; source inclusion does not connect server saving, external language servers or execution.

The `/tasks/new` page owns a local task draft and its payload: optional text contents such as notes,
code and configuration. The multilingual editor edits one selected content item; it is not a separate
content store. `/editor` remains a compatibility entry to the same task container. The task starts
without code or other payload items and retains the existing sidebar login gate.

In the title and filename fields, canceling an input conversion keeps the selected text. If the
confirmed text is invalid, correct it in place. The original text stays selected.
Opening the picker for a draft, a batch of text files or a replacement cancels any earlier pending
choice among these three actions, even if you close the new picker without selecting a file.

This frontend, included in source release 0.4.9, does not yet create a server Task or save an Artifact. Drafts on this page remain in
page memory until explicitly downloaded; editing never uploads, executes or assesses their contents.
Source inclusion does not connect this local editor to the backend preparation layer.

Fixes included in 0.5.0 preserve the draft and editor during same-page fragment navigation,
without suppressing identity checks for pathname/query changes. Bounded import/download filenames
also retain whole Unicode characters at the length limit; this does not relax content validation.

The **2026-10-08 Unreleased follow-up** on source version 0.5.4 accepts portable language hints
independently of installed editor profiles. This intentionally broadens local draft compatibility;
it does not change the version-1 format, add content kinds or connect server saving.

## Android phones and tablets

Open `/tasks/new` in the workspace browser. Devices with touch as their primary input use a native text
field by default. On a phone, adding or selecting text brings the body into view. Tap the field to open
the keyboard. Rotating the screen or changing the interface language keeps the draft and editing mode.
When you replace a selection with the touch keyboard, only the confirmed text counts as an edit.
Canceling the conversion or exceeding the size limit keeps the original selection and revision.

Choose **Use Monaco** for suggestions, formatting and outlines. **Use touch input** works even while
Monaco loads. Switching keeps the text, filename, language and revision. Undo history belongs to the
current editor. The mode lasts for this page visit.

Tap **Add text files**, long-press a file in the system picker, select the others and confirm to append
them together. **Replace from file** changes only the selected item. Cancel keeps the original. Neither
action needs camera access. After replacing a draft or clearing an item, choose any pending files again.
Undo cannot bring back text from the previous document.

Local drafts, workspace touch input and Monaco preserve line endings outside the edited ranges.
Deleting just the text on a line leaves a blank line even in files with mixed line endings.
In Chrome, undoing a deleted line break restores its original format. If a paste exceeds the
size limit, the original text stays intact. Chrome keeps your selection so you can paste a shorter passage.

**Download this content** exports just the selected text. To resume later, tap **Download task draft**
before leaving or switching apps. Check the browser's downloads to confirm it saved the JSON file.
Android may discard a tab and lose unsaved changes. To restore, tap **Open task draft** and browse to
**Downloads** or your chosen folder. The browser may number duplicate filenames. Check the date and
filename before confirming replacement of the whole draft.

## Language capabilities

The 14 profiles below reflect the configured providers in
[`languages.ts`](../../frontend/src/features/editor/languages.ts), not installed language servers.
The page shows each profile's supported actions and disables unavailable toolbar actions.

A payload's `language` is inert metadata matching `[a-z][a-z0-9_+.-]{0,63}`, not a requirement to
install one of these profiles. Import/export preserves a valid unrecognized hint exactly. The editor
uses the plain-text profile and shows a localized no-tools notice; it does not rewrite the hint,
filename, text or revision. Resolving that profile alone does not replace the model or reset undo.
Selecting a supported language is a separate explicit edit. No provider, formatter or LSP is loaded
just because a hint is valid.

| Languages | Built in capabilities |
|---|---|
| TypeScript, JavaScript | Completion, hover, signature help, definitions, references, rename, outline, formatting and diagnostics |
| JSON | Completion, hover, outline, formatting and diagnostics |
| HTML | Completion, hover, rename, outline and formatting; no diagnostic service |
| CSS | Completion, hover, definitions, references, rename, outline, formatting and diagnostics |
| Rust, Python, C, C++, Markdown, YAML, SQL, Shell | Syntax highlighting and explicit snippet completion only |
| Plain text | Text editing without an advertised language service |

The toolbar shows only the actions available for the selected language. Plain text leaves more room for writing.
Both the draft and teaching editors turn off automatic word highlighting on cursor movement to avoid a pending
Monaco operation during rapid document changes. Syntax coloring and the actions listed above remain available.

Diagnostics are editing feedback, not a successful build, test or assessment. Empty diagnostics do not
validate the document. The basic profiles have no compiler/type checker, project navigation or formatter.
There is no rust-analyzer, Pyright, clangd or LSP transport. JSX/TSX profiles are not enabled.

## Edit task contents

1. Open **Task draft** from the sidebar, or visit `/tasks/new` after login. Enter a task title; a task
   need not contain code. **Add text** creates an empty plain-text payload item. Add more items for
   notes, configuration or source, and select each item's language separately.
2. Use **Suggest**, **Format** or **Outline** where available. `F1` opens Monaco's command palette,
   `Ctrl/Cmd+Space` requests suggestions, and `F12` opens definitions for supported profiles. Selecting
   a reported problem moves the cursor to its location.
3. **Replace from file** and **Clear this content** act only on the selected item, after confirmation.
   A text file's supported extension selects its language; an unknown extension uses plain text.
   Editing the content filename does not change the language or give filesystem access.
4. **Download this content** exports only the selected UTF-8 text. **Download task draft** exports the
   title and all items together as `cyanrex-task-draft.json`. Confirm that the browser saved the file;
   requesting either download does not mark the task as saved or submitted.
5. **Open task draft** replaces the whole draft from its supported JSON format after confirmation.
   **Remove selected content** and **Clear task draft** also require confirmation and cannot be undone.
   They affect only the in-memory task, not stored files or server records.
6. For a [raw meeting document or Gewyvern report](task-draft-publication.md#built-in-payload-adapters),
   open **Plugin catalog**. Find the plugin by name, format or output filename and click
   **Choose file to preview**. Review the proposed text. Confirming replaces
   your current draft and clears its Lese grant. Download the draft first to keep a copy.
7. To preview your own JSON format, choose **Plugin catalog** → **Add plugin** and follow the
   [work log example](task-draft-publication.md#third-party-text-mappings). Grant preview separately.
   You can revoke access immediately. Each whole-draft replacement needs your confirmation.

Each text item is limited to 256 KiB of UTF-8, including typed/pasted edits, and the task accepts up to
32 items. Invalid Unicode and binary control characters are rejected while preserving accepted content;
tabs and line endings are allowed. The title is limited to 256 UTF-8 bytes. Whole-draft JSON import and
export are capped at 8 MiB, including JSON escaping and metadata, so a draft whose raw text fits can
still exceed the export limit. Import never evaluates text. Confirmation and asynchronous file reads
are bound to the reviewed draft generation and revisions; obsolete results cannot replace newer work.

Switching content items preserves their filename, language and text in the parent task but disposes
the displayed editor model. Switching to a different effective editor profile also creates a new
model with a matching extension; these model replacements do not preserve undo history. Resolving an
unrecognized hint to the existing plain-text profile is not such a replacement. Whole-task replacement releases the previous editor even
when imported item IDs and revisions match. Rejected edits restore the last accepted parent value.
There is no browser-storage persistence, autosave or recovery history. Browser exit warnings and
explicit in-page link confirmations help prevent accidental loss, but do not cover all programmatic
or history navigation, session changes, browser crashes or restoration. Download important work first.

## Process one item with a model

Select a text item and expand **Process text with a model**. The preview contains just your instructions and
the selected text. Download the request and keep the page and draft unchanged while you
[process it on a trusted host](ai-agent-integration.md#use-your-own-model-for-text). Choose the result
on the same page. Expand **Compare with the instructions and original text** to see exactly what you
exported. By default, confirming adds `model-result.txt` and keeps the original.

To edit the selected item, check **After review, use Lese to update the original instead of adding a new item**
**before** choosing the result file. Compare the instructions, source and full reply, then confirm.
Each request starts with this option off. If you stop before the write or your browser cannot run Lese,
you can uncheck the option, select the same reply and confirm an append without another model call.

The editor flags numbers missing in their original form. Formatting changes or a deliberate omission,
such as extracting only a room code, can trigger this hint. You can still confirm. Check what each date
refers to and who needs to sign. A model can turn a proposal into a decision while preserving every number.

Cancel to choose another result for the same request. To revise the instructions, select **Discard request**.
The cursor returns to the end of your instructions. A new download requires a matching new result. Editing
the draft, switching items or leaving the page also invalidates the old request. There is no automatic upload.

[Plugin OS compatibility](task-draft-publication.md#plugin-os-compatibility) is independent of the browser editor.
A disabled plugin never blocks text editing, draft downloads or model result review.

## Use Lese on the current draft

Choose **Lese draft assistant** on the dashboard or at the top of `/tasks/new`.
From the workspace shortcut, press **Tab** once to enter the proposed title. Opening another
draft closes the assistant and clears the previous proposal.
Review the three steps and open **How the assistant works** for the Lese 0.5.3 limits.
Opening either view grants no access, loads no Wasm and contacts no model.
The local assistant sees the title, item IDs, count and control state. It cannot read item contents.

Choose **Allow draft edits**, enter a single line of up to 256 UTF-8 bytes, then choose
**Set title and add text**. The offline assistant runs the declared `prepare_draft`
task to change the title and add one blank text item. If the draft already has
32 items it stops before changing the title. It checks
the rendered title and item list against the draft controller and verifies
that the count increased by one. **Download task draft** provides an
independent JSON readback. Compilation and execution use WebAssembly JS
Promise Integration (JSPI) in the browser.

During a run, the plan marks the current step. **Take over** revokes access immediately
and keeps completed steps and edits visible. Focus returns to the title until an item
has been added, then to the current text editor. Closing the panel also stops further
actions and preserves completed edits. If verification fails after an edit,
inspect the draft before choosing **Reviewed · Prepare again**. This step does not repeat the edit.

After verification, **End access and edit** closes the panel and focuses the current
text editor. **Prepare another** keeps access active and waits for you to start the next run.
Leaving the page or replacing the draft also ends access. Returning to the page requires a
fresh grant and a new submission. This workflow edits page memory. Creating or saving a
server Task uses a separate interface.

## Review text with Lese

Open a text preview in the [local library](local-files.md#organize-the-list-with-lese) or
select a text item on `/tasks/new` or `/editor`. Choose **Lese · Review text**. Jumping
here from the draft assistant ends its title access.

1. Leave the field blank or enter only spaces. Choose **Start review** to find unchecked list items at the
   start of a line and fixed markers such as `- [ ]`, `TODO`, `FIXME` and `pending confirmation`.
   Or type exact text and press Enter. Matching is case-sensitive, including spaces at either
   end. Enter a single line of at most 100 UTF-16 code units.
2. Check the scope and line count. A file preview covers at most the first 512 KiB. The
   editor checks the selected item only. Results show the first hit per line, up to 40 lines
   per page. Paging uses the same text without rereading the original.
3. Choose **Show in text**. In a preview, follow the highlight and use **Back to review results**
   to return to that hit. Hiding the review restores your earlier reading position. In the
   editor, return to the hit or edit the selection. Run the check again after changing text,
   switching items or editing the query.

`review_document` checks the current text and the displayed hits locally. Check the highlighted
words in context. For example, “no pending confirmation” still contains a cue. A task phrased
differently may go undetected. The check calls no model and never edits, saves or submits
a formal review. The separate local draft page keeps its own reading tools.

## Take review notes

If the minutes mention both Thursday and Friday as the deadline, keep both passages and
the condition about editorial sign-off together. The next reader can check the disagreement.

1. After [reviewing text](#review-text-with-lese), choose **Select excerpts**. Pick up to 12,
   in the order you want. Changing searches, paging and clearing results preserve your picks.
   The same excerpt on the same line counts once. Long lines contribute only the part shown.
2. Expand **Review notes**. Follow any excerpt to the original and return to that pick.
   Remove individual excerpts or add a **Personal comment** of up to 500 UTF-16 code units.
   Each quotation has a line number and appears separately from the comment.
3. Choose **Prepare notes with Lese** and read the plain text preview. It identifies the
   512 KiB limit when the preview covers only the beginning of a file. Stopping keeps your
   picks and comment. Changing either requires a new preview.
4. Choose **Download .txt** separately. Check the browser's downloads for the file. In
   another draft, choose **Add text files**, select `cyanrex-review.txt` and confirm to
   add a new item alongside the existing text.

`prepare_review_notes` checks the excerpts locally and prepares a preview. It never picks
a deadline, edits the draft or submits a review. The download is **unencrypted plain text**.
It omits the source name, full document and execution report unless you include that information
yourself. Read the excerpts and comment before sharing. You can collapse **Review notes** and
keep searching. Closing the entire review or file preview, leaving the page, editing the source
or changing the item or language clears the notes.

## Revise body text with Lese

On `/tasks/new` or `/editor`, select one text item and expand **Lese · Revise body text** below the editor.
You can also get here from **Lese draft assistant**. The shortcut ends access to the title.
Each body change needs its own confirmation.

1. Choose **Append a paragraph** or **Replace all**. Search for a single line of literal, case-sensitive
   text. For example, check how many places say “Wednesday” before changing them all to “Thursday”.
   Leave the replacement empty to remove the matches. The result must still contain text.
2. **Preview changes** shows the filename, current revision and full proposal. Open **Compare with original**.
   Each pane shows the line number and brings the first difference into view. Only the first difference is
   marked. Check the remaining edits before confirming. The local `revise_text` task receives a temporary
   identifier and check results. This action makes no model call.
3. **Take over** stops further work. If the write already happened, inspect the text before doing anything
   else. After verification, choose **Continue editing** to write by hand or **Revise again** for another
   proposal. Changing the draft, selection or input surface, or leaving the page ends an outstanding edit.

Replacing the body clears the editor’s undo history. After verification, **Restore original** lets you
review the previous text and bring it back as a new revision, provided the draft and selection are still
unchanged. Only the last change is available for recovery. Changes live in the current page.
Choose **Download task draft** to keep a copy. The execution report cannot recover the text.

## Assemble documents with Lese

On `/tasks/new` or `/editor`, use **Add text** or **Add text files** to prepare your sources.
Select an item, then expand **Lese · Assemble documents** below the editor. You can also start from
**Lese draft assistant** at the top. If it has title access, choose **End access and open document assembly**.
Assembly runs on this device without calling a model.

1. Under **Select sources**, check at least one item. **Order in draft** follows your selection order.
   **Select all** adds the remaining sources at the end. Use the up and down buttons to move an
   introduction ahead of meeting notes, for example.
   The original items stay in place.
2. Choose **Combine full text** to copy each numbered file name and its text, or **Index only** for a
   numbered list of file names. For duplicate names, `1. Notes.txt [#3]` means the first entry in
   the output comes from the third item in the draft.
3. Keep the suggested name or enter an unused `.txt` file name without a path. Choose **Preview new draft**.
   For a compilation, expand **Compare with original** to read each source and check its revision.
   The index preview omits all source text. Press `Esc` to cancel. Each confirmation appends one item
   and keeps the title, all originals and the current selection.

Start with fewer than 32 items in the draft. Numbering, file names and separators count toward the 256 KiB
text limit. If the compilation is too large, select fewer sources or use an index. The complete draft
must still fit in 8 MiB of JSON.

**Take over.** Choose **Take over** or close the panel to stop a run. If you stop before the write,
no item is added. Choose **Back to assembly** to adjust your selection. If the item was added but
could not be verified, it remains in the draft. Choose **Open new draft** and inspect the contents
to avoid adding it twice. Editing the draft or switching items before the write requires a fresh preview
and confirmation, even if you switch back.

**Check and keep a copy.** “Item added and verified” means the page checked the item list and current
draft. The result is still unsaved. The execution report contains no body text.
Choose **Open new draft** to edit it by hand without changing the
originals. To keep just the index, open that item and choose **Download this content**.
**Download task draft** includes every original in the JSON, even the text of unselected items.
For an independent check, use **Open task draft** in a separate blank task draft. Check the originals,
the single new item at the end and any manual edits.

## Local services and isolation limits

Monaco assets and workers load from `/monaco/vs`, with no CDN fallback. Language tools do not request
external schemas or packages, and do not send document source to Engine. Normal sidebar authentication
and status traffic is unchanged; the whole application is not an offline or network-free environment.

Each document has a unique in-memory URI. Custom snippets accept only their owning editor's current,
live model with the matching language. Replaced models are disposed; unmounting also releases editor
listeners and custom providers. The existing `/ebpf` editor remains separate, including its Engine-backed checks, execution,
headers and debug controls. Its C completion rejects other languages and invalidates pending work and
cached results even after switching away from C and back on the same model.

The built-in TypeScript and JavaScript services share Monaco worker/default configuration within the
page. Forced module detection reduces accidental global-symbol overlap, but neither that setting nor
unique URIs provide a security sandbox or isolated multi-workspace projects. Editing multiple payload
items is not a filesystem project: there is no cross-file module resolution, package installation,
execution environment or server Task/Review workflow.

## Draft format and server boundary

The local format is `{ format: "cyanrex.task-draft", version: 1, title, payload }`. Each payload item
has `kind: "text"`, a local `id` and `revision`, `filename`, `language` and `text`. Code, Markdown and
configuration use the same text-content contract rather than a mandatory task-level `code` field.
Unknown fields, versions, item kinds, malformed language hints and duplicate item IDs are rejected. Only text
payloads are implemented; binary attachments and server Artifact references are not importable yet.

Local IDs and revisions prevent accidental editor races; they are not server identity, authorization
or an immutable Artifact version. The Rust preparation layer pins `TaskSnapshot.input_refs` to exact
Artifact revisions. [C2-J](session-task-revisions.md) now adds Session-authorized replacement for Draft
tasks, after separately publishing new Artifact content. A failed replacement never permits deleting
that content. Mounted Task editing APIs and browser saving are still absent; this frontend does not
bypass authorization, expected-revision checks or the missing server adapter.

The [C2-K content manifest](task-content-manifest.md), included in 0.5.0, defines independent server metadata
and pure supplied-snapshot checks. It is not this local import format or a save command: no metadata
is persisted by that pure contract, and empty local titles still need a save decision. Its extensible
language-hint syntax now also bounds local draft metadata; the 14 editor capability profiles remain
a separate registry. Filename labels and language hints do not grant filesystem or execution access.

The separate [C2-L trusted store](task-content-store.md) persists metadata in schema 3;
[C2-M](session-task-content.md) adds internal Session and text-byte checks. Neither connects this
browser draft or makes local export a server save. The same release includes the unmounted
[C2-N HTTP router](task-content-http.md), without a Session issuer or browser save integration.

## Implementation and regression coverage

`frontend/src/features/tasks/` owns the immutable task draft, selected payload, reviewed mutations and
strict JSON format. `frontend/src/features/editor/` provides a controlled text-content editor and the
local language services. The pure `taskPayloadLanguage.ts` validator depends on no editor registry;
capability resolution happens only at the editor boundary. The editor publishes edits with an expected
revision and reconciles accepted parent content without creating another edit. It does not depend on
task type or reuse the eBPF controller.
Regression suites cover task round trips, rejected and obsolete edits, provider ownership/cancellation,
language changes, disposal and real bundled-worker behavior. Acceptance results
are tracked in [project status](project-status.md), not implied by this capability list.

See [system architecture](architecture.md) for the broader frontend and Engine boundaries.
