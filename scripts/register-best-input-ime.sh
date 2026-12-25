#!/usr/bin/env bash
set -euo pipefail

APP_PATH="${1:-$HOME/Library/Input Methods/BestInputIME.app}"

swift - "$APP_PATH" <<'SWIFT'
import Carbon
import Foundation

let bundleInputSourceID = "com.bestinput.inputmethod.bestinput"
let visibleInputModeID = "com.bestinput.inputmethod.bestinput.BestInput"
let hitoolboxDomain = "com.apple.HIToolbox"
let enabledInputSourcesKey = "AppleEnabledInputSources"
let appPath = CommandLine.arguments[1]
let appURL = URL(fileURLWithPath: appPath, isDirectory: true) as CFURL

func boolProperty(_ source: TISInputSource, _ key: CFString) -> Bool? {
    guard let raw = TISGetInputSourceProperty(source, key) else { return nil }
    return Unmanaged<CFBoolean>.fromOpaque(raw).takeUnretainedValue() == kCFBooleanTrue
}

func inputSource(_ sourceID: String) -> TISInputSource? {
    let filter = [
        kTISPropertyInputSourceID as String: sourceID
    ] as CFDictionary

    return (TISCreateInputSourceList(filter, true)?.takeRetainedValue() as? [TISInputSource])?.first
}

func stateSummary(_ source: TISInputSource) -> String {
    let enableCapable = boolProperty(source, kTISPropertyInputSourceIsEnableCapable).map(String.init) ?? "nil"
    let enabled = boolProperty(source, kTISPropertyInputSourceIsEnabled).map(String.init) ?? "nil"
    let selectable = boolProperty(source, kTISPropertyInputSourceIsSelectCapable).map(String.init) ?? "nil"
    return "enableCapable=\(enableCapable),enabled=\(enabled),selectable=\(selectable)"
}

let registerStatus = TISRegisterInputSource(appURL)
guard registerStatus == noErr else {
    fatalError("TISRegisterInputSource failed: \(registerStatus)")
}

guard let parentInputMethod = inputSource(bundleInputSourceID) else {
    fatalError("Best Input parent method not found after registration: \(bundleInputSourceID)")
}

guard let visibleInputMode = inputSource(visibleInputModeID) else {
    fatalError("Best Input visible mode not found after registration: \(visibleInputModeID)")
}

print("parentBeforeEnable=\(stateSummary(parentInputMethod))")
print("visibleBeforeEnable=\(stateSummary(visibleInputMode))")

let parentEnableStatus = TISEnableInputSource(parentInputMethod)
guard parentEnableStatus == noErr else {
    fatalError("TISEnableInputSource parent input method failed: \(parentEnableStatus)")
}

let visibleEnableStatus = TISEnableInputSource(visibleInputMode)
guard visibleEnableStatus == noErr else {
    fatalError("TISEnableInputSource visible input mode failed: \(visibleEnableStatus)")
}

if let parentAfterEnable = inputSource(bundleInputSourceID) {
    print("parentAfterEnable=\(stateSummary(parentAfterEnable))")
}
if let visibleAfterEnable = inputSource(visibleInputModeID) {
    print("visibleAfterEnable=\(stateSummary(visibleAfterEnable))")
}

func containsSource(_ source: [String: Any], in sources: [[String: Any]]) -> Bool {
    sources.contains { existing in
        existing["InputSourceKind"] as? String == source["InputSourceKind"] as? String
            && existing["Bundle ID"] as? String == source["Bundle ID"] as? String
            && existing["Input Mode"] as? String == source["Input Mode"] as? String
    }
}

func enableInHIToolboxPreferences() {
    let defaults = UserDefaults.standard
    var domain = defaults.persistentDomain(forName: hitoolboxDomain) ?? [:]
    var enabledSources = domain[enabledInputSourcesKey] as? [[String: Any]] ?? []
    let inputMethodSource: [String: Any] = [
        "Bundle ID": bundleInputSourceID,
        "InputSourceKind": "Keyboard Input Method"
    ]
    let inputModeSource: [String: Any] = [
        "Bundle ID": bundleInputSourceID,
        "Input Mode": visibleInputModeID,
        "InputSourceKind": "Input Mode"
    ]

    for source in [inputMethodSource, inputModeSource] {
        if !containsSource(source, in: enabledSources) {
            enabledSources.append(source)
        }
    }

    domain[enabledInputSourcesKey] = enabledSources
    defaults.setPersistentDomain(domain, forName: hitoolboxDomain)
    defaults.synchronize()
}

enableInHIToolboxPreferences()

if ProcessInfo.processInfo.environment["BEST_INPUT_IME_SELECT"] == "1" {
    let selectStatus = TISSelectInputSource(visibleInputMode)
    guard selectStatus == noErr else {
        fatalError("TISSelectInputSource failed: \(selectStatus)")
    }
}

print("Registered \(bundleInputSourceID)")
print("Enabled parent \(bundleInputSourceID)")
print("Enabled \(visibleInputModeID)")
print("Updated \(hitoolboxDomain) \(enabledInputSourcesKey)")
SWIFT
