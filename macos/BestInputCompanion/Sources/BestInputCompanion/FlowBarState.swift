import Foundation

struct FlowCandidate: Codable, Equatable {
    let index: Int
    let text: String
    let detail: String
}

enum FlowCandidateGroup: Equatable {
    case baseline
    case rewrite
}

struct FlowBarState: Equatable {
    var rawInput = ""
    private(set) var candidates: [FlowCandidate] = []
    private(set) var activeGroup: FlowCandidateGroup = .baseline
    private(set) var selection: String?
    private(set) var selectedCandidateIndex: Int?
    private(set) var isCancelled = false
    private var baselineCandidates: [FlowCandidate] = []
    private var rewriteCandidates: [FlowCandidate] = []

    /// The panel has room for four rows. Tab must never select an invisible row.
    var visibleCandidates: ArraySlice<FlowCandidate> {
        let position = candidates.firstIndex { $0.index == selectedCandidateIndex } ?? 0
        let start = min(max(0, position - 3), max(0, candidates.count - 4))
        return candidates.dropFirst(start).prefix(4)
    }

    mutating func setRawInput(_ value: String, placeholderHint: String? = nil) {
        rawInput = Self.normalizedRawInput(value, placeholderHint: placeholderHint)
        activeGroup = .baseline
        selection = nil
        selectedCandidateIndex = nil
        isCancelled = false
        baselineCandidates = Self.demoBaselineCandidates(for: rawInput)
        rewriteCandidates = Self.demoRewriteCandidates(for: rawInput)
        candidates = baselineCandidates
        selectedCandidateIndex = candidates.first?.index
    }

    mutating func setEngineCandidates(_ engineCandidates: [EngineCandidate]) {
        guard !rawInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            baselineCandidates = []
            candidates = []
            selectedCandidateIndex = nil
            return
        }

        guard !engineCandidates.isEmpty else {
            return
        }

        baselineCandidates = engineCandidates.enumerated().map { offset, candidate in
            FlowCandidate(
                index: offset + 1,
                text: candidate.text,
                detail: Self.detail(for: candidate)
            )
        }

        if activeGroup == .baseline {
            candidates = baselineCandidates
            selectedCandidateIndex = candidates.first?.index
        }
    }

    mutating func apply(_ snapshot: FlowBarSnapshotMessage) {
        rawInput = snapshot.rawInput
        activeGroup = .baseline
        selection = nil
        selectedCandidateIndex = Self.validSelectedCandidateIndex(
            snapshot.selectedCandidateIndex,
            candidates: snapshot.candidates
        )
        isCancelled = false
        baselineCandidates = snapshot.candidates
        rewriteCandidates = []
        candidates = baselineCandidates
    }

    mutating func submitDefault() {
        selection = selectedCandidate?.text ?? candidates.first?.text ?? rawInput
        isCancelled = false
    }

    mutating func switchCandidateGroup() {
        activeGroup = activeGroup == .baseline ? .rewrite : .baseline
        candidates = activeGroup == .baseline ? baselineCandidates : rewriteCandidates
        selectedCandidateIndex = candidates.isEmpty ? nil : 1
    }

    mutating func cancel() {
        selection = nil
        isCancelled = true
    }

    private var selectedCandidate: FlowCandidate? {
        guard let selectedCandidateIndex else {
            return nil
        }

        return candidates.first { $0.index == selectedCandidateIndex }
    }

    private static func validSelectedCandidateIndex(_ index: Int?, candidates: [FlowCandidate]) -> Int? {
        guard let index, candidates.contains(where: { $0.index == index }) else {
            return candidates.first?.index
        }

        return index
    }

    private static func demoBaselineCandidates(for rawInput: String) -> [FlowCandidate] {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        return [
            FlowCandidate(index: 1, text: trimmed, detail: "Raw capture"),
            FlowCandidate(index: 2, text: "\(trimmed) code review", detail: "Mixed English phrase"),
            FlowCandidate(index: 3, text: "我在写", detail: "Pinyin-style demo"),
            FlowCandidate(index: 4, text: "我在写 code review", detail: "Bilingual rewrite")
        ]
    }

    private static func demoRewriteCandidates(for rawInput: String) -> [FlowCandidate] {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        return [
            FlowCandidate(index: 1, text: "我在写 code review", detail: "Bilingual rewrite"),
            FlowCandidate(index: 2, text: "\(trimmed) code review", detail: "Expanded rewrite")
        ]
    }

    private static func normalizedRawInput(_ value: String, placeholderHint: String?) -> String {
        guard let placeholderHint else { return value }

        let trimmedValue = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedPlaceholder = placeholderHint.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedPlaceholder.isEmpty else { return value }

        return trimmedValue == trimmedPlaceholder ? "" : value
    }

    private static func detail(for candidate: EngineCandidate) -> String {
        let source = candidate.source?.trimmingCharacters(in: .whitespacesAndNewlines)
        let score = candidate.score.map { String(format: "%.1f", $0) }

        switch (source?.isEmpty == false ? source : nil, score) {
        case let (source?, score?):
            return "\(source) \(score)"
        case let (source?, nil):
            return source
        case let (nil, score?):
            return score
        case (nil, nil):
            return "engine"
        }
    }
}
