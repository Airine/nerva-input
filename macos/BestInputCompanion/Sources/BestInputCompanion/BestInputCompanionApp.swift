import AppKit
import BestInputTransport
import Carbon

@main
@MainActor
struct BestInputCompanionApp {
    static var engine: URL {
        Bundle.main.bundleURL.appending(path: "Contents/Resources/bin/best-input-engine")
    }

    static func main() {
        if CommandLine.arguments.dropFirst().elementsEqual(["--check-engine"]) {
            do {
                try EngineProcess.check(executable: engine)
                print("Native companion engine pipe OK")
                return
            } catch {
                print("Bundled engine self-test failed.")
                exit(1)
            }
        }
        let app = NSApplication.shared
        let delegate = AppDelegate(options: LaunchOptions(arguments: CommandLine.arguments))
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        app.run()
    }
}

@MainActor
private final class AppDelegate: NSObject, NSApplicationDelegate {
    private let options: LaunchOptions
    private var flowBar: FlowBarWindowController?
    private let focusReader = AccessibilityFocusReader()
    private var hotkey: GlobalHotkey?
    private var receiver: FlowBarReceiver?
    private var pipe: EnginePipe?
    private var termination: DispatchSourceSignal?

    func applicationWillTerminate(_ notification: Notification) {
        pipe?.shutdown()
    }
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

        flowBar = FlowBarWindowController(
            presentationMode: options.legacyRawCapture ? .inputPrototype : .candidateDisplay
        )
        if options.legacyRawCapture {
            updateLastExternalFrontmostPID(NSWorkspace.shared.frontmostApplication?.processIdentifier)
            observeFrontmostApplications()
            registerHotkey()
        } else if CommandLine.arguments.contains("--flow-agent") {
            observeFlowBarSnapshots()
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
        // launchctl bootout does not send applicationWillTerminate.
        signal(SIGTERM, SIG_IGN)
        let source = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        source.setEventHandler { [weak self] in
            self?.pipe?.shutdown()
            exit(EXIT_SUCCESS)
        }
        termination = source
        source.resume()
        let engine = EnginePipe(executable: BestInputCompanionApp.engine)
        pipe = engine
        engine.submit(Data(#"{"raw":"wo"}"#.utf8)) { _ in }
        receiver = FlowBarReceiver(decode: engine.submit) { [weak self] payload in
            guard let payload,
                  let snapshot = try? FlowBarSnapshotMessage(payload: String(decoding: payload, as: UTF8.self))
            else {
                self?.flowBar?.clearSnapshot()
                return
            }
            self?.showFlowBar(snapshot: snapshot)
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
