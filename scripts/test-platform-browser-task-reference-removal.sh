#!/usr/bin/env bash
set -euo pipefail
# Natural Cookie login and original metadata-only grants; never install, retry or delete Artifacts.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
reference_removal_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$reference_removal_root"
reference_removal_cases=(
  behavior::postgres_platform_browser_task_reference_removal_plain_middle_and_only_preserve_artifacts
  behavior::postgres_platform_browser_task_reference_removal_plain_revoked_session_preserves_task_and_artifacts
)
for reference_removal_case in "${reference_removal_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_reference_removal_tdd "$reference_removal_case" -- --ignored --list | grep -Fx "$reference_removal_case: test"
done
for reference_removal_case in "${reference_removal_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_reference_removal_tdd "$reference_removal_case" -- --ignored --exact
done
