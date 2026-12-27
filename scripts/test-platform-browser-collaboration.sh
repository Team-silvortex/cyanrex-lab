#!/usr/bin/env bash
set -euo pipefail
# Linux only. Three real sessions on disposable loopback storage, with no system changes.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-platform-browser-collaboration.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL URL with role and database creation privileges}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/review-sql.sh
run_review_sql_tests platform_browser_collaboration_tdd \
  platform_browser_collaboration::postgres_platform_collaboration_refuses_mismatched_provisioning_before_bind \
  platform_browser_collaboration::postgres_platform_collaboration_tls_rechecks_role_on_live_requests \
  platform_browser_collaboration::postgres_platform_collaboration_handoff_three_sessions \
  platform_browser_collaboration::files::postgres_platform_files_require_pinned_stores_before_bind \
  platform_browser_collaboration::files::postgres_platform_files_handoff_and_confirm_in_three_sessions
