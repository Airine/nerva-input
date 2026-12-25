#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$ROOT_DIR/.release/BestInputIME.app"
INSTALL_DIR="$HOME/Library/Input Methods"
DEST_DIR="$INSTALL_DIR/BestInputIME.app"

"$ROOT_DIR/scripts/build-best-input-ime-app.sh"
"$ROOT_DIR/scripts/install-best-input-engine-agent.sh" >/dev/null

mkdir -p "$INSTALL_DIR"
pkill -x BestInputIME >/dev/null 2>&1 || true
rm -rf "$DEST_DIR"
cp -R "$APP_DIR" "$DEST_DIR"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -f "$DEST_DIR" >/dev/null 2>&1 || true

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -u "$ROOT_DIR/.build/xcode-ime/Best Input.app" >/dev/null 2>&1 || true

"$ROOT_DIR/scripts/register-best-input-ime.sh" "$DEST_DIR"

echo "$DEST_DIR"
