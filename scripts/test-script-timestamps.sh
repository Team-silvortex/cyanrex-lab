#!/usr/bin/env bash
set -euo pipefail

# Synthetic legacy-row and fail-closed decode acceptance; never a live-data audit or migration.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
if (( $# != 0 )); then
  printf '%s\n' 'This fixed regression runner does not accept arguments.' >&2
  exit 2
fi
script_timestamps_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$script_timestamps_repo_root"

for script_timestamps_case in \
  script_timestamps::postgres_script_owned_timestamps_read_legacy_rows_and_keep_cold_owner_boundaries \
  script_timestamps::postgres_script_save_keeps_returned_nanos_and_cold_reload_sql_quantization \
  script_decode_errors::postgres_script_invalid_sql_times_fail_closed_without_panic_fallback_or_latched_disable; do
  cargo test --manifest-path engine/Cargo.toml --locked --test module_boundaries_tdd "$script_timestamps_case" -- --ignored --list | grep -Fx "$script_timestamps_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --test module_boundaries_tdd "$script_timestamps_case" -- --ignored --exact --nocapture
done
