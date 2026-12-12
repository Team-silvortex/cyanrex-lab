#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-delegation-read.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/review-sql.sh

read_tests=(
  behavior::postgres_read_manual_task_only
  behavior::postgres_read_exact_manifest_and_historical_inputs
  behavior::postgres_read_exact_catalog_only
  behavior::postgres_read_binary_inputs_in_original_order
  behavior::postgres_read_requires_selected_reviewer_and_active_revision
  behavior::postgres_read_stale_task_is_hidden
  authority::postgres_read_owner_logout_then_retirement
  authority::postgres_read_reviewer_session_and_membership
  authority::postgres_read_foreign_corrupt_record_is_filtered
  resources::postgres_read_missing_or_replaced_bytes
  resources::postgres_read_replaced_root_even_for_empty_task
  waits::postgres_read_waits_for_revocation
  waits::postgres_read_holds_authority_through_content_wait
  waits::postgres_read_expires_during_task_wait
  waits::postgres_read_session_expires_during_artifact_wait
)
run_review_sql_tests session_review_delegation_read_tdd "${read_tests[@]}"
