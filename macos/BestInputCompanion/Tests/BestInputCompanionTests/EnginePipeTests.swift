import Foundation
import Testing
@testable import BestInputCompanion

private func withEngine<T>(_ body: String, run: (URL) throws -> T) throws -> T {
    let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: root) }
    let executable = root.appending(path: "stub engine")
    try ("#!/bin/sh\n[ \"$#\" = 1 ] && [ \"$1\" = --stdio ] || exit 1\n" + body)
        .write(to: executable, atomically: true, encoding: .utf8)
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: executable.path)
    return try run(executable)
}

@Test func enginePipePreservesUnicodeAcrossRequests() throws {
    try withEngine("exec /bin/cat\n") { executable in
        let engine = try EngineProcess(executable: executable)
        for message in ["wozaixie code review", "我在写", String(repeating: "测", count: 3000)] {
            let data = Data(message.utf8)
            #expect(try engine.exchange(data) == data)
        }
        #expect(throws: CocoaError.self) { try engine.exchange(Data("one\ntwo".utf8)) }
        #expect(throws: CocoaError.self) { try engine.exchange(Data(repeating: 0, count: 65_536)) }
    }
}

@Test func eofOrCorruptFramingDoesNotProduceCandidates() throws {
    for body in ["exit 0\n", "read -r request\nprintf 'truncated'\n"] {
        try withEngine(body) { executable in
            let engine = try EngineProcess(executable: executable)
            #expect(throws: (any Error).self) { try engine.exchange(Data("wo".utf8)) }
        }
    }
}

@Test func signedEngineCanBeExercisedWithoutLaunchingAppKit() throws {
    guard let path = ProcessInfo.processInfo.environment["NERVA_TEST_SIGNED_ENGINE"] else { return }
    try EngineProcess.check(executable: URL(filePath: path))
}
