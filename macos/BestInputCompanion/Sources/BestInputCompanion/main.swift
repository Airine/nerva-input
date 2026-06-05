import AppKit
import Carbon

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let flowBar = FlowBarWindowController()
    private let focusReader = AccessibilityFocusReader()
    private var globalHotkey: GlobalHotkey?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        let optionSpaceHotkey = GlobalHotkey(
            keyCode: 49,
            modifiers: UInt32(optionKey)
        ) { [weak self] in
            self?.showSampleFlowBar()
        }
        globalHotkey = optionSpaceHotkey

        do {
            try optionSpaceHotkey.register()
        } catch {
            print("Unable to register Option+Space hotkey: \(error.localizedDescription)")
        }
    }

    private func showSampleFlowBar() {
        flowBar.updateRawText("wo xiang yao yi ge geng hao de shu ru ti yan")
        flowBar.updateDecodeCandidates([
            EngineCandidate(text: "我想要一个更好的输入体验", source: "decode", score: 0.97),
            EngineCandidate(text: "我想要一个更好的输入法体验", source: "decode", score: 0.91),
            EngineCandidate(text: "我想要一个更好的输入条体验", source: "decode", score: 0.82)
        ])
        flowBar.updateRewriteCandidates([
            EngineCandidate(text: "我想要更顺手的输入体验。", source: "rewrite", score: 0.88),
            EngineCandidate(text: "我希望输入过程更自然、更高效。", source: "rewrite", score: 0.81)
        ])

        let focusSnapshot = focusReader.capture()
        let screenFrame = NSScreen.main?.visibleFrame ?? NSScreen.screens.first?.visibleFrame ?? .zero
        let placement = FlowPlacement.decide(
            screenFrame: screenFrame,
            focusedFrame: focusSnapshot.focusedFrame
        )

        flowBar.show(placement: placement)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
