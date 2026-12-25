import Testing
@testable import BestInputCompanion

@Test func rawInputCreatesDemoCandidates() {
    var state = FlowBarState()

    state.setRawInput("wozaixie")

    #expect(state.rawInput == "wozaixie")
    #expect(state.candidates.map(\.text) == [
        "wozaixie",
        "wozaixie code review",
        "我在写",
        "我在写 code review"
    ])
    #expect(state.selection == nil)
    #expect(state.selectedCandidateIndex == 1)
    #expect(!state.isCancelled)
}

@Test func placeholderHintIsNotTreatedAsRawInput() {
    var state = FlowBarState()

    state.setRawInput("要求后续变更", placeholderHint: "要求后续变更")

    #expect(state.rawInput == "")
    #expect(state.candidates.isEmpty)
}

@Test func enterSelectsTheFirstCandidate() {
    var state = FlowBarState()
    state.setRawInput("hello")

    state.submitDefault()

    #expect(state.selection == "hello")
    #expect(!state.isCancelled)
}

@Test func snapshotSelectedCandidateIndexControlsDefaultSelection() {
    var state = FlowBarState()

    state.apply(FlowBarSnapshotMessage(
        rawInput: "wozaixie",
        candidates: [
            FlowCandidate(index: 1, text: "我在写", detail: "local 10.0"),
            FlowCandidate(index: 2, text: "我在写 code review", detail: "local 8.0")
        ],
        selectedCandidateIndex: 2,
        requiresInputFocus: false
    ))
    state.submitDefault()

    #expect(state.selection == "我在写 code review")
}

@Test func engineCandidatesDefaultToFirstSelection() {
    var state = FlowBarState()
    state.setRawInput("wozaixie")

    state.setEngineCandidates([
        EngineCandidate(text: "我在写", source: "local", score: 10),
        EngineCandidate(text: "我在写 code review", source: "local", score: 8)
    ])

    #expect(state.selectedCandidateIndex == 1)
    state.submitDefault()
    #expect(state.selection == "我在写")
}

@Test func tabThenEnterSelectsRewriteCandidate() {
    var state = FlowBarState()
    state.setRawInput("wozaixie")

    state.switchCandidateGroup()
    state.submitDefault()

    #expect(state.selection == "我在写 code review")
}

@Test func enterSelectsRawInputWhenNoCandidateExists() {
    var state = FlowBarState()
    state.rawInput = "manual"

    state.submitDefault()

    #expect(state.selection == "manual")
}

@Test func escapeCancelsWithoutSelection() {
    var state = FlowBarState()
    state.setRawInput("hello")

    state.cancel()

    #expect(state.selection == nil)
    #expect(state.isCancelled)
}
