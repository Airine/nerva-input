#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="$ROOT_DIR/apps/desktop"
DESKTOP_ENTITLEMENTS="$DESKTOP_DIR/build/entitlements.mac.plist"
BUILD_DIR="$ROOT_DIR/build/desktop"
BIN_DIR="$BUILD_DIR/bin"
RENDERER_DIR="$BUILD_DIR/renderer"
LICENSE_CONFIG_BUILD_DIR="$BUILD_DIR/config"
RIME_DATA_BUILD_DIR="$BUILD_DIR/rime-data"
PYINSTALLER_WORK_DIR="$ROOT_DIR/build/pyinstaller"
PYTHON_VENV_DIR="${PACKAGING_PYTHON_VENV_DIR:-$BUILD_DIR/python-venv}"
SIGNING_IDENTITY="${CSC_NAME:-}"
SIGNING_TIMESTAMP_MODE="none"
TEMP_KEYCHAIN_PATH=""
TEMP_KEYCHAIN_PASSWORD=""
TEMP_CERT_PATH=""

python_bootstrap="${PACKAGING_PYTHON:-python3}"
if ! command -v "$python_bootstrap" >/dev/null 2>&1; then
  if [[ -x "$HOME/miniconda3/bin/python" ]]; then
    python_bootstrap="$HOME/miniconda3/bin/python"
  else
    echo "Could not find Python bootstrap interpreter: $python_bootstrap" >&2
    exit 1
  fi
fi

cleanup_signing_keychain() {
  if [[ -n "$TEMP_KEYCHAIN_PATH" ]]; then
    security delete-keychain "$TEMP_KEYCHAIN_PATH" >/dev/null 2>&1 || true
  fi

  if [[ -n "$TEMP_CERT_PATH" ]]; then
    rm -f "$TEMP_CERT_PATH"
  fi
}

trap cleanup_signing_keychain EXIT

require_commercial_build_env() {
  if [[ "${NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD:-0}" == "1" ]]; then
    echo "WARNING: building with incomplete commercial license env. This build is only suitable for local UI/runtime experiments." >&2
    return
  fi

  local missing=()
  [[ -n "${NERVA_ENTITLEMENT_PUBLIC_KEY:-}" ]] || missing+=("NERVA_ENTITLEMENT_PUBLIC_KEY")
  [[ -n "${NERVA_LICENSE_API_URL:-}" ]] || missing+=("NERVA_LICENSE_API_URL")
  [[ -n "${NEXT_PUBLIC_NERVA_LICENSE_API_URL:-}" ]] || missing+=("NEXT_PUBLIC_NERVA_LICENSE_API_URL")

  if [[ "${#missing[@]}" -gt 0 ]]; then
    echo "Missing commercial desktop build env: ${missing[*]}" >&2
    echo "Run apps/licensing-worker/scripts/generate-entitlement-keys.mjs and deploy the Worker, then export the public key and API URLs before building a distributable DMG." >&2
    echo "For local unsigned UI/runtime experiments only, set NERVA_ALLOW_INCOMPLETE_COMMERCIAL_BUILD=1." >&2
    exit 1
  fi

  if [[ "$NERVA_ENTITLEMENT_PUBLIC_KEY" == *'"d"'* ]]; then
    echo "NERVA_ENTITLEMENT_PUBLIC_KEY appears to include a private JWK field. Never embed ENTITLEMENT_PRIVATE_KEY in the desktop app." >&2
    exit 1
  fi

  if [[ "$NERVA_LICENSE_API_URL" != "$NEXT_PUBLIC_NERVA_LICENSE_API_URL" ]]; then
    echo "NERVA_LICENSE_API_URL and NEXT_PUBLIC_NERVA_LICENSE_API_URL must match for distributable DMG builds." >&2
    exit 1
  fi
}

write_packaged_license_config() {
  "$python_bootstrap" -c 'import json, os, pathlib, sys
payload = {
    "licenseApiUrl": os.environ.get("NERVA_LICENSE_API_URL", "https://license.nerva.input"),
    "entitlementPublicKey": os.environ.get("NERVA_ENTITLEMENT_PUBLIC_KEY", ""),
}
pathlib.Path(sys.argv[1]).write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
' "$LICENSE_CONFIG_BUILD_DIR/license.json"
}

