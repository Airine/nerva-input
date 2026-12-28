import BestInputTransport
import Darwin
import Foundation

/// All mutable state and pipe writes live on queue. Reads never wait for a model reply.
/// The engine owns llama-server for exactly the lifetime of the Companion's input pipe.
final class EnginePipe: @unchecked Sendable {
    private struct Query: Sendable {
        let frame: EngineFrame
        let reply: DecodeReply
    }

    private let queue = DispatchQueue(label: "com.bestinput.companion.decode", qos: .userInitiated)
    private let executable: URL
    private let home: URL
    private var child: EngineProcess?
    private var stream = UUID()
    private var buffer = Data()
    private var replies: [UUID: DecodeReply] = [:]
    private var decoding: UUID?
    private var next: Query?

    init(executable: URL, home: URL = FileManager.default.homeDirectoryForCurrentUser) {
        self.executable = executable
        self.home = home
    }

    func submit(_ data: Data, reply: @escaping DecodeReply) {
        queue.async { [self] in
            let frame: EngineFrame
            if let tagged = try? JSONDecoder().decode(EngineFrame.self, from: data) {
                frame = tagged
            } else if let legacy = try? JSONDecoder().decode([String: String].self, from: data),
                      legacy.count == 1, let raw = legacy["raw"] {
                var decode = EngineFrame(.decode)
                decode.body.raw = raw
                frame = decode
            } else {
                reply(nil)
                return
            }
            let query = Query(frame: frame, reply: reply)
            if frame.path == .decode, decoding != nil {
                next?.reply(nil)
                next = query
            } else {
                write(query)
            }
        }
    }

    func shutdown() {
        queue.sync { reset() }
    }

    private func write(_ query: Query) {
        let id = query.frame.id
        guard replies.count < 16, replies[id] == nil,
              let data = try? JSONEncoder().encode(query.frame), data.count < 64 * 1024 else {
            query.reply(nil)
            return
        }
        let cold = child == nil
        replies[id] = query.reply
        if query.frame.path == .decode { decoding = id }
        do {
            if child == nil {
                let generation = stream
                child = try EngineProcess(executable: executable, home: home, nativeAI: true)
                child?.observe { [weak self] bytes in
                    self?.queue.async { [weak self] in
                        guard let self, self.stream == generation else { return }
                        self.receive(bytes)
                    }
                }
            }
            try child?.write(data, deadline: ProcessInfo.processInfo.systemUptime + 0.5)
            queue.asyncAfter(deadline: .now() + (cold ? 50 : 4)) { [weak self] in
                guard let self, self.replies[id] != nil else { return }
                self.reset()
            }
        } catch {
            reset()
        }
    }

    private func receive(_ bytes: Data) {
        guard !bytes.isEmpty else { reset(); return }
        buffer.append(bytes)
        while let end = buffer.firstIndex(of: 10) {
            let line = Data(buffer[..<end])
            buffer.removeSubrange(...end)
            guard line.count <= 256 * 1024,
                  let id = try? JSONDecoder().decode(ResponseID.self, from: line).id,
                  let reply = replies.removeValue(forKey: id) else { reset(); return }
            reply(line)
            if id == decoding {
                decoding = nil
                if let queued = next {
                    next = nil
                    write(queued)
                }
            }
        }
        if buffer.count > 256 * 1024 { reset() }
    }

    private struct ResponseID: Decodable { let id: UUID }

    private func reset() {
        stream = UUID()
        replies.values.forEach { $0(nil) }
        replies.removeAll()
        decoding = nil
        next?.reply(nil)
        next = nil
        buffer = Data()
        child = nil
    }
}

final class EngineProcess {
    private let process = Process()
    private let exited = DispatchSemaphore(value: 0)
    private let input = Pipe()
    private let output = Pipe()
    private var cold = true

    init(executable: URL, home: URL = FileManager.default.homeDirectoryForCurrentUser, nativeAI: Bool = false) throws {
        process.executableURL = executable
        process.arguments = ["--stdio"]
        process.environment = ["HOME": home.path, "PATH": "/usr/bin:/bin"]
        if nativeAI {
            for key in ["BEST_INPUT_METHOD_AI", "BEST_INPUT_METHOD_LOCAL_MODEL", "BEST_INPUT_METHOD_LLAMA_SERVER",
                        "BEST_INPUT_METHOD_GGUF", "BEST_INPUT_METHOD_IDLE_SECONDS"] {
                process.environment?[key] = ProcessInfo.processInfo.environment[key]
            }
        } else {
            process.environment?["BEST_INPUT_METHOD_AI"] = "offline"
        }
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

    func observe(_ receive: @escaping @Sendable (Data) -> Void) {
        output.fileHandleForReading.readabilityHandler = { handle in
            receive(handle.availableData)
        }
    }

    deinit {
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        guard process.isRunning else { return }
        let pid = process.processIdentifier
        guard pid > 0 else { return }
        // Give EOF time to release the local model and the persistent Rime bridge.
        guard exited.wait(timeout: .now() + .milliseconds(550)) == .timedOut, process.isRunning else { return }
        process.terminate()
        // A broken decoder may ignore both EOF and SIGTERM. Bound teardown on
        // the private decode queue and target only this child, never its group.
        if exited.wait(timeout: .now() + .milliseconds(150)) == .timedOut,
           process.isRunning, process.processIdentifier == pid {
            Darwin.kill(pid, SIGKILL)
            _ = exited.wait(timeout: .now() + .milliseconds(150))
        }
    }

    func write(_ data: Data, deadline: TimeInterval) throws {
        guard process.isRunning, !data.isEmpty, data.count < 64 * 1024, !data.contains(10) else {
            throw CocoaError(.coderInvalidValue)
        }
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
    }

    func exchange(_ data: Data) throws -> Data {
        let deadline = ProcessInfo.processInfo.systemUptime + (cold ? 50 : 4)
        cold = false
        try write(data, deadline: deadline)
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
