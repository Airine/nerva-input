import AppKit
import CoreGraphics
import Foundation

protocol FlowTextInserting {
    func insert(_ text: String, into snapshot: FocusSnapshot) async throws
}

enum InsertionAdapterError: Error {
    case failedToCreateKeyDownEvent
    case failedToCreateKeyUpEvent
    case failedToWritePasteboardString
}

final class InsertionAdapter: FlowTextInserting {
    private let pasteboard: NSPasteboard
    private let restoreDelayNanoseconds: UInt64

    init(
        pasteboard: NSPasteboard = .general,
        restoreDelayNanoseconds: UInt64 = 250_000_000
    ) {
        self.pasteboard = pasteboard
        self.restoreDelayNanoseconds = restoreDelayNanoseconds
    }

    func insert(_ text: String, into snapshot: FocusSnapshot) async throws {
        let previousItems = PasteboardSnapshot.capture(from: pasteboard)
        pasteboard.clearContents()
        guard pasteboard.setString(text, forType: .string) else {
            previousItems.restore(to: pasteboard)
            throw InsertionAdapterError.failedToWritePasteboardString
        }

        if let appPID = snapshot.appPID {
            NSRunningApplication(processIdentifier: appPID)?.activate(options: [.activateIgnoringOtherApps])
        }

        do {
            try sendPasteShortcut()
        } catch {
            throw error
        }

        try? await Task.sleep(nanoseconds: restoreDelayNanoseconds)
        previousItems.restore(to: pasteboard)
    }

    private func sendPasteShortcut() throws {
        let source = CGEventSource(stateID: .combinedSessionState)
        guard let keyDown = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(9), keyDown: true) else {
            throw InsertionAdapterError.failedToCreateKeyDownEvent
        }
        guard let keyUp = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(9), keyDown: false) else {
            throw InsertionAdapterError.failedToCreateKeyUpEvent
        }

        keyDown.flags = .maskCommand
        keyUp.flags = .maskCommand
        keyDown.post(tap: .cghidEventTap)
        keyUp.post(tap: .cghidEventTap)
    }

}

private struct PasteboardSnapshot {
    private let items: [[NSPasteboard.PasteboardType: Data]]

    static func capture(from pasteboard: NSPasteboard) -> PasteboardSnapshot {
        let items = (pasteboard.pasteboardItems ?? []).map { item in
            item.types.reduce(into: [NSPasteboard.PasteboardType: Data]()) { payload, type in
                payload[type] = item.data(forType: type)
            }
        }
        return PasteboardSnapshot(items: items)
    }

    func restore(to pasteboard: NSPasteboard) {
        pasteboard.clearContents()
        let pasteboardItems = items.map { payload in
            let item = NSPasteboardItem()
            for (type, data) in payload {
                item.setData(data, forType: type)
            }
            return item
        }

        if !pasteboardItems.isEmpty {
            pasteboard.writeObjects(pasteboardItems)
        }
    }
}
