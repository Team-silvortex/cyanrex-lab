#!/usr/bin/env bash
set -euo pipefail
# Explicit, disposable two-session browser check. No listener, login or trust-store changes.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-platform-review-browser.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL URL with role and database creation privileges}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/review-sql.sh
run_review_sql_tests platform_review_browser_tdd browser::postgres_platform_review_browser_two_sessions
