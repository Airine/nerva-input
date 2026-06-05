import AppKit
import Carbon

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let flowBar = FlowBarWindowController()
    private let engineClient = EngineClient()
    private let focusReader = AccessibilityFocusReader()
    private var globalHotkey: GlobalHotkey?
    @MainActor
    private lazy var flowInputSession = FlowInputSession(
        engine: engineClient,
        presenter: flowBar
    )

    @MainActor
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        flowBar.onRawTextChanged = { [weak self] text in
            Task { @MainActor [weak self] in
                self?.flowInputSession.updateRawInput(text)
            }
        }
        flowBar.onRewriteRequested = { [weak self] in
            Task { @MainActor [weak self] in
                await self?.flowInputSession.requestRewrite()
            }
        }

        let optionSpaceHotkey = GlobalHotkey(
            keyCode: 49,
            modifiers: UInt32(optionKey)
        ) { [weak self] in
            Task { @MainActor [weak self] in
                self?.startFlowInputSession()
            }
        }
        globalHotkey = optionSpaceHotkey

        do {
            try optionSpaceHotkey.register()
        } catch {
            print("Unable to register Option+Space hotkey: \(error.localizedDescription)")
        }
    }

    @MainActor
    private func startFlowInputSession() {
        let focusSnapshot = focusReader.capture()
        let screenFrame = NSScreen.main?.visibleFrame ?? NSScreen.screens.first?.visibleFrame ?? .zero
        let placement = FlowPlacement.decide(
            screenFrame: screenFrame,
            focusedFrame: focusSnapshot.focusedFrame
        )

        flowInputSession.start(focusSnapshot: focusSnapshot, placement: placement)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
