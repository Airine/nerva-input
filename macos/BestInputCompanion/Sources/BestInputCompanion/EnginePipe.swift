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
    private var replies: [UUID: (token: UUID, reply: DecodeReply)] = [:]
    private var stopped = false
    private var isReady = false
    private var coldDeadline: DispatchTime?
    static let startupTimeout: TimeInterval = 50
    static let requestTimeout: TimeInterval = 12
    private var decoding: UUID?
    private var next: Query?

    init(executable: URL, home: URL = FileManager.default.homeDirectoryForCurrentUser) {
        self.executable = executable
        self.home = home
    }

    func submit(_ data: Data, reply: @escaping DecodeReply) {
        queue.async { [self] in
            guard !stopped else { reply(nil); return }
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
        queue.sync {
            stopped = true
            reset()
        }
    }

    private func write(_ query: Query) {
        let id = query.frame.id
        guard replies.count < 16, replies[id] == nil,
              let data = try? JSONEncoder().encode(query.frame), data.count < 64 * 1024 else {
            query.reply(nil)
            return
        }
        let token = UUID()
        replies[id] = (token, query.reply)
        if query.frame.path == .decode { decoding = id }
        do {
            if child == nil {
                let generation = stream
                child = try EngineProcess(executable: executable, home: home, nativeAI: true)
                coldDeadline = .now() + Self.startupTimeout
                child?.observe { [weak self] bytes in
                    self?.queue.async { [weak self] in
                        guard let self, self.stream == generation else { return }
                        self.receive(bytes)
                    }
                }
            }
            try child?.write(data, deadline: ProcessInfo.processInfo.systemUptime + 0.5)
            // A second frame can arrive before the process has even imported Python.
            // All such frames share the original boot deadline, never a rolling extension.
            let deadline = isReady ? .now() + Self.requestTimeout : (coldDeadline ?? .now())
            queue.asyncAfter(deadline: deadline) { [weak self] in
                guard let self, self.replies[id]?.token == token else { return }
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
                  let entry = replies.removeValue(forKey: id) else { reset(); return }
            isReady = true
            coldDeadline = nil
            entry.reply(line)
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
        isReady = false
        coldDeadline = nil
        replies.values.forEach { $0.reply(nil) }
        replies.removeAll()
        decoding = nil
        next?.reply(nil)
        next = nil
        buffer = Data()
        child = nil
    }
}

final class EngineProcess {
    private let pid: pid_t
    private let input = Pipe()
    private let output = Pipe()
    private var cold = true

    init(executable: URL, home: URL = FileManager.default.homeDirectoryForCurrentUser, nativeAI: Bool = false) throws {
        var environment = ["HOME": home.path, "PATH": "/usr/bin:/bin"]
        if nativeAI {
            for key in ["BEST_INPUT_METHOD_AI", "BEST_INPUT_METHOD_LOCAL_MODEL", "BEST_INPUT_METHOD_LLAMA_SERVER",
                        "BEST_INPUT_METHOD_GGUF", "BEST_INPUT_METHOD_IDLE_SECONDS"] {
                environment[key] = ProcessInfo.processInfo.environment[key]
            }
        } else {
            environment["BEST_INPUT_METHOD_AI"] = "offline"
        }
        let writer = input.fileHandleForWriting.fileDescriptor
        guard fcntl(writer, F_SETNOSIGPIPE, 1) == 0,
              fcntl(writer, F_SETFL, O_NONBLOCK) == 0 else {
            throw CocoaError(.fileWriteUnknown)
        }
        pid = try Self.spawn(executable, environment: environment,
                             stdin: input.fileHandleForReading.fileDescriptor,
                             stdout: output.fileHandleForWriting.fileDescriptor)
        try? input.fileHandleForReading.close()
        try? output.fileHandleForWriting.close()
    }

    // Create the group atomically before exec. In particular, reset the parent's
    // ignored SIGTERM disposition and mask so bootout can reach the whole tree.
    private static func spawn(_ executable: URL, environment: [String: String],
                              stdin: Int32, stdout: Int32) throws -> pid_t {
        func check(_ error: Int32) throws {
            if error != 0 { throw NSError(domain: NSPOSIXErrorDomain, code: Int(error)) }
        }
        var actions: posix_spawn_file_actions_t?
        try check(posix_spawn_file_actions_init(&actions))
        defer { posix_spawn_file_actions_destroy(&actions) }
        try check(posix_spawn_file_actions_adddup2(&actions, stdin, STDIN_FILENO))
        try check(posix_spawn_file_actions_adddup2(&actions, stdout, STDOUT_FILENO))
        try check(posix_spawn_file_actions_addopen(&actions, STDERR_FILENO, "/dev/null", O_WRONLY, 0))
        var attr: posix_spawnattr_t?
        try check(posix_spawnattr_init(&attr))
        defer { posix_spawnattr_destroy(&attr) }
        var defaults = sigset_t()
        sigemptyset(&defaults)
        sigaddset(&defaults, SIGTERM)
        var mask = sigset_t()
        sigemptyset(&mask)
        try check(posix_spawnattr_setsigdefault(&attr, &defaults))
        try check(posix_spawnattr_setsigmask(&attr, &mask))
        try check(posix_spawnattr_setpgroup(&attr, 0))
        let flags = POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_CLOEXEC_DEFAULT
            | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK
        try check(posix_spawnattr_setflags(&attr, Int16(flags)))
        let path = executable.path
        var argv = [strdup(path), strdup("--stdio"), nil]
        var envp = environment.map { strdup($0.key + "=" + $0.value) } + [nil]
        defer {
            for ptr in argv + envp { free(ptr) }
        }
        guard !argv.dropLast().contains(nil), !envp.dropLast().contains(nil) else {
            throw POSIXError(.ENOMEM)
        }
        var child: pid_t = 0
        try check(posix_spawn(&child, path, &actions, &attr, &argv, &envp))
        return child
    }

    func observe(_ receive: @escaping @Sendable (Data) -> Void) {
        output.fileHandleForReading.readabilityHandler = { handle in
            receive(handle.availableData)
        }
    }

    deinit {
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        // Even when the leader has already exited, descendants can still own
        // gigabytes of memory. Python and its children inherit this private group.
        guard pid > 1 else { return }
        Darwin.kill(-pid, SIGTERM)
        if !waitForGroup(milliseconds: 900) {
            Darwin.kill(-pid, SIGKILL)
            if !waitForGroup(milliseconds: 250) {
                // A process in kernel I/O may not observe SIGKILL immediately.
                DispatchQueue.global().async { [pid] in
                    while waitpid(pid, nil, 0) == -1 && errno == EINTR {}
                }
            }
        }
    }

    private func waitForGroup(milliseconds: Int) -> Bool {
        let deadline = DispatchTime.now() + .milliseconds(milliseconds)
        repeat {
            // Reap the engine; orphaned grandchildren are reaped by launchd.
            let result = waitpid(pid, nil, WNOHANG)
            if (result == pid || (result == -1 && errno == ECHILD)),
               Darwin.kill(-pid, 0) == -1, errno == ESRCH { return true }
            usleep(10_000)
        } while DispatchTime.now() < deadline
        return false
    }

    func write(_ data: Data, deadline: TimeInterval) throws {
        guard !data.isEmpty, data.count < 64 * 1024, !data.contains(10) else {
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
        let deadline = ProcessInfo.processInfo.systemUptime + (cold ? EnginePipe.startupTimeout : EnginePipe.requestTimeout)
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
