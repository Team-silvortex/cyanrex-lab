#!/usr/bin/env bash
set -euo pipefail

# Synthetic selected-row decoding and attempt-time compatibility, not live-data repair/migration.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
if (( $# != 0 )); then
  printf '%s\n' 'This fixed regression runner does not accept arguments.' >&2
  exit 2
fi
learning_sql_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$learning_sql_repo_root"

for learning_sql_case in \
  'lib|services::learning_store::feedback::tests::sql_read_tests::postgres_learning_selected_corrupt_rows_fail_all_five_reads_without_fallback_or_latched_disable' \
  'lib|services::learning_store::feedback::tests::sql_read_tests::postgres_learning_revision_zero_and_valid_feedback_boundaries_remain_readable' \
  'lib|services::learning_store::feedback::tests::sql_read_tests::postgres_learning_sql_limits_and_owner_selection_never_filter_or_decode_outside_rows' \
  'lib|services::learning_store::feedback::tests::sql_read_tests::postgres_learning_attempt_timestamps_keep_legacy_sql_precision_and_native_return' \
  'module_boundaries_tdd|learning_decode_errors::postgres_learning_http_bad_attempt_times_fail_closed_and_recover_same_store' \
  'module_boundaries_tdd|learning_decode_errors::postgres_learning_http_bad_feedback_fail_closed_and_recover_same_store'; do
  IFS='|' read -r learning_sql_kind learning_sql_name <<< "$learning_sql_case"
  if [[ "$learning_sql_kind" == lib ]]; then
    learning_sql_target=(--lib)
  else
    learning_sql_target=(--test "$learning_sql_kind")
  fi
  cargo test --manifest-path engine/Cargo.toml --locked "${learning_sql_target[@]}" "$learning_sql_name" -- --ignored --list | grep -Fx "$learning_sql_name: test"
  cargo test --manifest-path engine/Cargo.toml --locked "${learning_sql_target[@]}" "$learning_sql_name" -- --ignored --exact --nocapture
done
