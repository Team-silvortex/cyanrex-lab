# Lese runtime for the task draft

The draft assistant uses the public JavaScript bridge and registered Rust/Wasm
module from LeseLang **0.5.2**. The upstream
[version record](https://github.com/Team-silvortex/leselang/blob/a39eaab423245a55cec7c47c9a933754d54819f8/project/version.json)
identifies the source for both artifacts as
[`18e6d83c0eacebb96969839f1cd5e781ce6d22a5`](https://github.com/Team-silvortex/leselang/tree/18e6d83c0eacebb96969839f1cd5e781ce6d22a5).
Cyanrex installs the local bridge tarball through `npm ci`. The page fetches the same-origin
`/lese/registered.wasm` on grant and checks its digest against `pin.json`.
The application uses the offline semantic provider with one registered task.
Opening the guide requires neither a grant nor a model connection.

| Included artifact | SHA-256 |
| --- | --- |
| `vendor/lese/leselang-bridge-0.5.2.tgz` | `44100a92211d6fd5320c46611524dd365662339e26158579a8d4ec25bcba7b62` |
| `public/lese/registered.wasm` | `63d3f76224f1930fa2878e289408911e07365e28507363bd0939d0e6b0be0094` |

These digests identify the Linux x86-64 builds shipped here. They differ from
the [upstream macOS arm64 inventory](https://github.com/Team-silvortex/leselang/blob/a39eaab423245a55cec7c47c9a933754d54819f8/docs/acceptance/0.5.2-macos-arm64.json).
Independent Linux builds with Node 24.6.0 and 24.21.0 produced the same bridge
archive. Two clean Rust builds from the same source path with separate target
directories produced the same Wasm. Moving the source directory changed its digest.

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
