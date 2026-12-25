#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAW_INPUT="${BEST_INPUT_TEXTEDIT_RAW:-wozaixie code review}"
EXPECTED_TEXT="${BEST_INPUT_TEXTEDIT_EXPECTED:-我在写 code review}"
KEEP_SOURCE="${BEST_INPUT_KEEP_SOURCE:-0}"
BEST_INPUT_MODE_ID="com.bestinput.inputmethod.bestinput.BestInput"
PREVIOUS_INPUT_SOURCE_FILE="$(mktemp -t best-input-previous-source.XXXXXX)"
ACTUAL_TEXT_FILE="$(mktemp -t best-input-textedit-actual.XXXXXX)"

cleanup() {
  if [[ -s "$PREVIOUS_INPUT_SOURCE_FILE" ]]; then
    if [[ "$KEEP_SOURCE" == "1" ]]; then
      echo "keepingInputSource=$BEST_INPUT_MODE_ID"
    else
      RESTORE_SOURCE_ID="$(cat "$PREVIOUS_INPUT_SOURCE_FILE")"
      echo "restoreInputSource=$RESTORE_SOURCE_ID"
      BEST_INPUT_RESTORE_SOURCE_ID="$RESTORE_SOURCE_ID" swift - <<'SWIFT' >/dev/null 2>&1 || true
import Carbon
import Foundation

guard let sourceID = ProcessInfo.processInfo.environment["BEST_INPUT_RESTORE_SOURCE_ID"] else {
    exit(0)
}

let filter = [kTISPropertyInputSourceID as String: sourceID] as CFDictionary
if let source = (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first {
    TISSelectInputSource(source)
}
SWIFT
    fi
  fi

  rm -f "$PREVIOUS_INPUT_SOURCE_FILE" "$ACTUAL_TEXT_FILE"
}
trap cleanup EXIT

echo "Installing native Flow Bar companion and Best Input IME..."
"$ROOT_DIR/scripts/install-flow-companion-app.sh" >/dev/null
"$ROOT_DIR/scripts/install-best-input-ime.sh" >/dev/null

echo
echo "Checking whether this login session can switch to Best Input..."
"$ROOT_DIR/scripts/diagnose-best-input-ime.sh" --probe-select >/dev/null

echo
echo "Preparing TextEdit..."
osascript <<'APPLESCRIPT'
tell application "TextEdit"
    activate
    close every document saving no
    make new document
    set text of front document to ""
end tell

delay 0.5

tell application "System Events"
    tell process "TextEdit"
        set frontmost to true
    end tell
end tell
APPLESCRIPT

echo
echo "Selecting Best Input for focused TextEdit smoke..."
BEST_INPUT_PREVIOUS_SOURCE_FILE="$PREVIOUS_INPUT_SOURCE_FILE" swift - <<'SWIFT'
import Carbon
import Foundation

let bestInputModeID = "com.bestinput.inputmethod.bestinput.BestInput"
let previousFile = ProcessInfo.processInfo.environment["BEST_INPUT_PREVIOUS_SOURCE_FILE"]!

func stringProperty(_ source: TISInputSource, _ key: CFString) -> String? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFString>.fromOpaque(raw).takeUnretainedValue() as String
}

func inputSource(_ sourceID: String) -> TISInputSource? {
    let filter = [kTISPropertyInputSourceID as String: sourceID] as CFDictionary
    return (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first
}

let previous = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let previousID = stringProperty(previous, kTISPropertyInputSourceID) ?? ""
try previousID.write(toFile: previousFile, atomically: true, encoding: .utf8)

guard let bestInput = inputSource(bestInputModeID) else {
    fputs("Best Input source not found: \(bestInputModeID)\n", stderr)
    exit(2)
}

let selectStatus = TISSelectInputSource(bestInput)
let selected = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let selectedID = stringProperty(selected, kTISPropertyInputSourceID) ?? "unknown"

print("previousInputSource=\(previousID)")
print("selectStatus=\(selectStatus)")
print("selectedInputSource=\(selectedID)")

if selectStatus != noErr || selectedID != bestInputModeID {
    exit(3)
}
SWIFT

osascript <<'APPLESCRIPT'
tell application "TextEdit"
    activate
end tell
delay 0.3
tell application "System Events"
    tell process "TextEdit"
        set frontmost to true
    end tell
end tell
APPLESCRIPT

echo
echo "Driving TextEdit through the production IME path..."
BEST_INPUT_TEXTEDIT_ACTUAL_FILE="$ACTUAL_TEXT_FILE" osascript <<'APPLESCRIPT'
on escapeForShell(valueText)
    set valueText to valueText as text
    set AppleScript's text item delimiters to "'"
    set parts to text items of valueText
    set AppleScript's text item delimiters to "'\\''"
    set escaped to parts as text
    set AppleScript's text item delimiters to ""
    return "'" & escaped & "'"
end escapeForShell

set actualFile to system attribute "BEST_INPUT_TEXTEDIT_ACTUAL_FILE"

tell application "System Events"
    tell process "TextEdit"
        set frontmost to true
    end tell

    key code 13 -- w
    key code 31 -- o
    key code 6 -- z
    key code 0 -- a
    key code 34 -- i
    key code 7 -- x
    key code 34 -- i
    key code 14 -- e
    key code 49 -- space
    key code 8 -- c
    key code 31 -- o
    key code 2 -- d
    key code 14 -- e
    key code 49 -- space
    key code 15 -- r
    key code 14 -- e
    key code 9 -- v
    key code 34 -- i
    key code 14 -- e
    key code 13 -- w
    key code 36 -- return
end tell

delay 1.2

tell application "TextEdit"
    set documentText to text of front document
end tell

do shell script "printf %s " & escapeForShell(documentText) & " > " & quoted form of actualFile
APPLESCRIPT

ACTUAL_TEXT="$(cat "$ACTUAL_TEXT_FILE")"
if [[ "$ACTUAL_TEXT" != "$EXPECTED_TEXT" ]]; then
  cat >&2 <<EOF

TextEdit native IME smoke failed.

Expected:
$EXPECTED_TEXT

Actual:
$ACTUAL_TEXT

This script drives TextEdit with AppleScript/System Events only for verification.
If macOS blocks automation, grant the current terminal host Automation and
Accessibility permission for TextEdit/System Events, then retry. The production
path itself remains BestInputIME with requiresInputFocus=false and does not
require Input Monitoring.
EOF
  exit 7
fi

cat <<EOF
TextEdit native IME smoke passed.
rawInput=$RAW_INPUT
committedText=$ACTUAL_TEXT
inputSource=$BEST_INPUT_MODE_ID
invariant=BestInputCompanion candidate display requiresInputFocus=false
EOF
