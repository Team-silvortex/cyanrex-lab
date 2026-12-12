#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-task-acceptance.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

acceptance_tests=(
  behavior::postgres_accept_manual_task_and_one_receipt
  behavior::postgres_accept_exact_content_and_pins
  behavior::postgres_accept_manifest_changes_before_decision
  behavior::postgres_accept_exact_request_coordinates
  behavior::postgres_accept_only_approved_and_invited
  behavior::postgres_accept_new_revision_preserves_history
  behavior::postgres_accept_cancelled_task
  authority::postgres_accept_owner_only_and_membership
  authority::postgres_accept_revoked_preserves_history
  resources::postgres_accept_missing_content
  resources::postgres_accept_inconsistent_record
  faults::postgres_accept_immediate_binding_change
  faults::postgres_accept_deferred_other_acceptance
  faults::postgres_accept_deferred_opinion_change
  faults::postgres_accept_deferred_reviewer_membership
  waits::postgres_accept_concurrent_invitations
  waits::postgres_accept_queued_behind_revocation
  waits::postgres_accept_expiry_after_write
)
acceptance_command=(cargo test --manifest-path engine/Cargo.toml --locked --test session_task_acceptance_tdd)
# Compare exact names in both directions before touching the test database.
inventory="$("${acceptance_command[@]}" -- --ignored --list)"
listed="$(grep ': test$' <<< "$inventory" | LC_ALL=C sort)"
expected="$(printf '%s: test\n' "${acceptance_tests[@]}" | LC_ALL=C sort)"
if [[ "$listed" != "$expected" ]]; then
  echo 'Unexpected Task acceptance test inventory' >&2
  exit 1
fi
for acceptance_case in "${acceptance_tests[@]}"; do
  "${acceptance_command[@]}" "$acceptance_case" -- --ignored --exact --nocapture
done
