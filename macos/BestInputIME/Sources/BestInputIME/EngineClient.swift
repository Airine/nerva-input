import Foundation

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

final class EngineClient {
    static let defaultTimeout: TimeInterval = 1.0

    private let endpoint: URL
    private let timeout: TimeInterval

    init(
        endpoint: URL = URL(string: "http://127.0.0.1:8765")!,
        timeout: TimeInterval = EngineClient.defaultTimeout
    ) {
        self.endpoint = endpoint
        self.timeout = timeout
    }

    func decode(raw: String) -> [EngineCandidate] {
        guard let payload = try? JSONSerialization.data(withJSONObject: ["raw": raw]) else {
            return []
        }

        var request = URLRequest(url: endpoint.appendingPathComponent("decode"))
        request.httpMethod = "POST"
        request.httpBody = payload
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = timeout

        let semaphore = DispatchSemaphore(value: 0)
        let box = EngineResultBox()
        URLSession.shared.dataTask(with: request) { data, _, _ in
            defer { semaphore.signal() }
            guard let data else {
                return
            }
            if let response = try? JSONDecoder().decode(DecodeResponse.self, from: data) {
                box.candidates = response.candidates
            }
        }.resume()

        _ = semaphore.wait(timeout: .now() + timeout)
        return box.candidates
    }
}

private final class EngineResultBox: @unchecked Sendable {
    var candidates: [EngineCandidate] = []
}
