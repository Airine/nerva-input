#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

python -m pytest -v
python -m best_input_method eval fixtures/composition_cases.jsonl

(
  cd "$ROOT/macos/BestInputIME"
  swift test
)

(
  cd "$ROOT/macos/BestInputCompanion"
  swift test
)

"$ROOT/scripts/build-best-input-ime-app.sh" >/dev/null
"$ROOT/scripts/build-flow-companion-app.sh" >/dev/null

if [[ "${BEST_INPUT_SMOKE_INSTALL:-0}" == "1" ]]; then
  "$ROOT/scripts/install-flow-companion-app.sh" >/dev/null
  "$ROOT/scripts/install-best-input-ime.sh" >/dev/null
  "$ROOT/scripts/diagnose-best-input-ime.sh"

  if [[ "${BEST_INPUT_SMOKE_PROBE:-0}" == "1" ]]; then
    "$ROOT/scripts/diagnose-best-input-ime.sh" --probe-select
  fi
fi

echo "macOS product smoke passed."
