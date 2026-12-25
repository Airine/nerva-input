#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$ROOT_DIR/.release/BestInputCompanion.app"
INSTALL_DIR="$HOME/Applications"
DEST_DIR="$INSTALL_DIR/BestInputCompanion.app"

"$ROOT_DIR/scripts/build-flow-companion-app.sh"

mkdir -p "$INSTALL_DIR"
rm -rf "$DEST_DIR"
cp -R "$APP_DIR" "$DEST_DIR"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -f "$DEST_DIR" >/dev/null 2>&1 || true

echo "$DEST_DIR"
