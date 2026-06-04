#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$("$ROOT/scripts/build-macos-ime.sh")"
DEST="$HOME/Library/Input Methods/BestInput.app"

mkdir -p "$HOME/Library/Input Methods"
rm -rf "$DEST"
cp -R "$APP_DIR" "$DEST"

echo "Installed BestInput.app to $DEST"
echo "Open System Settings > Keyboard > Text Input and add Best Input."
