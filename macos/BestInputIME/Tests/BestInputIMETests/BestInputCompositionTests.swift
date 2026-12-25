import XCTest
@testable import BestInputIME

final class BestInputCompositionTests: XCTestCase {
    func testMarkedTextUsesFirstEngineCandidateWithoutTakingFocus() {
        var composition = BestInputComposition()

        composition.append("wozaixie", candidates: [
            EngineCandidate(text: "我在写", source: "local", score: 10)
        ])

        XCTAssertEqual(composition.rawInput, "wozaixie")
        XCTAssertEqual(composition.markedText, "我在写")
        XCTAssertEqual(composition.defaultCommitText, "我在写")
    }

    func testUserVisibleCandidateIndexSelectsCandidate() {
        let first = EngineCandidate(text: "我在写", source: "local", score: 10)
        let second = EngineCandidate(text: "wozaixie code review", source: "local", score: 8)
        var composition = BestInputComposition()

        composition.append("wozaixie", candidates: [first, second])

        XCTAssertEqual(composition.candidate(atUserVisibleIndex: 1), first)
        XCTAssertEqual(composition.candidate(atUserVisibleIndex: 2), second)
        XCTAssertNil(composition.candidate(atUserVisibleIndex: 3))
    }

    func testDeletingLastRawCharacterClearsCandidates() {
        var composition = BestInputComposition()

        composition.append("w", candidates: [
            EngineCandidate(text: "我", source: "local", score: 1)
        ])
        composition.deleteBackward(candidates: [])

        XCTAssertTrue(composition.isEmpty)
        XCTAssertEqual(composition.markedText, "")
        XCTAssertTrue(composition.candidates.isEmpty)
    }

    func testFlowBarSnapshotExposesCandidatesWithoutOwningInputFocus() {
        var composition = BestInputComposition()
        composition.append("wozaixie", candidates: [
            EngineCandidate(text: "我在写", source: "local", score: 10),
            EngineCandidate(text: "我在写 code review", source: "local", score: 8)
        ])

        let snapshot = composition.flowBarSnapshot

        XCTAssertEqual(snapshot.rawInput, "wozaixie")
        XCTAssertEqual(snapshot.candidates.map(\.text), ["我在写", "我在写 code review"])
        XCTAssertEqual(snapshot.selectedCandidateIndex, 1)
        XCTAssertFalse(snapshot.requiresInputFocus)
    }

    func testSnapshotPublisherStoresLatestNonFocusedFlowBarState() {
        let publisher = FlowBarSnapshotPublisher(
            notifier: RecordingFlowBarSnapshotNotifier(),
            companionLauncher: RecordingFlowBarCompanionLauncher()
        )
        let snapshot = FlowBarSnapshot(
            rawInput: "wozaixie",
            candidates: [
                FlowBarCandidateSnapshot(index: 1, text: "我在写", detail: "local 10.0")
            ],
            selectedCandidateIndex: 1,
            requiresInputFocus: false
        )

        publisher.publish(snapshot)

        XCTAssertEqual(publisher.latest, snapshot)
    }

    func testSnapshotPublisherLaunchesCompanionBeforePublishing() {
        let notifier = RecordingFlowBarSnapshotNotifier()
        let launcher = RecordingFlowBarCompanionLauncher(launchResult: false)
        let publisher = FlowBarSnapshotPublisher(
            notifier: notifier,
            companionLauncher: launcher
        )
        let snapshot = FlowBarSnapshot(
            rawInput: "wozaixie",
            candidates: [
                FlowBarCandidateSnapshot(index: 1, text: "我在写", detail: "local 10.0")
            ],
            selectedCandidateIndex: 1,
            requiresInputFocus: false
        )

        publisher.publish(snapshot)

        XCTAssertEqual(launcher.launchCount, 1)
        XCTAssertEqual(notifier.publishedSnapshots, [snapshot])
    }

