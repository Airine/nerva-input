import AppKit
import InputMethodKit

private enum KeyCode {
    static let `return` = 36
    static let escape = 53
    static let delete = 51
    static let space = 49
}

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private let engineClient = EngineClient()
    private var buffer = ""
    private var candidates: [EngineCandidate] = []

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        if keyCode == KeyCode.return {
            guard !buffer.isEmpty else {
                return false
            }
            commitComposition(sender)
            return true
        }

        if keyCode == KeyCode.escape {
            guard !buffer.isEmpty else {
                return false
            }
            clearComposition(client: sender as? IMKTextInput)
            return true
        }

        if keyCode == KeyCode.delete {
            guard !buffer.isEmpty else {
                return false
            }
            buffer.removeLast()
            refreshComposition(client: sender as? IMKTextInput)
            return true
        }

        guard let string, !string.isEmpty else {
            return false
        }

        if let index = candidateIndex(for: string) {
            if let client = sender as? IMKTextInput {
                client.insertText(
                    candidates[index].text,
                    replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
                )
            }
            buffer = ""
            candidates = []
            return true
        }

        buffer.append(string)
        refreshComposition(client: sender as? IMKTextInput)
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

    private func clearComposition(client: IMKTextInput?) {
        buffer = ""
        candidates = []
        client?.setMarkedText(
            "",
            selectionRange: NSRange(location: 0, length: 0),
            replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
        )
    }

    private func refreshComposition(client: IMKTextInput?) {
        if buffer.isEmpty {
            candidates = []
        } else {
            candidates = engineClient.decode(raw: buffer)
        }

        let display = currentCompositionText()
        client?.setMarkedText(
            display,
            selectionRange: NSRange(location: display.utf16.count, length: 0),
            replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
        )
    }

    private func currentCompositionText() -> String {
        candidates.first?.text ?? buffer
    }

    private func candidateIndex(for string: String) -> Int? {
        guard string.count == 1, let digit = Int(string), digit >= 1, digit <= 9 else {
            return nil
        }

        let index = digit - 1
        return index < candidates.count ? index : nil
    }
}
