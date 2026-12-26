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

    func testPublisherUsesOneOrderedStreamWithoutReplay() throws {
        var messages: [Data?] = []
        let publisher = FlowBarSnapshotPublisher { messages.append($0) }
        var composition = BestInputComposition()
        publisher.clear()
        XCTAssertTrue(messages.isEmpty)
        composition.append("w", candidates: [])
        publisher.publish(composition.flowBarSnapshot)
        composition.append("o", candidates: [EngineCandidate(text: "我", source: "local", score: 10)])
        publisher.publish(composition.flowBarSnapshot)
        XCTAssertEqual(publisher.latest, composition.flowBarSnapshot)
        publisher.clear()
        publisher.clear()
        XCTAssertNil(publisher.latest)
        XCTAssertEqual(messages.count, 3)
        let values = try messages.compactMap { $0 }.map { try JSONDecoder().decode(FlowBarSnapshot.self, from: $0) }
        XCTAssertEqual(values.map(\.rawInput), ["w", "wo"])
        XCTAssertTrue(values.allSatisfy { !$0.requiresInputFocus })
        XCTAssertNil(messages.last!)
    }

    func testPublisherNeverRequestsKeyboardFocus() {
        var messages: [Data?] = []
        let publisher = FlowBarSnapshotPublisher { messages.append($0) }
        publisher.publish(FlowBarSnapshot(
            rawInput: "unexpected", candidates: [], selectedCandidateIndex: nil, requiresInputFocus: true
        ))
        XCTAssertTrue(messages.isEmpty)
        XCTAssertNil(publisher.latest)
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
