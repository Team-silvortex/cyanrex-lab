#!/usr/bin/env bash
set -euo pipefail

# Synthetic disposable PostgreSQL only. No application database fallback or live installation.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-review-delegation-store.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
review_ledger_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$review_ledger_repo_root"

for review_ledger_pg_case in \
  behavior::postgres_review_delegation_empty_payload_history_reopens_and_revokes_once \
  behavior::postgres_review_delegation_exact_32_targets_owner_account_filters_and_quota_retain_history \
  records::postgres_review_delegation_filters_foreign_corrupt_payload_before_decode \
  records::postgres_review_delegation_selected_head_scalar_payload_and_history_must_agree \
  records::postgres_review_delegation_unowned_orphan_history_is_hidden_but_blocks_authorized_writes \
  records::postgres_review_delegation_noncanonical_payload_and_revoked_chain_are_rejected \
  records::postgres_review_delegation_revision_order_allows_coherent_backward_clock_observations \
  schema::postgres_review_delegation_fresh_install_does_not_adopt_partial_schema \
  schema::postgres_review_delegation_schema_scope_incarnation_limits_and_oid_shape_are_pinned \
  schema::postgres_review_delegation_raw_search_path_and_replaced_relations_fail_without_adoption \
  schema::postgres_review_delegation_configured_read_only_pool_is_not_upgraded_for_writes \
  faults::postgres_review_delegation_suppression_and_tamper_roll_back_exact_ledger \
  faults::postgres_review_delegation_deferred_failures_and_foreign_delta_roll_back_exactly \
  faults::postgres_review_delegation_physical_namespace_replacement_after_write_is_not_adopted \
  faults::postgres_review_delegation_write_restores_sync_commit_before_deferred_confirmation \
  faults::postgres_review_delegation_valid_foreign_policy_delta_is_rejected_before_commit \
  concurrency::postgres_review_delegation_concurrent_duplicate_issue_and_revoke_have_one_cas_winner \
  concurrency::postgres_review_delegation_concurrent_quota_has_no_eviction_or_overflow \
  concurrency::postgres_review_delegation_queued_writer_observes_fresh_retained_quota_after_real_wait \
  concurrency::postgres_review_delegation_canceled_deferred_wait_rolls_back_pending_mutation; do
  cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_store_tdd \
    "$review_ledger_pg_case" -- --ignored --list | grep -Fx "$review_ledger_pg_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_store_tdd \
    "$review_ledger_pg_case" -- --ignored --exact --nocapture
done

# Borrowed writers must reject stale snapshots without changing caller transaction settings.
review_ledger_context_case='services::review_delegation_store::writer_context_tests::postgres_review_delegation_borrowed_writers_reject_snapshot_isolation_without_coercion'
cargo test --manifest-path engine/Cargo.toml --locked --lib \
  "$review_ledger_context_case" -- --ignored --list | grep -Fx "$review_ledger_context_case: test"
cargo test --manifest-path engine/Cargo.toml --locked --lib \
  "$review_ledger_context_case" -- --ignored --exact --nocapture
