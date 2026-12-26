#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ $# != 1 || ! "$1" =~ ^--(check-package|install|uninstall)$ ]]; then
  echo "Usage: $0 --check-package | --install | --uninstall" >&2
  exit 64
fi
setup="$ROOT/build/native-0.1.1-rc.1/image/Nerva Input Native.app"
if [[ ! -d "$setup" ]]; then
  echo "Use the installer on a verified release disk image or build it with scripts/build-native-dmg.sh --release." >&2
  exit 1
fi
/usr/bin/codesign --verify --deep --strict "$setup"
/usr/bin/xcrun stapler validate "$setup"
/usr/sbin/spctl -a -t exec "$setup"
exec "$setup/Contents/MacOS/BestInputSetup" "$1"
