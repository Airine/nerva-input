import AppKit
import InputMethodKit

let connectionName = Bundle.main.infoDictionary?["InputMethodConnectionName"] as? String
    ?? "com.bestinput.inputmethod.bestinput_Connection"
let bundleIdentifier = Bundle.main.bundleIdentifier ?? "com.bestinput.inputmethod.bestinput"

_ = IMKServer(name: connectionName, bundleIdentifier: bundleIdentifier)
NSApplication.shared.run()
