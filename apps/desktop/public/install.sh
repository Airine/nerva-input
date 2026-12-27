#!/usr/bin/env bash
# Verify a previously downloaded desktop image. Never install from a shell pipe.
set -euo pipefail
if [[ $# != 3 || "$1" != "--install" ]]; then
  echo "Usage: bash install.sh --install /path/to/Nerva-Input-Desktop-VERSION-arm64.dmg /path/to/SHA256SUMS.txt" >&2
  exit 64
fi
[[ "$(uname -sm)" == "Darwin arm64" && "$(id -u)" != 0 && "$(/usr/bin/sw_vers -productVersion | /usr/bin/cut -d. -f1)" -ge 26 ]] || {
  echo "Run as the current user on an Apple Silicon Mac with macOS 26 or later." >&2
  exit 1
}
dmg="$2"
manifest="$3"
name="$(basename "$dmg")"
[[ "$name" =~ ^Nerva-Input-Desktop-[0-9][0-9a-zA-Z.-]*-arm64\.dmg$ && -f "$manifest" && -f "$dmg" ]] || {
  echo "Choose the desktop DMG and SHA256SUMS.txt from the same release." >&2
  exit 1
}
expected="$(/usr/bin/awk -v name="$name" '$2 == name && NF == 2 {print $1}' "$manifest")"
[[ "$expected" =~ ^[0-9a-fA-F]{64}$ && "$expected" == "$(/usr/bin/shasum -a 256 "$dmg" | /usr/bin/awk '{print $1}')" ]] || {
  echo "Missing or mismatched SHA-256. Installation stopped." >&2
  exit 1
}
/usr/bin/codesign --verify --deep --strict "$dmg"
/usr/bin/xcrun stapler validate "$dmg" >/dev/null
/usr/sbin/spctl -a -t open --context context:primary-signature "$dmg"
team="$(/usr/bin/codesign -dv --verbose=4 "$dmg" 2>&1 | /usr/bin/sed -n 's/^TeamIdentifier=//p')"
[[ "$team" =~ ^[A-Z0-9]{10}$ ]] || exit 1
destination="$HOME/Applications/Nerva Input.app"
if [[ -e "$destination" || -L "$destination" ]]; then
  echo "An app already exists in ~/Applications. Quit the app and use Finder to review the update." >&2
  exit 1
fi
mkdir -p "$HOME/Applications"
work="$(mktemp -d "$HOME/Applications/.nerva-install.XXXXXX")"
mounted=0
cleanup() {
  if (( mounted )); then /usr/bin/hdiutil detach "$work/volume" >/dev/null || return 1; fi
  /bin/rm -rf -- "$work"
}
trap cleanup EXIT
mkdir "$work/volume"
/usr/bin/hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$work/volume" "$dmg" >/dev/null
mounted=1
verify_app() {
  /usr/bin/codesign --verify --deep --strict -R="anchor apple generic and identifier \"com.nerva.input\" and certificate leaf[subject.OU] = \"$team\"" "$1"
  /usr/bin/xcrun stapler validate "$1" >/dev/null
  /usr/sbin/spctl -a -t exec "$1"
}
app="$work/volume/Nerva Input.app"
[[ -d "$app" && ! -L "$app" ]] || exit 1
verify_app "$app"
/usr/bin/ditto "$app" "$work/Nerva Input.app"
verify_app "$work/Nerva Input.app"
/bin/mv -n "$work/Nerva Input.app" "$destination"
[[ ! -e "$work/Nerva Input.app" ]] || exit 1
echo "Installed Nerva Input in ~/Applications. Open it when ready."
