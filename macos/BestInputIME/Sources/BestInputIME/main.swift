import AppKit
import InputMethodKit

final class BestInputApplication: NSApplication {
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }
}

private let connectionName = Bundle.main.infoDictionary?["InputMethodConnectionName"] as? String
    ?? "BestInput_1_Connection"
private let bundleIdentifier = Bundle.main.bundleIdentifier ?? "com.bestinput.inputmethod.bestinput"
private let server = IMKServer(name: connectionName, bundleIdentifier: bundleIdentifier)

NSApplication.shared.run()
