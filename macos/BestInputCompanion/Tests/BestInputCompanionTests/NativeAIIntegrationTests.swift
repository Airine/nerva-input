import Darwin
import Foundation
import Testing
@testable import BestInputCompanion
@testable import BestInputTransport

private let root = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
private let frozen = ProcessInfo.processInfo.environment["NERVA_TEST_NATIVE_ENGINE"]
private let python = ProcessInfo.processInfo.environment["NERVA_TEST_PYTHON"] ?? root.appending(path: ".venv/bin/python").path

private struct ResultFrame: Decodable {
    let id: UUID
    let status: String
    let ai: String?
    let candidates: [EngineCandidate]
}

@MainActor private func sendFrame(_ frame: EngineFrame, via sender: FlowBarSender) async throws -> ResultFrame {
    let data = try JSONEncoder().encode(frame)
    let result: Data? = await withCheckedContinuation { continuation in
        sender.decode(data) { continuation.resume(returning: $0) }
    }
    let answer = try JSONDecoder().decode(ResultFrame.self, from: #require(result))
    #expect(answer.id == frame.id)
    return answer
}

@Test(.enabled(if: frozen != nil || FileManager.default.isExecutableFile(atPath: python),
               "Requires the project Python venv or NERVA_TEST_PYTHON"))
@MainActor func anonymousXPCThroughRealPipeCancelsOneSlotWhileDecodeContinues() async throws {
    let home = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: home, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: home) }
    let launcher = home.appending(path: "engine")
    let script = root.appending(path: "tests/fixtures/pipe_engine.py")
    try "#!/bin/sh\nexec \"\(python)\" \"\(script.path)\" \"$@\"\n".write(to: launcher, atomically: true, encoding: .utf8)
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: launcher.path)
    try Data().write(to: home.appending(path: "synthetic.gguf"))
    let engine = frozen.map { URL(filePath: $0) } ?? launcher
    if frozen != nil {
        let config = home.appending(path: ".bim")
        try FileManager.default.createDirectory(at: config, withIntermediateDirectories: false)
        let settings = """
        BEST_INPUT_METHOD_AI=local
        BEST_INPUT_METHOD_LLAMA_SERVER=\(root.appending(path: "tests/fixtures/mock_llama_server.py").path)
        BEST_INPUT_METHOD_GGUF=\(home.appending(path: "synthetic.gguf").path)
        """
        try settings.write(to: config.appending(path: "env"), atomically: true, encoding: .utf8)
    }
    let pipe = EnginePipe(executable: engine, home: home)
    defer { pipe.shutdown() }
    let listener = NSXPCListener.anonymous()
    let receiver = FlowBarReceiver(listener: listener, decode: pipe.submit) { _ in }
    let sender = FlowBarSender { NSXPCConnection(listenerEndpoint: listener.endpoint) }
    defer { withExtendedLifetime((sender, receiver)) {} }

    var decode = EngineFrame(.decode)
    decode.body.raw = "wozaixie code review"
    let single = try await sendFrame(decode, via: sender)
    #expect(single.ai != "loading")
    var keep = EngineFrame(.rerank)
    keep.body.raw = decode.body.raw
    keep.body.candidates = ["我在写 code review"]
    let kept = try await sendFrame(keep, via: sender)
    #expect(kept.candidates.first?.source == "baseline")
    #expect(!FileManager.default.fileExists(atPath: home.appending(path: "server.pid").path))

    var warm = EngineFrame(.rerank)
    warm.body.raw = "wo"
    warm.body.candidates = ["我", "握"]
    _ = try await sendFrame(warm, via: sender)
    for _ in 0..<100 {
        if try await sendFrame(decode, via: sender).ai == "local" { break }
        try await Task.sleep(for: .milliseconds(30))
    }
    var rank = EngineFrame(.rerank)
    rank.body.raw = "slow"
    rank.body.candidates = ["握", "我"]
    let started = home.appending(path: "started")
    let stalled = Task { @MainActor [rank] in try await sendFrame(rank, via: sender) }
    for _ in 0..<60 {
        if FileManager.default.fileExists(atPath: started.path) { break }
        try await Task.sleep(for: .milliseconds(5))
    }
    try #require(FileManager.default.fileExists(atPath: started.path))
    let baseline = try await sendFrame(decode, via: sender)
    #expect(baseline.candidates.first?.text == "我在写 code review")
    var cancel = EngineFrame(.cancel)
    cancel.body.target = rank.id
    let cancelled = try await sendFrame(cancel, via: sender)
    #expect(cancelled.status == "ok")
    let original = try await stalled.value
    #expect(original.status == "cancelled")

    var rewrite = EngineFrame(.rewrite)
    rewrite.body.text = baseline.candidates.first?.text
    rewrite.body.protected_english_spans = ["code review"]
    let improved = try await sendFrame(rewrite, via: sender)
    #expect(improved.candidates.first?.text == "我在写 code review。")
    var next = EngineFrame(.rerank)
    next.body.candidates = rank.body.candidates
    next.body.raw = "wo"
    let ranked = try await sendFrame(next, via: sender)
    #expect(ranked.candidates.map(\.text) == ["我", "握"])
    if frozen != nil {
        var typo = EngineFrame(.decode)
        typo.body.raw = "woshishi ruguo you typo huizenmeyangbiruwoguyidocuoyigezi"
        let offline = try await sendFrame(typo, via: sender)
        #expect(offline.candidates.first?.text == "我试试 如果 有 typo 会怎么样比如我故意打错一个字")
    }
    var repair = EngineFrame(.rerank)
    repair.body.raw = "woguyi docuo yigezi typo"
    repair.body.candidates = ["我故意 docuo 一个字 typo"]
    repair.body.protected_english_spans = ["typo"]
    let recovered = try await sendFrame(repair, via: sender)
    #expect(recovered.candidates.map(\.text) == ["我故意 打错 一个字 typo", "我故意 docuo 一个字 typo"])
    #expect(recovered.candidates.first?.source == "llm_generated")

    let pid = try #require(Int32(String(contentsOf: home.appending(path: "server.pid"), encoding: .utf8)))
    pipe.shutdown()
    let status = Darwin.kill(pid, 0)
    let error = errno
    #expect(status == -1 && error == ESRCH)
}
