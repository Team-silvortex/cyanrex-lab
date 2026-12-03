#!/usr/bin/env bash
set -euo pipefail

# Synthetic feedback TIMESTAMPTZ compatibility only; no application database or clock override.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
if (( $# != 0 )); then
  printf '%s\n' 'This fixed regression runner does not accept arguments.' >&2
  exit 2
fi
feedback_time_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$feedback_time_repo_root"

for feedback_time_case in \
  'services::learning_store::feedback::tests::feedback_timestamp_tests::postgres_feedback_legacy_timestamps_keep_typed_sql_precision_and_owner_reads' \
  'services::learning_store::feedback::tests::feedback_timestamp_tests::postgres_feedback_sql_save_keeps_cas_native_return_and_cold_microseconds' \
  'services::learning_store::feedback::tests::feedback_timestamp_tests::postgres_feedback_owned_sql_codec_matches_old_negative_epoch_quantization'; do
  cargo test --manifest-path engine/Cargo.toml --locked --lib "$feedback_time_case" -- --ignored --list | grep -Fx "$feedback_time_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --lib "$feedback_time_case" -- --ignored --exact --nocapture
done
