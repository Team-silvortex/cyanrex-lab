# Lese runtime for drafts and the local library

The draft editor and local library use the public JavaScript bridge and registered Rust/Wasm
module from LeseLang **0.5.3**. The upstream
[version record](https://github.com/Team-silvortex/leselang/blob/6c95868683adb6801d395b7c00cdc4ba7758d003/project/version.json)
identifies the source for both artifacts as
[`4bf946f7304e55247e1cd7b174502834cfd5a697`](https://github.com/Team-silvortex/leselang/tree/4bf946f7304e55247e1cd7b174502834cfd5a697).
Cyanrex installs the local bridge tarball through `npm ci`. The page fetches the same-origin
`/lese/registered.wasm` on grant and checks its digest against `pin.json`.
The application uses the offline semantic provider. Each host registers a single task.
`prepare_draft` can edit the title and add a blank item. A separate `revise_text` host
is created only for a confirmed change to the current text. It takes a one-use ticket.
The editor compares the reviewed text with the visible buffer and local draft, keeping
the text out of task arguments and reports. Opening the guide or preview needs no grant or model connection.

For [document assembly](../../../docs/en/editor.md#assemble-documents-with-lese), the page prepares a
compilation or a numbered index of file names. Only the compilation preview includes source text.
Confirming creates a host for either `assemble_text` or `index_text`. The task receives a one-use
ticket. File names and bodies stay in the editor. The page checks the visible item list and the
local draft, including the single new item and all originals. Taking over before the write stops
the append. Taking over after the write keeps the item for manual review without retrying.
The report contains the task, status and effect count. To verify the contents independently,
download and reopen the draft. The runtime does not save it.

The bookmarked and portable [local libraries](../../../docs/en/local-files.md#organize-the-list-with-lese)
embed the same pinned Wasm bytes and license. The build checks the digest. The browser
decodes and compiles the module only when the user confirms an order or requests a review.
`organize_files` applies a permutation of the current shelf, without reading file contents.
`review_document` verifies one page of matching lines in a text preview or the selected
[editor document](../../../docs/en/editor.md#review-text-with-lese).
`prepare_review_notes` checks the user's ordered excerpts against that same source and
verifies a [plain text preview](../../../docs/en/editor.md#take-review-notes). It cannot
save a file. Only a separate user action can request a download. These three tasks each
take a single-use ticket. Sources, queries, excerpts and comments stay out of the receipt.
The standalone personal draft page does not include this runtime.

| Included artifact | SHA-256 |
| --- | --- |
| `vendor/lese/leselang-bridge-0.5.3.tgz` | `1ecce44397f3024954a0c2eb36e7a18468e239fe224a3b812a17499eeb40b02f` |
| `public/lese/registered.wasm` | `c78d5352fbc99f41b0a88e31eff0425bdf3b80f423e9dc62425dddf3710887af` |

These digests identify the Linux x86-64 builds shipped here. They differ from
the [upstream macOS arm64 inventory](https://github.com/Team-silvortex/leselang/blob/6c95868683adb6801d395b7c00cdc4ba7758d003/docs/acceptance/0.5.3-macos-arm64.json).
Two clean Linux checkouts produced byte-identical bridge archives. For Wasm,
two clean target directories at the same source path produced the same bytes.
Using a second source path changed the Wasm digest. Verify the vendored bytes
against the table above. The library build checks the installed bridge version
and the module digest before writing either page.

To rebuild, check out the source revision in a clean directory, install the
Rust toolchain in its `rust-toolchain.toml` and its `wasm32-unknown-unknown`
target. This build used Rust 1.98.0, Node 24.21.0 and npm 11.19.0.
Run these commands in the LeseLang checkout with a `022` umask and regular source
files readable as mode `0644`. The Wasm build here used the official 1.98.0
target from a temporary sysroot. With that setup, include `--sysroot=$sysroot`
and `--remap-path-prefix=$sysroot=/toolchain` in the target flags.

```sh
npm ci --prefix packages/javascript --ignore-scripts
npm run build --prefix packages/javascript
(cd packages/javascript && npm pack --ignore-scripts)
RUSTFLAGS="--remap-path-prefix=$PWD=/leselang --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo" \
  cargo build --locked --release --target wasm32-unknown-unknown \
  --target-dir target --manifest-path hosts/wasm/Cargo.toml
```

The module is `target/wasm32-unknown-unknown/release/leselang_registered_wasm.wasm`.
When updating, review both artifacts together, update `pin.json`, the frontend Dockerfile,
the npm manifest and lockfile and `scripts/tests/leseRuntime.test.mjs`, and run the production-page
`test:lese-task-browser` check. The
[upstream MIT notice](../../public/lese/LICENSE.txt) accompanies the module.
The SDK tarball also contains the notice.
