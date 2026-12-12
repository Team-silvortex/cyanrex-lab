#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-http.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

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
review_http_command=(cargo test --manifest-path engine/Cargo.toml --locked --test session_review_http_tdd)
# Check the full ignored inventory before any database-backed case can start.
inventory="$("${review_http_command[@]}" -- --ignored --list)"
listed="$(grep ': test$' <<< "$inventory" | LC_ALL=C sort)"
expected="$(printf '%s: test\n' "${review_http_tests[@]}" | LC_ALL=C sort)"
if [[ "$listed" != "$expected" ]]; then
  echo 'Unexpected Review HTTP test inventory' >&2
  exit 1
fi
for review_http_case in "${review_http_tests[@]}"; do
  "${review_http_command[@]}" "$review_http_case" -- --ignored --exact --nocapture
done
