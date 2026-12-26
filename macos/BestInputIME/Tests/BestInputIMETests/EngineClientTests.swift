import XCTest
@testable import BestInputIME

final class EngineClientTests: XCTestCase {
    func testDefaultTimeoutAllowsLongerLocalDecode() {
        XCTAssertGreaterThanOrEqual(EngineClient.defaultTimeout, 1.0)
    }

    func testPendingResultDoesNotBlockTypingAndCanBeConsumedAtCommit() {
        let request = PendingDecode()
        XCTAssertEqual(request.candidates(), [])
        let result = [EngineCandidate(text: "我", source: "local", score: 10)]
        request.finish(result)
        XCTAssertEqual(request.candidates(waitingUpTo: 0.12), result)
        XCTAssertEqual(request.candidates(), result)
    }

    func testFailedOrMalformedResponseNeverBecomesCommittedText() {
        let data = Data(#"{"status":"ok","candidates":[{"text":"我"}]}"#.utf8)
        let errorData = Data(#"{"status":"error","candidates":[{"text":"unexpected"}]}"#.utf8)
        XCTAssertEqual(EngineClient.candidates(data: data).first?.text, "我")
        XCTAssertTrue(EngineClient.candidates(data: errorData).isEmpty)
        XCTAssertTrue(EngineClient.candidates(data: nil).isEmpty)
        XCTAssertTrue(EngineClient.candidates(data: Data()).isEmpty)
        XCTAssertTrue(EngineClient.candidates(data: Data(repeating: 65, count: 300_000)).isEmpty)
    }

    func testCancellationAndTimeoutWinAgainstLateReplies() {
        let request = PendingDecode()
        request.cancel()
        XCTAssertFalse(request.finish([EngineCandidate(text: "过期", source: nil, score: nil)]))
        XCTAssertEqual(request.candidates(), [])
    }

    func testClientSendsJSONAndCompletesOnce() throws {
        let delivered = expectation(description: "received a reply")
        delivered.assertForOverFulfill = true
        let client = EngineClient { request, reply in
            XCTAssertEqual(try? JSONDecoder().decode([String: String].self, from: request), ["raw": "wo"])
            reply(Data(#"{"status":"ok","candidates":[{"text":"我"}]}"#.utf8))
            reply(nil)
        }
        let pending = try XCTUnwrap(client.start(raw: "wo") { response in
            XCTAssertEqual(response.candidates().first?.text, "我")
            delivered.fulfill()
        })
        XCTAssertEqual(pending.candidates().first?.text, "我")
        wait(for: [delivered], timeout: 1)
    }

    func testLateOrFailedResponsesCannotChangeNewComposition() {
        var input = BestInputInputSession { _ in [] }
        let candidates = [EngineCandidate(text: "我", source: nil, score: nil)]
        _ = input.handleText("w", keyCode: 0)
        _ = input.handleText("o", keyCode: 0)
        XCTAssertEqual(input.updateCandidates(candidates, for: "w"), .passThrough)
        XCTAssertEqual(input.updateCandidates([], for: "wo"), .passThrough)
        XCTAssertEqual(input.composition.markedText, "wo")
        _ = input.updateCandidates(candidates, for: "wo")
        XCTAssertEqual(input.handleText(nil, keyCode: BestInputKeyCode.return), .commit("我"))
        XCTAssertEqual(input.updateCandidates(candidates, for: "wo"), .passThrough)
        XCTAssertTrue(input.composition.isEmpty)
    }
}
