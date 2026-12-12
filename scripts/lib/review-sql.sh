#!/usr/bin/env bash
# Sourced by the review runners after their disposable database and argument checks.
run_review_sql_tests() {
  local target="$1" inventory listed expected test_name
  shift
  local -a command=(cargo test --manifest-path engine/Cargo.toml --locked --test "$target")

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
