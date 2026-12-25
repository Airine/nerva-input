#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IME_DIR="$ROOT_DIR/macos/BestInputIME"
SOURCE_DIR="$IME_DIR/Sources/BestInputIME"
INFO_PLIST="$IME_DIR/Sources/BestInputIME/Info.plist"
ENTITLEMENTS="$IME_DIR/Sources/BestInputIME/BestInputIMEExtension.entitlements"
ICON_FILE="$IME_DIR/Sources/BestInputIME/BestInput.tiff"
INFO_STRINGS="$IME_DIR/Sources/BestInputIME/en.lproj/InfoPlist.strings"
APP_DIR="$ROOT_DIR/.release/BestInputIME.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
SIGN_IDENTITY="${BEST_INPUT_IME_SIGN_IDENTITY:-}"

cd "$IME_DIR"
swift build

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR/en.lproj"

cp "$IME_DIR/.build/arm64-apple-macosx/debug/BestInputIME" "$MACOS_DIR/BestInputIME"
chmod +x "$MACOS_DIR/BestInputIME"

cp "$INFO_PLIST" "$CONTENTS_DIR/Info.plist"
cp "$ICON_FILE" "$RESOURCES_DIR/BestInput.tiff"
cp "$INFO_STRINGS" "$RESOURCES_DIR/en.lproj/InfoPlist.strings"

if [[ -z "$SIGN_IDENTITY" ]]; then
  SIGN_IDENTITY="$(
    security find-identity -v -p codesigning 2>/dev/null \
      | sed -n 's/.*"\(Apple Development:[^"]*\)".*/\1/p' \
      | head -n 1
  )"
fi

if [[ -z "$SIGN_IDENTITY" ]]; then
  SIGN_IDENTITY="-"
fi

codesign --force --deep --sign "$SIGN_IDENTITY" --entitlements "$ENTITLEMENTS" "$APP_DIR"
echo "Signed with: $SIGN_IDENTITY"

echo "$APP_DIR"
