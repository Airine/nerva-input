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
@Test func flowInputSessionIgnoresStaleDecodeResponses() async {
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

private func waitUntil(
    timeoutNanoseconds: UInt64 = 1_000_000_000,
    condition: @escaping @MainActor () -> Bool
) async {
    let start = ContinuousClock.now
    while await !condition() {
        try? await Task.sleep(nanoseconds: 10_000_000)
        if start.duration(to: .now).components.attoseconds > Int64(timeoutNanoseconds) * 1_000_000_000 {
            return
        }
    }
}
