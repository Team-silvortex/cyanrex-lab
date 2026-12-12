#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-platform-review-preflight.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL URL with role and database creation privileges}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

review_preflight_tests=(
  flow::postgres_platform_review_preflight_empty_and_text
  flow::postgres_platform_review_preflight_selectors
  flow::postgres_platform_review_preflight_participants
  flow::postgres_platform_review_preflight_ledger
  flow::postgres_platform_review_preflight_original_storage
  flow::postgres_platform_review_preflight_wire
  waits::postgres_platform_review_preflight_recheck
)
review_preflight_command=(cargo test --manifest-path engine/Cargo.toml --locked --test platform_review_preflight_tdd)
# Check the full ignored inventory before any database-backed case can start.
inventory="$("${review_preflight_command[@]}" -- --ignored --list)"
listed="$(grep ': test$' <<< "$inventory" | LC_ALL=C sort)"
expected="$(printf '%s: test\n' "${review_preflight_tests[@]}" | LC_ALL=C sort)"
if [[ "$listed" != "$expected" ]]; then
  echo 'Unexpected retained review preflight test inventory' >&2
  exit 1
fi
for review_preflight_case in "${review_preflight_tests[@]}"; do
  "${review_preflight_command[@]}" "$review_preflight_case" -- --ignored --exact --nocapture
done
