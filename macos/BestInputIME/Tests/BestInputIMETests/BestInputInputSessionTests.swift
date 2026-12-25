import XCTest
@testable import BestInputIME

final class BestInputInputSessionTests: XCTestCase {
    func testDigitPassesThroughWhenThereIsNoActiveComposition() {
        var session = BestInputInputSession(decode: { _ in [] })

        let action = session.handleText("1", keyCode: 18)

        XCTAssertEqual(action, .passThrough)
        XCTAssertTrue(session.composition.isEmpty)
    }

    func testDigitSelectsUserVisibleCandidateWhenCompositionIsActive() {
        var session = BestInputInputSession(decode: { raw in
            XCTAssertEqual(raw, "wozaixie")
            return [
                EngineCandidate(text: "我在写", source: "local", score: 10),
                EngineCandidate(text: "我在写 code review", source: "local", score: 8)
            ]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        let action = session.handleText("2", keyCode: 19)

        XCTAssertEqual(action, .commit("我在写 code review"))
        XCTAssertTrue(session.composition.isEmpty)
    }

    func testReturnCommitsDefaultCandidateAndClearsComposition() {
        var session = BestInputInputSession(decode: { _ in
            [EngineCandidate(text: "我在写", source: "local", score: 10)]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        let action = session.handleText(nil, keyCode: BestInputKeyCode.return)

        XCTAssertEqual(action, .commit("我在写"))
        XCTAssertTrue(session.composition.isEmpty)
    }

    func testSpaceKeyCodeAppendsWhitespaceWhenCompositionIsActive() {
        var decodedRawInputs: [String] = []
        var session = BestInputInputSession(decode: { raw in
            decodedRawInputs.append(raw)
            return [
                EngineCandidate(text: raw == "wozaixie code" ? "我在写 code" : raw, source: "local", score: 10)
            ]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        _ = session.handleText(nil, keyCode: BestInputKeyCode.space)
        let action = session.handleText("code", keyCode: 0)

        guard case let .updateMarkedText(markedText, snapshot) = action else {
            XCTFail("Expected updateMarkedText action")
            return
        }
        XCTAssertEqual(decodedRawInputs, ["wozaixie", "wozaixie ", "wozaixie code"])
        XCTAssertEqual(session.composition.rawInput, "wozaixie code")
        XCTAssertEqual(markedText, "我在写 code")
        XCTAssertEqual(snapshot.rawInput, "wozaixie code")
        XCTAssertFalse(snapshot.requiresInputFocus)
    }

    func testTabSwitchesSelectedCandidateInFlowBarSnapshot() {
        var session = BestInputInputSession(decode: { _ in
            [
                EngineCandidate(text: "我在写", source: "local", score: 10),
                EngineCandidate(text: "我在写 code review", source: "local", score: 8)
            ]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        let action = session.handleText(nil, keyCode: BestInputKeyCode.tab)

        guard case let .updateMarkedText(markedText, snapshot) = action else {
            XCTFail("Expected updateMarkedText action")
            return
        }
        XCTAssertEqual(markedText, "我在写 code review")
        XCTAssertEqual(snapshot.selectedCandidateIndex, 2)
        XCTAssertFalse(snapshot.requiresInputFocus)
    }

    func testReturnCommitsSelectedCandidateAfterTabSwitch() {
        var session = BestInputInputSession(decode: { _ in
            [
                EngineCandidate(text: "我在写", source: "local", score: 10),
                EngineCandidate(text: "我在写 code review", source: "local", score: 8)
            ]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        _ = session.handleText(nil, keyCode: BestInputKeyCode.tab)
        let action = session.handleText(nil, keyCode: BestInputKeyCode.return)

        XCTAssertEqual(action, .commit("我在写 code review"))
        XCTAssertTrue(session.composition.isEmpty)
    }

    func testEscapeClearsActiveCompositionWithoutCommitting() {
        var session = BestInputInputSession(decode: { _ in
            [EngineCandidate(text: "我在写", source: "local", score: 10)]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        let action = session.handleText(nil, keyCode: BestInputKeyCode.escape)

        XCTAssertEqual(action, .clearMarkedText)
        XCTAssertTrue(session.composition.isEmpty)
    }

    func testDeleteUpdatesMarkedTextAndSnapshotWithoutRequestingInputFocus() {
        var session = BestInputInputSession(decode: { raw in
            [
                EngineCandidate(text: raw == "wozaixie" ? "我在写" : "我在", source: "local", score: 10)
            ]
        })

        _ = session.handleText("wozaixie", keyCode: 0)
        let action = session.handleText(nil, keyCode: BestInputKeyCode.delete)

        guard case let .updateMarkedText(markedText, snapshot) = action else {
            XCTFail("Expected updateMarkedText action")
            return
        }
        XCTAssertEqual(session.composition.rawInput, "wozaixi")
        XCTAssertEqual(markedText, "我在")
        XCTAssertFalse(snapshot.requiresInputFocus)
    }
}
