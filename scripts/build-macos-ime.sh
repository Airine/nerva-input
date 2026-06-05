#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IME_DIR="$ROOT/macos/BestInputIME"
BUILD_DIR="$ROOT/.build/macos-ime"
CONFIGURATION="${CONFIGURATION:-Release}"
APP_DIR="$BUILD_DIR/Best Input.app"
EXTENSION_NAME="BestInputIME_Extension.appex"
EXTENSION_DIR="$APP_DIR/Contents/PlugIns/$EXTENSION_NAME"
CONTAINER_INFO="$IME_DIR/Sources/BestInputIME/ContainerInfo.plist"
EXTENSION_ENTITLEMENTS="$IME_DIR/Sources/BestInputIME/BestInputIMEExtension.entitlements"
PRODUCT_DIR="$BUILD_DIR/product"
OBJ_DIR="$BUILD_DIR/obj"
SYM_DIR="$BUILD_DIR/sym"
DST_DIR="$BUILD_DIR/dst"
PRODUCT_APP="$PRODUCT_DIR/Best Input.app"
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "xcodebuild is required to build the macOS input method bundle." >&2
  exit 1
fi

rm -rf "$PRODUCT_DIR"
rm -rf "$OBJ_DIR"
rm -rf "$APP_DIR"

xcodebuild \
  -quiet \
  -project "$IME_DIR/BestInputIME.xcodeproj" \
  -target BestInputIME \
  -configuration "$CONFIGURATION" \
  ARCHS="$(uname -m)" \
  CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO \
  OBJROOT="$OBJ_DIR" \
  SYMROOT="$SYM_DIR" \
  DSTROOT="$DST_DIR" \
  CONFIGURATION_BUILD_DIR="$PRODUCT_DIR" \
  build >&2

if [ ! -d "$PRODUCT_APP" ]; then
  PRODUCT_APP="$(find "$PRODUCT_DIR" -maxdepth 1 -type d -name "*.app" -print -quit)"
  if [ -z "$PRODUCT_APP" ]; then
    echo "Expected Xcode product was not created in: $PRODUCT_DIR" >&2
    exit 1
  fi
fi

cp -R "$PRODUCT_APP" "$APP_DIR"

mkdir -p "$EXTENSION_DIR/Contents/MacOS"
mkdir -p "$EXTENSION_DIR/Contents/Resources"
cp "$APP_DIR/Contents/MacOS/BestInputIME" "$EXTENSION_DIR/Contents/MacOS/BestInputIME"
cp "$APP_DIR/Contents/Info.plist" "$EXTENSION_DIR/Contents/Info.plist"
cp -R "$APP_DIR/Contents/Resources/." "$EXTENSION_DIR/Contents/Resources/"

/usr/libexec/PlistBuddy -c "Set :CFBundlePackageType XPC!" "$EXTENSION_DIR/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :NSExtension dict" "$EXTENSION_DIR/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Set :NSExtension:NSExtensionPointIdentifier com.apple.textinputmethod-services" "$EXTENSION_DIR/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :NSExtension:NSExtensionPointIdentifier string com.apple.textinputmethod-services" "$EXTENSION_DIR/Contents/Info.plist"

cp "$CONTAINER_INFO" "$APP_DIR/Contents/Info.plist"
codesign --force --sign - --options runtime --entitlements "$EXTENSION_ENTITLEMENTS" "$EXTENSION_DIR" >/dev/null
codesign --force --sign - --options runtime "$APP_DIR" >/dev/null

"$LSREGISTER" -u "$PRODUCT_APP" 2>/dev/null || true
"$LSREGISTER" -u "$APP_DIR" 2>/dev/null || true

echo "$APP_DIR"
