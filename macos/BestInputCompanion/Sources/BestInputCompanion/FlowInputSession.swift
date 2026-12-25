import Foundation

@MainActor
final class FlowInputSession {
    enum DecodeStatus: Equatable {
        case online
        case offline
    }

    private let engine: FlowInputEngine
    private let decodeDebounceNanoseconds: UInt64
    private let onDecode: @MainActor ([EngineCandidate], DecodeStatus) -> Void
    private var decodeTask: Task<Void, Never>?
    private var rawVersion = 0

    init(
        engine: FlowInputEngine,
        decodeDebounceNanoseconds: UInt64 = 120_000_000,
        onDecode: @escaping @MainActor ([EngineCandidate], DecodeStatus) -> Void
    ) {
        self.engine = engine
        self.decodeDebounceNanoseconds = decodeDebounceNanoseconds
        self.onDecode = onDecode
    }

    deinit {
        decodeTask?.cancel()
    }

    func updateRawInput(_ rawInput: String) {
        rawVersion += 1
        let version = rawVersion
        decodeTask?.cancel()

        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            onDecode([], .online)
            return
        }

        decodeTask = Task { [weak self, engine, decodeDebounceNanoseconds] in
            if decodeDebounceNanoseconds > 0 {
                do {
                    try await Task.sleep(nanoseconds: decodeDebounceNanoseconds)
                } catch {
                    return
                }
            }

            do {
                let response = try await engine.decode(raw: rawInput)
                guard !Task.isCancelled else { return }
                await MainActor.run {
                    guard let self, self.rawVersion == version else { return }
                    self.onDecode(response.candidates, .online)
                }
            } catch {
                guard !Task.isCancelled else { return }
                await MainActor.run {
                    guard let self, self.rawVersion == version else { return }
                    self.onDecode([], .offline)
                }
            }
        }
    }
}
