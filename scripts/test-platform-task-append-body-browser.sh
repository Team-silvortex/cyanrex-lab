#!/usr/bin/env bash
set -euo pipefail
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chrome executable path}"
task_append_body_browser_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$task_append_body_browser_root"
node --test scripts/tests/platformTaskAppendBody.browser.mjs
