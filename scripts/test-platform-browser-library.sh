#!/usr/bin/env bash
set -euo pipefail
# Extra local gate with both toolchains. Only the two artifacts the real hosts
# hand to the browser are opened in the recipient's offline personal library.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-platform-browser-library.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL URL with role and database creation privileges}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm --prefix frontend run build:personal
CYANREX_TEST_LOCAL_HANDOFF=1 bash scripts/test-platform-browser-collaboration.sh
