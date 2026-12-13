#!/usr/bin/env bash
# Synthetic workers by default. --native adds disposable, loopback-only Rust checks.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--native" ) ]]; then
  echo "Usage: scripts/test-lan-panel.sh [--native]" >&2
  exit 64
fi
node scripts/tests/lanLanguages.test.mjs
node scripts/tests/lanPanel.test.mjs
node scripts/tests/lanPanelModel.test.mjs
node scripts/tests/lanPairCodec.test.mjs
node scripts/tests/lanPairPanel.test.mjs
gjs -m desktop/lan/tests/identity-preference.mjs
gjs -m desktop/lan/tests/transport.mjs
gjs -m desktop/lan/tests/pair-transport.mjs
export GTK_A11Y=none GDK_BACKEND=x11 GSK_RENDERER=cairo GSETTINGS_BACKEND=memory
display=(xvfb-run -a -s '-screen 0 1100x820x24 -nolisten tcp')
"${display[@]}" gjs -m desktop/lan/tests/window.mjs
"${display[@]}" gjs -m desktop/lan/tests/pair-window.mjs
"${display[@]}" gjs -m desktop/lan/tests/preference-window.mjs
if [[ "${1:-}" == "--native" ]]; then
  reduced=(setpriv --inh-caps=-all --ambient-caps=-all --no-new-privs)
  "${reduced[@]}" gjs -m desktop/lan/tests/worker.mjs
  "${reduced[@]}" gjs -m desktop/lan/tests/pair-transport-native.mjs
  "${display[@]}" "${reduced[@]}" gjs -m desktop/lan/tests/pair-loopback.mjs --restart
  "${display[@]}" "${reduced[@]}" gjs -m desktop/lan/tests/pair-local.mjs
fi
