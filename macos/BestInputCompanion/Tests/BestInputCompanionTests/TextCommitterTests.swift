import Testing
@testable import BestInputCompanion

@Test func committerWritesTextThenPastesIntoCapturedTargetApplication() {
    let pasteboard = RecordingPasteboard()
    let activation = RecordingApplicationActivator()
    let keyboard = RecordingKeyboardShortcutPoster()
    let committer = TextCommitter(
        pasteboard: pasteboard,
        applicationActivator: activation,
        keyboardShortcutPoster: keyboard
    )

    let result = committer.commit("我在写 code review", to: 106_298)

    #expect(pasteboard.string == "我在写 code review")
    #expect(activation.activatedPIDs == [106_298])
    #expect(keyboard.shortcuts == [.commandV])
    #expect(result == .pastedWithKeyboardShortcut)
}

private final class RecordingPasteboard: TextCommitPasteboard {
    var string: String?

    func setString(_ string: String) {
        self.string = string
    }
}

private final class RecordingApplicationActivator: TextCommitApplicationActivating {
    var activatedPIDs: [Int32] = []

    func activateApplication(processIdentifier: Int32) {
        activatedPIDs.append(processIdentifier)
    }
}

private final class RecordingKeyboardShortcutPoster: TextCommitKeyboardShortcutPosting {
    var shortcuts: [TextCommitKeyboardShortcut] = []

    func post(_ shortcut: TextCommitKeyboardShortcut) -> Bool {
        shortcuts.append(shortcut)
        return true
    }
}
