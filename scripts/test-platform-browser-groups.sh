#!/usr/bin/env bash
set -euo pipefail
# The required suites need only the Rust host, Node, Playwright and Chrome on Linux.
# The local cross-toolchain option also exercises an actual offline draft download.
if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$1" != "--with-draft" ) ]]; then
  echo 'Usage: bash scripts/test-platform-browser-groups.sh [--with-draft]' >&2
  exit 2
fi
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform --bin cyanrex-node --bin cyanrex-pair
target_dir="$(cargo metadata --locked --manifest-path engine/Cargo.toml --no-deps --format-version 1 |
  node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).target_directory')"
export CYANREX_TEST_GROUP_BINARY="$target_dir/debug/cyanrex-platform"
test -x "$CYANREX_TEST_GROUP_BINARY"
suites=(
  scripts/tests/workIdentity.browser.mjs
  scripts/tests/workGroups.browser.mjs
  scripts/tests/workGroupRecovery.browser.mjs
  scripts/tests/workGroupUpdates.browser.mjs
  scripts/tests/workGroupReading.browser.mjs
  scripts/tests/workGroupAccess.browser.mjs
  scripts/tests/workGroupExchange.browser.mjs
  scripts/tests/workGroupDemo.browser.mjs
  scripts/tests/workGroupPeer.browser.mjs
)
if [[ "${1:-}" == "--with-draft" ]]; then
  npm --prefix frontend run build:personal
  suites+=(scripts/tests/workGroupDraft.browser.mjs)
fi
node --test --test-concurrency=1 "${suites[@]}"
