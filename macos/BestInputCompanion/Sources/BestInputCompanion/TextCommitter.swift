import AppKit
@preconcurrency import ApplicationServices
import Carbon
import CoreGraphics

protocol TextCommitPasteboard {
    func setString(_ string: String)
}

protocol TextCommitApplicationActivating {
    func activateApplication(processIdentifier: pid_t)
}

enum TextCommitKeyboardShortcut: Equatable {
    case commandV
}

protocol TextCommitKeyboardShortcutPosting {
    func post(_ shortcut: TextCommitKeyboardShortcut) -> Bool
}

enum TextCommitResult: Equatable {
    case pastedWithKeyboardShortcut
    case keyboardShortcutFailed
}

protocol TextCommitting {
    func commit(_ text: String, to processIdentifier: pid_t) -> TextCommitResult
}

struct TextCommitter: TextCommitting {
    private let pasteboard: TextCommitPasteboard
    private let applicationActivator: TextCommitApplicationActivating
    private let keyboardShortcutPoster: TextCommitKeyboardShortcutPosting

    init(
        pasteboard: TextCommitPasteboard = GeneralPasteboard(),
        applicationActivator: TextCommitApplicationActivating = RunningApplicationActivator(),
        keyboardShortcutPoster: TextCommitKeyboardShortcutPosting = SystemEventsKeyboardShortcutPoster()
    ) {
        self.pasteboard = pasteboard
        self.applicationActivator = applicationActivator
        self.keyboardShortcutPoster = keyboardShortcutPoster
    }

    func commit(_ text: String, to processIdentifier: pid_t) -> TextCommitResult {
        pasteboard.setString(text)
        applicationActivator.activateApplication(processIdentifier: processIdentifier)
        Thread.sleep(forTimeInterval: 0.16)
        return keyboardShortcutPoster.post(.commandV)
            ? .pastedWithKeyboardShortcut
            : .keyboardShortcutFailed
    }
}

private struct GeneralPasteboard: TextCommitPasteboard {
    func setString(_ string: String) {
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        pasteboard.setString(string, forType: .string)
    }
}

private struct RunningApplicationActivator: TextCommitApplicationActivating {
    func activateApplication(processIdentifier: pid_t) {
        guard let application = NSRunningApplication(processIdentifier: processIdentifier) else {
            return
        }

        application.activate()
    }
}

private struct CGKeyboardShortcutPoster: TextCommitKeyboardShortcutPosting {
    func post(_ shortcut: TextCommitKeyboardShortcut) -> Bool {
        switch shortcut {
        case .commandV:
            return postCommandV()
        }
    }

    private func postCommandV() -> Bool {
        let source = CGEventSource(stateID: .combinedSessionState)
        let keyCode = CGKeyCode(kVK_ANSI_V)

        let keyDown = CGEvent(keyboardEventSource: source, virtualKey: keyCode, keyDown: true)
        keyDown?.flags = .maskCommand
        let keyUp = CGEvent(keyboardEventSource: source, virtualKey: keyCode, keyDown: false)
        keyUp?.flags = .maskCommand

        guard let keyDown, let keyUp else {
            return false
        }

        keyDown.post(tap: .cgSessionEventTap)
        Thread.sleep(forTimeInterval: 0.02)
        keyUp.post(tap: .cgSessionEventTap)
        return true
    }
}

private struct PermissionAwareKeyboardShortcutPoster: TextCommitKeyboardShortcutPosting {
    private let cgPoster = CGKeyboardShortcutPoster()
    private let systemEventsPoster = SystemEventsKeyboardShortcutPoster()

    func post(_ shortcut: TextCommitKeyboardShortcut) -> Bool {
        if AXIsProcessTrusted() {
            return cgPoster.post(shortcut)
        } else {
            return systemEventsPoster.post(shortcut)
        }
    }
}

private struct SystemEventsKeyboardShortcutPoster: TextCommitKeyboardShortcutPosting {
    func post(_ shortcut: TextCommitKeyboardShortcut) -> Bool {
        switch shortcut {
        case .commandV:
            return postCommandV()
        }
    }

    private func postCommandV() -> Bool {
        var error: NSDictionary?
        let script = NSAppleScript(source: """
        tell application "System Events"
            keystroke "v" using {command down}
        end tell
        """)
        script?.executeAndReturnError(&error)
        return error == nil
    }
}
