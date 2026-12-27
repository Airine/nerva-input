import Foundation
import os
#if SWIFT_PACKAGE
import BestInputTransport
#endif

struct EngineCandidate: Decodable, Equatable {
    let text: String
    let source: String?
    let score: Double?
}

struct DecodeResponse: Decodable {
    let candidates: [EngineCandidate]
    let latencyMs: Double?
    let status: String

    enum CodingKeys: String, CodingKey {
        case candidates
        case latencyMs = "latency_ms"
        case status
    }
}

/// A late callback, cancellation or timeout can only finish an individual request once.
/// Only an explicit selection or commit waits briefly, never typing or deletion.
final class PendingDecode: Sendable {
    private let result = OSAllocatedUnfairLock(initialState: Optional<[EngineCandidate]>.none)
    private let finished = DispatchGroup()

    init() { finished.enter() }

    @discardableResult
    func finish(_ candidates: [EngineCandidate]) -> Bool {
        result.withLock {
            guard $0 == nil else { return false }
            $0 = candidates
            finished.leave()
            return true
        }
    }

    func candidates(waitingUpTo interval: TimeInterval = 0) -> [EngineCandidate] {
        guard finished.wait(timeout: .now() + interval) == .success else { return [] }
        return result.withLock { $0 ?? [] }
    }

    func cancel() { finish([]) }
}

final class EngineClient {
    static let defaultTimeout: TimeInterval = 1.5
    private let send: (Data, @escaping DecodeReply) -> Void

    init(send: @escaping (Data, @escaping DecodeReply) -> Void = FlowBarSender().decode) {
        self.send = send
    }

    static func candidates(data: Data?) -> [EngineCandidate] {
        guard let data, data.count <= 256 * 1024,
              let result = try? JSONDecoder().decode(DecodeResponse.self, from: data),
              result.status == "ok" else { return [] }
        return Array(result.candidates.filter { !$0.text.isEmpty && $0.text.count <= 8192 }.prefix(9))
    }

    func start(raw: String, completion: @escaping (PendingDecode) -> Void) -> PendingDecode? {
        guard !raw.isEmpty, raw.count <= 2048,
              let payload = try? JSONSerialization.data(withJSONObject: ["raw": raw]) else { return nil }
        let pending = PendingDecode()
        let finish: DecodeReply = { [weak pending] data in
            guard let pending, pending.finish(Self.candidates(data: data)) else { return }
            DispatchQueue.main.async { completion(pending) }
        }
        send(payload, finish)
        DispatchQueue.global().asyncAfter(deadline: .now() + Self.defaultTimeout) { finish(nil) }
        return pending
    }
}
