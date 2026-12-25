#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Installing native Flow Bar companion and Best Input IME..."
"$ROOT_DIR/scripts/install-flow-companion-app.sh" >/dev/null
"$ROOT_DIR/scripts/install-best-input-ime.sh" >/dev/null

echo
echo "Checking Companion LaunchServices registration..."
swift - <<'SWIFT'
import AppKit
import Foundation

let bundleIdentifier = "com.bestinput.companion"
guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleIdentifier) else {
    fputs("BestInputCompanion is installed but LaunchServices cannot resolve com.bestinput.companion.\n", stderr)
    fputs("Run ./scripts/install-flow-companion-app.sh, then retry this gate.\n", stderr)
    exit(4)
}

print("companionBundleID=\(bundleIdentifier)")
print("companionLaunchServicesURL=\(url.path)")
SWIFT

ENGINE_BASE_URL="${BEST_INPUT_ENGINE_URL:-http://127.0.0.1:8765}"

echo
echo "Checking candidate engine..."
if ! curl --noproxy '*' -fsS "$ENGINE_BASE_URL/health" >/dev/null; then
  cat >&2 <<EOF

Best Input engine is not reachable at $ENGINE_BASE_URL.

Start it before running the native IME e2e gate:
  python -m best_input_method serve
EOF
  exit 5
fi

DECODE_RESPONSE="$(
  curl -fsS -X POST "$ENGINE_BASE_URL/decode" \
    --noproxy '*' \
    -H 'Content-Type: application/json' \
    -d '{"raw":"wozaixie code review"}'
)"

if [[ "$DECODE_RESPONSE" != *"我在写 code review"* ]]; then
  cat >&2 <<EOF

Best Input engine responded, but the acceptance decode was not present.

Expected candidate:
  我在写 code review

Raw response:
$DECODE_RESPONSE
EOF
  exit 6
fi

echo "engineURL=$ENGINE_BASE_URL"
echo "engineDecodeContains=我在写 code review"

echo
echo "Checking installed IME state..."
"$ROOT_DIR/scripts/diagnose-best-input-ime.sh"

echo
echo "Checking whether this login session can switch to Best Input..."
if ! "$ROOT_DIR/scripts/diagnose-best-input-ime.sh" --probe-select; then
  echo
  echo "Current TIS state after failed probe:"
  "$ROOT_DIR/scripts/diagnose-best-input-ime.sh" | grep -E 'parentTisEnabled|parentTisSelectable|visibleTisEnabled|visibleTisSelectable|AppleEnabledInputSources' >&2 || true

  cat >&2 <<'EOF'

Best Input is installed, signed, registered, and enabled, but macOS rejected
TISSelectInputSource in this login session.

This is not an Input Monitoring requirement. The production path keeps focus in
the target app through BestInputIME; Flow Bar must remain a non-activating
candidate display with requiresInputFocus=false.

If parentTisEnabled=false while visibleTisEnabled=true, macOS has registered the
visible input mode but has not activated the parent input method in the current
login session.

Confirm Best Input in System Settings -> Keyboard -> Input Sources, then log out
and back in or reboot before running this script again.
EOF
  exit 3
fi

cat <<'EOF'

Native IME e2e gate passed. Continue with real-app acceptance:

1. In TextEdit:
   - focus an editable document
   - switch input source to Best Input
   - type: wozaixie code review
   - confirm Flow Bar appears without taking focus
   - press Enter and verify the focused document receives: 我在写 code review

2. In Chrome:
   - focus a text field
   - keep input source on Best Input
   - repeat the same raw input and acceptance
   - verify Chrome keeps text focus while Flow Bar is visible

3. In Visual Studio Code:
   - focus an editor buffer
   - keep input source on Best Input
   - repeat the same raw input and acceptance
   - verify editor focus is not moved to BestInputCompanion

Expected product invariants:
- Flow Bar snapshot payload uses requiresInputFocus=false.
- BestInputCompanion does not require Input Monitoring for normal composition.
- Accessibility is only for the legacy Companion fallback path, not this IME path.
EOF
