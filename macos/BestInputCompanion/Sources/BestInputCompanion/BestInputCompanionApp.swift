import AppKit
import Carbon

@main
@MainActor
struct BestInputCompanionApp {
    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate(options: LaunchOptions(arguments: CommandLine.arguments))
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }
}

@MainActor
private final class AppDelegate: NSObject, NSApplicationDelegate {
    private let options: LaunchOptions
    private var flowBar: FlowBarWindowController?
    private let focusReader = AccessibilityFocusReader()
    private var hotkey: GlobalHotkey?
    private var snapshotObserver: NSObjectProtocol?
    private var clearSnapshotObserver: NSObjectProtocol?
    private var lastExternalFrontmostPID: pid_t?

    init(options: LaunchOptions) {
        self.options = options
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if options.diagnosePermissions {
            print("BestInputCompanion accessibility trusted: \(focusReader.hasPermission())")
            NSApp.terminate(nil)
            return
        }

        let flowBar = FlowBarWindowController()
        self.flowBar = flowBar
        updateLastExternalFrontmostPID(NSWorkspace.shared.frontmostApplication?.processIdentifier)
        observeFrontmostApplications()
        observeFlowBarSnapshots()
        if options.legacyRawCapture {
            registerHotkey()
        }

        if options.showOnLaunch {
            showFlowBar()
        }

        if options.smokeMode {
            print("BestInputCompanion smoke: Flow Bar window shown")
            Timer.scheduledTimer(withTimeInterval: 0.8, repeats: false) { _ in
                Task { @MainActor in
                    NSApp.terminate(nil)
                }
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    private func registerHotkey() {
        let hotkey = GlobalHotkey(
            keyCode: UInt32(kVK_Space),
            modifiers: UInt32(optionKey)
        ) { [weak self] in
            self?.showFlowBar()
        }

        do {
            try hotkey.register()
            self.hotkey = hotkey
            print("BestInputCompanion hotkey registered: Option+Space")
        } catch {
            print("BestInputCompanion hotkey registration failed: \(error.localizedDescription)")
        }
    }

    private func showFlowBar() {
        let accessibilityTrusted = focusReader.hasPermission()
        let snapshot = focusReader.capture(promptIfNeeded: false)
        let frontmostPID = FlowTargetApplication.resolve(
            accessibilityPID: NSWorkspace.shared.frontmostApplication?.processIdentifier,
            frontmostPID: lastExternalFrontmostPID
        )
        let targetPID = FlowTargetApplication.resolve(
            accessibilityPID: snapshot.appPID,
            frontmostPID: frontmostPID
        )
        let targetFocusedElement = snapshot.focusedElement ?? focusReader.focusedTextElement(in: targetPID)
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let placement = FlowPlacement.decide(screenFrame: screenFrame, focusedFrame: snapshot.focusedFrame)
        flowBar?.show(
            placement: placement,
            rawInput: options.rawInput,
            targetApplicationPID: targetPID,
            targetFocusedElement: targetFocusedElement,
            requiresAccessibilityPermission: !accessibilityTrusted
        )
        scheduleAutoSubmitIfNeeded()
    }

    private func scheduleAutoSubmitIfNeeded() {
        guard let autoSubmitAfter = options.autoSubmitAfter else {
            return
        }

        Timer.scheduledTimer(withTimeInterval: autoSubmitAfter, repeats: false) { [weak self] _ in
            Task { @MainActor in
                self?.flowBar?.submitDefault()
            }
        }
    }

    private func observeFrontmostApplications() {
        NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard
                let application = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            else {
                return
            }

            Task { @MainActor in
                self?.updateLastExternalFrontmostPID(application.processIdentifier)
            }
        }
    }

    private func observeFlowBarSnapshots() {
        snapshotObserver = DistributedNotificationCenter.default().addObserver(
            forName: FlowBarSnapshotNotification.name,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard
                let payload = notification.userInfo?[FlowBarSnapshotNotification.payloadUserInfoKey] as? String,
                let snapshot = try? FlowBarSnapshotMessage(payload: payload)
            else {
                return
            }

            Task { @MainActor in
                self?.showFlowBar(snapshot: snapshot)
            }
        }

        clearSnapshotObserver = DistributedNotificationCenter.default().addObserver(
            forName: FlowBarSnapshotNotification.clearName,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.flowBar?.window?.orderOut(nil)
            }
        }
    }

    private func showFlowBar(snapshot: FlowBarSnapshotMessage) {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let placement = FlowPlacement.decide(screenFrame: screenFrame, focusedFrame: nil)
        flowBar?.show(snapshot: snapshot, placement: placement)
    }

    private func updateLastExternalFrontmostPID(_ pid: pid_t?) {
        lastExternalFrontmostPID = FlowTargetApplication.resolve(
            accessibilityPID: pid,
            frontmostPID: lastExternalFrontmostPID
        )
    }
}
