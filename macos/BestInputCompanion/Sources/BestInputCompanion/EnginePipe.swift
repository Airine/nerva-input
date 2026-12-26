import BestInputTransport
import Darwin
import Foundation
import os
import Synchronization

/// The engine only inherits two private pipes. Input never appears in an argument, file or URL.
final class EnginePipe: Sendable {
    private struct Query: Sendable {
        let data: Data
        let reply: DecodeReply
    }

    private let pending = OSAllocatedUnfairLock(initialState: Optional<Query>.none)
    private let queue = DispatchQueue(label: "com.bestinput.companion.decode", qos: .userInitiated)
    private let child = Mutex<EngineProcess?>(nil)
    private let executable: URL

    init(executable: URL) {
        self.executable = executable
    }

    /// Keep at most one in-flight query and the newest queued composition.
    func submit(_ data: Data, reply: @escaping DecodeReply) {
        let replaced = pending.withLock { next in
            let prior = next
            next = Query(data: data, reply: reply)
            return prior
        }
        if let replaced {
            replaced.reply(nil)
            return
        }
        queue.async { [self] in
            let request = pending.withLock { next in
                defer { next = nil }
                return next
            }
            guard let request else { return }
            let answer = child.withLock { engine -> Data? in
                do {
                    if engine == nil { engine = try EngineProcess(executable: executable) }
                    return try engine?.exchange(request.data)
                } catch {
                    // EOF, timeout and malformed frames discard the child. Retry on the next key.
                    engine = nil
                    return nil
                }
            }
            request.reply(answer)
        }
    }
}

final class EngineProcess {
    private let process = Process()
    private let exited = DispatchSemaphore(value: 0)
    private let input = Pipe()
    private let output = Pipe()
    private var cold = true

    init(executable: URL, home: URL = FileManager.default.homeDirectoryForCurrentUser) throws {
        process.executableURL = executable
        process.arguments = ["--stdio"]
        process.environment = ["HOME": home.path, "PATH": "/usr/bin:/bin"]
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        let writer = input.fileHandleForWriting.fileDescriptor
        guard fcntl(writer, F_SETNOSIGPIPE, 1) == 0,
              fcntl(writer, F_SETFL, O_NONBLOCK) == 0 else {
            throw CocoaError(.fileWriteUnknown)
        }
        process.terminationHandler = { [exited] _ in exited.signal() }
        try process.run()
    }

    deinit {
        try? input.fileHandleForWriting.close()
        guard process.isRunning else { return }
        let pid = process.processIdentifier
        guard pid > 0 else { return }
        process.terminate()
        // A broken decoder may ignore both EOF and SIGTERM. Bound teardown on
        // the private decode queue and target only this child, never its group.
        if exited.wait(timeout: .now() + .milliseconds(150)) == .timedOut,
           process.isRunning, process.processIdentifier == pid {
            Darwin.kill(pid, SIGKILL)
            _ = exited.wait(timeout: .now() + .milliseconds(150))
        }
    }

    func exchange(_ data: Data) throws -> Data {
        guard process.isRunning, !data.isEmpty, data.count < 64 * 1024, !data.contains(10) else {
            throw CocoaError(.coderInvalidValue)
        }
        let deadline = ProcessInfo.processInfo.systemUptime + (cold ? 50 : 4)
        cold = false
        let writer = input.fileHandleForWriting.fileDescriptor
        try (data + [10]).withUnsafeBytes { buffer in
            guard let start = buffer.baseAddress else { throw CocoaError(.fileWriteUnknown) }
            var position = 0
            while position < buffer.count {
                try Self.waitFor(writer, event: POLLOUT, deadline: deadline)
                let count = Darwin.write(writer, start + position, buffer.count - position)
                if count < 0 && (errno == EAGAIN || errno == EINTR) { continue }
                guard count > 0 else { throw CocoaError(.fileWriteUnknown) }
                position += count
            }
        }
        let reader = output.fileHandleForReading.fileDescriptor
        var buffer = [UInt8](repeating: 0, count: 8192)
        var message = Data()
        while message.count < 256 * 1024 {
            try Self.waitFor(reader, event: POLLIN, deadline: deadline)
            // Foundation read(upToCount:) may wait for the full count on a persistent pipe.
            let count = Darwin.read(reader, &buffer, buffer.count)
            if count < 0 && errno == EINTR { continue }
            guard count > 0 else { throw CocoaError(.fileReadUnknown) }
            message.append(contentsOf: buffer.prefix(count))
            if message.last == 10 {
                message.removeLast()
                guard !message.contains(10), message.count <= 256 * 1024 else { break }
                return message
            }
        }
        throw CocoaError(.coderInvalidValue)
    }

    static func waitFor(
        _ descriptor: Int32, event: Int32, deadline: TimeInterval,
        poller: (inout pollfd, Int32) -> Int32 = { Darwin.poll(&$0, 1, $1) }
    ) throws {
        while true {
            let remaining = Int32((deadline - ProcessInfo.processInfo.systemUptime) * 1000)
            guard remaining > 0 else { throw CocoaError(.fileReadUnknown) }
            var fd = pollfd(fd: descriptor, events: Int16(event), revents: 0)
            let result = poller(&fd, remaining)
            if result < 0, errno == EINTR { continue }
            guard result > 0, fd.revents & Int16(event) != 0 else {
                throw CocoaError(.fileReadUnknown)
            }
            return
        }
    }

    /// Runs without constructing NSApplication or connecting to the user's launch agents.
    static func check(executable: URL) throws {
        let sandbox = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: sandbox, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700])
        defer { try? FileManager.default.removeItem(at: sandbox) }
        let engine = try EngineProcess(executable: executable, home: sandbox)
        for raw in ["wo", "wozaixie code review"] {
            let request = try JSONSerialization.data(withJSONObject: ["raw": raw])
            let response = try engine.exchange(request)
            let decoded = try JSONSerialization.jsonObject(with: response) as? [String: Any]
            let candidates = decoded?["candidates"] as? [[String: Any]]
            guard decoded?["status"] as? String == "ok",
                  candidates?.first?["text"] as? String == (raw == "wo" ? "我" : "我在写 code review") else {
                throw CocoaError(.coderInvalidValue)
            }
        }
    }
}
