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
            decodeDebounceNanoseconds: 0
        )

        session.updateRawInput("wo xiang yao yi ge geng hao de shu ru ti yan")
        await presenter.waitForDecodeCandidates(count: 1)
        presenter.rewriteCandidateUpdates.append(staleRewriteCandidates)
        await session.requestRewrite()

        XCTAssertEqual(presenter.decodeCandidateUpdates.last, decodeCandidates)
        XCTAssertEqual(presenter.rewriteCandidateUpdates.last, [])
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

    func show(placement: FlowPlacement) {
        placements.append(placement)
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
