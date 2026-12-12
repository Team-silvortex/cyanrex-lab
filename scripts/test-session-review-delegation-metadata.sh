#!/usr/bin/env bash
set -euo pipefail

# Explicit disposable PostgreSQL only; no application database or storage fallback.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-delegation-metadata.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
review_metadata_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$review_metadata_repo_root"

for review_metadata_pg_case in \
  behavior::postgres_session_review_metadata_role_free_owner_reads_expired_trusted_metadata \
  behavior::postgres_session_review_metadata_owner_revoke_cas_preserves_exact_history \
  behavior::postgres_session_review_metadata_reviewer_manager_and_missing_are_indistinguishable \
  behavior::postgres_session_review_metadata_foreign_corrupt_body_is_filtered_before_decode \
  behavior::postgres_session_review_metadata_requires_both_owner_principal_and_account_generation \
  boundaries::postgres_session_review_metadata_rejects_schema_one_without_adoption \
  boundaries::postgres_session_review_metadata_revoke_survives_missing_resources_and_retired_reviewer \
  boundaries::postgres_session_review_metadata_rejects_wrong_source_authority_and_source_namespace \
  boundaries::postgres_session_review_metadata_does_not_override_read_only_source \
  boundaries::postgres_session_review_metadata_frozen_origin_payload_drift_is_not_rebound \
  lifecycle::postgres_session_review_metadata_rechecks_current_owner_session_human_membership_and_audits \
  lifecycle::postgres_session_review_metadata_recreated_username_cannot_adopt_old_owner_record \
  faults::postgres_session_review_metadata_deferred_source_fault_rolls_back \
  faults::postgres_session_review_metadata_deferred_membership_fault_rolls_back \
  faults::postgres_session_review_metadata_deferred_foreign_ledger_fault_rolls_back \
  waits::postgres_session_review_metadata_wait_rechecks_fresh_session_expiry; do
  cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_metadata_tdd \
    "$review_metadata_pg_case" -- --ignored --list | grep -Fx "$review_metadata_pg_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_metadata_tdd \
    "$review_metadata_pg_case" -- --ignored --exact --nocapture
done

for review_metadata_lib_case in \
  services::review_delegation_store::read_context_tests::postgres_review_delegation_borrowed_read_fences_exact_owner_without_resource_lookup \
  services::review_delegation_store::read_context_tests::postgres_review_delegation_borrowed_read_rejects_stale_snapshots_and_unbound_store \
  services::review_delegation_store::read_context_tests::postgres_review_delegation_borrowed_read_retains_original_selected_and_absence; do
  cargo test --manifest-path engine/Cargo.toml --locked --lib \
    "$review_metadata_lib_case" -- --ignored --list | grep -Fx "$review_metadata_lib_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --lib \
    "$review_metadata_lib_case" -- --ignored --exact --nocapture
done
