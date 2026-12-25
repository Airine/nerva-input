#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_PYTHON_BIN="$(python -c 'import sys; print(sys.executable)')"
PYTHON_BIN="${BEST_INPUT_ENGINE_PYTHON:-$DEFAULT_PYTHON_BIN}"
LABEL="com.bestinput.engine"
PLIST="$HOME/Library/LaunchAgents/com.bestinput.engine.plist"
LOG_DIR="$HOME/Library/Logs/BestInput"
PORT="${BEST_INPUT_METHOD_SERVICE_PORT:-8765}"
HEALTH_URL="http://127.0.0.1:8765/health"
GUI_DOMAIN="gui/$(id -u)"

mkdir -p "$(dirname "$PLIST")" "$LOG_DIR"

cat >"$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PYTHON_BIN</string>
    <string>-m</string>
    <string>best_input_method</string>
    <string>serve</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$ROOT_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PYTHONPATH</key>
    <string>$ROOT_DIR/src</string>
    <key>BEST_INPUT_METHOD_SERVICE_HOST</key>
    <string>127.0.0.1</string>
    <key>BEST_INPUT_METHOD_SERVICE_PORT</key>
    <string>$PORT</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_DIR/engine.out.log</string>
  <key>StandardErrorPath</key>
  <string>$LOG_DIR/engine.err.log</string>
</dict>
</plist>
PLIST

launchctl bootout "$GUI_DOMAIN" "$PLIST" >/dev/null 2>&1 || true
launchctl bootstrap "$GUI_DOMAIN" "$PLIST"
launchctl kickstart -k "$GUI_DOMAIN/$LABEL"

echo "engineCommand=python -m best_input_method serve"

for _ in {1..30}; do
  if curl --noproxy '*' -fsS "$HEALTH_URL" >/dev/null; then
    echo "engineLaunchAgent=$PLIST"
    echo "engineHealth=$HEALTH_URL"
    exit 0
  fi
  sleep 0.2
done

cat >&2 <<EOF
Best Input engine LaunchAgent was installed, but health check failed.

LaunchAgent:
$PLIST

Logs:
$LOG_DIR/engine.out.log
$LOG_DIR/engine.err.log
EOF
exit 5
