#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# No separate local server, unverified copies or direct HIToolbox preference writes.
exec "$ROOT/scripts/install-best-input-ime.sh" "$@"
