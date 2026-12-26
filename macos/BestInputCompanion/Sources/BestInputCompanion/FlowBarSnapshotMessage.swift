import Foundation

struct FlowBarSnapshotMessage: Codable, Equatable {
    let rawInput: String
    let candidates: [FlowCandidate]
    let selectedCandidateIndex: Int?
    let requiresInputFocus: Bool

    init(
        rawInput: String,
        candidates: [FlowCandidate],
        selectedCandidateIndex: Int?,
        requiresInputFocus: Bool
    ) {
        self.rawInput = rawInput
        self.candidates = candidates
        self.selectedCandidateIndex = selectedCandidateIndex
        self.requiresInputFocus = requiresInputFocus
    }

    init(payload: String) throws {
        let data = Data(payload.utf8)
        self = try JSONDecoder().decode(Self.self, from: data)
        guard !requiresInputFocus, !rawInput.isEmpty, rawInput.count <= 2048,
              candidates.count <= 9, candidates.enumerated().allSatisfy({ index, value in
                  value.index == index + 1 && !value.text.isEmpty && value.text.count <= 8192
              }) else { throw CocoaError(.coderInvalidValue) }
    }
}
