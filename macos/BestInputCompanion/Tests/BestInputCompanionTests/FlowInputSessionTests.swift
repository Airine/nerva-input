import XCTest
@testable import BestInputCompanion

@MainActor
final class FlowInputSessionTests: XCTestCase {
    func testUpdateRawInputWithZeroDebounceUpdatesPresenterDecodeCandidates() async {
        let decodeCandidates = [
            EngineCandidate(text: "你好世界", source: "decode", score: 0.9)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { raw in
            XCTAssertEqual(raw, "ni hao shi jie")
            return DecodeResponse(candidates: decodeCandidates, latencyMs: 1.0, status: "ok")
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("ni hao shi jie")
        await presenter.waitForDecodeCandidates(count: 1)

        XCTAssertEqual(presenter.decodeCandidateUpdates.last, decodeCandidates)
    }

    func testStaleDecodeResponseIsIgnoredWhenRawChangesBeforeFirstResponseReturns() async {
        let engine = FakeEngine()
        let firstDecodeStarted = expectation(description: "first decode started")
        var decodeContinuations: [CheckedContinuation<DecodeResponse, Error>] = []
        engine.decodeHandler = { raw in
            if raw == "first" {
                firstDecodeStarted.fulfill()
            }
            return try await withCheckedThrowingContinuation { continuation in
                decodeContinuations.append(continuation)
            }
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("first")
        await fulfillment(of: [firstDecodeStarted], timeout: 1.0)
        session.updateRawInput("second")

        decodeContinuations[0].resume(
            returning: DecodeResponse(
                candidates: [EngineCandidate(text: "stale", source: "decode", score: 0.1)],
                latencyMs: nil,
                status: "ok"
            )
        )
        await waitForContinuationCount(2, continuations: { decodeContinuations.count })
        decodeContinuations[1].resume(
            returning: DecodeResponse(
                candidates: [EngineCandidate(text: "fresh", source: "decode", score: 0.9)],
                latencyMs: nil,
                status: "ok"
            )
        )
        await presenter.waitForDecodeCandidates(count: 1)

        XCTAssertEqual(
            presenter.decodeCandidateUpdates.last,
            [EngineCandidate(text: "fresh", source: "decode", score: 0.9)]
        )
    }

    func testRequestRewriteRewritesTopDecodeCandidateAndUpdatesPresenterRewriteCandidates() async {
        let decodeCandidates = [
            EngineCandidate(text: "我想要一个更好的输入体验", source: "decode", score: 0.97),
            EngineCandidate(text: "我想要一个更好的输入法体验", source: "decode", score: 0.91)
        ]
        let rewriteCandidates = [
            EngineCandidate(text: "我希望输入过程更自然。", source: "rewrite", score: 0.8)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        engine.rewriteHandler = { text in
            XCTAssertEqual(text, "我想要一个更好的输入体验")
            return RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("wo xiang yao yi ge geng hao de shu ru ti yan")
        await presenter.waitForDecodeCandidates(count: 1)
        await session.requestRewrite()

        XCTAssertEqual(presenter.rewriteCandidateUpdates.last, rewriteCandidates)
    }

    func testRewriteFailureClearsRewriteCandidatesButKeepsDecodeCandidates() async {
        let decodeCandidates = [
            EngineCandidate(text: "我想要一个更好的输入体验", source: "decode", score: 0.97)
        ]
        let staleRewriteCandidates = [
            EngineCandidate(text: "旧改写", source: "rewrite", score: 0.2)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        engine.rewriteHandler = { _ in
            throw FakeError.rewriteFailed
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("wo xiang yao yi ge geng hao de shu ru ti yan")
        await presenter.waitForDecodeCandidates(count: 1)
        presenter.rewriteCandidateUpdates.append(staleRewriteCandidates)
        await session.requestRewrite()

        XCTAssertEqual(presenter.decodeCandidateUpdates.last, decodeCandidates)
        XCTAssertEqual(presenter.rewriteCandidateUpdates.last, [])
    }

    func testStaleRewriteResponseIsIgnoredWhenRawChangesBeforeResponseReturns() async {
        let engine = FakeEngine()
        let rewriteStarted = expectation(description: "rewrite started")
        var rewriteContinuation: CheckedContinuation<RewriteResponse, Never>?
        engine.rewriteHandler = { _ in
            rewriteStarted.fulfill()
            return await withCheckedContinuation { continuation in
                rewriteContinuation = continuation
            }
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("first")
        let rewriteTask = Task {
            await session.requestRewrite()
        }
        await fulfillment(of: [rewriteStarted], timeout: 1.0)
        session.updateRawInput("second")

        rewriteContinuation?.resume(
            returning: RewriteResponse(
                candidates: [EngineCandidate(text: "stale rewrite", source: "rewrite", score: 0.1)]
            )
        )
        await rewriteTask.value

        XCTAssertEqual(session.rewriteCandidates, [])
        XCTAssertEqual(presenter.rewriteCandidateUpdates.last, [])
    }

    func testToggleActiveGroupSwitchesBetweenRewriteAndDecode() async {
        let rewriteCandidates = [
            EngineCandidate(text: "改写结果", source: "rewrite", score: 0.8)
        ]
        let engine = FakeEngine()
        engine.rewriteHandler = { _ in
            RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("raw")
        await session.requestRewrite()
        XCTAssertEqual(session.activeGroup, .rewrite)

        session.toggleActiveGroup()
        XCTAssertEqual(session.activeGroup, .decode)

        session.toggleActiveGroup()
        XCTAssertEqual(session.activeGroup, .rewrite)
    }

    func testSubmitTopDecodeCandidateInsertsIntoSelectedFocusSnapshotAndHidesPresenter() async {
        let decodeCandidates = [
            EngineCandidate(text: "你好世界", source: "decode", score: 0.9),
            EngineCandidate(text: "你好", source: "decode", score: 0.7)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )
        let focusSnapshot = FocusSnapshot(appPID: 42, focusedFrame: CGRect(x: 10, y: 20, width: 300, height: 40))

        session.start(focusSnapshot: focusSnapshot, placement: FlowPlacement(edge: .bottom, expansion: .up))
        session.updateRawInput("ni hao shi jie")
        await presenter.waitForDecodeCandidates(count: 2)
        await session.submitTopCandidate()

        XCTAssertEqual(inserter.insertions, [FakeInsertion(text: "你好世界", snapshot: focusSnapshot)])
        XCTAssertEqual(presenter.hideCallCount, 1)
        XCTAssertEqual(session.rawInput, "")
        XCTAssertEqual(session.decodeCandidates, [])
        XCTAssertEqual(session.rewriteCandidates, [])
    }

    func testSubmitTopRewriteCandidateUsesActiveRewriteGroup() async {
        let decodeCandidates = [
            EngineCandidate(text: "我想要更好的输入", source: "decode", score: 0.9)
        ]
        let rewriteCandidates = [
            EngineCandidate(text: "我希望输入体验更好。", source: "rewrite", score: 0.8),
            EngineCandidate(text: "让输入体验更顺手。", source: "rewrite", score: 0.7)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        engine.rewriteHandler = { _ in
            RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )
        let focusSnapshot = FocusSnapshot(appPID: 43, focusedFrame: nil)

        session.start(focusSnapshot: focusSnapshot, placement: FlowPlacement(edge: .bottom, expansion: .up))
        session.updateRawInput("wo xiang yao geng hao de shu ru")
        await presenter.waitForDecodeCandidates(count: 2)
        await session.requestRewrite()
        await session.submitTopCandidate()

        XCTAssertEqual(inserter.insertions, [FakeInsertion(text: "我希望输入体验更好。", snapshot: focusSnapshot)])
        XCTAssertEqual(presenter.hideCallCount, 1)
    }

    func testCommandEnterSubmitsTopRewriteCandidateWhenRewriteCandidatesExist() async {
        let rewriteCandidates = [
            EngineCandidate(text: "首选 rewrite", source: "rewrite", score: 0.8)
        ]
        let engine = FakeEngine()
        engine.rewriteHandler = { _ in
            RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )
        let focusSnapshot = FocusSnapshot(appPID: 48, focusedFrame: nil)

        session.start(focusSnapshot: focusSnapshot, placement: FlowPlacement(edge: .bottom, expansion: .up))
        session.updateRawInput("rewrite me")
        await session.handleCommandEnter()
        await session.handleCommandEnter()

        XCTAssertEqual(inserter.insertions, [FakeInsertion(text: "首选 rewrite", snapshot: focusSnapshot)])
        XCTAssertEqual(presenter.hideCallCount, 1)
    }

    func testCommandEnterRequestsRewriteWhenNoRewriteCandidatesExist() async {
        let rewriteCandidates = [
            EngineCandidate(text: "新 rewrite", source: "rewrite", score: 0.8)
        ]
        let engine = FakeEngine()
        engine.rewriteHandler = { _ in
            RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: FakeInserter(),
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("rewrite me")
        await session.handleCommandEnter()

        XCTAssertEqual(session.rewriteCandidates, rewriteCandidates)
    }

    func testNumberedCandidateUsesDecodeAfterTogglingBackFromRewrite() async {
        let decodeCandidates = [
            EngineCandidate(text: "第一个 decode", source: "decode", score: 0.9),
            EngineCandidate(text: "第二个 decode", source: "decode", score: 0.8)
        ]
        let rewriteCandidates = [
            EngineCandidate(text: "第一个 rewrite", source: "rewrite", score: 0.7),
            EngineCandidate(text: "第二个 rewrite", source: "rewrite", score: 0.6)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        engine.rewriteHandler = { _ in
            RewriteResponse(candidates: rewriteCandidates)
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )
        let focusSnapshot = FocusSnapshot(appPID: 47, focusedFrame: nil)

        session.start(focusSnapshot: focusSnapshot, placement: FlowPlacement(edge: .bottom, expansion: .up))
        session.updateRawInput("decode please")
        await presenter.waitForDecodeCandidates(count: 2)
        await session.requestRewrite()
        session.toggleActiveGroup()
        await session.submitCandidate(number: 2)

        XCTAssertEqual(inserter.insertions, [FakeInsertion(text: "第二个 decode", snapshot: focusSnapshot)])
    }

    func testSubmitNumberedDecodeCandidateInsertsRequestedCandidate() async {
        let decodeCandidates = [
            EngineCandidate(text: "第一个", source: "decode", score: 0.9),
            EngineCandidate(text: "第二个", source: "decode", score: 0.8),
            EngineCandidate(text: "第三个", source: "decode", score: 0.7)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )
        let focusSnapshot = FocusSnapshot(appPID: 44, focusedFrame: nil)

        session.start(focusSnapshot: focusSnapshot, placement: FlowPlacement(edge: .bottom, expansion: .up))
        session.updateRawInput("di san ge")
        await presenter.waitForDecodeCandidates(count: 2)
        await session.submitCandidate(number: 3)

        XCTAssertEqual(inserter.insertions, [FakeInsertion(text: "第三个", snapshot: focusSnapshot)])
        XCTAssertEqual(presenter.hideCallCount, 1)
    }

    func testCancelHidesPresenterAndDoesNotInsert() {
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        let session = FlowInputSession(
            engine: FakeEngine(),
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )

        session.start(
            focusSnapshot: FocusSnapshot(appPID: 45, focusedFrame: nil),
            placement: FlowPlacement(edge: .bottom, expansion: .up),
            initialRawInput: "cancel me"
        )
        session.cancel()

        XCTAssertEqual(inserter.insertions, [])
        XCTAssertEqual(presenter.hideCallCount, 1)
        XCTAssertEqual(session.rawInput, "")
        XCTAssertEqual(session.decodeCandidates, [])
        XCTAssertEqual(session.rewriteCandidates, [])
        XCTAssertNil(session.selectedFocusSnapshot)
    }

    func testInsertionFailureKeepsOverlayVisibleAndCandidatesAvailable() async {
        let decodeCandidates = [
            EngineCandidate(text: "保留候选", source: "decode", score: 0.9)
        ]
        let engine = FakeEngine()
        engine.decodeHandler = { _ in
            DecodeResponse(candidates: decodeCandidates, latencyMs: nil, status: "ok")
        }
        let presenter = FakePresenter()
        let inserter = FakeInserter()
        inserter.error = FakeError.insertFailed
        let session = FlowInputSession(
            engine: engine,
            presenter: presenter,
            inserter: inserter,
            decodeDebounceNanoseconds: 0
        )

        session.start(
            focusSnapshot: FocusSnapshot(appPID: 46, focusedFrame: nil),
            placement: FlowPlacement(edge: .bottom, expansion: .up)
        )
        session.updateRawInput("bao liu hou xuan")
        await presenter.waitForDecodeCandidates(count: 2)
        await session.submitTopCandidate()

        XCTAssertEqual(inserter.insertions, [])
        XCTAssertEqual(presenter.hideCallCount, 0)
        XCTAssertEqual(session.rawInput, "bao liu hou xuan")
        XCTAssertEqual(session.decodeCandidates, decodeCandidates)
    }

    private func waitForContinuationCount(
        _ expectedCount: Int,
        continuations: () -> Int,
        file: StaticString = #filePath,
        line: UInt = #line
    ) async {
        for _ in 0..<100 where continuations() < expectedCount {
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertEqual(continuations(), expectedCount, file: file, line: line)
    }
}

private enum FakeError: Error {
    case rewriteFailed
    case insertFailed
}

private struct FakeInsertion: Equatable {
    let text: String
    let snapshot: FocusSnapshot

    static func == (lhs: FakeInsertion, rhs: FakeInsertion) -> Bool {
        lhs.text == rhs.text
            && lhs.snapshot.appPID == rhs.snapshot.appPID
            && lhs.snapshot.focusedFrame == rhs.snapshot.focusedFrame
    }
}

private final class FakeEngine: FlowInputEngine {
    var decodeHandler: (String) async throws -> DecodeResponse = { _ in
        DecodeResponse(candidates: [], latencyMs: nil, status: "ok")
    }
    var rewriteHandler: (String) async throws -> RewriteResponse = { _ in
        RewriteResponse(candidates: [])
    }

    func decode(raw: String) async throws -> DecodeResponse {
        try await decodeHandler(raw)
    }

    func rewrite(text: String) async throws -> RewriteResponse {
        try await rewriteHandler(text)
    }
}

@MainActor
private final class FakePresenter: FlowInputPresenting {
    var rawTextUpdates: [String] = []
    var decodeCandidateUpdates: [[EngineCandidate]] = []
    var rewriteCandidateUpdates: [[EngineCandidate]] = []
    var placements: [FlowPlacement] = []
    var hideCallCount = 0

    func show(placement: FlowPlacement) {
        placements.append(placement)
    }

    func hide() {
        hideCallCount += 1
    }

    func updateRawText(_ text: String) {
        rawTextUpdates.append(text)
    }

    func updateDecodeCandidates(_ candidates: [EngineCandidate]) {
        decodeCandidateUpdates.append(candidates)
    }

    func updateRewriteCandidates(_ candidates: [EngineCandidate]) {
        rewriteCandidateUpdates.append(candidates)
    }

    func waitForDecodeCandidates(count: Int, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<100 where decodeCandidateUpdates.count < count {
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertGreaterThanOrEqual(decodeCandidateUpdates.count, count, file: file, line: line)
    }
}

private final class FakeInserter: FlowTextInserting {
    var insertions: [FakeInsertion] = []
    var error: Error?

    func insert(_ text: String, into snapshot: FocusSnapshot) async throws {
        if let error {
            throw error
        }

        insertions.append(FakeInsertion(text: text, snapshot: snapshot))
    }
}
