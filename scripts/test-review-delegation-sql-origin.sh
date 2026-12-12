#!/usr/bin/env bash
set -euo pipefail

# Explicit synthetic PostgreSQL only; no application database or installed storage fallback.
if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-review-delegation-sql-origin.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
review_origin_repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$review_origin_repo_root"

for review_origin_pg_case in \
  behavior::postgres_review_sql_origins_install_reopen_and_preserve_immutable_mapping_for_both_task_versions \
  behavior::postgres_review_sql_origin_formats_refuse_mutual_adoption_without_rewriting_the_marker \
  behavior::postgres_review_sql_origins_distinguish_equivalent_resource_installations_in_one_workspace \
  behavior::postgres_review_sql_origin_absence_allows_only_empty_targets_and_revocation_survives_lost_resources \
  boundaries::postgres_review_sql_origins_denied_cluster_identity_permission_never_falls_back \
  boundaries::postgres_review_sql_origins_reserved_plan_collision_preserves_the_original_plan_and_ledger \
  drift::postgres_review_sql_origins_reject_wrong_database_identity_before_installation \
  drift::postgres_review_sql_origins_validate_resource_metadata_before_fresh_installation \
  drift::postgres_review_sql_origins_reject_changed_namespace_and_relation_owners \
  drift::postgres_review_sql_origins_reject_replaced_task_and_artifact_relations_with_identical_contents \
  drift::postgres_review_sql_origins_reject_recreated_resource_namespaces_without_adoption \
  drift::postgres_review_sql_origins_reject_scope_version_shape_and_rls_drift_before_issue \
  drift::postgres_review_sql_origin_frozen_payload_rejects_semantically_equivalent_noncanonical_bytes \
  faults::postgres_review_sql_origin_immediate_and_deferred_drift_roll_back_the_original_ledger \
  faults::postgres_review_sql_origin_mapping_cannot_be_rewritten_by_a_deferred_ledger_trigger \
  privileges::postgres_review_sql_origins_issue_with_metadata_only_privileges_and_keep_original_search_path \
  privileges::postgres_review_sql_origins_preserve_read_only_pool_policy_for_bound_writes; do
  cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_sql_origin_tdd \
    "$review_origin_pg_case" -- --ignored --list | grep -Fx "$review_origin_pg_case: test"
  cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_sql_origin_tdd \
    "$review_origin_pg_case" -- --ignored --exact --nocapture
done
