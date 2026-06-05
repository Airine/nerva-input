import AppKit
import CoreGraphics
import Foundation

protocol FlowTextInserting {
    func insert(_ text: String, into snapshot: FocusSnapshot) async throws
}

enum InsertionAdapterError: Error {
    case failedToCreateKeyDownEvent
    case failedToCreateKeyUpEvent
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
        let previousString = pasteboard.string(forType: .string)
        pasteboard.clearContents()
        pasteboard.setString(text, forType: .string)

        if let appPID = snapshot.appPID {
            NSRunningApplication(processIdentifier: appPID)?.activate(options: [.activateIgnoringOtherApps])
        }

        do {
            try sendPasteShortcut()
        } catch {
            restorePasteboard(previousString: previousString)
            throw error
        }

        try? await Task.sleep(nanoseconds: restoreDelayNanoseconds)
        restorePasteboard(previousString: previousString)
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

    private func restorePasteboard(previousString: String?) {
        pasteboard.clearContents()
        if let previousString {
            pasteboard.setString(previousString, forType: .string)
        }
    }
}
