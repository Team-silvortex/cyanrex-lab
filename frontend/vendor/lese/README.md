# Lese runtime for the task draft

The browser Consumer uses the public JavaScript SDK and registered Rust/Wasm
module from LeseLang project **0.2.4**, revision
[`6de947fbf8558206babe231a6a9858ecbd407575`](https://github.com/Team-silvortex/leselang/tree/6de947fbf8558206babe231a6a9858ecbd407575).
The SDK's package version at this revision is `0.1.0`. Cyanrex installs the
local tarball through `npm ci`. The page fetches the same-origin
`/lese/registered.wasm` on grant and checks its digest against `pin.json`.

| Included artifact | SHA-256 |
| --- | --- |
| `vendor/lese/leselang-bridge-0.1.0.tgz` | `a5e36c6695ad631f1afd8454b0b4edeb6800d49a1777f2f68f1d97f5937a8f71` |
| `public/lese/registered.wasm` | `b02d42b809422e6c717c5043a4d5bb3a9d01f364fb1b151cc0be466c4306bc07` |

To rebuild, check out the source revision in a clean directory, install the
Rust toolchain in its `rust-toolchain.toml` and its `wasm32-unknown-unknown`
target, then run from that checkout:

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
updating, review both artifacts together, update `pin.json` and the npm lockfile,
and run the production-page `test:lese-task-browser` check. The
[upstream MIT notice](../../public/lese/LICENSE.txt) accompanies the module.
The SDK tarball also contains the notice.
