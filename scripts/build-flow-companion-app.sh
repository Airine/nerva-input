#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Legacy entry point. Release components are always signed and delivered together.
exec "$ROOT/scripts/build-native-dmg.sh" "$@"
