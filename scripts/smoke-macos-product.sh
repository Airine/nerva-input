#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

python -m pytest -v
python -m best_input_method eval fixtures/composition_cases.jsonl
"$ROOT/scripts/build-macos-ime.sh"
(
  cd "$ROOT/macos/BestInputCompanion"
  swift build
)

echo "macOS product smoke passed."
