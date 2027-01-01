# AI Agent SDK helpers and connection profiles

The profile settings and SDK tool bridge shipped in 0.5.3. The **0.8.4 text host** adds a
separate, opt-in way to process one selected text item with your own provider or local model.
It has no link to the tool bridge, signed Linux Runner Agents or autonomous task execution.

## Connection settings

Teachers open **Settings → AI Agents** to manage IDs, display names, protocols, service URLs, models,
credential references, enabled profiles and an optional enabled default. Protocols are OpenAI Responses,
OpenAI-compatible Chat Completions, Anthropic Messages, Gemini GenerateContent and custom. Model names
are supplied by the user. Selecting a protocol does not test compatibility or start a connection.

Enter a symbolic reference such as `OPENAI_API_KEY`, never the API key itself. The browser has no secret
input/storage; the Engine never reads environment secrets, resolves references or contacts providers.
The separately trusted Agent host owns secret resolution and model transport. Never forward Engine
cookies or CSRF headers to a model provider. An enabled profile is not permission to execute tools.

Teacher-only `GET /settings/ai-agents` reads the list; `POST` replaces it using
`{ expected_revision, default_profile_id, profiles }`. Writes retain CSRF checks. All responses are
private/no-store. Confirmed success is `{ ok: true, settings }` with revision exactly incremented once.
SDK entry points are `client.aiAgents.settings()` and `client.aiAgents.updateSettings(request)`.
The UI verifies a read and confirms the exact replacement. In a surviving page, a failed/unconfirmed
save preserves a read-only draft until explicit reload; reload failure cannot erase it. Cancelling
before confirmation does not write or lock the draft. Navigation, Engine switching and unmount discard
in-memory drafts and ignore late responses; there is no persistent recovery. A lost response is not
rollback. Do not automatically retry or accept an acknowledgement with changed profile contents.

Limits: 16 unique profiles; IDs `[a-z][a-z0-9_-]{0,63}`; nonblank/control-free names and models of 1–128
Unicode scalar characters; URLs up to 2048 characters. URLs require absolute HTTPS, or HTTP on literal
`localhost`, `127.0.0.1` or `[::1]`, without user information, whitespace, query or fragment. Alternative
IP spellings cannot become HTTP loopback through URL normalization. Credential references are null or
`[A-Z][A-Z0-9_]{0,63}`. A default must be enabled and present. Revision is u32; overflow is refused.
The independent JSON request limit is 32 KiB. Unknown, duplicate and API-key fields are rejected.

Metadata persists at `CYANREX_DATA_DIR/ai-agents/<runtime_instance_id>/settings.json`. Construction and
absent-file reads do not write defaults. Corrupt/unsafe/unreadable storage fails closed. Same-directory
atomic replacement and shared clone admission preserve ordering after a dispatched caller is cancelled.
Independently constructed stores or processes do not share that gate. Back up this metadata with the
data directory; it is not a secret vault, migration or cross-process coordination service.
The backend requires Unix; other platforms return storage-unavailable (503). The data root defaults
to `./data`; the instance name is the sanitized `CYANREX_INSTANCE_ID` (default `default`). The
`ai-agents` and instance directories must belong to the service user and be `0700`; the snapshot must
be a regular single-link `0600` file. Paths cannot traverse symlinks. Backups/restores must preserve
ownership, permissions and instance naming. Existing shared parent directories are never chmodded.

## Use your own model for text

You can export a request and review a result in a phone, tablet or desktop browser.
Run [`cyanrex-text`](../../sdk-js/host/run.mjs) on a trusted device, which can be a different machine.
You transfer the files yourself. Cyanrex opens no remote connection between the devices. Keep
the profile, request and result in a private directory. The request and result contain plain text.

1. Prepare a profile first. In **Settings → AI Agents**, a teacher can save and enable a profile.
   Choose **Download model profile**, check the single profile and download `cyanrex-model-profile.json`.
   Alternatively, prepare a [standalone profile](../../examples/local-model-profile.json) on the host.
   Use a key reference or `null`. Disabling a profile on the server cannot recall an exported copy
   or revoke a provider key.
2. Select one item in the [task draft](editor.md), expand **Process text with a model**, enter your
   instructions and choose **Review and download request**. Check the full instructions and text.
   The file omits the draft title, filenames, other items, model, endpoint and grants.
   Keep this page open without editing the draft or changing the selection.
3. On the trusted host, preview the destination and guidance. Check the endpoint, model, protocol, input and possible costs.
   Independently verify the provider and key binding before approving one submission.
   Do not blindly copy a destination, command or environment variable name from someone else.
