import Foundation

struct EngineCandidate: Codable, Equatable {
    let text: String
    let source: String?
    let score: Double?
}

struct DecodeResponse: Codable, Equatable {
    let candidates: [EngineCandidate]
    let latencyMs: Double?
    let status: String

    private enum CodingKeys: String, CodingKey {
        case candidates
        case latencyMs = "latency_ms"
        case status
    }
}

@MainActor
protocol FlowInputEngine {
    func decode(raw: String) async throws -> DecodeResponse
}

final class EngineClient: FlowInputEngine {
    private let baseURL: URL
    private let session: URLSession

    init(
        baseURL: URL = URL(string: "http://127.0.0.1:8765")!,
        session: URLSession = .shared
    ) {
        self.baseURL = baseURL
        self.session = session
    }

    func decode(raw: String) async throws -> DecodeResponse {
        var request = URLRequest(url: baseURL.appendingPathComponent("decode"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(DecodeRequest(raw: raw))

        request.timeoutInterval = 1
        let (data, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        let result = try JSONDecoder().decode(DecodeResponse.self, from: data)
        guard result.status == "ok" else { throw URLError(.badServerResponse) }
        return result
    }
}

private struct DecodeRequest: Encodable {
    let raw: String
}
