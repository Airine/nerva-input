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
