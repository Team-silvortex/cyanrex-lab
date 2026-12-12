#!/usr/bin/env bash
# Real GTK controls on an isolated display, synthetic worker and local pipes only.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
node scripts/tests/lanPanel.test.mjs
node scripts/tests/lanPanelModel.test.mjs
gjs -m desktop/lan/tests/transport.mjs
export GTK_A11Y=none GDK_BACKEND=x11 GSK_RENDERER=cairo GSETTINGS_BACKEND=memory
xvfb-run -a -s '-screen 0 1100x820x24 -nolisten tcp' gjs -m desktop/lan/tests/window.mjs
