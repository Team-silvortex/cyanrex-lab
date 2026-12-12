#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-http.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/lib/review-sql.sh

review_http_tests=(
  flow::postgres_review_http_manual_approval
  flow::postgres_review_http_ordered_inputs
  flow::postgres_review_http_read_only_revocation
  flow::postgres_review_http_participants
  flow::postgres_review_http_exact_acceptance
  flow::postgres_review_http_changes_requested
  flow::postgres_review_http_unconfirmed_issue
  flow::postgres_review_http_admission
)
run_review_sql_tests session_review_http_tdd "${review_http_tests[@]}"
