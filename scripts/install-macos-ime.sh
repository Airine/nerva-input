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
"$LSREGISTER" -f -R -trusted "$DEST" 2>/dev/null || true
killall TextInputMenuAgent 2>/dev/null || true

tis_visible=0
consecutive_hits=0
for _ in {1..60}; do
  if swift -e 'import Carbon
import Darwin
let sources = TISCreateInputSourceList([:] as CFDictionary, true).takeRetainedValue() as NSArray
for item in sources {
  let source = item as! TISInputSource
  guard let idValue = TISGetInputSourceProperty(source, kTISPropertyInputSourceID) else { continue }
  let id = String(describing: Unmanaged<AnyObject>.fromOpaque(idValue).takeUnretainedValue())
  if id == "com.bestinput.inputmethod.bestinput" {
    exit(0)
  }
}
exit(1)
' >/dev/null 2>&1; then
    consecutive_hits=$((consecutive_hits + 1))
    if [ "$consecutive_hits" -ge 3 ]; then
      tis_visible=1
      break
    fi
  else
    consecutive_hits=0
  fi
  sleep 1
done

echo "Installed BestInput.app to $DEST"
if [ "$tis_visible" -eq 1 ]; then
  echo "Best Input is visible to macOS Text Input Services."
else
  echo "Best Input was installed, but macOS has not listed it yet. Close and reopen System Settings, or log out and back in if it still does not appear." >&2
fi
echo "Open System Settings > Keyboard > Text Input and add Best Input. If System Settings is already open, close and reopen the add-input-source dialog first."
