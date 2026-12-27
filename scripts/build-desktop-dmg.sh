#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [[ $# != 1 || ! "$1" =~ ^--(dry-run|release|resume)$ ]]; then
  echo "Usage: $0 --dry-run | --release | --resume" >&2
  exit 64
fi
"${NERVA_BUILD_PYTHON:-python3}" -c 'import sys; sys.exit(0 if sys.version_info[:2] == (3,12) and sys.prefix != sys.base_prefix else 1)' || {
  echo "Set NERVA_BUILD_PYTHON to a Python 3.12 virtual environment with tools/packaging/requirements.txt." >&2
  exit 64
}
exec "${NERVA_BUILD_PYTHON:-python3}" tools/packaging/build_desktop.py "$@"
