#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Installed-system check. Does not start the installer or change the selected input source.
"$ROOT/scripts/diagnose-best-input-ime.sh"
companion="$HOME/Applications/BestInputCompanion.app"
ime="$HOME/Library/Input Methods/BestInputIME.app"
for app in "$ime" "$companion"; do
  codesign --verify --deep --strict "$app"
  xcrun stapler validate "$app"
  spctl -a -t exec "$app"
done
launchctl print "gui/$(id -u)/com.bestinput.companion.flowbar" >/dev/null
"$companion/Contents/MacOS/BestInputCompanion" --check-engine
echo "Installed files and local decode passed. Actual IMK input and focus need manual verification."
"$ROOT/scripts/verify-native-ime-textedit.sh"
