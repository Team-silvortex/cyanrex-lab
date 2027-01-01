#!/usr/bin/env bash
# Sourced from the repository root. Local invocations keep Cargo's normal build
# checks. Only the CI job that indexed its own locked build runs libtest directly.
run_ignored_test() (
  if [[ -z "${CYANREX_CI_TEST_INDEX+x}" ]]; then
    cargo test --manifest-path engine/Cargo.toml "$@"
    return
  fi

  local index="${CYANREX_CI_TEST_INDEX:?Missing CI test index}" key name entry hash debug
  local filter="" package="$PWD/engine" directory
  [[ "${1:-}" == --locked ]] || return 2
  case "${2:-}" in
    --lib) key=lib; name=cyanrex_engine; shift 2 ;;
    --test)
      [[ "${3:-}" =~ ^[a-zA-Z0-9_]+$ ]] || return 2
      key="test-$3"; name="$3"; shift 3 ;;
    *) return 2 ;;
  esac

  # Only the whole ignored inventory may omit a name. Each exact selection
  # still has its own process, in the package directory, with its original flags.
  if [[ "${1:-}" != -- ]]; then
    [[ "${1:-}" =~ ^[a-zA-Z0-9_:]+$ ]] || return 2
    filter="$1"
    shift
  fi
  [[ "${1:-}" == -- && "${2:-}" == --ignored ]] || return 2
  shift
  case "${2:-}" in
    --list) [[ $# == 2 ]] || return 2 ;;
    --exact)
      [[ -n "$filter" && ( $# == 2 || ( $# == 3 && "$3" == --nocapture ) ) ]] || return 2 ;;
    *) return 2 ;;
  esac

  debug="${CARGO_TARGET_DIR:-engine/target}/debug"
  [[ "$debug" == /* ]] || debug="$PWD/$debug"
  IFS= read -r entry < "$index/$key" || entry=
  hash="${entry##*-}"
  directory="$debug/${entry%/*}"
  # Only accept the exact Cargo layout recorded by index-rust-ci-tests.mjs.
  # Recheck the physical directory in this subshell before returning to the package.
  if [[ ! "$hash" =~ ^[0-9a-f]+$ ||
        ( "$entry" != "deps/$name-$hash" && "$entry" != "build/cyanrex-engine/$hash/out/$name-$hash" ) ||
        ! -f "$debug/$entry" || ! -x "$debug/$entry" || -L "$debug/$entry" ]] ||
      ! cd -P -- "$directory" || [[ "$PWD" != "$directory" ]]; then
    printf 'Missing or invalid CI test executable for %s\n' "$key" >&2
    return 1
  fi
  cd -- "$package" || return 1
  exec "$debug/$entry" ${filter:+"$filter"} "$@"
)
