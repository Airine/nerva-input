import AppKit
import InputMethodKit

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private let engineClient = EngineClient()
    private let flowBarPublisher = FlowBarSnapshotPublisher()
    private lazy var inputSession = BestInputInputSession { [engineClient] raw in
        raw.isEmpty ? [] : engineClient.decode(raw: raw)
    }

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        debugLog("inputText string=\(string ?? "nil") keyCode=\(keyCode) flags=\(flags)")
        let modifiers = NSEvent.ModifierFlags(rawValue: UInt(flags))
        return route(characters: string, keyCode: keyCode, modifiers: modifiers, client: sender as? IMKTextInput)
    }

    override func handle(_ event: NSEvent!, client sender: Any!) -> Bool {
        guard let event, event.type == .keyDown else {
            return false
        }

        debugLog("handleEvent characters=\(event.characters ?? "nil") keyCode=\(event.keyCode) modifiers=\(event.modifierFlags.rawValue)")
        return route(
            characters: event.characters,
            keyCode: Int(event.keyCode),
            modifiers: event.modifierFlags,
            client: sender as? IMKTextInput
        )
    }

    /// Decides, at the IMK boundary, whether a key event belongs to the composition
    /// or should be handed back to the focused app. Keeping this gate here (rather than
    /// inside `BestInputInputSession`) means shortcuts and navigation keys never start
    /// or corrupt a composition, so the host app keeps full control of the keyboard.
    private func route(characters: String?, keyCode: Int, modifiers: NSEvent.ModifierFlags, client: IMKTextInput?) -> Bool {
        let hasShortcutModifier = !modifiers.intersection([.command, .control]).isEmpty
        guard BestInputKeyGate.feedsComposition(
            characters: characters,
            keyCode: keyCode,
            hasShortcutModifier: hasShortcutModifier
        ) else {
            // Shortcuts (⌘C/⌃A) and navigation keys (arrows, function keys) belong to the
            // host app. Commit any in-flight composition first so the key acts on settled
            // text, then hand the event back without consuming it.
            return passThroughCommitting(client: client)
        }

        return apply(inputSession.handleText(characters, keyCode: keyCode), client: client)
    }

    private func passThroughCommitting(client: IMKTextInput?) -> Bool {
        guard !inputSession.composition.isEmpty else {
            return false
        }

        _ = apply(inputSession.handleText(nil, keyCode: BestInputKeyCode.return), client: client)
        return false
    }

    override func didCommand(by selector: Selector!, client sender: Any!) -> Bool {
        debugLog("didCommand selector=\(selector.map { NSStringFromSelector($0) } ?? "nil")")
        let keyCode: Int
        switch selector {
        case Selector(("insertSpace:")):
            keyCode = BestInputKeyCode.space
        case #selector(NSResponder.insertNewline(_:)):
            keyCode = BestInputKeyCode.return
        case #selector(NSResponder.insertTab(_:)):
            keyCode = BestInputKeyCode.tab
        case #selector(NSResponder.deleteBackward(_:)):
            keyCode = BestInputKeyCode.delete
        case #selector(NSResponder.cancelOperation(_:)):
            keyCode = BestInputKeyCode.escape
        default:
            return false
        }

        return apply(inputSession.handleText(nil, keyCode: keyCode), client: sender as? IMKTextInput)
    }

    override func commitComposition(_ sender: Any!) {
        debugLog("commitComposition")
        _ = apply(inputSession.handleText(nil, keyCode: BestInputKeyCode.return), client: sender as? IMKTextInput)
    }

    private func apply(_ action: BestInputSessionAction, client: IMKTextInput?) -> Bool {
        debugLog("action=\(action)")
        switch action {
        case .passThrough:
            return false
        case let .updateMarkedText(display, snapshot):
            flowBarPublisher.publish(snapshot)
            client?.setMarkedText(
                display,
                selectionRange: NSRange(location: display.utf16.count, length: 0),
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
            return true
        case let .commit(text):
            client?.insertText(
                text,
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
            flowBarPublisher.clear()
            return true
        case .clearMarkedText:
            flowBarPublisher.clear()
            client?.setMarkedText(
                "",
                selectionRange: NSRange(location: 0, length: 0),
                replacementRange: NSRange(location: NSNotFound, length: NSNotFound)
            )
            return true
        }
    }

    private func debugLog(_ message: String) {
        let path = "/tmp/bestinput-ime-debug-events"
        guard FileManager.default.fileExists(atPath: path) else {
            return
        }

        let line = "\(Date()) \(message)\n"
        if let data = line.data(using: .utf8),
           let handle = FileHandle(forWritingAtPath: path) {
            handle.seekToEndOfFile()
            handle.write(data)
            try? handle.close()
        }
    }
}
