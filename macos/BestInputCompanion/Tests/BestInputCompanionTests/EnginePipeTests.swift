import Darwin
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

@Test func pollRetriesOnlyInterruptionsAndPreservesTheDeadline() throws {
    let deadline = ProcessInfo.processInfo.systemUptime + 1
    var remaining = [Int32]()
    try EngineProcess.waitFor(42, event: POLLIN, deadline: deadline) { fd, timeout in
        remaining.append(timeout)
        if remaining.count == 1 {
            usleep(5_000)
            errno = EINTR
            return -1
        }
        fd.revents = Int16(POLLIN)
        return 1
    }
    try #require(remaining.count == 2)
    #expect(remaining[1] < remaining[0])
    #expect(throws: CocoaError.self) {
        try EngineProcess.waitFor(42, event: POLLIN, deadline: deadline) { _, _ in
            errno = EBADF
            return -1
        }
    }
    #expect(throws: CocoaError.self) {
        try EngineProcess.waitFor(42, event: POLLIN, deadline: ProcessInfo.processInfo.systemUptime - 1) { _, _ in
            Issue.record("Must not poll after the deadline")
            return 0
        }
    }
}

@Test func unresponsiveEngineCannotOutliveBoundedShutdown() throws {
    try withEngine("trap '' TERM\nread -r request\nprintf '%s\\n' \"$$\"\nexec /bin/sleep 8\n") { executable in
        var engine: EngineProcess? = try EngineProcess(executable: executable)
        let reply = try #require(try engine?.exchange(Data("pid".utf8)))
        let pid = try #require(Int32(String(decoding: reply, as: UTF8.self)))
        #expect(Darwin.kill(pid, 0) == 0)
        let start = ProcessInfo.processInfo.systemUptime
        engine = nil
        #expect(ProcessInfo.processInfo.systemUptime - start < 1)
        let result = Darwin.kill(pid, 0)
        let error = errno
        #expect(result == -1 && error == ESRCH)
    }
}
