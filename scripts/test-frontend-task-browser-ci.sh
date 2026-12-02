#!/usr/bin/env bash
set -euo pipefail
# Uses an already built frontend. No production install, account or trust changes.
frontend_browser_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$frontend_browser_root/scripts/frontend-task-browser-ci.mjs"
