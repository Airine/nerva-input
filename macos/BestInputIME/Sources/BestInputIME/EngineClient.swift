import Foundation
import os
#if SWIFT_PACKAGE
import BestInputTransport
#endif

struct EngineCandidate: Decodable, Equatable {
    let text: String
    let source: String?
    let score: Double?
    var spans: [Span]? = nil

    struct Span: Decodable, Equatable {
        let raw: String
        let protected: Bool
    }
}

struct DecodeResponse: Decodable {
    let candidates: [EngineCandidate]
    let latencyMs: Double?
    let status: String
    let ai: String?
    let id: UUID?

    enum CodingKeys: String, CodingKey {
        case candidates
        case latencyMs = "latency_ms"
        case status, ai, id
    }
}

/// A late callback, cancellation or timeout can only finish an individual request once.
/// Only an explicit selection or commit waits briefly, never typing or deletion.
final class PendingDecode: Sendable {
    private let result = OSAllocatedUnfairLock(initialState: Optional<([EngineCandidate], String?)>.none)
    private let finished = DispatchGroup()

    init() { finished.enter() }

    @discardableResult
    func finish(_ candidates: [EngineCandidate], ai: String? = nil) -> Bool {
        result.withLock {
            guard $0 == nil else { return false }
            $0 = (candidates, ai)
            finished.leave()
            return true
        }
    }

    func candidates(waitingUpTo interval: TimeInterval = 0) -> [EngineCandidate] {
        guard finished.wait(timeout: .now() + interval) == .success else { return [] }
        return result.withLock { $0?.0 ?? [] }
    }

    var ai: String? { result.withLock { $0?.1 } }

    func cancel() { finish([]) }
}

final class EngineClient {
    static let defaultTimeout: TimeInterval = 1.5
    private let send: (Data, @escaping DecodeReply) -> Void

    init(send: @escaping (Data, @escaping DecodeReply) -> Void = FlowBarSender().decode) {
        self.send = send
    }

    static func response(_ data: Data?) -> DecodeResponse? {
        guard let data, data.count <= 256 * 1024 else { return nil }
        return try? JSONDecoder().decode(DecodeResponse.self, from: data)
    }

    static func candidates(data: Data?) -> [EngineCandidate] {
        candidates(response(data))
    }

    private static func candidates(_ result: DecodeResponse?) -> [EngineCandidate] {
        guard let result, result.status == "ok" else { return [] }
        return Array(result.candidates.filter { !$0.text.isEmpty && $0.text.count <= 8192 }.prefix(9))
    }

    func start(raw: String, completion: @escaping (PendingDecode) -> Void) -> PendingDecode? {
        guard !raw.isEmpty, raw.count <= 2048,
              let payload = try? JSONSerialization.data(withJSONObject: ["raw": raw]) else { return nil }
        let pending = PendingDecode()
        let finish: DecodeReply = { [weak pending] data in
            let result = Self.response(data)
            guard let pending, pending.finish(Self.candidates(result), ai: result?.ai) else { return }
            DispatchQueue.main.async { completion(pending) }
        }
        send(payload, finish)
        DispatchQueue.global().asyncAfter(deadline: .now() + Self.defaultTimeout) { finish(nil) }
        return pending
    }

    // Scheduling, invalidation and delivery all run on the IMK main queue.
    private var scheduled: UUID?
    private var inFlight: UUID?

    func cancelEnhancement() {
        scheduled = nil
        guard let target = inFlight else { return }
        inFlight = nil
        var cancel = EngineFrame(.cancel)
        cancel.body.target = target
        if let data = try? JSONEncoder().encode(cancel) { send(data) { _ in } }
    }

    static func enhancementTimeout(_ route: EngineFrame.Route, composition: BestInputComposition) -> TimeInterval {
        guard route == .rerank else { return 3 }
        guard composition.ai == "local", var text = composition.candidates.first?.text else { return 0.9 }
        for term in composition.protectedTerms where !term.isEmpty {
            text = text.replacingOccurrences(of: term, with: " ")
        }
        return text.contains(where: { $0.isASCII && $0.isLowercase }) ? 3 : 0.9
    }

    func enhance(_ route: EngineFrame.Route, composition: BestInputComposition,
                 completion: @escaping ([EngineCandidate], String) -> Void) {
        cancelEnhancement()
        let id = UUID()
        scheduled = id
        DispatchQueue.main.asyncAfter(deadline: .now() + (route == .rerank ? 0.15 : 0)) { [weak self] in
            guard let self, self.scheduled == id else { return }
            self.scheduled = nil
            var frame = EngineFrame(route, id: id)
            frame.body.raw = composition.rawInput
            frame.body.protected_english_spans = composition.protectedTerms
            if route == .rewrite {
                frame.body.text = composition.markedText
            } else {
                frame.body.candidates = composition.candidates.map(\.text)
            }
            guard let data = try? JSONEncoder().encode(frame), data.count < 64 * 1024 else {
                completion([], "unavailable")
                return
            }
            self.inFlight = id
            let deliver: @MainActor @Sendable (DecodeResponse?) -> Void = { [weak self] result in
                guard let self, self.inFlight == id else { return }
                self.inFlight = nil
                guard let result, result.id == id else { completion([], "unavailable"); return }
                completion(Self.candidates(result), result.status)
            }
            self.send(data) { data in
                let result = Self.response(data)
                DispatchQueue.main.async { deliver(result) }
            }
            // A local phonetic repair can generate a whole sentence. Only
            // extend the watchdog if an unprotected Latin fragment remains.
            let budget = Self.enhancementTimeout(route, composition: composition)
            DispatchQueue.main.asyncAfter(deadline: .now() + budget) { [weak self] in
                guard let self, self.inFlight == id else { return }
                self.cancelEnhancement()
                completion([], "timeout")
            }
        }
    }
}
