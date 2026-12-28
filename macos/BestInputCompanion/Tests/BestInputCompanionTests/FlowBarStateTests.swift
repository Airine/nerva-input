import Testing
@testable import BestInputCompanion

@Test func rawInputDoesNotInventSuggestions() {
    var state = FlowBarState()

    state.setRawInput("wozaixie")

    #expect(state.rawInput == "wozaixie")
    #expect(state.candidates.map(\.text) == ["wozaixie"])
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

@Test func rewriteGroupReflectsOnlyTheIMESnapshot() {
    var state = FlowBarState()
    var snapshot = FlowBarSnapshotMessage(rawInput: "wo", candidates: [
        FlowCandidate(index: 1, text: "我", detail: "local")
    ], selectedCandidateIndex: 1, requiresInputFocus: false)
    snapshot.rewriteState = .loading
    state.apply(snapshot)
    #expect(state.activeGroup == .baseline)
    #expect(snapshot.groupTitle.contains("正在"))
    snapshot.rewriteState = .ready
    state.apply(snapshot)
    #expect(state.activeGroup == .rewrite)
    #expect(state.candidates == snapshot.candidates)
    state.setRawInput("abc")
    state.selectNextCandidate()
    #expect(state.activeGroup == .baseline)
    #expect(state.candidates.map(\.text) == ["abc"])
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
