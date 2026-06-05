import Foundation

protocol FlowInputEngine {
    func decode(raw: String) async throws -> DecodeResponse
    func rewrite(text: String) async throws -> RewriteResponse
}

@MainActor
protocol FlowInputPresenting: AnyObject {
    func show(placement: FlowPlacement)
    func hide()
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
    private let inserter: FlowTextInserting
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
        inserter: FlowTextInserting,
        decodeDebounceNanoseconds: UInt64 = 100_000_000
    ) {
        self.engine = engine
        self.presenter = presenter
        self.inserter = inserter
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

    func submitTopCandidate() async {
        await submitCandidate(number: 1)
    }

    func submitCandidate(number: Int) async {
        guard number >= 1, let selectedFocusSnapshot else {
            return
        }

        guard let text = candidateText(number: number), !text.isEmpty else {
            return
        }

        do {
            try await inserter.insert(text, into: selectedFocusSnapshot)
            finishSuccessfulInsertion()
        } catch {
            return
        }
    }

    func cancel() {
        clearState()
        presenter?.hide()
    }

    private func candidateText(number: Int) -> String? {
        let index = number - 1

        switch activeGroup {
        case .decode:
            if decodeCandidates.indices.contains(index) {
                return decodeCandidates[index].text
            }
        case .rewrite:
            if rewriteCandidates.indices.contains(index) {
                return rewriteCandidates[index].text
            }
        }

        return number == 1 ? rawInput : nil
    }

    private func finishSuccessfulInsertion() {
        clearState()
        presenter?.hide()
    }

    private func clearState() {
        decodeTask?.cancel()
        rawInput = ""
        activeGroup = .decode
        decodeCandidates = []
        rewriteCandidates = []
        selectedFocusSnapshot = nil
        presenter?.updateRawText("")
        presenter?.updateDecodeCandidates([])
        presenter?.updateRewriteCandidates([])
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
