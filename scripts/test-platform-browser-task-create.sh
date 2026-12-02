#!/usr/bin/env bash
set -euo pipefail
# Explicit real plain host, natural dedicated Cookie and independently checked SQL creation.
: "${CYANREX_TEST_DATABASE_URL:?Set an explicit disposable PostgreSQL database URL}"
: "${CYANREX_PLAYWRIGHT_MODULE:?Set an explicit absolute Playwright module path}"
: "${CYANREX_CHROMIUM_PATH:?Set an explicit Chromium executable path}"
task_create_browser_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$task_create_browser_root"
task_create_browser_case=behavior::postgres_platform_browser_task_create_plain_empty_draft_reopen_and_revocation
cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_create_tdd "$task_create_browser_case" -- --ignored --list | grep -Fx "$task_create_browser_case: test"
cargo test --manifest-path engine/Cargo.toml --locked --test platform_browser_task_create_tdd "$task_create_browser_case" -- --ignored --exact
