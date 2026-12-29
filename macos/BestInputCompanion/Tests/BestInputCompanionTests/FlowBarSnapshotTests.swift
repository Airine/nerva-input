import Testing
@testable import BestInputCompanion

@Test func snapshotPayloadDecodesCandidateDisplayState() throws {
    let payload = """
    {"rawInput":"wozaixie","candidates":[{"index":1,"text":"我在写","detail":"local 10.0"}],"selectedCandidateIndex":1,"requiresInputFocus":false}
    """

    let snapshot = try FlowBarSnapshotMessage(payload: payload)

    #expect(snapshot.rawInput == "wozaixie")
    #expect(snapshot.candidates == [
        FlowCandidate(index: 1, text: "我在写", detail: "local 10.0")
    ])
    #expect(snapshot.selectedCandidateIndex == 1)
    #expect(!snapshot.requiresInputFocus)
}

@Test func flowBarStateUsesSnapshotCandidatesWithoutDemoDecode() {
    var state = FlowBarState()
    let snapshot = FlowBarSnapshotMessage(
        rawInput: "wozaixie",
        candidates: [
            FlowCandidate(index: 1, text: "我在写", detail: "local 10.0")
        ],
        selectedCandidateIndex: 1,
        requiresInputFocus: false
    )

    state.apply(snapshot)

    #expect(state.rawInput == "wozaixie")
    #expect(state.candidates == [
        FlowCandidate(index: 1, text: "我在写", detail: "local 10.0")
    ])
    #expect(state.selection == nil)
    #expect(!state.isCancelled)
}

@Test func snapshotsCannotRequestFocusOrSkipCandidateNumbers() {
    for payload in [
        #"{"rawInput":"test","candidates":[],"requiresInputFocus":true}"#,
        #"{"rawInput":"test","candidates":[{"index":2,"text":"x","detail":""}],"requiresInputFocus":false}"#
    ] {
        #expect(throws: (any Error).self) { try FlowBarSnapshotMessage(payload: payload) }
    }
}

@Test func tabSelectionAlwaysRemainsVisible() {
    let candidates = (1...9).map { FlowCandidate(index: $0, text: String($0), detail: "") }
    for selected in 1...9 {
        var state = FlowBarState()
        state.apply(FlowBarSnapshotMessage(rawInput: "raw", candidates: candidates,
                                           selectedCandidateIndex: selected, requiresInputFocus: false))
        #expect(state.visibleCandidates.count == 5)
        #expect(state.visibleCandidates.contains { $0.index == selected })
    }
}
