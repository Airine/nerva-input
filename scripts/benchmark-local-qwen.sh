#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONPATH="$PWD/src"
python="${NERVA_BUILD_PYTHON:-.venv/bin/python}"
model="${1:-qwen3.5-4b}"
[[ -x "$python" ]] || { echo "Prepare the Python 3.12 venv first (see README.md)." >&2; exit 2; }
"$python" -m best_input_method local-model status
"$python" -c 'from best_input_method.config import load_app_environment
from best_input_method.llm.models import executable
load_app_environment()
if not executable(): raise SystemExit("Install llama.cpp first. Nothing downloaded.")'
"$python" -m best_input_method local-model download --model "$model"
exec "$python" -m best_input_method local-model benchmark --model "$model"
