# cyanrex frontend

[简体中文](README.zh-CN.md)

Next.js workspace for Cyanrex collaboration, with eBPF lessons as one supported use case.
This guide describes the current source tree. The [0.6.0 validation report](../reports/releases/0.6.0/README.md)
and dated browser counts apply only to the versions tested.

Pages compose shared components and feature controllers; runtime endpoints live under `src/config/`,
and privileged behavior remains in the Engine. See the [system architecture](../docs/en/architecture.md)
for the complete frontend/Engine boundary.

## Finding your work

On both `/login` and `/dashboard`, **On this device** groups **Local draft** and **Local files**.
Either opens in its own tab without signing in. **New task draft** opens the workspace editor.
Download a task draft before leaving that page.

On small screens the navigation menu opens over the page. Press Tab to reach the first link.
Press Esc or choose the current page to return focus to the menu button. Tab past the last item
to continue into the page. Use the first keyboard link to skip navigation.
If resizing hides the focused navigation control, focus moves to the menu button or the current
page link. Focus inside the page stays in place.

In `/learn/…`, **Contents** appears when a document has at least three second-level headings.
Choose a heading to continue there, or close the list with Esc. Use Tab and the arrow keys to read
a table wider than the reading column. The reader skips empty translations and names the language
it shows. If no readable source is available, the link back to the Learning Center stays visible.
Choosing **English** or **简体中文** inside an article keeps that edition on subsequent article
links and reloads. It leaves the workspace language alone. Bundled JSON opens in a separate tab.
For sources outside the bundle, copy the printed repository path or expand the dotted label to see it.
Links in bold text and named citations work like other links. Examples in code remain plain text.

Run `npm run test:documents` in `frontend/` to check language fallback, chapters and parsing without
starting the app. With the production UI running, use `npm run test:documents-browser` for reading
or `npm run test:layout-browser` and `npm run test:learning-browser` for the wider layout and learning
checks. Set `CYANREX_UI_BASE_URL` to the UI address
and `CYANREX_UI_ENGINE_URL` to the build's Engine address so the browser tests can serve mock responses.
For the sidebar keyboard checks, run
`node --test --test-name-pattern="short desktop sidebar|leaving compact navigation|choosing the current page|crossing the sidebar" tests/taskNavigation.browser.mjs`.
With Playwright's Firefox or WebKit installed, select `CYANREX_TASK_TEST_BROWSER=firefox` or
`CYANREX_TASK_TEST_BROWSER=webkit` for this command and leave `CYANREX_CHROMIUM_PATH` unset.

## Local draft

