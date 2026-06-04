import AppKit
import InputMethodKit

let connectionName = "BestInput_1_Connection"
let bundleIdentifier = Bundle.main.bundleIdentifier ?? "com.bestinput.ime"

_ = IMKServer(name: connectionName, bundleIdentifier: bundleIdentifier)
NSApplication.shared.run()