    func testSnapshotPublisherReplaysFirstSnapshotAfterColdLaunchingCompanion() {
        let notifier = RecordingFlowBarSnapshotNotifier()
        let launcher = RecordingFlowBarCompanionLauncher(launchResult: true)
        let scheduler = RecordingFlowBarSnapshotReplayScheduler()
        let publisher = FlowBarSnapshotPublisher(
            notifier: notifier,
            companionLauncher: launcher,
            replayScheduler: scheduler
        )
        let snapshot = FlowBarSnapshot(
            rawInput: "wozaixie",
            candidates: [
                FlowBarCandidateSnapshot(index: 1, text: "我在写", detail: "local 10.0")
            ],
            selectedCandidateIndex: 1,
            requiresInputFocus: false
        )

        publisher.publish(snapshot)

        XCTAssertEqual(notifier.publishedSnapshots, [snapshot])
        XCTAssertEqual(scheduler.scheduledSnapshots, [snapshot])
    }

    func testSnapshotPublisherDoesNotReplayWhenCompanionWasAlreadyRunning() {
        let notifier = RecordingFlowBarSnapshotNotifier()
        let launcher = RecordingFlowBarCompanionLauncher(launchResult: false)
        let scheduler = RecordingFlowBarSnapshotReplayScheduler()
        let publisher = FlowBarSnapshotPublisher(
            notifier: notifier,
            companionLauncher: launcher,
            replayScheduler: scheduler
        )
        let snapshot = FlowBarSnapshot(
            rawInput: "wozaixie",
            candidates: [
                FlowBarCandidateSnapshot(index: 1, text: "我在写", detail: "local 10.0")
            ],
            selectedCandidateIndex: 1,
            requiresInputFocus: false
        )

        publisher.publish(snapshot)

        XCTAssertTrue(scheduler.scheduledSnapshots.isEmpty)
    }

    func testSnapshotPublisherClearDoesNotLaunchCompanion() {
        let notifier = RecordingFlowBarSnapshotNotifier()
        let launcher = RecordingFlowBarCompanionLauncher()
        let publisher = FlowBarSnapshotPublisher(
            notifier: notifier,
            companionLauncher: launcher
        )

        publisher.clear()

        XCTAssertEqual(launcher.launchCount, 0)
        XCTAssertEqual(notifier.clearCount, 1)
    }

    func testSnapshotEncodesNotificationPayloadForCompanion() throws {
        let snapshot = FlowBarSnapshot(
            rawInput: "wozaixie",
            candidates: [
                FlowBarCandidateSnapshot(index: 1, text: "我在写", detail: "local 10.0")
            ],
            selectedCandidateIndex: 1,
            requiresInputFocus: false
        )

        let payload = try snapshot.notificationPayload()

        XCTAssertTrue(payload.contains("\"rawInput\":\"wozaixie\""))
        XCTAssertTrue(payload.contains("\"requiresInputFocus\":false"))
        XCTAssertTrue(payload.contains("\"text\":\"我在写\""))
    }
}

private final class RecordingFlowBarSnapshotNotifier: FlowBarSnapshotNotifying {
    private(set) var publishedSnapshots: [FlowBarSnapshot] = []
    private(set) var clearCount = 0

    func publish(_ snapshot: FlowBarSnapshot) throws {
        publishedSnapshots.append(snapshot)
    }

    func clear() throws {
        clearCount += 1
    }
}

private final class RecordingFlowBarCompanionLauncher: FlowBarCompanionLaunching {
    private let launchResult: Bool
    private(set) var launchCount = 0

    init(launchResult: Bool = false) {
        self.launchResult = launchResult
    }

    func launchIfNeeded() -> Bool {
        launchCount += 1
        return launchResult
    }
}

private final class RecordingFlowBarSnapshotReplayScheduler: FlowBarSnapshotReplayScheduling {
    private(set) var scheduledSnapshots: [FlowBarSnapshot] = []

    func scheduleReplay(snapshot: FlowBarSnapshot, notifier: FlowBarSnapshotNotifying) {
        scheduledSnapshots.append(snapshot)
    }
}
