import AppKit
import InputMethodKit

@objc(BestInputController)
final class BestInputController: IMKInputController {
    private let engineClient = EngineClient()
    private let flowBarPublisher = FlowBarSnapshotPublisher()
    private var inputSession = BestInputInputSession { _ in [] }
    private var pending: PendingDecode?

    override func inputText(_ string: String!, key keyCode: Int, modifiers flags: Int, client sender: Any!) -> Bool {
        let modifiers = NSEvent.ModifierFlags(rawValue: UInt(flags))
        return route(characters: string, keyCode: keyCode, modifiers: modifiers, client: sender as? IMKTextInput)
    }

    override func handle(_ event: NSEvent!, client sender: Any!) -> Bool {
        guard let event, event.type == .keyDown else {
            return false
        }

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

        return handleInput(characters, keyCode: keyCode, client: client)
    }

    private func passThroughCommitting(client: IMKTextInput?) -> Bool {
        guard !inputSession.composition.isEmpty else {
            return false
        }

        _ = handleInput(nil, keyCode: BestInputKeyCode.return, client: client)
        return false
    }

    override func didCommand(by selector: Selector!, client sender: Any!) -> Bool {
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

        return handleInput(nil, keyCode: keyCode, client: sender as? IMKTextInput)
    }

    override func commitComposition(_ sender: Any!) {
        _ = handleInput(nil, keyCode: BestInputKeyCode.return, client: sender as? IMKTextInput)
    }

    override func deactivateServer(_ sender: Any!) {
        pending?.cancel()
        pending = nil
        flowBarPublisher.clear()
        super.deactivateServer(sender)
        _ = inputSession.handleText(nil, keyCode: BestInputKeyCode.escape)
    }

    private func handleInput(_ string: String?, keyCode: Int, client: IMKTextInput?) -> Bool {
        guard let client else { return false }
        let previous = inputSession.composition.rawInput
        let selecting = keyCode == BestInputKeyCode.return || keyCode == BestInputKeyCode.tab
            || (string.flatMap(Int.init).map { (1...9).contains($0) } ?? false)
        if selecting, let pending {
            let ready = pending.candidates(waitingUpTo: 0.12)
            if !ready.isEmpty {
                self.pending = nil
                _ = inputSession.updateCandidates(ready, for: previous)
            }
        }
        let action = inputSession.handleText(string, keyCode: keyCode)
        let raw = inputSession.composition.rawInput
        if raw != previous {
            pending?.cancel()
            pending = nil
            if !raw.isEmpty {
                pending = engineClient.start(raw: raw) { [weak self, weak target = client as AnyObject] response in
                    guard let self, self.pending === response, let target = target as? IMKTextInput else { return }
                    self.pending = nil
                    let update = self.inputSession.updateCandidates(response.candidates(), for: raw)
                    _ = self.apply(update, client: target)
                }
            }
        }
        return apply(action, client: client)
    }

    private func apply(_ action: BestInputSessionAction, client: IMKTextInput?) -> Bool {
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
}
