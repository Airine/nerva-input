import AppKit
import InputMethodKit

private let connectionName = Bundle.main.infoDictionary?["InputMethodConnectionName"] as? String
    ?? "BestInputIME_1_Connection"
private let bundleIdentifier = Bundle.main.bundleIdentifier ?? "com.bestinput.inputmethod.bestinput"
private let server = IMKServer(name: connectionName, bundleIdentifier: bundleIdentifier)

NSApplication.shared.run()
