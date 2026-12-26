#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
python -m pytest -q
"$ROOT/scripts/build-macos-ime.sh"
swift test --package-path "$ROOT/macos/BestInputCompanion" -j 3
npm --prefix apps/licensing-worker run typecheck
npm --prefix apps/licensing-worker test
if [[ -x "$ROOT/tools/rime_bridge/build/best-input-rime-bridge" && -d "$ROOT/tools/rime_bridge/rime-data" ]]; then
  temp="$(mktemp -d)"
  trap 'python -c "import shutil,sys; shutil.rmtree(sys.argv[1])" "$temp"' EXIT
  HOME="$temp" BIM_HOME="$temp/.bim" BEST_INPUT_METHOD_BASELINE=rime BEST_INPUT_METHOD_REQUIRE_RIME=1 \
    BEST_INPUT_METHOD_RIME_USER_DATA_DIR="$temp/rime" \
    BEST_INPUT_METHOD_RIME_SHARED_DATA_DIR="$ROOT/tools/rime_bridge/rime-data" \
    BEST_INPUT_METHOD_RIME_COMMAND="$ROOT/tools/rime_bridge/build/best-input-rime-bridge" \
    python -m best_input_method eval fixtures/composition_cases.jsonl
else
  echo "Rime bridge or pinned data missing. See tools/rime_bridge/README.md." >&2
  exit 1
fi
"$ROOT/scripts/build-desktop-dmg.sh" --dry-run
echo "Headless macOS product smoke passed."
