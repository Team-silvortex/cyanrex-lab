#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="all"
SKIP_NPM_INSTALL=0
RUN_SECURITY_AUDIT=0
COMPACT=0

print_help() {
  cat <<'EOF'
Usage: ./scripts/quality-gate.sh [mode] [--security] [--no-npm-install] [--compact]

Runs project quality checks used before commit/CI. Every mode starts with file-length, version,
course-document, and OpenAPI drift, Runner Agent tooling, and distribution tooling checks.

Modes:
  (default)      Run common preflight, backend, frontend, and SDK checks.
  --backend-only Run common preflight and backend checks.
  --frontend-only Run common preflight and frontend checks.
  --sdk-only    Run common preflight and JavaScript SDK checks.
  --format-only  Run common preflight and Rust formatting check.
  --security     Add the security audit to the default full checks.
  --security-only Run common preflight and the security audit.
  --permissions-only Run common preflight and permission regressions (backend route_tdd + frontend permission tests).

Flags:
  --no-npm-install Skip npm install steps in frontend and SDK checks.
  --compact        Reduce local Rust test output size. Defaults to two build jobs,
                   no incremental compilation or debug info, and stripped symbols.
                   Backtraces may lack function names and line numbers.
                   Explicit Cargo environment settings take precedence.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --backend-only)
      MODE="backend"
      ;;
    --frontend-only)
      MODE="frontend"
      ;;
    --sdk-only)
      MODE="sdk"
      ;;
    --format-only)
      MODE="format-only"
      ;;
    --security)
      RUN_SECURITY_AUDIT=1
      ;;
    --security-only)
      MODE="security-only"
      ;;
    --permissions-only)
      MODE="permissions"
      ;;
    --no-npm-install)
      SKIP_NPM_INSTALL=1
      ;;
    --compact)
      COMPACT=1
      ;;
    -h|--help)
      print_help
      exit 0
      ;;
    *)
      echo "Unknown argument: $1"
      print_help
      exit 1
      ;;
  esac
  shift
done

run_file_length_check() {
  "$PROJECT_ROOT/scripts/check-file-lengths.sh"
}

run_version_sync_check() {
  "$PROJECT_ROOT/scripts/check-version-sync.sh"
}

run_course_docs_check() {
  node "$PROJECT_ROOT/frontend/scripts/sync-course-docs.mjs" --check
}

