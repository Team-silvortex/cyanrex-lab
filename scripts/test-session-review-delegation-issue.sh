#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-review-delegation-issue.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

issue_tests=(
  behavior::postgres_issue_role_free_empty_and_pinned_work
  behavior::postgres_issue_manual_task_without_artifacts
  behavior::postgres_issue_rejects_invalid_claims_and_expiry
  behavior::postgres_issue_revoke_after_reviewer_and_resource_loss
  behavior::postgres_issue_concurrent_same_id
  origination::postgres_issue_isolates_untrusted_ledger_and_copied_rows
  origination::postgres_issue_pins_delegated_review_schema
  origination::postgres_issue_pins_task_acceptance_schema
  origination::postgres_issue_rejects_replaced_source
  origination::postgres_issue_rejects_reopened_replacement_root
  faults::postgres_issue_deferred_reviewer_change_rolls_back
  faults::postgres_issue_deferred_same_revision_change_rolls_back
  faults::postgres_issue_deferred_foreign_deletion_rolls_back
  waits::postgres_issue_window_expires_while_blocked
)
issue_command=(cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_issue_tdd)
# Verify the full compiled inventory before the first case touches the database.
issue_inventory="$("${issue_command[@]}" -- --ignored --list)"
if [[ "$(grep -c ': test$' <<< "$issue_inventory")" -ne "${#issue_tests[@]}" ]]; then
  echo "Unexpected Session review delegation issuance test count" >&2
  exit 1
fi
for issue_case in "${issue_tests[@]}"; do
  grep -Fx "$issue_case: test" <<< "$issue_inventory"
done
for issue_case in "${issue_tests[@]}"; do
  "${issue_command[@]}" "$issue_case" -- --ignored --exact --nocapture
done
