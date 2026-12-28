import BestInputTransport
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
        #expect(ProcessInfo.processInfo.systemUptime - start < 2)
        let result = Darwin.kill(pid, 0)
        let error = errno
        #expect(result == -1 && error == ESRCH)
    }
}

@Test(arguments: [false, true])
func shutdownReapsModelEvenAfterGroupLeaderExits(_ stubborn: Bool) throws {
    // The leader exits on TERM. Its child either cleans up slowly or ignores TERM.
    try withEngine("""
    cd "$HOME" || exit 2
    trap 'exit 0' TERM
    (
        \(stubborn ? "trap '' TERM" : "trap 'sleep 0.35; touch cleaned; exit 0' TERM")
        touch ready
        while :; do sleep 0.05; done
    ) >/dev/null &
    model=$!
    read -r request
    while [ ! -e ready ]; do sleep 0.01; done
    echo "$$ $model"
    wait "$model"
    """) { executable in
        let home = executable.deletingLastPathComponent()
        var engine: EngineProcess? = try EngineProcess(executable: executable, home: home)
        let reply = try #require(try engine?.exchange(Data("pid".utf8)))
        let ids = String(decoding: reply, as: UTF8.self).split(separator: " ").compactMap { Int32($0) }
        try #require(ids.count == 2)
        #expect(getpgid(ids[0]) == ids[0])
        #expect(getpgid(ids[1]) == ids[0])
        #expect(getpgrp() != ids[0])
        let start = DispatchTime.now()
        engine = nil
        if stubborn { #expect(DispatchTime.now() >= start + .milliseconds(800)) }
        #expect(FileManager.default.fileExists(atPath: home.appending(path: "cleaned").path) == !stubborn)
        for pid in ids {
            let result = Darwin.kill(pid, 0)
            let error = errno
            #expect(result == -1 && error == ESRCH)
        }
    }
}

@Test func overlappingColdFramesAndSlowWarmRewriteShareOneEngine() throws {
    #expect(EnginePipe.startupTimeout == 50)
    #expect(EnginePipe.requestTimeout >= 10)
    try withEngine("""
    read -r first
    read -r second
    sleep 4.2
    echo "$first"
    echo "$second"
    read -r hot
    sleep 4.2
    echo "$hot"
    """) { executable in
        let pipe = EnginePipe(executable: executable)
        defer { pipe.shutdown() }
        func request(_ route: EngineFrame.Route) throws -> DispatchSemaphore {
            let frame = EngineFrame(route)
            let done = DispatchSemaphore(value: 0)
            pipe.submit(try JSONEncoder().encode(frame)) { data in
                defer { done.signal() }
                let answer = data.flatMap { try? JSONDecoder().decode(EngineFrame.self, from: $0) }
                #expect(answer?.id == frame.id)
            }
            return done
        }
        let first = try request(.decode)
        let overlapping = try request(.rewrite)
        #expect(first.wait(timeout: .now() + 15) == .success)
        #expect(overlapping.wait(timeout: .now() + 2) == .success)
        let hot = try request(.rewrite)
        #expect(hot.wait(timeout: .now() + 15) == .success)
    }
}

@Test func lateSubmissionCannotRestartAfterShutdown() throws {
    try withEngine("exec /bin/cat\n") { executable in
        let pipe = EnginePipe(executable: executable)
        pipe.shutdown()
        let done = DispatchSemaphore(value: 0)
        pipe.submit(try JSONEncoder().encode(EngineFrame(.decode))) { data in
            #expect(data == nil)
            done.signal()
        }
        #expect(done.wait(timeout: .now() + 2) == .success)
        pipe.shutdown()
    }
}
