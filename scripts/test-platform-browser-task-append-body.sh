#!/usr/bin/env bash
set -euo pipefail
# Exact real plain-host append cases; existing body grants and legacy selectors stay separate.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
append_body_browser_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$append_body_browser_root"
append_body_browser_cases=(
  behavior::postgres_platform_browser_task_append_body_plain_preserves_prefix_and_confirms_one_append
  behavior::postgres_platform_browser_task_append_body_plain_revoked_put_preserves_prefix_and_new_artifact
)
for append_body_browser_case in "${append_body_browser_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_append_body_tdd "$append_body_browser_case" -- --ignored --list | grep -Fx "$append_body_browser_case: test"
done
for append_body_browser_case in "${append_body_browser_cases[@]}"; do
  cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_append_body_tdd "$append_body_browser_case" -- --ignored --exact
done
