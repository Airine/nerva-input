import AppKit
import InputMethodKit

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private var buffer = ""

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        guard let string, !string.isEmpty else {
            return false
        }

        buffer.append(string)
        if let client = sender as? IMKTextInput {
            client.setMarkedText(
                buffer,
                selectionRange: NSRange(location: buffer.count, length: 0),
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
                buffer,
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
        }
        buffer = ""
    }
}
