#!/usr/bin/env bash
# This branch only compiles the historical IME for source compatibility.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec swift build --package-path "$ROOT/macos/BestInputIME" -c release -j 3