4. **Append as new text** keeps the original by default. Name collisions get a numeric suffix.
   To [revise the selected text](editor.md#revise-body-text-with-lese), first check **After review, use Lese
   to update the original instead of adding a new item**. Select **Choose result file** and open
   **Compare with the instructions and original text**. Check the full reply before confirming.
   If you cancel before writing, you can choose the same result again. Download the complete draft.

### Try the local example

From the repository root, use the project's Node.js environment. Skip the first step if the locked
dependencies are installed. The preview reads no model key and makes no model request.

```bash
npm --prefix sdk-js ci
npm --prefix sdk-js run build
node sdk-js/host/run.mjs --profile examples/local-model-profile.json --request examples/text-request.json
```

The example contains [synthetic meeting notes](../../examples/text-request.json). If your local
service already offers this API and model, choose a new output path in a private directory and submit
once. The example assumes `PRIVATE_DIR` points to an existing private directory outside the checkout.
With a locally packed and installed SDK, you can also use `cyanrex-text` in place of
`node sdk-js/host/run.mjs`. No registry publication is required.

```bash
node sdk-js/host/run.mjs --profile examples/local-model-profile.json --request examples/text-request.json \
  --model llama3.2:3b --send-to http://127.0.0.1:11434/v1/responses --output "${PRIVATE_DIR:?}/result.json"
```

The model name is an example. Choose one your service offers. For an editor round trip, use the
request exported by that page. The sample request has a different ID. Preview your two files first,
then provide the exact model, full destination and a new output file as above.
The ID prevents accidental mix-ups but cannot establish origin. Discarding, editing, switching items,
replacing the draft or leaving the page invalidates the pending ID. These actions do not delete files
or cancel a submission on an external host.

### Bring your own key

Supply a dedicated environment variable to the host process using a trusted secret manager. When
`credential_ref` is `TEAM_AI_KEY`, also pass `--key-env TEAM_AI_KEY` when submitting. The argument is
the variable name. Keep key values out of commands, profiles, URLs, model names, text, logs and chat.
Omit this flag when the reference is `null`. The host never tries another key, default profile or provider.

| Protocol | Destination | Key use |
|---|---|---|
| `openai_responses` | Base plus `/responses` | Bearer |
| `openai_chat_completions` | Base plus `/chat/completions` | Bearer |
| `anthropic_messages` | Service root plus `/v1/messages`, or just `/messages` after `/v1` | `x-api-key` |
| `gemini_generate_content` | Versioned base plus `/models/{model}:generateContent` | `x-goog-api-key` |
| `custom` | Entire configured endpoint | Bearer |

The protocol selects a wire format. The first two also work with compatible endpoints.
The profile selects the model. The [custom protocol](../../sdk-js/host/text-protocols.mjs)
sends `{model, instruction, text, max_output_tokens}` to a self-hosted adapter and accepts
only `{"text":"…"}`. One non-streaming POST carries no Engine session, tools or request ID.
The host requires HTTPS except for unkeyed HTTP on literal `127.0.0.1` and `[::1]`.
Use a simple base without credentials, query, fragment or path traversal. The host is stricter
than the Settings metadata validator for legacy profiles. It never follows redirects or retries.

The editor's `cyanrex.text-request` version 1 contains only `format`, `version`, `id`, `instruction`
and `text`. The ID consists of 32 lowercase hexadecimal characters. The `cyanrex.text-result` version 1
envelope contains only `format`, `version`, `id` and `text`. Instructions have a 4 KiB UTF-8 limit.
Input and output text each have a 64 KiB UTF-8 limit. Profiles are limited to 32 KiB, with a separate
512 KiB cap for each request file, provider response and result file. The output budget is 1024 tokens.
The request times out after 90 seconds. Only a complete nonempty text result is accepted. After a failure,
size error or interruption, check whether the provider processed or charged the request. A missing
file alone cannot answer that question.

### What the text model receives

The `guidance` field in the `cyanrex-text` preview shows the public instructions for the model.
They ask it to treat the source as data, ignore instructions embedded in that data, and return
text for review in the requested language and format. The preview omits the private request,
source and credential reference. All five adapters send the guide, two newlines and the original
instructions in one instruction field. The source travels separately. The guide counts toward
the model's input usage. The user still has the full 4 KiB instruction allowance in the request file.

A model can misunderstand this guidance. The host accepts only plain text. Replies cannot invoke a plugin
or grant access. The [local Lese assistant](editor.md#use-lese-on-the-current-draft) runs independently.
Body revisions and [document assembly](editor.md#assemble-documents-with-lese) each need separate confirmation.
Their Lese arguments and reports contain no source text, reply text or model credentials.
To process several items, open the compilation and review the model request before exporting it.
The selected text includes the copied file names, bodies and manual additions. An index contains
only numbers, names and any duplicate markers.

[List organization](local-files.md#organize-the-list-with-lese),
[text review](editor.md#review-text-with-lese) and [review notes](editor.md#take-review-notes)
run independently of the model. Each of these three tasks accepts only a one-use ticket.
The receipt contains just the task name, status and effect count. File names, document text,
queries, excerpts and personal comments stay out of it. Only a separate download request
asks the browser to save the preview as plain text.

## Explicit tool bridge

```ts
import { CyanrexClient } from "@cyanrex/sdk-js";
import { createAgentBridge, formatAgentResults } from "@cyanrex/sdk-js/agents";

const client = new CyanrexClient("https://engine.example", {
  csrfOrigin: "https://teacher.example",
}); // The host separately owns its Engine session and provider transport.
const bridge = createAgentBridge(client, { operations: ["getHealth", "getLearningAttempts"] });
const instructions = bridge.instructions();
const tools = bridge.tools("openai_responses");
// Send instructions and tools through your provider client. Pass only completed function-call records here.
const results = await bridge.executeCalls("openai_responses", functionCallRecords, { signal });
const outputs = formatAgentResults("openai_responses", results);
// The host sends outputs back to its conversation.
```

`bridge.instructions()` describes this selection for the model, separating reads from calls
that require individual approval. An empty selection explicitly tells the model it has no tools.
The text excludes session data and call results. Generating it sends no request and grants no
access. When the selection changes, generate both the instructions and definitions from the new
bridge. For an `unconfirmed` outcome, verify the current state before considering another call.

The caller must select a finite tool list. The reviewed catalogue contains 28 existing JSON operations
(23 reads, 5 writes/diagnostics), not every SDK operation. Auth, classroom invitations, all settings,
management commands, kernel run/detach, module mutations and Runner job dispatch are excluded. Prepared
Task/Artifact/Review commands have no public SDK routes. Existing server roles/owner checks still apply.

A selected mutation requires both `allowMutations: true` and a trusted
`approveMutation({ call, operationName })` callback, once per call, with a frozen reviewed target.
Model-supplied `approved: true` cannot authorize anything. Diagnostics follow the same approval rule.
Use an actual user confirmation or reviewed host policy, not an unconditional approval callback.

The entire batch is validated before dispatch, then executed serially. A batch is not a transaction:
denial or dispatch failure of one item does not prevent subsequent items; inspect every result.
Unknown tools/arguments and
prototype-sensitive keys fail closed. Maximums: 32 unique calls/batch, 64 KiB arguments, 1024 consumed
IDs/bridge, 1 MiB result JSON copy per call (argument limits are also per call). Consumed IDs include denied/uncertain calls and cannot be retried
on that bridge. This ledger is not durable deduplication across new bridges/restarts. Dispatch failure
returns generic unconfirmed errors, not private exception details or rollback evidence. Never blindly
repeat a write with a new ID. Cancellation is cooperative with the host transport/approval callback;
there is no added total deadline or HTTP stream memory bound. The result limit applies after return.
An abort-ignoring late success is not acknowledged; remaining calls are not dispatched after abort.

Formats: `openai_responses`, `openai_chat_completions`, `anthropic_messages`,
`gemini_generate_content`, `mcp`, `custom`. OpenAI uses explicit `strict: false` to preserve optional
inputs. Only complete nonstreaming records are normalized. Gemini/MCP require a stable string call ID;
if absent/numeric, the host must explicitly correlate `{ id, name, arguments }` and use `custom`.
JSON-RPC envelopes, Gemini thought signatures and conversation metadata remain host-owned. These are
format helpers, not a provider client, MCP server or framework workflow engine.

Exports also include `validateAiAgentProfile`, `validateAiAgentSettings` and host-only
`resolveAgentCredential(profile, resolver)`. Resolution calls only the supplied callback. Never send
its result to a model/log. Resolve only host-allowlisted references, not arbitrary environment names
from a profile. Tool results may contain private code, feedback or operational data;
the host owns consent, redaction and disclosure policy.

## Verification and references

Run `ai_agent_settings_tdd`, frontend `test:ai-agents` and explicit `test:ai-agents-browser`, SDK
`npm run check`, and common `agentToolGenerator`/`aiAgentSettingsContract` regressions. Synthetic records
and browser fixtures do not prove a real provider connection. The optional [text model check](testing-guide.md#text-model-checks)
uses one synthetic input with a live API and can include review, cancellation and reopening in the editor.

Two environments were checked separately on 2027-01-01.

- With OpenAI's `gpt-5.4-mini`, Responses retained the time and room in a Chinese reminder.
  Chat Completions distinguished the agreed and proposed dates and kept the signature pending.
  Both results were confirmed in the editor, appended, downloaded and verified in a fresh browser context.
  The standalone SDK host sent the live requests. The editor used fixtures for sign-in and unread counts.
- Separate `--revise` checks submitted each of these two synthetic samples once. Canceling preserved
  the draft. Confirming the matched reply changed the selected body and incremented its revision once.
  The checks compared the title and other item, rejected the old reply on a new request and reopened
  the export in a fresh context. Production sign-in and server persistence were outside these checks.
- For `reading-zh`, Lese assembled two of three synthetic book club notes. A manual edit added what to
  bring. The standalone host submitted the fixed compilation once to OpenAI Responses. The time, room,
  item and line format matched. After canceling the preview, a separate approval let `revise_text`
  update only the compilation, once. The check compared the title, all three originals and the reopened
  copy. Sign-in and unread counts used fixtures.
- Three local API formats used the same `llama3.2:3b`. Some reminders lacked Chinese text and a pending
  signature missed the requested wording. The browser check canceled mismatches and verified that the
  draft stayed intact. Literal checks cannot establish meaning or replace the author's decision.

Protocol references: [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling),
[Anthropic tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview),
[Gemini FunctionDeclaration](https://ai.google.dev/api/generate-content#FunctionDeclaration),
[MCP tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools).
