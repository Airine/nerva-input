import Foundation

struct EngineCandidate: Codable, Equatable, Identifiable {
    let text: String
    let source: String?
    let score: Double?

    var id: String {
        "\(source ?? ""):\(text)"
    }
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

struct RewriteResponse: Codable, Equatable {
    let candidates: [EngineCandidate]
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
        try await post(
            path: "/decode",
            body: DecodeRequest(raw: raw)
        )
    }

    func rewrite(text: String) async throws -> RewriteResponse {
        try await post(
            path: "/rewrite",
            body: RewriteRequest(text: text)
        )
    }

    private func post<Request: Encodable, Response: Decodable>(
        path: String,
        body: Request
    ) async throws -> Response {
        var request = URLRequest(url: baseURL.appendingPathComponent(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)

        let (data, _) = try await session.data(for: request)
        return try JSONDecoder().decode(Response.self, from: data)
    }
}

private struct DecodeRequest: Encodable {
    let raw: String
}

private struct RewriteRequest: Encodable {
    let text: String
}