require_commercial_build_env

rm -rf "$BUILD_DIR" "$PYINSTALLER_WORK_DIR" "$DESKTOP_DIR/dist"
mkdir -p "$BIN_DIR" "$RENDERER_DIR" "$LICENSE_CONFIG_BUILD_DIR" "$RIME_DATA_BUILD_DIR"
write_packaged_license_config

resolve_csc_link_certificate() {
  local csc_link="$1"

  if [[ "$csc_link" == file://* ]]; then
    echo "${csc_link#file://}"
    return
  fi

  if [[ -f "$csc_link" ]]; then
    echo "$csc_link"
    return
  fi

  mkdir -p "$BUILD_DIR/signing"
  TEMP_CERT_PATH="$BUILD_DIR/signing/csc-link-certificate.p12"

  if [[ "$csc_link" =~ ^https?:// ]]; then
    curl -fsSL "$csc_link" -o "$TEMP_CERT_PATH"
  elif ! printf "%s" "$csc_link" | base64 --decode >"$TEMP_CERT_PATH" 2>/dev/null; then
    printf "%s" "$csc_link" | base64 -D >"$TEMP_CERT_PATH"
  fi

  if [[ ! -s "$TEMP_CERT_PATH" ]]; then
    echo "CSC_LINK is not a readable certificate path, URL, or base64-encoded certificate." >&2
    exit 1
  fi

  echo "$TEMP_CERT_PATH"
}

import_csc_link_certificate() {
  local cert_path
  local cert_password="${CSC_KEY_PASSWORD:-${CSC_LINK_PASSWORD:-}}"
  local discovered_identity

  cert_path="$(resolve_csc_link_certificate "$CSC_LINK")"
  mkdir -p "$BUILD_DIR/signing"
  TEMP_KEYCHAIN_PATH="$BUILD_DIR/signing/nerva-input-signing.keychain-db"
  TEMP_KEYCHAIN_PASSWORD="$(uuidgen)-$(uuidgen)"

  security create-keychain -p "$TEMP_KEYCHAIN_PASSWORD" "$TEMP_KEYCHAIN_PATH"
  security set-keychain-settings -lut 21600 "$TEMP_KEYCHAIN_PATH"
  security unlock-keychain -p "$TEMP_KEYCHAIN_PASSWORD" "$TEMP_KEYCHAIN_PATH"
  security import "$cert_path" \
    -k "$TEMP_KEYCHAIN_PATH" \
    -P "$cert_password" \
    -T /usr/bin/codesign \
    -T /usr/bin/productbuild \
    -T /usr/bin/security
  security set-key-partition-list \
    -S apple-tool:,apple:,codesign: \
    -s \
    -k "$TEMP_KEYCHAIN_PASSWORD" \
    "$TEMP_KEYCHAIN_PATH"

  if [[ -n "${CSC_NAME:-}" ]]; then
    SIGNING_IDENTITY="$CSC_NAME"
    return
  fi

  discovered_identity="$(
    security find-identity -v -p codesigning "$TEMP_KEYCHAIN_PATH" \
      | awk -F '"' '/Developer ID Application/ { print $2; exit }'
  )"

  if [[ -z "$discovered_identity" ]]; then
    echo "CSC_LINK was imported, but no Developer ID Application identity was found." >&2
    security find-identity -v -p codesigning "$TEMP_KEYCHAIN_PATH" >&2 || true
    exit 1
  fi

  SIGNING_IDENTITY="$discovered_identity"
}

configure_code_signing() {
  if [[ -n "${CSC_LINK:-}" ]]; then
    import_csc_link_certificate
    SIGNING_TIMESTAMP_MODE="developer_id"
  elif [[ -n "${CSC_NAME:-}" ]]; then
    SIGNING_IDENTITY="$CSC_NAME"
    if [[ "$SIGNING_IDENTITY" == Developer\ ID\ Application:* ]]; then
      SIGNING_TIMESTAMP_MODE="developer_id"
    else
      SIGNING_TIMESTAMP_MODE="local_development"
    fi
  elif [[ "${NERVA_ADHOC_SIGNING:-0}" != "1" ]]; then
    discover_local_signing_identity
  fi
}

discover_local_signing_identity() {
  local discovered_identity

  discovered_identity="$(
    security find-identity -v -p codesigning 2>/dev/null \
      | awk -F '"' '/Developer ID Application/ { print $2; exit }'
  )"
  if [[ -n "$discovered_identity" ]]; then
    SIGNING_IDENTITY="$discovered_identity"
    SIGNING_TIMESTAMP_MODE="developer_id"
    return
  fi

  discovered_identity="$(
    security find-identity -v -p codesigning 2>/dev/null \
      | awk -F '"' '/Apple Development/ { print $2; exit }'
  )"
  if [[ -n "$discovered_identity" ]]; then
    SIGNING_IDENTITY="$discovered_identity"
    SIGNING_TIMESTAMP_MODE="local_development"
  fi
}

configure_code_signing

"$python_bootstrap" -m venv "$PYTHON_VENV_DIR"
python_bin="$PYTHON_VENV_DIR/bin/python"
"$python_bin" -m pip install --upgrade pip
"$python_bin" -m pip install pyinstaller httpx pydantic
echo "Using Python: $("$python_bin" -c 'import sys; print(sys.executable)')"

npm run --prefix "$DESKTOP_DIR" electron:build
npm run --prefix "$DESKTOP_DIR" build

if [[ ! -f "$DESKTOP_DIR/out/index.html" ]]; then
  echo "Missing static renderer output at $DESKTOP_DIR/out/index.html" >&2
  exit 1
fi
rsync -a --delete "$DESKTOP_DIR/out/" "$RENDERER_DIR/"

"$ROOT_DIR/tools/rime_bridge/build.sh" >/dev/null
cp "$ROOT_DIR/tools/rime_bridge/build/best-input-rime-bridge" "$BIN_DIR/best-input-rime-bridge"
if [[ ! -d "$ROOT_DIR/tools/rime_bridge/rime-data" ]]; then
  "$ROOT_DIR/tools/rime_bridge/fetch_rime_data.sh"
fi
rsync -a --delete "$ROOT_DIR/tools/rime_bridge/rime-data/" "$RIME_DATA_BUILD_DIR/"

swift build --package-path "$ROOT_DIR/macos/BestInputCompanion" -c release --product BestInputBridge
cp "$ROOT_DIR/macos/BestInputCompanion/.build/release/BestInputBridge" "$BIN_DIR/BestInputBridge"
swift build --package-path "$ROOT_DIR/macos/BestInputCompanion" -c release --product BestInputFlowTap
cp "$ROOT_DIR/macos/BestInputCompanion/.build/release/BestInputFlowTap" "$BIN_DIR/BestInputFlowTap"

PYINSTALLER_EXCLUDES=(
  --exclude-module textual
  --exclude-module pytest
  --exclude-module IPython
  --exclude-module jedi
  --exclude-module parso
  --exclude-module nbformat
  --exclude-module zmq
  --exclude-module matplotlib
  --exclude-module PIL
  --exclude-module numpy
  --exclude-module tkinter
  --exclude-module _tkinter
  --exclude-module pygame
  --exclude-module black
)

"$python_bin" -m PyInstaller \
  --clean \
  --onefile \
  --name best-input-engine \
  --distpath "$BIN_DIR" \
  --workpath "$PYINSTALLER_WORK_DIR/work" \
  --specpath "$PYINSTALLER_WORK_DIR/spec" \
  --paths "$ROOT_DIR/src" \
  "${PYINSTALLER_EXCLUDES[@]}" \
  "$ROOT_DIR/tools/packaging/engine_main.py"

chmod +x "$BIN_DIR/BestInputBridge" "$BIN_DIR/BestInputFlowTap" "$BIN_DIR/best-input-engine" "$BIN_DIR/best-input-rime-bridge"

prune_electron_locales() {
  local app_path="$1"
  local resources_dir="$app_path/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources"

  if [[ ! -d "$resources_dir" ]]; then
    return
  fi

  for locale_dir in "$resources_dir"/*.lproj; do
    [[ -d "$locale_dir" ]] || continue
    case "$(basename "$locale_dir")" in
      en*.lproj|zh_CN*.lproj|zh_TW*.lproj)
        ;;
      *)
        rm -rf "$locale_dir"
        ;;
    esac
  done
}

prepare_packaged_app() {
  local app_path="$1"
  local renderer_resources_dir="$app_path/Contents/Resources/renderer"

  if [[ ! -f "$renderer_resources_dir/index.html" ]]; then
    echo "Missing packaged static renderer at $renderer_resources_dir/index.html" >&2
    exit 1
  fi

  if [[ -d "$renderer_resources_dir/node_modules" ]]; then
    echo "Static renderer unexpectedly contains node_modules." >&2
    exit 1
  fi

  prune_electron_locales "$app_path"
}

sign_electron_framework_libraries() {
  local app_path="$1"
  local libraries_dir="$app_path/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries"
  shift

  if [[ ! -d "$libraries_dir" ]]; then
    return
  fi

  find "$libraries_dir" -type f -print0 | while IFS= read -r -d '' binary_path; do
    if file "$binary_path" | grep -q "Mach-O"; then
      codesign --force --sign "$SIGNING_IDENTITY" "$@" "$binary_path"
    fi
  done
}

sign_packaged_resource_binaries() {
  local app_path="$1"
  local bin_dir="$app_path/Contents/Resources/bin"
  shift

  if [[ ! -d "$bin_dir" ]]; then
    return
  fi

  find "$bin_dir" -type f -print0 | while IFS= read -r -d '' binary_path; do
    if file "$binary_path" | grep -q "Mach-O"; then
      codesign --force --sign "$SIGNING_IDENTITY" "$@" "$binary_path"
    fi
  done
}

sign_prepared_app() {
  local app_path="$1"
  local keychain_args=()
  local timestamp_args=(--timestamp=none)

  if [[ -n "$TEMP_KEYCHAIN_PATH" ]]; then
    keychain_args=(--keychain "$TEMP_KEYCHAIN_PATH")
  fi

  if [[ -n "$SIGNING_IDENTITY" ]]; then
    if [[ "$SIGNING_TIMESTAMP_MODE" == "developer_id" ]]; then
      timestamp_args=(--timestamp)
    fi
    sign_electron_framework_libraries "$app_path" "${keychain_args[@]}" "${timestamp_args[@]}"
    sign_packaged_resource_binaries "$app_path" "${keychain_args[@]}" "${timestamp_args[@]}"
    codesign --force --deep --sign "$SIGNING_IDENTITY" "${keychain_args[@]}" --options runtime --entitlements "$DESKTOP_ENTITLEMENTS" "${timestamp_args[@]}" "$app_path"
  else
    codesign --force --deep --sign - --timestamp=none "$app_path"
  fi
  codesign --verify --deep --strict --verbose=2 "$app_path"
}

sign_dmg_outputs() {
  if [[ -z "$SIGNING_IDENTITY" ]]; then
    return
  fi

  local keychain_args=()
  local timestamp_args=(--timestamp=none)
  if [[ -n "$TEMP_KEYCHAIN_PATH" ]]; then
    keychain_args=(--keychain "$TEMP_KEYCHAIN_PATH")
  fi
  if [[ "$SIGNING_TIMESTAMP_MODE" == "developer_id" ]]; then
    timestamp_args=(--timestamp)
  fi

  find "$DESKTOP_DIR/dist" -maxdepth 1 -name "*.dmg" -print0 | while IFS= read -r -d '' dmg_path; do
    codesign --force --sign "$SIGNING_IDENTITY" "${keychain_args[@]}" "${timestamp_args[@]}" "$dmg_path"
  done
}

electron_builder_no_sign() {
  env -u CSC_LINK -u CSC_NAME -u CSC_KEY_PASSWORD -u CSC_LINK_PASSWORD CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder "$@"
}

build_prepackaged_dmg() {
  pushd "$DESKTOP_DIR" >/dev/null
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  electron_builder_no_sign --mac dir
  APP_PATH="$DESKTOP_DIR/dist/mac-arm64/Nerva Input.app"
  prepare_packaged_app "$APP_PATH"
  sign_prepared_app "$APP_PATH"
  electron_builder_no_sign --mac dmg --prepackaged "$APP_PATH"
  sign_dmg_outputs
  popd >/dev/null
}

build_prepackaged_dmg

echo "DMG output:"
find "$DESKTOP_DIR/dist" -maxdepth 1 -name "*.dmg" -print
