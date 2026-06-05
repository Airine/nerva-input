import XCTest
@testable import BestInputCompanion

final class EngineClientTests: XCTestCase {
    func testDecodeResponseDecodesCandidatesLatencyAndStatus() throws {
        let data = Data("""
        {"candidates":[{"text":"中文输入 baseline","source":"local","score":12.0}],"latency_ms":3.5,"status":"ok"}
        """.utf8)

        let response = try JSONDecoder().decode(DecodeResponse.self, from: data)

        XCTAssertEqual(
            response,
            DecodeResponse(
                candidates: [
                    EngineCandidate(
                        text: "中文输入 baseline",
                        source: "local",
                        score: 12.0
                    )
                ],
                latencyMs: 3.5,
                status: "ok"
            )
        )
    }

    func testRewriteResponseDecodesCandidates() throws {
        let data = Data("""
        {"candidates":[{"text":"中文输入的效果不低于 baseline。","source":"rewrite","score":0.0}]}
        """.utf8)

        let response = try JSONDecoder().decode(RewriteResponse.self, from: data)

        XCTAssertEqual(
            response,
            RewriteResponse(
                candidates: [
                    EngineCandidate(
                        text: "中文输入的效果不低于 baseline。",
                        source: "rewrite",
                        score: 0.0
                    )
                ]
            )
        )
    }
}
