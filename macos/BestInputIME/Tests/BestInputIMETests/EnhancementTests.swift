import AppKit
import XCTest
import BestInputTransport
@testable import BestInputIME

final class EnhancementTests: XCTestCase {
    private let first = EngineCandidate(text: "我", source: "baseline", score: 1)
    private let second = EngineCandidate(text: "握", source: "baseline", score: 0)
    private let rewritten = EngineCandidate(text: "我。", source: "rewrite", score: nil)

    func testShortcutIsExactAndOnlyDuringComposition() {
        XCTAssertTrue(BestInputKeyGate.rewrites(keyCode: 36, modifiers: [.control, .shift], composing: true))
        XCTAssertFalse(BestInputKeyGate.rewrites(keyCode: 36, modifiers: [.control, .shift], composing: false))
        for flags: NSEvent.ModifierFlags in [.command, .control, [.command, .control, .shift], [.option, .control, .shift]] {
            XCTAssertFalse(BestInputKeyGate.rewrites(keyCode: 36, modifiers: flags, composing: true))
        }
    }

    func testGenerationRejectsSameRawAfterDeleteCommitTabAndReset() {
        var input = BestInputInputSession { _ in [] }
        _ = input.handleText("wo", keyCode: 0)
        let old = input.generation
        _ = input.handleText("a", keyCode: 0)
        _ = input.handleText(nil, keyCode: 51)
        XCTAssertEqual(input.composition.rawInput, "wo")
        XCTAssertEqual(input.enhanced([second], status: "ok", for: "wo", generation: old, rewrite: false), .passThrough)
        let beforeTab = input.generation
        _ = input.updateCandidates([first, second], for: "wo")
        _ = input.handleText(nil, keyCode: 48)
        XCTAssertEqual(input.enhanced([first], status: "ok", for: "wo", generation: beforeTab, rewrite: false), .passThrough)
        XCTAssertEqual(input.composition.markedText, "握")
        let beforeCommit = input.generation
        XCTAssertEqual(input.handleText(nil, keyCode: 36), .commit("握"))
        _ = input.handleText("wo", keyCode: 0)
        XCTAssertEqual(input.enhanced([second], status: "ok", for: "wo", generation: beforeCommit, rewrite: false), .passThrough)
        _ = input.beginRewrite()
        let beforeReset = input.generation
        input.reset()
        XCTAssertEqual(input.enhanced([rewritten], status: "ok", for: "wo", generation: beforeReset, rewrite: true), .passThrough)
    }

    func testRerankThenRewriteAndReturnToSelectionOrCommit() {
        for key in [48, 53, 36, 19] {
            var input = BestInputInputSession { _ in [] }
            _ = input.handleText("wo", keyCode: 0)
            _ = input.updateCandidates([first, second], for: "wo")
            _ = input.enhanced([second, first], status: "ok", for: "wo", generation: input.generation, rewrite: false)
            XCTAssertEqual(input.composition.markedText, "握")
            _ = input.handleText(nil, keyCode: 48)
            let baseline = input.composition
            _ = input.beginRewrite()
            XCTAssertEqual(input.composition.flowBarSnapshot.rewriteState, .loading)
            let id = input.generation
            _ = input.enhanced([rewritten, second, first], status: "ok", for: "wo", generation: id, rewrite: true)
            XCTAssertEqual(input.composition.candidates.count, 2)
            XCTAssertEqual(input.composition.flowBarSnapshot.rewriteState, .ready)
            let action = input.handleText(key == 19 ? "2" : nil, keyCode: key)
            if key == 48 || key == 53 {
                XCTAssertEqual(input.composition, baseline)
            } else {
                XCTAssertEqual(action, .commit(key == 19 ? "握" : "我。"))
                XCTAssertTrue(input.composition.isEmpty)
            }
            XCTAssertEqual(input.enhanced([second], status: "ok", for: "wo", generation: id, rewrite: true), .passThrough)
        }
    }

    func testImmediateCommitDuringRewriteWaitsForPendingBaselineOnly() {
        var input = BestInputInputSession { _ in [] }
        _ = input.handleText("wo", keyCode: 0)
        _ = input.beginRewrite()
        let pending = PendingDecode()
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.01) {
            pending.finish([EngineCandidate(text: "我", source: "baseline", score: 1)])
        }
        XCTAssertTrue(input.resolvePending(pending))
        XCTAssertEqual(input.handleText(nil, keyCode: 36), .commit("我"))

        _ = input.handleText("wo", keyCode: 0)
        _ = input.beginRewrite()
        _ = input.enhanced([rewritten], status: "ok", for: "wo", generation: input.generation, rewrite: true)
        XCTAssertFalse(input.resolvePending(pending))
        XCTAssertEqual(input.handleText(nil, keyCode: 36), .commit("我。"))
    }

    func testUnavailableAndTimeoutKeepRealCandidatesEvenWhenDecodeWasPending() {
        for status in ["timeout", "unavailable", "rejected"] {
            var input = BestInputInputSession { _ in [] }
            _ = input.handleText("wo", keyCode: 0)
            _ = input.beginRewrite()
            _ = input.updateCandidates([first], for: "wo")
            _ = input.enhanced([], status: status, for: "wo", generation: input.generation, rewrite: true)
            XCTAssertEqual(input.composition.rewriteState?.rawValue, status)
            XCTAssertEqual(input.composition.markedText, "我")
            _ = input.handleText(nil, keyCode: 53)
            XCTAssertNil(input.composition.rewriteState)
            XCTAssertEqual(input.handleText(nil, keyCode: 36), .commit("我"))
        }
    }

    @MainActor func testDebounceAndExplicitCancellationSuppressStaleDelivery() async throws {
        var sent: [EngineFrame] = []
        var delayed: DecodeReply?
        let engine = EngineClient { data, reply in
            if let frame = try? JSONDecoder().decode(EngineFrame.self, from: data) {
                sent.append(frame)
                if frame.path == .rerank { delayed = reply }
            }
        }
        var composition = BestInputComposition()
        composition.append("wo", candidates: [first])
        for _ in 0..<3 {
            engine.enhance(.rerank, composition: composition) { _, _ in XCTFail("Late response applied") }
        }
        XCTAssertTrue(sent.isEmpty)
        try await Task.sleep(nanoseconds: 250_000_000)
        XCTAssertEqual(sent.map(\.path), [.rerank])
        engine.cancelEnhancement()
        let id = try XCTUnwrap(sent.first?.id)
        XCTAssertEqual(sent.last?.path, .cancel)
        XCTAssertEqual(sent.last?.body.target, id)
        delayed?(Data("{\"id\":\"\(id)\",\"status\":\"ok\",\"candidates\":[]}".utf8))
        try await Task.sleep(nanoseconds: 20_000_000)
    }
}
