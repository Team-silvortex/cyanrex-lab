#!/usr/bin/env bash
set -euo pipefail

# Owned codec protocol checks only; never an implicit migration or application database lookup.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
if (( $# != 0 )); then
  printf '%s\n' 'This fixed regression runner does not accept arguments.' >&2
  exit 2
fi
utc_timestamp_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$utc_timestamp_repo_root"

for utc_timestamp_pg_case in \
  protocol::postgres_owned_timestamp_binary_roundtrips_finite_boundaries_and_nullable_arrays \
  protocol::postgres_owned_timestamp_rejects_invalid_binary_values_without_panicking_or_mutation \
  protocol::postgres_owned_timestamp_text_protocol_keeps_existing_normal_iso_output_contract; do
  cargo test --manifest-path engine/Cargo.toml --locked --test utc_timestamp_postgres_tdd "$utc_timestamp_pg_case" -- --ignored --list | grep -Fx "$utc_timestamp_pg_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --test utc_timestamp_postgres_tdd "$utc_timestamp_pg_case" -- --ignored --exact --nocapture
done
