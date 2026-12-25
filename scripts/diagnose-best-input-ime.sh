#!/usr/bin/env bash
set -euo pipefail

PROBE_SELECT=0
if [[ "${1:-}" == "--probe-select" ]]; then
  PROBE_SELECT=1
fi

BEST_INPUT_IME_PROBE_SELECT="$PROBE_SELECT" swift - <<'SWIFT'
import Carbon
import Foundation

let bundleInputSourceID = "com.bestinput.inputmethod.bestinput"
let visibleInputModeID = "com.bestinput.inputmethod.bestinput.BestInput"
let hitoolboxDomain = "com.apple.HIToolbox"
let enabledInputSourcesKey = "AppleEnabledInputSources"
let expectedConnectionName = "\(bundleInputSourceID)_Connection"
let appPath = "\(NSHomeDirectory())/Library/Input Methods/BestInputIME.app"

func stringProperty(_ source: TISInputSource, _ key: CFString) -> String? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFString>.fromOpaque(raw).takeUnretainedValue() as String
}

func boolProperty(_ source: TISInputSource, _ key: CFString) -> Bool? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFBoolean>.fromOpaque(raw).takeUnretainedValue() == kCFBooleanTrue
}

func arrayProperty(_ source: TISInputSource, _ key: CFString) -> [String]? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFArray>.fromOpaque(raw).takeUnretainedValue() as? [String]
}

func inputSource(_ sourceID: String) -> TISInputSource? {
    let filter = [kTISPropertyInputSourceID as String: sourceID] as CFDictionary
    return (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first
}

func enabledListContainsBestInputParent() -> Bool {
    let domain = UserDefaults.standard.persistentDomain(forName: hitoolboxDomain) ?? [:]
    let sources = domain[enabledInputSourcesKey] as? [[String: Any]] ?? []
    return sources.contains {
        $0["Bundle ID"] as? String == bundleInputSourceID
            && $0["InputSourceKind"] as? String == "Keyboard Input Method"
    }
}

func enabledListContainsBestInputMode() -> Bool {
    let domain = UserDefaults.standard.persistentDomain(forName: hitoolboxDomain) ?? [:]
    let sources = domain[enabledInputSourcesKey] as? [[String: Any]] ?? []
    return sources.contains {
        $0["Bundle ID"] as? String == bundleInputSourceID
            && $0["Input Mode"] as? String == visibleInputModeID
            && $0["InputSourceKind"] as? String == "Input Mode"
    }
}

print("Best Input IME diagnostics")
print("bundleInputSourceID=\(bundleInputSourceID)")
print("visibleInputModeID=\(visibleInputModeID)")
if let info = Bundle(path: appPath)?.infoDictionary {
    print("installedBundlePath=\(appPath)")
    print("installedBundleID=\(info["CFBundleIdentifier"] as? String ?? "nil")")
    print("InputMethodConnectionName=\(info["InputMethodConnectionName"] as? String ?? "nil")")
    print("expectedConnectionName=\(expectedConnectionName)")
} else {
    print("installedBundlePathMissing=\(appPath)")
}
print("AppleEnabledInputSources contains parent method=\(enabledListContainsBestInputParent())")
print("AppleEnabledInputSources contains visible mode=\(enabledListContainsBestInputMode())")

if let parent = inputSource(bundleInputSourceID) {
    print("parentTisSourceFound=true")
    print("parentTisCategory=\(stringProperty(parent, kTISPropertyInputSourceCategory) ?? "nil")")
    print("parentTisType=\(stringProperty(parent, kTISPropertyInputSourceType) ?? "nil")")
    print("parentTisEnabled=\(boolProperty(parent, kTISPropertyInputSourceIsEnabled).map(String.init) ?? "nil")")
    print("parentTisSelectable=\(boolProperty(parent, kTISPropertyInputSourceIsSelectCapable).map(String.init) ?? "nil")")
    print("parentTisSelected=\(boolProperty(parent, kTISPropertyInputSourceIsSelected).map(String.init) ?? "nil")")
} else {
    print("parentTisSourceFound=false")
}

guard let source = inputSource(visibleInputModeID) else {
    print("visibleTisSourceFound=false")
    exit(2)
}

print("visibleTisSourceFound=true")
print("visibleTisBundleID=\(stringProperty(source, kTISPropertyBundleID) ?? "nil")")
print("visibleTisCategory=\(stringProperty(source, kTISPropertyInputSourceCategory) ?? "nil")")
print("visibleTisType=\(stringProperty(source, kTISPropertyInputSourceType) ?? "nil")")
print("visibleTisLanguages=\(arrayProperty(source, kTISPropertyInputSourceLanguages)?.joined(separator: ",") ?? "nil")")
print("visibleTisASCIICapable=\(boolProperty(source, kTISPropertyInputSourceIsASCIICapable).map(String.init) ?? "nil")")
print("visibleTisEnableCapable=\(boolProperty(source, kTISPropertyInputSourceIsEnableCapable).map(String.init) ?? "nil")")
print("visibleTisEnabled=\(boolProperty(source, kTISPropertyInputSourceIsEnabled).map(String.init) ?? "nil")")
print("visibleTisSelectable=\(boolProperty(source, kTISPropertyInputSourceIsSelectCapable).map(String.init) ?? "nil")")
print("visibleTisSelected=\(boolProperty(source, kTISPropertyInputSourceIsSelected).map(String.init) ?? "nil")")

guard ProcessInfo.processInfo.environment["BEST_INPUT_IME_PROBE_SELECT"] == "1" else {
    exit(0)
}

let previous = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let previousID = stringProperty(previous, kTISPropertyInputSourceID) ?? "unknown"
let selectStatus = TISSelectInputSource(source)
let selected = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let selectedID = stringProperty(selected, kTISPropertyInputSourceID) ?? "unknown"
let restoreStatus = TISSelectInputSource(previous)
let restored = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let restoredID = stringProperty(restored, kTISPropertyInputSourceID) ?? "unknown"

print("probePrevious=\(previousID)")
print("probeSelectStatus=\(selectStatus)")
print("probeSelected=\(selectedID)")
print("probeRestoreStatus=\(restoreStatus)")
print("probeRestored=\(restoredID)")

if selectStatus != noErr || selectedID != visibleInputModeID {
    exit(3)
}
SWIFT

APP_PATH="$HOME/Library/Input Methods/BestInputIME.app"
INFO_PLIST="$APP_PATH/Contents/Info.plist"
CONNECTION_NAME=""
if [[ -f "$INFO_PLIST" ]]; then
  CONNECTION_NAME="$(/usr/libexec/PlistBuddy -c 'Print :InputMethodConnectionName' "$INFO_PLIST" 2>/dev/null || true)"
fi

ENTITLEMENTS="$(codesign -d --entitlements :- "$APP_PATH" 2>/dev/null || true)"
if [[ -n "$CONNECTION_NAME" && "$ENTITLEMENTS" == *"$CONNECTION_NAME"* ]]; then
  echo "machRegisterEntitlementContainsConnection=true"
else
  echo "machRegisterEntitlementContainsConnection=false"
fi

if command -v rg >/dev/null 2>&1; then
  LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  DUPLICATE_COUNT="$("$LSREGISTER" -dump 2>/dev/null | rg -c "identifier:\\s+com\\.bestinput\\.inputmethod\\.bestinput" || true)"
  echo "launchServicesBestInputRegistrations=$DUPLICATE_COUNT"
fi
