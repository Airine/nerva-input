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
printf "APPL????" > "$APP_DIR/Contents/PkgInfo"
python - "$APP_DIR/Contents/Resources/BestInput.ppm" <<'PY'
import sys

path = sys.argv[1]
size = 64
with open(path, "w", encoding="ascii") as file:
    file.write(f"P3\n{size} {size}\n255\n")
    for y in range(size):
        row = []
        for x in range(size):
            border = x < 4 or x >= size - 4 or y < 4 or y >= size - 4
            if border:
                row.extend(["67", "97", "238"])
            elif 14 <= x <= 49 and 14 <= y <= 49:
                row.extend(["30", "41", "59"])
            else:
                row.extend(["245", "247", "250"])
        file.write(" ".join(row) + "\n")
PY
sips -s format tiff "$APP_DIR/Contents/Resources/BestInput.ppm" \
  --out "$APP_DIR/Contents/Resources/BestInput.tiff" >/dev/null
rm "$APP_DIR/Contents/Resources/BestInput.ppm"
codesign --force --deep --sign - "$APP_DIR" >/dev/null

echo "$APP_DIR"
