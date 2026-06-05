#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$("$ROOT/scripts/build-macos-ime.sh")"
DEST="$HOME/Library/Input Methods/Best Input.app"
LEGACY_DEST="$HOME/Library/Input Methods/BestInput.app"
SYSTEM_DEST="/Library/Input Methods/BestInput.app"
EXTENSION_NAME="BestInputIME_Extension.appex"
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
INPUT_MODE_ID="com.bestinput.inputmethod.bestinput.BestInput"
INPUT_METHOD_ID="com.bestinput.inputmethod.bestinput"

mkdir -p "$HOME/Library/Input Methods"
"$LSREGISTER" -u "$APP_DIR" 2>/dev/null || true
"$LSREGISTER" -u "$LEGACY_DEST" 2>/dev/null || true
pluginkit -r "$DEST/Contents/PlugIns/$EXTENSION_NAME" 2>/dev/null || true
pluginkit -r "$LEGACY_DEST/Contents/PlugIns/$EXTENSION_NAME" 2>/dev/null || true
if [ -d "$ROOT/.worktrees" ]; then
  while IFS= read -r stale_app; do
    "$LSREGISTER" -u "$stale_app" 2>/dev/null || true
    pluginkit -r "$stale_app/Contents/PlugIns/$EXTENSION_NAME" 2>/dev/null || true
  done < <(find "$ROOT/.worktrees" \( -path "*/.build/macos-ime/BestInput.app" -o -path "*/.build/macos-ime/Best Input.app" \) -type d 2>/dev/null)
fi
if [ -d "$SYSTEM_DEST" ]; then
  if rm -rf "$SYSTEM_DEST" 2>/dev/null; then
    echo "Removed conflicting system-wide BestInput.app from $SYSTEM_DEST" >&2
  else
    echo "Found a conflicting system-wide BestInput.app at $SYSTEM_DEST." >&2
    echo "Remove it first with: sudo rm -rf '$SYSTEM_DEST'" >&2
    exit 1
  fi
fi
rm -rf "$LEGACY_DEST"
rm -rf "$DEST"
cp -R "$APP_DIR" "$DEST"
"$LSREGISTER" -u "$APP_DIR" 2>/dev/null || true
rm -rf "$APP_DIR"
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

"$LSREGISTER" -f -R -trusted "$DEST" 2>/dev/null || true
pluginkit -a "$DEST/Contents/PlugIns/$EXTENSION_NAME" 2>/dev/null || true
"$LSREGISTER" -u "$APP_DIR" 2>/dev/null || true
killall BestInputIME 2>/dev/null || true
killall imklaunchagent 2>/dev/null || true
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
  if id == "'"$INPUT_MODE_ID"'" {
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

plugin_visible=0
for _ in {1..30}; do
  if pluginkit -m -p com.apple.textinputmethod-services -i "$INPUT_METHOD_ID" 2>/dev/null | grep -Fq "$INPUT_METHOD_ID"; then
    plugin_visible=1
    break
  fi
  sleep 1
done

echo "Installed Best Input.app to $DEST"
if [ "$plugin_visible" -eq 1 ]; then
  echo "Best Input is visible to macOS PlugInKit text input discovery."
else
  echo "Best Input was installed, but macOS PlugInKit has not listed it yet. Close and reopen System Settings, or log out and back in if it still does not appear." >&2
fi
if [ "$tis_visible" -eq 1 ]; then
  echo "Best Input is visible to macOS Text Input Services."
else
  echo "Best Input was installed, but macOS has not listed it yet. Close and reopen System Settings, or log out and back in if it still does not appear." >&2
fi
echo "Open System Settings > Keyboard > Text Input and add Best Input. If System Settings is already open, close and reopen the add-input-source dialog first."
