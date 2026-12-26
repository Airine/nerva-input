#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# != 1 || "$1" != --select ]]; then
  echo "Pass --select to explicitly switch input sources." >&2
  exit 64
fi
BEST_INPUT_MODE_ID="com.bestinput.inputmethod.bestinput.BestInput"

"$ROOT_DIR/scripts/diagnose-best-input-ime.sh" >/dev/null

BEST_INPUT_MODE_ID="$BEST_INPUT_MODE_ID" swift - <<'SWIFT'
import Carbon
import Foundation

let bestInputModeID = ProcessInfo.processInfo.environment["BEST_INPUT_MODE_ID"]!

func stringProperty(_ source: TISInputSource, _ key: CFString) -> String? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFString>.fromOpaque(raw).takeUnretainedValue() as String
}

let filter = [kTISPropertyInputSourceID as String: bestInputModeID] as CFDictionary
guard let bestInput = (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first else {
    fputs("Best Input source not found: \(bestInputModeID)\n", stderr)
    exit(2)
}

let selectStatus = TISSelectInputSource(bestInput)
let selected = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let selectedID = stringProperty(selected, kTISPropertyInputSourceID) ?? "unknown"

print("selectStatus=\(selectStatus)")
print("selectedInputSource=\(selectedID)")

if selectStatus != noErr || selectedID != bestInputModeID {
    exit(3)
}

print("Best Input is selected. The input menu checkmark should now be on Best Input.")
SWIFT
