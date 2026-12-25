import Testing
@testable import BestInputCompanion

@Test func nonActivatingPresentationDoesNotRequireInputFocus() {
    let mode = FlowBarPresentationMode.candidateDisplay

    #expect(!mode.canBecomeKey)
    #expect(!mode.activatesApplication)
    #expect(!mode.acceptsRawInput)
}
