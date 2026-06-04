#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IME_DIR="$ROOT/macos/BestInputIME"
BUILD_DIR="$ROOT/.build/macos-ime"
APP_DIR="$BUILD_DIR/BestInput.app"

cd "$IME_DIR"
swift build -c debug >&2
BIN_DIR="$(swift build -c debug --show-bin-path)"

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS"
mkdir -p "$APP_DIR/Contents/Resources"

cp "$BIN_DIR/BestInputIME" "$APP_DIR/Contents/MacOS/BestInputIME"
cp "$IME_DIR/Sources/BestInputIME/Info.plist" "$APP_DIR/Contents/Info.plist"

echo "$APP_DIR"
