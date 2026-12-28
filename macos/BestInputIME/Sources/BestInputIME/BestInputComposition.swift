#if SWIFT_PACKAGE
import BestInputTransport
#endif
import Foundation

struct FlowBarCandidateSnapshot: Codable, Equatable {
    let index: Int
    let text: String
    let detail: String
}

struct FlowBarSnapshot: Codable, Equatable {
    let rawInput: String
    let candidates: [FlowBarCandidateSnapshot]
    let selectedCandidateIndex: Int?
    let requiresInputFocus: Bool
    var rewriteState: RewriteState?
    var ai: String?

    func notificationPayload() throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(self)
        return String(decoding: data, as: UTF8.self)
    }
}

struct BestInputComposition: Equatable {
    var rewriteState: RewriteState?
    var ai: String?
    var protectedTerms: [String] = []
    private(set) var rawInput = ""
    private(set) var candidates: [EngineCandidate] = []
    private(set) var selectedCandidateIndex: Int?

    var isEmpty: Bool {
        rawInput.isEmpty
    }

    var markedText: String {
        selectedCandidate?.text ?? rawInput
    }

    var defaultCommitText: String {
        markedText
    }

    var flowBarSnapshot: FlowBarSnapshot {
        FlowBarSnapshot(
            rawInput: rawInput,
            candidates: candidates.enumerated().map { offset, candidate in
                FlowBarCandidateSnapshot(
                    index: offset + 1,
                    text: candidate.text,
                    detail: candidateDetail(candidate)
                )
            },
            selectedCandidateIndex: selectedCandidateIndex,
            requiresInputFocus: false,
            rewriteState: rewriteState, ai: ai
        )
    }

    mutating func append(_ text: String, candidates newCandidates: [EngineCandidate]) {
        rawInput += text
        candidates = newCandidates
        selectedCandidateIndex = newCandidates.isEmpty ? nil : 1
    }

    mutating func replaceCandidates(_ newCandidates: [EngineCandidate]) {
        candidates = isEmpty ? [] : newCandidates
        selectedCandidateIndex = candidates.isEmpty ? nil : 1
    }

    mutating func deleteBackward(candidates newCandidates: [EngineCandidate]) {
        guard !rawInput.isEmpty else {
            candidates = []
            selectedCandidateIndex = nil
            return
        }

        rawInput.removeLast()
        candidates = rawInput.isEmpty ? [] : newCandidates
        selectedCandidateIndex = candidates.isEmpty ? nil : min(selectedCandidateIndex ?? 1, candidates.count)
    }

    mutating func clear() {
        rawInput = ""
        candidates = []
        selectedCandidateIndex = nil
    }

    mutating func selectNextCandidate() {
        guard !candidates.isEmpty else {
            selectedCandidateIndex = nil
            return
        }

        let current = selectedCandidateIndex ?? 1
        selectedCandidateIndex = current >= candidates.count ? 1 : current + 1
    }

    func candidate(atUserVisibleIndex index: Int) -> EngineCandidate? {
        guard index >= 1 else {
            return nil
        }

        let storageIndex = index - 1
        return candidates.indices.contains(storageIndex) ? candidates[storageIndex] : nil
    }

    private var selectedCandidate: EngineCandidate? {
        guard let selectedCandidateIndex else {
            return nil
        }

        return candidate(atUserVisibleIndex: selectedCandidateIndex)
    }

    private func candidateDetail(_ candidate: EngineCandidate) -> String {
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
