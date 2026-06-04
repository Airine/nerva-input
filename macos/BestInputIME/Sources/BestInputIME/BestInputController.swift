import AppKit
import InputMethodKit

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private let engineClient = EngineClient()
    private var buffer = ""
    private var candidates: [EngineCandidate] = []

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        guard let string, !string.isEmpty else {
            return false
        }

        buffer.append(string)
        candidates = engineClient.decode(raw: buffer)
        let display = currentCompositionText()
        if let client = sender as? IMKTextInput {
            client.setMarkedText(
                display,
                selectionRange: NSRange(location: display.utf16.count, length: 0),
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
        }
        return true
    }

    override func commitComposition(_ sender: Any!) {
        guard !buffer.isEmpty else {
            return
        }

        if let client = sender as? IMKTextInput {
            client.insertText(
                currentCompositionText(),
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
        }
        buffer = ""
        candidates = []
    }

    private func currentCompositionText() -> String {
        candidates.first?.text ?? buffer
    }
}
