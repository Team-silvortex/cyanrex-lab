#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-delegation-preflight.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

preflight_tests=(
  behavior::postgres_preflight_role_free_empty_and_text
  behavior::postgres_preflight_generic_empty_and_binary
  behavior::postgres_preflight_catalog_definition_pins
  behavior::postgres_preflight_version_order_and_digest
  authority::postgres_preflight_exact_owner_and_private_task
  authority::postgres_preflight_reviewer_identity_and_membership
  authority::postgres_preflight_configured_policy_and_window
  authority::postgres_preflight_expiry_during_task_wait
  authority::postgres_preflight_session_expiry_during_artifact_wait
  resources::postgres_preflight_frozen_sql_origins
  resources::postgres_preflight_original_root_even_without_payload
  resources::postgres_preflight_exact_historical_bytes
  resources::postgres_preflight_foreign_artifact
)
preflight_command=(cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_preflight_tdd)
# Check every compiled name before the first case can touch the disposable database.
preflight_inventory="$("${preflight_command[@]}" -- --ignored --list)"
for preflight_case in "${preflight_tests[@]}"; do
  grep -Fx "$preflight_case: test" <<< "$preflight_inventory"
done
for preflight_case in "${preflight_tests[@]}"; do
  "${preflight_command[@]}" "$preflight_case" -- --ignored --exact --nocapture
done