Choose [Local draft](../docs/en/editor.md#local-draft) on `/login` or `/dashboard`.
`/personal/draft.html` shares the site's origin but does not read the workspace account or call the Engine.
The [local coordinator](src/features/tasks/localDraft/coordinator.ts) binds actions to one open revision and gives the UI a display snapshot.

If a Ctrl+S or Cmd+S save fails while writing, the warning appears beside the text. Your selection
and unsaved changes stay in the editor. If a chosen file cannot be read, pick an accessible copy.

- `npm run dev` generates `public/personal/` at startup and `npm run build` generates it after the build.
  Run `npm run build:personal` after changing either entry. The draft and file library register separate
  offline workers. Each serves its own bundled page with optional supported language fragments and
  caches no sign-in responses or user content.
- The personal bundler resolves dependencies relative to the project. Linking `node_modules` to a
  shared npm installation keeps the build machine's directory out of exported pages.
- From `frontend/`, run `node scripts/build-local-draft-preview.mjs` for a separate `../out/cyanrex-local-draft.html`.
  This file needs no server or service worker and uses storage separate from the website.
- Run `npm run test:editor-languages` for storage, coordinator, worker and translation tests. After building, run
  `bash scripts/test-frontend-task-browser-ci.sh` from the repository root. Temporary Chrome profiles exercise both entry points,
  offline restarts, account changes and interrupted saves.

## Implemented pages

- `/dashboard`: task drafts, local work and workspace shortcuts
- `/ebpf`: Monaco editor, templates, script persistence, runtime controls, and attachment management
- `/helper`: engine and eBPF environment diagnostics
- `/modules`: module catalog and lifecycle controls
- `/events`: event filters, export, deletion, and realtime updates
- `/settings`: event retention/compiler settings, performance metrics, Runner administration and AI metadata
- `/terminal`: teacher-managed module command bus and eBPF workspace handoff (compatible legacy administrators; not a system shell)
- `/login`, `/register`, `/otp-setup`, `/account`: account and TOTP flows

The 0.8.1 web interface adds **繁體中文** (`zh-Hant`) to the five languages in 0.8.0
(English, Simplified Chinese, Spanish, Japanese and Korean). Select a language on the login page
or in the sidebar. This browser remembers your choice. The selection also applies to local
editor explanations and safety confirmations.
The [0.5.9 translation review](../docs/en/localization.md) covered 865 entries in five languages.

Course texts are available in English and Simplified Chinese. If a Traditional Chinese text is
missing, the app tries Simplified Chinese, then English. Missing Korean texts use English first.
The page identifies the language of the fallback text.
`npm run test:korean-browser` covers production-page switching, undo, confirmation, narrow screens,
preference persistence and course fallback. See [translation scope](../docs/en/localization.md).

The local Task workspace keeps title and whole-draft actions compact, bounds the content list,
and gives the current editor more room. Language capabilities remain below the source; local-only
warnings and destructive confirmations remain visible. The mobile navigation scrolls independently
of its close control. `npm run test:task-layout-browser` checks real geometry, six languages,
32-item selection and unchanged editor/model/undo; it uses the same optional browser setup below.

Settings keeps event/compiler save and reload beside their fields, with metric refresh in its own
card. Desktop places settings and performance side by side; narrow screens stack the cards.
Runner, AI metadata and documentation have separate sections that stay mounted without hash
navigation. Resizing, changing language or refreshing metrics preserves unsaved settings and AI
drafts. `npm run test:settings-layout-browser` checks these boundaries, reviewed writes, read failures
and six-language mobile controls against the built frontend with mocked Engine traffic.

The Events page separates filter fields, history refresh/export and destructive deletion.
Controls have at least 44 px height, long payloads scroll within their cards without truncation,
and resizing or changing language keeps filter/date/export choices. The account-wide read scope
and reviewed server-side deletion cutoff remain unchanged. `npm run test:event-layout-browser`
checks narrow-screen geometry, exact downloads, deletion confirmation and failed read acknowledgement
with controlled Engine responses; no live event mutation or kernel action is exercised.

Unreleased layout verification on **2026-10-13**, after source **0.5.9**: **369 common checks**,
**250 frontend tests**, **107 production-page browser cases** and **101 controller browser cases**
passed. For the same Chinese,
one-item TypeScript draft at 390/320 × 900 px, the source starts at **874/886 px**, previously
**1,464/1,558 px**. In the controlled Settings page, save starts at **479/471 px**, previously
**1,067/1,115 px**, at those same narrow viewport sizes. Browser Engine responses are controlled
fixtures, not deployment acceptance.

## Development

```bash
npm ci
npm run dev
```

Verify a production build with:

```bash
npm run build
```

## Local performance checks

From `frontend/` with Node 22.23+ or 24, run `node scripts/bench-task-draft.mjs` to measure
title changes, text edits and first and repeated snapshots with one item and with 32 items.
The larger case keeps 31 × 256 KiB of text unchanged. Snapshot timing excludes parsing.

Use `snapshotTaskDraft` before asynchronous file reads and save planning. It isolates caller data
and reuses only frozen items owned by the draft module. The 8 MiB limit includes UTF-8 metadata,
JSON escaping and separators. A weak map retains only byte counts. Actual file imports and exports
still use `parseTaskDraft` and `serializeTaskDraft`. After editing the shared save sources, run
`node scripts/generate-platform-task-save-assets.mjs` from the repository root. It updates only
changed files embedded by the Rust platform host.

After `npm run build`, `node scripts/bench-web-start.mjs` reports the initial JavaScript files
for each route, counting shared files once and calculating gzip per file. The production build
stores one key list with six columns of messages. Switching languages requires no extra fetch.

For browser timings, start `npm run start -- --hostname 127.0.0.1 --port 3217` in a second
terminal and run `node scripts/bench-web-start.mjs --browser` with the Playwright setup below.
Each of nine measured runs after one warmup uses a fresh browser context and mocked Engine
reads. The script times task readiness, opening the first editor, six language switches and
two bursts of 24 keystrokes in the large draft. Typing times include browser automation and
exclude import and export. Compare builds on the same machine under similar load.
The [2026-12-13 measurements](../reports/benchmarks/2026-12-13-web-draft/result.json) include
individual browser runs and the before/after script sizes.

### First editor and typing

An empty draft or a title edit alone loads no Monaco files. The first editor fetches its
local entry script, patched core and stylesheet in parallel. On an empty task, a primary mouse
press or 180 ms of hover or keyboard focus on **Add text** starts these three downloads early.
This can transfer about 1 MiB even without a click. Touch scrolling and browsers reporting
data saver skip this hint. Only opening the editor runs the loader and creates a model.
The hashed core is cacheable for a year. The entry script and stylesheet still revalidate.

Run `node scripts/bench-monaco.mjs` against the local production server above. Optionally set
`CYANREX_UI_BASELINE_URL` to a second loopback build to alternate their order across nine rounds.
The [comparison](../reports/benchmarks/2026-12-13-monaco/result.json) separates a direct click
from a click after 600 ms of hover. Times start at the click. Negative resource times indicate
earlier downloads. Readiness requires a mounted editor and an enabled filename field. Two
animation frames give a rendering checkpoint, not an exact paint time. The same 32-item draft
measures typing wall time and browser script time separately. Cache reuse is excluded.

The first editor creates its model on the next animation frame after Monaco loads. A 100 ms
timer covers tabs where frames have stopped. Switching documents after startup skips the wait.
During asset generation, the pinned Monaco 0.55.1 context parser uses a private symbol to
signal parse failures by identity. This avoids capturing a stack when the core loads. Review
the initializer, its five references and the generated asset inventory when upgrading Monaco.

Run `node scripts/bench-monaco.mjs --typing` to compare warm editors over 19 rounds. Each
burst types 24 ASCII characters into a short body or the middle of a long ASCII, Chinese or
mixed document. An accepted draft stores only its validated UTF-8 byte count alongside each
immutable item. A small edit compares unchanged text in blocks of 2,048 UTF-16 units and checks
the changed span with whole Unicode characters at both edges. Imports still get full validation.
The [script and input measurements](../reports/benchmarks/2026-12-13-monaco-execution/result.json)
separate Chrome with and without a debugger attached. The large reduction in startup script
time under Playwright does not predict the same reduction in ordinary page startup time.

## Compiler and editor intelligence regressions

`npm run test:compiler-check` runs the portable request/deadline/cancellation tests and is included in
CI and the frontend quality gate. `npm run test:compiler-diagnostics-browser` additionally exercises
the real React hook in Chromium with controlled fetch responses and a paused clock. It builds an
ephemeral fixture using the installed Next.js/TypeScript dependencies; no running app, Engine, account,
network access or kernel work is needed. Set `CYANREX_PLAYWRIGHT_MODULE` to an installed Playwright module
and, when necessary, `CYANREX_CHROMIUM_PATH` to the Chromium executable; neither is newly vendored here.

The existing `npm run test:safety-browser` suite includes production-editor remote expiry/cancellation
and explicit source-transfer confirmation. It requires a separately started local production frontend
at `CYANREX_UI_BASE_URL` (default `http://localhost:3217`); Engine requests remain fixtures. This is not a
real Engine/Agent or LAN acceptance run. See [bug hunt 03](../docs/en/functional-network-bug-hunt-03.md).

`npm run test:semantic-completion` covers editor-owned transport/cache/cancellation and is also included
in CI and the frontend quality gate. `npm run test:editor-intelligence-browser` exercises the actual
controller and language-provider implementation with React StrictMode, synthetic Monaco models/fetch,
and a paused clock. It needs the same optional Playwright/Chromium setup, not a running Engine.
The production safety suite additionally inserts semantic suggestions and multiline snippets in real
Monaco, and verifies explicit local header checks after metadata errors. See
[bug hunt 04](../docs/en/functional-network-bug-hunt-04.md) for the distinction between these test boundaries.

## Manual run and attachment regressions

`npm run test:runtime-request` covers private transport, full-body deadlines and runtime response
validation; it is included in CI and the frontend quality gate. `npm run test:runtime-lifecycle-browser`
uses the actual controller under React StrictMode with synthetic responses and a paused browser clock.
It covers duplicate admission, navigation/draft changes, late responses and inventory reconciliation
without a running frontend or Engine. It needs the same optional Playwright/Chromium setup above.

`npm run test:runtime-safety-browser` uses the separately built and started frontend, real Monaco and
mocked Engine HTTP/WebSocket traffic. Set `CYANREX_UI_BASE_URL` and match `CYANREX_UI_ENGINE_URL` to the
build's `NEXT_PUBLIC_ENGINE_URL`. Run it together with `test:safety-browser` and `test:auth-session-browser`
for confirmation/navigation preservation. Tests do not load real programs or contact a live Engine.
Browser cancellation is not kernel rollback; refresh the inventory before deciding to retry an uncertain
operation. See [bug hunt 05](../docs/en/functional-network-bug-hunt-05.md) for evidence and remaining limits.

## Debug-session and event recovery regressions

`npm run test:breakpoint-lifecycle-browser` uses real React hooks, synthetic editor models and sockets,
and a paused clock. It checks session/Engine transitions, declared instrumented lines, bounded hit history,
reconnection and exact editor/model cleanup. `npm run test:breakpoint-safety-browser` uses the built app
and real Monaco with the same optional browser settings as the runtime suite. Run the existing
`test:event-stream-browser` alongside it to cover the event center's shared recovery controller.

The expanded portable `test:event-stream` remains in CI and the quality gate. Browser suites remain
optional and mock all Engine traffic; no kernel programs are loaded. F9/gutter changes prepare a later
manual run, while clearing requested breakpoints does not remove probes already running in the kernel.
See [bug hunt 06](../docs/en/functional-network-bug-hunt-06.md) and [event recovery](../docs/en/event-stream.md).

## Event history and acknowledgement regressions

`npm run test:event-page` covers filter validation, response parsing and private request deadlines, and
is included in CI and the frontend quality gate. `npm run test:event-page-browser` mounts the real Events
page, Sidebar and confirmation components under React StrictMode. Only routing/page storage and Engine
transports are fixtures, with controlled responses and a paused clock; no running server is needed.
It uses the optional Playwright/Chromium settings above and the installed Next.js/TypeScript toolchain.

`npm run test:event-actions-browser` exercises the built frontend's native JSON download, four-locale
320 px invalid-range controls and explicit acknowledgement retry. Run it alongside the existing event,
confirmation, runtime, breakpoint and logout production-browser suites. Every Engine request is mocked.
Read acknowledgement still affects all current-account events; filtered IDs or durable acknowledgement
are not introduced. See [bug hunt 07](../docs/en/functional-network-bug-hunt-07.md).
