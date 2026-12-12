#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-platform-review-preflight.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL URL with role and database creation privileges}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/review-sql.sh

review_preflight_tests=(
  flow::postgres_platform_review_preflight_empty_and_text
  flow::postgres_platform_review_preflight_selectors
  flow::postgres_platform_review_preflight_participants
  flow::postgres_platform_review_preflight_ledger
  flow::postgres_platform_review_preflight_original_storage
  flow::postgres_platform_review_preflight_wire
  waits::postgres_platform_review_preflight_recheck
  workflow::postgres_platform_review_workflow_approval
  workflow::postgres_platform_review_workflow_read_only
  workflow::postgres_platform_review_workflow_binding
  workflow::postgres_platform_review_workflow_capacity
  inbox::postgres_platform_review_inbox_pages
  inbox::postgres_platform_review_inbox_visibility
  inbox::postgres_platform_review_inbox_wire
  inbox::postgres_platform_review_inbox_recheck
  outbox::postgres_platform_review_outbox_decisions
  outbox::postgres_platform_review_outbox_wire
  roster::postgres_platform_review_roster_decisions
  roster::postgres_platform_review_roster_visibility
  roster::postgres_platform_review_roster_wire
)
run_review_sql_tests platform_review_preflight_tdd "${review_preflight_tests[@]}"
