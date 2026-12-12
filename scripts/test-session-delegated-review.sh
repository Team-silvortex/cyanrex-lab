#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" -ne 0 ]]; then
  echo 'Usage: bash scripts/test-session-delegated-review.sh' >&2
  exit 2
fi
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

review_tests=(
  behavior::postgres_review_manual_approval_is_not_acceptance
  behavior::postgres_review_historical_inputs_and_human_verdict
  behavior::postgres_review_read_only_and_foreign_access
  behavior::postgres_review_stale_or_revoked_opinions
  authority::postgres_review_owner_offline_then_retired
  authority::postgres_review_reviewer_session_and_membership
  resources::postgres_review_missing_or_substituted_bytes
  resources::postgres_review_corrupt_or_copied_opinion
  resources::postgres_review_read_only_skips_unshared_opinion_resources
  faults::postgres_review_exact_invitation_delta_on_issue
  faults::postgres_review_immediate_comment_substitution
  faults::postgres_review_deferred_other_opinion
  faults::postgres_review_deferred_owner_membership
  faults::postgres_review_deferred_same_revision_manifest
  waits::postgres_review_queued_behind_revocation
  waits::postgres_review_concurrent_submissions
  waits::postgres_review_session_expires_after_write
  waits::postgres_review_delegation_expires_after_write
)
review_command=(cargo test --manifest-path engine/Cargo.toml --locked --test session_delegated_review_tdd)
# Verify the full compiled inventory before the first case touches the database.
review_inventory="$("${review_command[@]}" -- --ignored --list)"
if [[ "$(grep -c ': test$' <<< "$review_inventory")" -ne "${#review_tests[@]}" ]]; then
  echo "Unexpected delegated Review test count" >&2
  exit 1
fi
for review_case in "${review_tests[@]}"; do
  grep -Fx "$review_case: test" <<< "$review_inventory"
done
for review_case in "${review_tests[@]}"; do
  "${review_command[@]}" "$review_case" -- --ignored --exact --nocapture
done
