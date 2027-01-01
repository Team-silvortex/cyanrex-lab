# Interface and documentation translation

In the **0.5.9** review on **2026-10-13**, English, Simplified Chinese, Spanish,
Japanese and Korean each contained **865 interface entries**, with matching interpolation parameters.
This is dictionary completeness, not a claim that every external diagnostic or third-party menu is translated.

## Traditional Chinese on the web

Select **繁體中文** (`zh-Hant`) on the login page or in the sidebar. The browser remembers
the selection on this site. A fresh session without a saved preference starts in English.
The six main interface dictionaries had 885 entries each in 0.8.1. With the touch editor, file conversion,
plugin catalog, third-party permissions, version checks, eBPF lesson exchange, OS eligibility,
model text exchange and assistant guidance, that grew to 994 in 0.8.4.
The dashboard, sign-in help, Lese progress controls, event filters and module details brought the total to **1,008 entries** in 0.8.5.
[Local draft](editor.md#local-draft) added three entries in 0.8.6, bringing each main dictionary to **1,011 entries**.
[Local files](local-files.md) added three more, bringing each main dictionary to **1,014 entries**.
Model result comparison, number hints and Lese body revisions bring each of the six dictionaries to **1,056 entries**.
[Document assembly with Lese](editor.md#assemble-documents-with-lese) adds 36 messages in
`locales/assembly.ts`, bringing each of the six main dictionaries to **1,092 entries**.
Both editions of Local files share 77 messages per language. The website adds 39 for encrypted saves, unlocking, conflicts and recovery.
The independent editor bundles its own 96 messages in each language. Its bookmark can retain the language without changing workspace preferences.
`frontend/src/i18n/localeRegistry.ts` lists language codes, names and display order for both the
workspace and local pages. Local pages bundle their own text. Workspace navigation, sign-in and
reading messages for all six languages live in `locales/layout.ts`, `locales/auth.ts` and
`locales/learn.ts`. The `locales/zhHant*.ts` files assemble the Traditional Chinese dictionary.
Switching languages preserves task titles, file names, drafts, comments and code as entered.

The current collection contains Simplified Chinese and English originals. The reader tries the
selected language first. If a file is missing, blank, unreadable or contains only chapter aliases, Traditional Chinese falls
back to Simplified Chinese and then English. Other languages try English and then Simplified Chinese,
skipping sources already checked. A notice identifies the fallback language. Both the article and
chapter list declare that language in `lang` while controls keep the selected language. If every
source fails, the reader explains the failure and keeps the link back to the Learning Center.

The separate Session and Task pages support six languages. Sharing, reviewer selection and
receipts support English, Simplified Chinese, Traditional Chinese and Korean. These pages
use the browser's language list and keep manual changes only on the current page.
Explicit `Hant` or `Hans` takes priority over the region. Without a script, `zh-TW`, `zh-HK`
and `zh-MO` select Traditional Chinese.

## Linux desktop panel

The 0.8.1 [discovery panel](federation-discovery.md#f1u-linux-desktop-panel) and its
[pairing and key controls](federation-node-identity.md#f2g-desktop-pairing-and-key-management)
support English, Simplified Chinese, Traditional Chinese, Spanish, Japanese and Korean.
The panel uses the first supported entry in the system language list, falling back to English.
An explicit `Hant` or `Hans` script takes priority. Otherwise Taiwan, Hong Kong and Macao
use Traditional Chinese and other Chinese locales use Simplified Chinese.

The top-right menu changes the current window only. Both operators can use different languages.
Compare the actual fingerprints, protocol and code over a separate trusted channel. The panel
leaves these values, signatures and file paths unchanged. The browser keeps its own language
preference and course sources.

The desktop dictionaries live in `desktop/lan/locales/`. Add new keys to each of the six files.
Run `node scripts/tests/lanLanguages.test.mjs` for dictionary and locale checks, then
`bash scripts/test-lan-panel.sh` to verify the controls during language changes.

## Interface behavior

The local payload editor translates the plain-text option, accessible input label and all **22 basic
snippet descriptions**. Changing interface language reads the current translations without replacing
the model, inserted code, payload revision or undo history. Language IDs and API names stay unchanged.

The eBPF editor translates local hover/completion explanations and repair titles. Local diagnostic
display uses the same presentation adapter. Repairs use stable local diagnostic identities before
the older untagged English-message compatibility path: translated wording never selects a repair.
Code insertion and clang's semantic details are unchanged.

Known teaching summaries, automated feedback, environment descriptions and common authentication
errors are translated when displayed. The adapter matches complete known legacy templates with bounded
parameters; unknown messages remain exactly as supplied. It does not change backend records or turn
display text into authorization, assessment or successful execution. Teacher comments and submitted
source never pass through this translation adapter.

Compiler/load stdout and stderr, OS/tool output, protocol fields, identifiers and code examples stay
literal. Monaco's third-party built-in menus and external language-service diagnostics are not given
a new global NLS configuration in this pass. These are separate from the owned interface dictionary.

## Documentation sources

Korean (`ko`, 한국어) is selectable on the login page and sidebar, with a browser-local preference.
The page language follows the selection; an English fallback article separately declares `lang="en"`.
Korean course bodies are not yet supplied. Missing Korean content first falls back to English, then
Simplified Chinese if English is unavailable, with a translated notice naming the actual language.
UI completeness does not mean course, teacher-authored content or third-party menu completeness.

Every Markdown theme under `docs/en` now has a `docs/zh-CN` counterpart, including the complete
[architecture proposal](next-architecture.md). Its original dates, versions, pinned evidence and
proposal status are retained; translation does not refresh architecture or release acceptance.
Explanatory diagram labels are translated without changing graph connections or state sequences.

Sixteen public guides outside these trees have adjacent Chinese companions: root README, contribution,
security, code of conduct and TDD policies; frontend/Engine guides; SDK usage/stability; Docker usage/
offline deployment; script inventory; and the module index plus three module guides. Each English
entry links to its Chinese companion. Executable examples and commands are preserved verbatim.

`docs/` is authoritative. `frontend/public/course/` is generated by
`node frontend/scripts/sync-course-docs.mjs`; edit sources, then synchronize. The `--check` option
checks byte-for-byte synchronization without changing either tree. Course sync is not translation
quality verification. Historical changelog entries and archived execution reports are not individually
translated or rewritten by this pass.

## Regression checks

- `frontend/tests/i18nCoverage.test.mjs` checks the complete merged dictionaries, non-empty values,
  interpolation parity and literal application translation calls in every supported locale.
- `editorLocalization.test.mjs` and `cIntelligenceLocalization.test.mjs` check actual registered
  providers, display changes, unchanged code, current ownership/cancellation and repair identity.
- `legacyLocalization.test.mjs` checks exact matching, preserved parameters and untouched unknown text.
- `traditionalChinese.browser.mjs` checks saved preferences, course fallback order, mixed-script
  content and cancelling removal on a 320 px screen.
- `koreanLocale.test.mjs` checks Korean keys, parameters, critical safety copy and legacy display.
  It also checks assembly file names, selection counts, move positions and actions in all six languages.
  The messages distinguish a verified but unsaved item from an added item that still needs review.
- `koreanProviders.test.mjs` exercises actual providers/markers and all 121 legacy templates with the
  merged Korean dictionary, keeping insertion, raw diagnostics and repair identities unchanged.
- `koreanLocale.browser.mjs` checks live model/undo preservation, cancelled confirmation at 390/320 px,
  login/sidebar selection, persisted preference, actual English fallback and obsolete course-body rejection.
- `editorLocalization.browser.mjs` and `runtimeLocalization.browser.mjs` check actual production
  pages, Monaco suggestions/accessibility/undo, environment output and private teacher/source content.
- `scripts/tests/localizationDocs.test.mjs` checks bilingual themes, public-guide sections, exact
  executable code blocks and local Markdown destinations. It is not a full semantic translation review.

The pure tests join `npm run test:editor-languages`; browser entry is
`npm run test:localization-browser`. Existing common checks include the documentation guards, so no
extra CI workflow is required. Browser identity and backend responses are controlled fixtures, not
real authentication, kernel, LAN or deployment acceptance.

## Korean verification on 2026 10 13

- Before integration, all **3 Korean dictionary/adapter tests** failed and the production selection
  case failed because `ko` was absent. A separate course-switch regression reproduced an obsolete
  Korean body replacing newer English content; the post-body cancellation check now rejects it.
- Final common/frontend gate passed **369 common checks** and **250 frontend tests**, including
  **9 new Korean pure cases**. Production build and TypeScript checks passed; production dependency
  audit reported **0 vulnerabilities**. **28** non-blocking Node module-type warnings remain.
- The final production-page run passed **94 unique browser cases**: **4 new Korean cases** and
  **90 adjacent cases**, without failures/skips. At 390/320 px, Korean confirmation keeps the draft
  unchanged on cancellation; the 320 px screenshot was visually checked for glyphs and layout.
- The first adjacent run had **87 passes/3 failures**. Two safety fixtures omitted the existing
  exact AI-settings GET response; one resume fixture omitted required lab summary metadata. Those
  fixture responses were completed without relaxing error, write, confirmation or source assertions.
- The original four locale files and earlier localization verification remain byte-for-byte
  unchanged: **15 additional protected records**, **1,198 earlier records**, **485 engine source
  files**, **106 historical status blocks** and **58 old execution tails** pass their hash checks.
  Source/API versions, locks, Task contracts, backend/SDK code and maturity scores are unchanged.
- Korean course bodies and global Monaco menu translation remain outside this change. No new
  Rust/SQL/kernel/LAN/deployment acceptance, commit, tag or push is claimed. The owned temporary
  frontend is stopped; logs and small-screen screenshots remain in `/tmp/cyanrex-korean-WieFTGt3`.

## Verification on 2026 10 13

- Before correction, the three dictionary/call guards failed on the real Spanish/Japanese omissions
  and Chinese labels. Compilable basic/C provider seams each failed their first exact behavior case;
  the legacy adapter stub had one pass/two failures. Documentation guards initially had one pass/two
  missing-companion failures. These are scoped Reds, not claims of backend defects.
- Final frontend/common gate passed **369 common checks** and **241 frontend tests**, including
  **21 new pure localization cases**. Production build and TypeScript checks passed; production
  dependency audit reported **0 vulnerabilities**. **26** non-blocking Node module-type warnings remain.
- **3 new production-page browser cases** and **69 adjacent cases** passed, **72 unique cases**,
  no failures/skips. The first editor browser run failed a textarea-only selector; inspection found
  the actual native EditContext textbox, and the final test verifies its real accessible label.
- **119 Markdown themes per documentation language** are paired. All **16** Chinese public-guide
  companions preserve section inventories and executable examples. **240 course files** match sources.
- Hash checks preserve **485 engine source files**, **1,198 protected records**, **106 historical
  status blocks** and **58 old execution tails**. Versions, locks, OpenAPI, SDK code, Task contracts,
  maturity scores and previous Source/HTTPS/architecture evidence remain unchanged.
- No fresh Rust/SQL/SDK/kernel/LAN/deployment acceptance or backend security audit is claimed.
  No commit, tag or push was made. The owned production server was stopped; logs remain at
  `/tmp/cyanrex-localization-IgG6Ib97`.
