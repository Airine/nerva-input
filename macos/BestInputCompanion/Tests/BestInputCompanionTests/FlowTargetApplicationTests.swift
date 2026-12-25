import Testing
@testable import BestInputCompanion

@Test func targetResolverFallsBackToFrontmostApplicationWhenAccessibilityPIDIsUnavailable() {
    let targetPID = FlowTargetApplication.resolve(
        accessibilityPID: nil,
        frontmostPID: 42_424,
        currentPID: 7
    )

    #expect(targetPID == 42_424)
}

@Test func targetResolverDoesNotTargetTheCompanionProcess() {
    let targetPID = FlowTargetApplication.resolve(
        accessibilityPID: 7,
        frontmostPID: 7,
        currentPID: 7
    )

    #expect(targetPID == nil)
}
