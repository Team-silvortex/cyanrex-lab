# Lese runtime for the task draft

The draft assistant uses the public JavaScript bridge and registered Rust/Wasm
module from LeseLang **0.5.1**, both built from revision
[`4b6811bfbfe26633be40aa3574d4f8f59c853f05`](https://github.com/Team-silvortex/leselang/tree/4b6811bfbfe26633be40aa3574d4f8f59c853f05).
Cyanrex installs the local bridge tarball through `npm ci`. The page fetches the same-origin
`/lese/registered.wasm` on grant and checks its digest against `pin.json`.
The application uses the offline semantic provider with one registered task.
Opening the guide requires neither a grant nor a model connection.

| Included artifact | SHA-256 |
| --- | --- |
| `vendor/lese/leselang-bridge-0.5.1.tgz` | `c644f15039ab750c55650bfb1b8ae5b022a696648321f5d880d3a960d8feec58` |
| `public/lese/registered.wasm` | `0c6147a67d227c0f8257e5935b91d116fc1893df8127725a231a8d73bd8a33e9` |

To rebuild, check out the source revision in a clean directory, install the
Rust toolchain in its `rust-toolchain.toml` and its `wasm32-unknown-unknown`
target. This build used Rust 1.98.0, Node 24.21.0 and npm 11.19.0.
Run these commands in the LeseLang checkout.

```sh
npm ci --prefix packages/javascript --ignore-scripts
npm run build --prefix packages/javascript
(cd packages/javascript && npm pack --ignore-scripts)
RUSTFLAGS="--remap-path-prefix=$PWD=/leselang --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo" \
  cargo build --locked --release --target wasm32-unknown-unknown \
  --target-dir target --manifest-path hosts/wasm/Cargo.toml
```

The module is `target/wasm32-unknown-unknown/release/leselang_registered_wasm.wasm`.
Compiler metadata can change its binary hash across build directories. When
updating, review both artifacts together, update `pin.json`, the frontend Dockerfile,
the npm manifest and lockfile and `scripts/tests/leseRuntime.test.mjs`, and run the production-page
`test:lese-task-browser` check. The
[upstream MIT notice](../../public/lese/LICENSE.txt) accompanies the module.
The SDK tarball also contains the notice.
