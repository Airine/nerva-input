#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

"$ROOT_DIR/scripts/diagnose-best-input-ime.sh"

pkill -x TextInputMenuAgent >/dev/null 2>&1 || true
pkill -x TextInputSwitcher >/dev/null 2>&1 || true
pkill -x keyboardservicesd >/dev/null 2>&1 || true

sleep 1

set +e
"$ROOT_DIR/scripts/diagnose-best-input-ime.sh" --probe-select
probe_status=$?
set -e
if [[ "$probe_status" -eq 0 ]]; then
  echo "Best Input can be selected in this login session."
  exit 0
fi

echo "Best Input is registered and enabled, but macOS still rejected TISSelectInputSource." >&2
echo "Current TIS state after refresh:" >&2
"$ROOT_DIR/scripts/diagnose-best-input-ime.sh" | grep -E 'parentTisEnabled|parentTisSelectable|visibleTisEnabled|visibleTisSelectable|visibleTisBundleID|visibleTisLanguages|visibleTisASCIICapable|visibleTisEnableCapable|AppleEnabledInputSources' >&2 || true
echo "This is not an Input Monitoring requirement; BestInputIME receives raw input through InputMethodKit while the target app keeps focus." >&2
echo "Run this again after logging out/in or rebooting: ./scripts/diagnose-best-input-ime.sh --probe-select" >&2
exit "$probe_status"
