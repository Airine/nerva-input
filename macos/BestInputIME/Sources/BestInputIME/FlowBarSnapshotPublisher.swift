import AppKit
import Foundation

protocol FlowBarSnapshotNotifying {
    func publish(_ snapshot: FlowBarSnapshot) throws
    func clear() throws
}

protocol FlowBarCompanionLaunching {
    func launchIfNeeded() -> Bool
}

protocol FlowBarSnapshotReplayScheduling {
    func scheduleReplay(snapshot: FlowBarSnapshot, notifier: FlowBarSnapshotNotifying)
}

enum FlowBarSnapshotNotification {
    static let name = Notification.Name("com.bestinput.flowbar.snapshot")
    static let clearName = Notification.Name("com.bestinput.flowbar.clear")
    static let payloadUserInfoKey = "payload"
}

final class DistributedFlowBarSnapshotNotifier: FlowBarSnapshotNotifying {
    func publish(_ snapshot: FlowBarSnapshot) throws {
        let payload = try snapshot.notificationPayload()
        DistributedNotificationCenter.default().postNotificationName(
            FlowBarSnapshotNotification.name,
            object: nil,
            userInfo: [FlowBarSnapshotNotification.payloadUserInfoKey: payload],
            deliverImmediately: true
        )
    }

    func clear() throws {
        DistributedNotificationCenter.default().postNotificationName(
            FlowBarSnapshotNotification.clearName,
            object: nil,
            userInfo: nil,
            deliverImmediately: true
        )
    }
}

final class FlowBarCompanionLauncher: FlowBarCompanionLaunching {
    private let bundleIdentifier: String
    private let workspace: NSWorkspace

    init(
        bundleIdentifier: String = "com.bestinput.companion",
        workspace: NSWorkspace = .shared
    ) {
        self.bundleIdentifier = bundleIdentifier
        self.workspace = workspace
    }

    func launchIfNeeded() -> Bool {
        let isRunning = workspace.runningApplications.contains {
            $0.bundleIdentifier == bundleIdentifier
        }
        guard !isRunning else {
            return false
        }

        guard let applicationURL = workspace.urlForApplication(withBundleIdentifier: bundleIdentifier) else {
            return false
        }

        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = false
        workspace.openApplication(at: applicationURL, configuration: configuration)
        return true
    }
}

final class FlowBarSnapshotReplayScheduler: FlowBarSnapshotReplayScheduling {
    private let delay: TimeInterval

    init(delay: TimeInterval = 0.25) {
        self.delay = delay
    }

    func scheduleReplay(snapshot: FlowBarSnapshot, notifier: FlowBarSnapshotNotifying) {
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            try? notifier.publish(snapshot)
        }
    }
}

final class FlowBarSnapshotPublisher {
    private let notifier: FlowBarSnapshotNotifying
    private let companionLauncher: FlowBarCompanionLaunching
    private let replayScheduler: FlowBarSnapshotReplayScheduling
    private(set) var latest: FlowBarSnapshot?

    init(
        notifier: FlowBarSnapshotNotifying = DistributedFlowBarSnapshotNotifier(),
        companionLauncher: FlowBarCompanionLaunching = FlowBarCompanionLauncher(),
        replayScheduler: FlowBarSnapshotReplayScheduling = FlowBarSnapshotReplayScheduler()
    ) {
        self.notifier = notifier
        self.companionLauncher = companionLauncher
        self.replayScheduler = replayScheduler
    }

    func publish(_ snapshot: FlowBarSnapshot) {
        latest = snapshot
        let didLaunchCompanion = companionLauncher.launchIfNeeded()
        try? notifier.publish(snapshot)
        if didLaunchCompanion {
            replayScheduler.scheduleReplay(snapshot: snapshot, notifier: notifier)
        }
    }

    func clear() {
        latest = nil
        try? notifier.clear()
    }
}
