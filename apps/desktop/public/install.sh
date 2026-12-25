#!/usr/bin/env bash
set -euo pipefail

NERVA_RELEASE_REPO="${NERVA_RELEASE_REPO:-Airine/nerva-input}"
NERVA_VERSION="${NERVA_VERSION:-latest}"
NERVA_ASSET_REGEX="${NERVA_ASSET_REGEX:-^Nerva[ .]Input.*arm64\\.dmg$}"
NERVA_ALLOW_MISSING_CHECKSUM="${NERVA_ALLOW_MISSING_CHECKSUM:-0}"
APP_PATH="${APP_PATH:-/Applications/Nerva Input.app}"

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nerva-input.XXXXXX")"
MOUNT_DIR=""

cleanup() {
  if [ -n "$MOUNT_DIR" ] && mount | grep -F "on $MOUNT_DIR " >/dev/null 2>&1; then
    hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}

trap cleanup EXIT

log() {
  printf "\033[1;34m==>\033[0m %s\n" "$1"
}

fail() {
  printf "\033[1;31merror:\033[0m %s\n" "$1" >&2
  exit 1
}

need_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

need_command curl
need_command hdiutil
need_command codesign
need_command xattr
need_command ditto

if command -v python3 >/dev/null 2>&1; then
  JSON_READER="python3"
elif command -v ruby >/dev/null 2>&1; then
  JSON_READER="ruby"
else
  fail "Missing python3 or ruby. One of them is needed to read the GitHub release metadata."
fi

if [ "$NERVA_VERSION" = "latest" ]; then
  RELEASE_API_URL="https://api.github.com/repos/${NERVA_RELEASE_REPO}/releases/latest"
else
  RELEASE_API_URL="https://api.github.com/repos/${NERVA_RELEASE_REPO}/releases/tags/${NERVA_VERSION}"
fi

release_json="$TMP_DIR/release.json"
log "Reading GitHub release metadata from ${NERVA_RELEASE_REPO}"
curl -fsSL \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "$RELEASE_API_URL" \
  -o "$release_json"

extract_asset_field() {
  local regex="$1"
  local field="$2"

  if [ "$JSON_READER" = "python3" ]; then
    NERVA_ASSET_FIELD="$field" NERVA_ASSET_LOOKUP_REGEX="$regex" python3 - "$release_json" <<'PY'
import json
import os
import re
import sys

with open(sys.argv[1], "r", encoding="utf-8") as handle:
    data = json.load(handle)
pattern = re.compile(os.environ["NERVA_ASSET_LOOKUP_REGEX"])
field = os.environ["NERVA_ASSET_FIELD"]

for asset in data.get("assets", []):
    if pattern.search(asset.get("name", "")):
        value = asset.get(field)
        if value:
            print(value)
            sys.exit(0)

sys.exit(1)
PY
  else
    NERVA_ASSET_FIELD="$field" NERVA_ASSET_LOOKUP_REGEX="$regex" ruby -rjson -e '
data = JSON.parse(File.read(ARGV.fetch(0)))
pattern = Regexp.new(ENV.fetch("NERVA_ASSET_LOOKUP_REGEX"))
field = ENV.fetch("NERVA_ASSET_FIELD")

asset = data.fetch("assets", []).find { |item| item.fetch("name", "").match?(pattern) }
exit 1 unless asset && asset[field]
puts asset[field]
' "$release_json"
  fi
}

download_url="$(extract_asset_field "$NERVA_ASSET_REGEX" "browser_download_url")" || {
  fail "No DMG asset matched ${NERVA_ASSET_REGEX} in ${NERVA_RELEASE_REPO} ${NERVA_VERSION}."
}

asset_name="$(extract_asset_field "$NERVA_ASSET_REGEX" "name")" || fail "Could not read DMG asset name."
dmg_path="$TMP_DIR/$asset_name"

log "Downloading ${asset_name}"
curl -fL --retry 3 --progress-bar "$download_url" -o "$dmg_path"

checksum_url="$(extract_asset_field "SHA256SUMS(\\.txt)?$" "browser_download_url" 2>/dev/null || true)"
if [ -n "$checksum_url" ]; then
  checksum_path="$TMP_DIR/SHA256SUMS.txt"
  log "Verifying SHA256SUMS"
  curl -fsSL "$checksum_url" -o "$checksum_path"
  checksum_line="$(grep -F "$asset_name" "$checksum_path" || true)"
  if [ -n "$checksum_line" ]; then
    printf "%s\n" "$checksum_line" | (cd "$TMP_DIR" && shasum -a 256 -c -)
  elif [ "$NERVA_ALLOW_MISSING_CHECKSUM" = "1" ]; then
    log "Checksum file does not include ${asset_name}; continuing because NERVA_ALLOW_MISSING_CHECKSUM=1"
  else
    fail "SHA256SUMS does not include ${asset_name}. Set NERVA_ALLOW_MISSING_CHECKSUM=1 only for local testing."
  fi
elif [ "$NERVA_ALLOW_MISSING_CHECKSUM" = "1" ]; then
  log "Missing SHA256SUMS release asset; continuing because NERVA_ALLOW_MISSING_CHECKSUM=1"
else
  fail "Missing SHA256SUMS release asset. Set NERVA_ALLOW_MISSING_CHECKSUM=1 only for local testing."
fi

log "Removing quarantine from downloaded DMG"
xattr -dr com.apple.quarantine "$dmg_path" 2>/dev/null || true

log "Mounting DMG"
mount_output="$(hdiutil attach -nobrowse "$dmg_path")"
MOUNT_DIR="$(printf "%s\n" "$mount_output" | awk '/\/Volumes\// {sub(/^.*\/Volumes\//, "/Volumes/"); print; exit}')"
[ -n "$MOUNT_DIR" ] || fail "Could not find mounted DMG volume."

source_app="$(find "$MOUNT_DIR" -maxdepth 1 -name "Nerva Input.app" -type d -print -quit)"
[ -n "$source_app" ] || fail "Could not find Nerva Input.app inside the mounted DMG."

log "Installing to ${APP_PATH}"
[ -n "$APP_PATH" ] && [ "$APP_PATH" != "/" ] || fail "Refusing to install to an unsafe APP_PATH."
if [ -d "$APP_PATH" ]; then
  rm -rf "$APP_PATH" || fail "Could not replace ${APP_PATH}. Quit Nerva Input and rerun the installer."
fi
ditto "$source_app" "$APP_PATH"

log "Applying temporary local signature"
xattr -dr com.apple.quarantine "$APP_PATH" 2>/dev/null || true
codesign --force --deep --sign - "$APP_PATH"

log "Opening Nerva Input"
open "$APP_PATH"

log "Done"
