import Foundation

protocol FlowInputEngine {
    func decode(raw: String) async throws -> DecodeResponse
    func rewrite(text: String) async throws -> RewriteResponse
}

@MainActor
protocol FlowInputPresenting: AnyObject {
    func show(placement: FlowPlacement)
    func updateRawText(_ text: String)
    func updateDecodeCandidates(_ candidates: [EngineCandidate])
    func updateRewriteCandidates(_ candidates: [EngineCandidate])
}

@MainActor
final class FlowInputSession {
    enum ActiveGroup {
        case decode
        case rewrite
    }

    private let engine: FlowInputEngine
    private weak var presenter: FlowInputPresenting?
    private let decodeDebounceNanoseconds: UInt64
    private var decodeTask: Task<Void, Never>?

    private(set) var rawInput = ""
    private(set) var activeGroup: ActiveGroup = .decode
    private(set) var decodeCandidates: [EngineCandidate] = []
    private(set) var rewriteCandidates: [EngineCandidate] = []
    private(set) var selectedFocusSnapshot: FocusSnapshot?

    init(
        engine: FlowInputEngine,
        presenter: FlowInputPresenting,
        decodeDebounceNanoseconds: UInt64 = 100_000_000
    ) {
        self.engine = engine
        self.presenter = presenter
        self.decodeDebounceNanoseconds = decodeDebounceNanoseconds
    }

    deinit {
        decodeTask?.cancel()
    }

    func start(focusSnapshot: FocusSnapshot, placement: FlowPlacement, initialRawInput: String = "") {
        selectedFocusSnapshot = focusSnapshot
        decodeTask?.cancel()
        rawInput = ""
        activeGroup = .decode
        decodeCandidates = []
        rewriteCandidates = []
        presenter?.updateRawText("")
        presenter?.updateDecodeCandidates([])
        presenter?.updateRewriteCandidates([])
        presenter?.show(placement: placement)

        if !initialRawInput.isEmpty {
            updateRawInput(initialRawInput)
        }
    }

    func updateRawInput(_ text: String) {
        rawInput = text
        activeGroup = .decode
        decodeTask?.cancel()

        if text.isEmpty {
            decodeCandidates = []
            rewriteCandidates = []
            presenter?.updateDecodeCandidates([])
            presenter?.updateRewriteCandidates([])
            return
        }

        rewriteCandidates = []
        presenter?.updateRewriteCandidates([])
        scheduleDecode(for: text)
    }

    func requestRewrite() async {
        let textToRewrite = decodeCandidates.first?.text ?? rawInput
        guard !textToRewrite.isEmpty else {
            rewriteCandidates = []
            presenter?.updateRewriteCandidates([])
            return
        }

        activeGroup = .rewrite

        do {
            let response = try await engine.rewrite(text: textToRewrite)
            rewriteCandidates = response.candidates
            presenter?.updateRewriteCandidates(response.candidates)
        } catch {
            rewriteCandidates = []
            presenter?.updateRewriteCandidates([])
        }
    }

    private func scheduleDecode(for raw: String) {
        decodeTask = Task { [weak self] in
            guard let self else { return }

            if self.decodeDebounceNanoseconds > 0 {
                do {
                    try await Task.sleep(nanoseconds: self.decodeDebounceNanoseconds)
                } catch {
                    return
                }
            }

            do {
                let response = try await self.engine.decode(raw: raw)
                guard !Task.isCancelled else { return }

                await MainActor.run {
                    guard self.rawInput == raw else { return }
                    self.decodeCandidates = response.candidates
                    self.presenter?.updateDecodeCandidates(response.candidates)
                }
            } catch {
                guard !Task.isCancelled else { return }

                await MainActor.run {
                    guard self.rawInput == raw else { return }
                    self.decodeCandidates = []
                    self.presenter?.updateDecodeCandidates([])
                }
            }
        }
    }
}
