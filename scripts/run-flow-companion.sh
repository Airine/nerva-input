#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

python -m pytest
python -m best_input_method serve --dry-run
(
  cd "$ROOT/macos/BestInputCompanion"
  swift test
  swift build
)

echo "Flow companion smoke passed."
