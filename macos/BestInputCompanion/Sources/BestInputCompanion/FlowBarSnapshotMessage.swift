import BestInputTransport
import Foundation

struct FlowBarSnapshotMessage: Codable, Equatable {
    let rawInput: String
    let candidates: [FlowCandidate]
    let selectedCandidateIndex: Int?
    let requiresInputFocus: Bool
    var rewriteState: RewriteState?
    var ai: String?

    var groupTitle: String {
        switch rewriteState {
        case .ready: "改写候选"
        case .loading: "正在改写…"
        case .warming: "模型预热中，稍后重试"
        case .unavailable: "改写未配置或不可用"
        case .timeout: "改写超时，保留原候选"
        case .rejected: "未找到合适改写"
        case nil: "候选"
        }
    }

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
              candidates.count <= (rewriteState == .ready ? 2 : 9), candidates.enumerated().allSatisfy({ index, value in
                  value.index == index + 1 && !value.text.isEmpty && value.text.count <= 8192
              }) else { throw CocoaError(.coderInvalidValue) }
    }
}
