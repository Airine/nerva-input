#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${ROOT}/rime-data"
TMP_DIR="${ROOT}/.rime-data-tmp"

rm -rf "${TMP_DIR}"
mkdir -p "${TMP_DIR}" "${DATA_DIR}"

clone_component() {
  local repo="$1"
  local name="$2"
  git clone --depth 1 "https://github.com/rime/${repo}.git" "${TMP_DIR}/${name}"
}

clone_component rime-prelude prelude
clone_component rime-essay essay
clone_component rime-luna-pinyin luna-pinyin

find "${TMP_DIR}" -type f \( -name '*.yaml' -o -name '*.txt' \) -exec cp {} "${DATA_DIR}/" \;

rm -rf "${TMP_DIR}"

cat > "${DATA_DIR}/default.custom.yaml" <<'YAML'
patch:
  schema_list:
    - schema: luna_pinyin_simp
    - schema: luna_pinyin
YAML

echo "${DATA_DIR}"
