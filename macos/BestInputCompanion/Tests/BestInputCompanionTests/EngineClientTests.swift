import Foundation
import Testing
@testable import BestInputCompanion

@Test func decodeResponseParsesEnginePayload() throws {
    let data = Data("""
    {"candidates":[{"text":"我在写 code review","source":"local","score":14.5}],"latency_ms":2.5,"status":"ok"}
    """.utf8)

    let response = try JSONDecoder().decode(DecodeResponse.self, from: data)

    #expect(response.status == "ok")
    #expect(response.latencyMs == 2.5)
    #expect(response.candidates == [
        EngineCandidate(text: "我在写 code review", source: "local", score: 14.5)
    ])
}

@MainActor
@Test func flowInputSessionPublishesDecodeCandidates() async {
    let engine = FakeFlowInputEngine()
    engine.decodeHandler = { raw in
        #expect(raw == "wozaixie code review")
        return DecodeResponse(
            candidates: [EngineCandidate(text: "我在写 code review", source: "local", score: 14.5)],
            latencyMs: 2.5,
            status: "ok"
        )
    }
    let recorder = DecodeRecorder()
    let session = FlowInputSession(
        engine: engine,
        decodeDebounceNanoseconds: 0,
        onDecode: recorder.record
    )

    session.updateRawInput("wozaixie code review")
    await recorder.waitForUpdateCount(1)

    #expect(recorder.updates.last?.candidates == [
        EngineCandidate(text: "我在写 code review", source: "local", score: 14.5)
    ])
    #expect(recorder.updates.last?.status == .online)
}

@MainActor
@Test func flowInputSessionIgnoresStaleDecodeResponses() async throws {
    let engine = FakeFlowInputEngine()
    var continuations: [CheckedContinuation<DecodeResponse, Error>] = []
    engine.decodeHandler = { _ in
        try await withCheckedThrowingContinuation { continuation in
            continuations.append(continuation)
        }
    }
    let recorder = DecodeRecorder()
    let session = FlowInputSession(
        engine: engine,
        decodeDebounceNanoseconds: 0,
        onDecode: recorder.record
    )

    session.updateRawInput("first")
    await waitUntil { continuations.count == 1 }
    session.updateRawInput("second")
    await waitUntil { continuations.count == 2 }
    try #require(continuations.count == 2)

    continuations[0].resume(
        returning: DecodeResponse(
            candidates: [EngineCandidate(text: "stale", source: "local", score: 0.1)],
            latencyMs: nil,
            status: "ok"
        )
    )
    continuations[1].resume(
        returning: DecodeResponse(
            candidates: [EngineCandidate(text: "fresh", source: "local", score: 0.9)],
            latencyMs: nil,
            status: "ok"
        )
    )
    await recorder.waitForUpdateCount(1)

    #expect(recorder.updates.map(\.candidates) == [
        [EngineCandidate(text: "fresh", source: "local", score: 0.9)]
    ])
}

@MainActor
@Test func flowInputSessionRecoversAfterFailureAndClear() async {
    let engine = FakeFlowInputEngine()
    engine.decodeHandler = { _ in throw URLError(.timedOut) }
    let recorder = DecodeRecorder()
    let session = FlowInputSession(engine: engine, decodeDebounceNanoseconds: 0, onDecode: recorder.record)
    session.updateRawInput("first")
    await recorder.waitForUpdateCount(1)
    #expect(recorder.updates.last?.status == .offline)
    session.updateRawInput(" ")
    #expect(recorder.updates.last?.status == .online)
    #expect(recorder.updates.last?.candidates == [])
    engine.decodeHandler = { _ in
        DecodeResponse(candidates: [EngineCandidate(text: "fresh", source: nil, score: nil)], latencyMs: nil, status: "ok")
    }
    session.updateRawInput("second")
    await recorder.waitForUpdateCount(3)
    #expect(recorder.updates.last?.candidates.first?.text == "fresh")
    #expect(recorder.updates.last?.status == .online)
}

@Test func flowBarStateCanReplaceDemoCandidatesWithEngineCandidates() {
    var state = FlowBarState()
    state.setRawInput("wozaixie code review")

    state.setEngineCandidates([
        EngineCandidate(text: "我在写 code review", source: "local", score: 14.5)
    ])

    #expect(state.candidates == [
        FlowCandidate(index: 1, text: "我在写 code review", detail: "local 14.5")
    ])
}

private final class FakeFlowInputEngine: FlowInputEngine {
    var decodeHandler: (String) async throws -> DecodeResponse = { _ in
        DecodeResponse(candidates: [], latencyMs: nil, status: "ok")
    }

    func decode(raw: String) async throws -> DecodeResponse {
        try await decodeHandler(raw)
    }
}

@MainActor
private final class DecodeRecorder {
    struct Update: Equatable {
        let candidates: [EngineCandidate]
        let status: FlowInputSession.DecodeStatus
    }

    private(set) var updates: [Update] = []

    func record(_ candidates: [EngineCandidate], _ status: FlowInputSession.DecodeStatus) {
        updates.append(Update(candidates: candidates, status: status))
    }

    func waitForUpdateCount(_ count: Int) async {
        await waitUntil { self.updates.count >= count }
    }
}

@MainActor
private func waitUntil(
    timeout: Duration = .seconds(2),
    condition: @MainActor () -> Bool
) async {
    let deadline = ContinuousClock.now + timeout
    while !condition() {
        if ContinuousClock.now >= deadline {
            Issue.record("Timed out waiting for a decode state change")
            return
        }
        try? await Task.sleep(for: .milliseconds(10))
    }
}
