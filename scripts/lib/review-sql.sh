#!/usr/bin/env bash
# Sourced by the review runners after their disposable database and argument checks.
source scripts/lib/ignored-tests.sh

run_review_sql_tests() {
  local target="$1" inventory listed expected test_name
  shift
  local -a command=(run_ignored_test --locked --test "$target")
  # The browser bootstrap builds normal binaries and can use a different profile.
  if [[ "$target" == platform_browser_collaboration_tdd || "$target" == platform_review_browser_tdd ]]; then
    command=(cargo test --manifest-path engine/Cargo.toml --locked --test "$target")
  fi

  # This extra sample hashes each GiB twice in the same browser phase. Keep the
  # deadlines and debug checks and optimize only the digest implementation.
  if [[ "$target" == platform_browser_collaboration_tdd && "${CYANREX_TEST_GIB_HANDOFF:-}" =~ ^(1|4)$ ]]; then
    command+=(--config profile.test.package.sha2.opt-level=3)
  fi

  # Compare the complete ignored inventory before any case touches the database.
  inventory="$("${command[@]}" -- --ignored --list)"
  listed="$(sed -n '/: test$/p' <<< "$inventory" | LC_ALL=C sort)"
  expected="$(printf '%s: test\n' "$@" | LC_ALL=C sort)"
  if [[ "$listed" != "$expected" ]]; then
    printf 'Unexpected ignored test inventory for %s\n' "$target" >&2
    return 1
  fi
  for test_name in "$@"; do
    "${command[@]}" "$test_name" -- --ignored --exact --nocapture
  done
}
