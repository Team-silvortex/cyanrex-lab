#!/usr/bin/env bash
set -euo pipefail
# Exact real plain-host cases. Existing body fixture grants are reused unchanged.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
first_body_browser_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$first_body_browser_root"
first_body_browser_cases=(
  behavior::postgres_platform_browser_task_first_body_plain_confirms_artifact_then_empty_task_replacement
  behavior::postgres_platform_browser_task_first_body_plain_revoked_put_retains_artifact_and_empty_task
  delivery::postgres_platform_browser_task_delivery_checks_original_after_lost_reply
)
for first_body_browser_case in "${first_body_browser_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_first_body_tdd "$first_body_browser_case" -- --ignored --list | grep -Fx "$first_body_browser_case: test"
done
for first_body_browser_case in "${first_body_browser_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_first_body_tdd "$first_body_browser_case" -- --ignored --exact
done
