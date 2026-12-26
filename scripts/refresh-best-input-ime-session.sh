#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Never kill global keyboard processes or switch the active source from a health check.
echo "If Best Input is missing after installation, check Keyboard > Input Sources and sign out/in."
exec "$ROOT/scripts/diagnose-best-input-ime.sh"
