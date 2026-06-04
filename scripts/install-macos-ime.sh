#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$("$ROOT/scripts/build-macos-ime.sh")"
DEST="$HOME/Library/Input Methods/BestInput.app"
SYSTEM_DEST="/Library/Input Methods/BestInput.app"

mkdir -p "$HOME/Library/Input Methods"
if [ -d "$SYSTEM_DEST" ]; then
  if rm -rf "$SYSTEM_DEST" 2>/dev/null; then
    echo "Removed conflicting system-wide BestInput.app from $SYSTEM_DEST" >&2
  else
    echo "Found a conflicting system-wide BestInput.app at $SYSTEM_DEST." >&2
    echo "Remove it first with: sudo rm -rf '$SYSTEM_DEST'" >&2
    exit 1
  fi
fi
rm -rf "$DEST"
cp -R "$APP_DIR" "$DEST"
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
"$LSREGISTER" -f "$DEST" 2>/dev/null || true
killall TextInputMenuAgent 2>/dev/null || true

echo "Installed BestInput.app to $DEST"
echo "Open System Settings > Keyboard > Text Input and add Best Input."
