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
    }
}

enum FlowBarSnapshotNotification {
    static let name = Notification.Name("com.bestinput.flowbar.snapshot")
    static let clearName = Notification.Name("com.bestinput.flowbar.clear")
    static let payloadUserInfoKey = "payload"
}