run_openapi_contract_checks() {
  node "$PROJECT_ROOT/scripts/generate-openapi.mjs" --check
  node "$PROJECT_ROOT/scripts/openapi-contract.mjs"
  node "$PROJECT_ROOT/scripts/api-compatibility.mjs"
  node "$PROJECT_ROOT/scripts/generate-sdk-types.mjs" --check
  node "$PROJECT_ROOT/scripts/generate-sdk-operations.mjs" --check
  node "$PROJECT_ROOT/scripts/generate-agent-tools.mjs" --check
  node "$PROJECT_ROOT/scripts/sdk-surface-compatibility.mjs"
  node --test "$PROJECT_ROOT"/scripts/tests/*.test.mjs
}

run_runner_agent_tool_checks() {
  "$PROJECT_ROOT/scripts/test-runner-agent-tools.sh"
}

run_distribution_tool_checks() {
  "$PROJECT_ROOT/scripts/test-distribution-tools.sh"
  "$PROJECT_ROOT/scripts/test-live-kernel-smoke.sh"
  "$PROJECT_ROOT/scripts/test-release-candidate.sh"
}

configure_test_build() {
  if [[ "$COMPACT" == "1" ]]; then
    export CARGO_PROFILE_DEV_DEBUG="${CARGO_PROFILE_DEV_DEBUG-0}"
    export CARGO_PROFILE_TEST_DEBUG="${CARGO_PROFILE_TEST_DEBUG-0}"
    export CARGO_PROFILE_DEV_STRIP="${CARGO_PROFILE_DEV_STRIP-symbols}"
    export CARGO_PROFILE_TEST_STRIP="${CARGO_PROFILE_TEST_STRIP-symbols}"
    export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS-2}"
    export CARGO_INCREMENTAL="${CARGO_INCREMENTAL-0}"
  fi
}

# Keep the test environment local to each backend check.
run_backend_checks() {
  cargo fmt --manifest-path "$PROJECT_ROOT/engine/Cargo.toml" -- --check
  (
    configure_test_build
    cargo test --manifest-path "$PROJECT_ROOT/engine/Cargo.toml" --locked
  )
  if [[ -z "${CARGO_TARGET_DIR:-}" ]]; then
    node "$PROJECT_ROOT/scripts/inspect-test-builds.mjs" --if-multiple
  fi
}

run_security_check() {
  "$PROJECT_ROOT/scripts/check-security-audit.sh"
}

run_frontend_checks() {
  run_frontend_dependencies

  npm --prefix "$PROJECT_ROOT/frontend" run build
  (cd "$PROJECT_ROOT/frontend" && npx --yes tsc --noEmit)
  npm --prefix "$PROJECT_ROOT/frontend" run test:private-request
  npm --prefix "$PROJECT_ROOT/frontend" run test:ai-agents
  npm --prefix "$PROJECT_ROOT/frontend" run test:performance-hotspots
  npm --prefix "$PROJECT_ROOT/frontend" run test:performance-metrics
  npm --prefix "$PROJECT_ROOT/frontend" run test:event-stream
  npm --prefix "$PROJECT_ROOT/frontend" run test:event-page
  npm --prefix "$PROJECT_ROOT/frontend" run test:settings
  npm --prefix "$PROJECT_ROOT/frontend" run test:runner-inventory
  npm --prefix "$PROJECT_ROOT/frontend" run test:compiler-check
  npm --prefix "$PROJECT_ROOT/frontend" run test:documents
  npm --prefix "$PROJECT_ROOT/frontend" run test:semantic-completion
  npm --prefix "$PROJECT_ROOT/frontend" run test:editor-languages
  npm --prefix "$PROJECT_ROOT/frontend" run test:task-content-save
  npm --prefix "$PROJECT_ROOT/frontend" run test:runtime-request
  npm --prefix "$PROJECT_ROOT/frontend" run test:security-headers
  npm --prefix "$PROJECT_ROOT/frontend" run test:tooling
  npm --prefix "$PROJECT_ROOT/frontend" run test:ui-permissions
  node "$PROJECT_ROOT/scripts/check-npm-audit.mjs" "$PROJECT_ROOT/frontend"
}

run_frontend_dependencies() {
  if [[ "$SKIP_NPM_INSTALL" == "1" ]]; then
    echo "Skipping npm install for frontend checks."
  else
    npm ci --prefix "$PROJECT_ROOT/frontend"
  fi
}

run_sdk_checks() {
  if [[ "$SKIP_NPM_INSTALL" == "1" ]]; then
    echo "Skipping npm install for SDK checks."
  else
    npm ci --prefix "$PROJECT_ROOT/sdk-js"
  fi
  npm --prefix "$PROJECT_ROOT/sdk-js" run check
  node "$PROJECT_ROOT/scripts/check-npm-audit.mjs" "$PROJECT_ROOT/sdk-js"
}

run_format_only() {
  cargo fmt --manifest-path "$PROJECT_ROOT/engine/Cargo.toml" -- --check
}

run_permissions_backend_check() (
  configure_test_build
  cargo test --manifest-path "$PROJECT_ROOT/engine/Cargo.toml" --test routes_tdd -- --nocapture
)

run_permissions_frontend_check() {
  run_frontend_dependencies
  npm --prefix "$PROJECT_ROOT/frontend" run test:ui-permissions
}

run_permissions_checks() {
  run_permissions_backend_check
  run_permissions_frontend_check
}

run_file_length_check
run_version_sync_check
run_course_docs_check
run_openapi_contract_checks
run_runner_agent_tool_checks
run_distribution_tool_checks

case "$MODE" in
  backend)
    run_backend_checks
    ;;
  security-only)
    run_security_check
    ;;
  frontend)
    run_frontend_checks
    ;;
  sdk)
    run_sdk_checks
    ;;
  permissions)
    run_permissions_checks
    ;;
  format-only)
    run_format_only
    ;;
  all)
    if [[ "$RUN_SECURITY_AUDIT" == "1" ]]; then
      run_security_check
    fi
    run_backend_checks
    run_frontend_checks
    run_sdk_checks
    ;;
esac
